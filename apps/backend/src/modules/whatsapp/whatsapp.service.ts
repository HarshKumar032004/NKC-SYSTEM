import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import {
  ALL_WHATSAPP_CATEGORIES,
  isFeeWhatsappCategory,
  renderWhatsappMessage,
  validateTemplateVariables,
  WHATSAPP_META_GST_MULTIPLIER,
  WHATSAPP_META_UTILITY_BASE_INR,
  WHATSAPP_QUEUE_RATE_LIMIT_PER_SEC,
  WHATSAPP_TEMPLATE_DEFAULTS,
  type DispatchWhatsappInput,
  type PreviewWhatsappInput,
  type UpdateWhatsappTemplateInput,
  type WhatsappAbsentCandidateDto,
  type WhatsappCandidateBase,
  type WhatsappCategory,
  type WhatsappConnectionInfoDto,
  type WhatsappDeliveryStatus,
  type WhatsappDispatchResponseDto,
  type WhatsappExamResultCandidateDto,
  type WhatsappFineComplaintCandidateDto,
  type WhatsappLogDto,
  type WhatsappLogQueryInput,
  type WhatsappLogsListResponseDto,
  type WhatsappPreviewRecipientDto,
  type WhatsappPreviewResponseDto,
  type WhatsappProviderMode,
  type WhatsappSettingsStatusResponse,
  type WhatsappSkippedRecipientDto,
  type WhatsappSyncTemplatesResponse,
  type WhatsappTemplateDto,
  type WhatsappTemplateStatus,
  type WhatsappTestConnectionResponse,
  type WhatsappUsageCategoryItem,
  type WhatsappUsageDailyPoint,
  type WhatsappUsageStatsResponse,
} from '@nkc/shared-types';
import { AuditAction, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { EnvVars } from '../../config/env.schema';
import type { AppAbility } from '../../casl/casl-ability.factory';
import { Action } from '../../casl/action.enum';
import { computeStudentCarryoverSummary } from '../fees/carryover-dues.util';
import {
  compileTemplateForMeta,
  extractParamsForRetry,
  fetchMetaPhoneHealth,
  fetchMetaTemplates,
  formatDisplayDateIst,
  formatRupeesFromPaise,
  maskSensitiveIdentifier,
  MetaApiError,
  resolveStudentParentContact,
  sanitizeMetaErrorMessage,
  sanitizeMetaParam,
  submitMetaTemplate,
  verifyMetaWebhookSignature,
} from './whatsapp.meta';
import {
  WHATSAPP_DISPATCH_QUEUE,
  type WhatsappDispatchJobData,
} from './whatsapp.processor';

interface ActorLike {
  id?: string;
  sub?: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
}

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<EnvVars>,
    @Optional() @Inject('REDIS_CLIENT') private readonly redis?: Redis,
    @Optional()
    @InjectQueue(WHATSAPP_DISPATCH_QUEUE)
    private readonly dispatchQueue?: Queue<WhatsappDispatchJobData>,
  ) {}

  getProviderMode(): WhatsappProviderMode {
    return this.configService.get('WHATSAPP_PROVIDER') === 'CLOUD_API'
      ? 'CLOUD_API'
      : 'MOCK';
  }

  private assertTemplateAdmin(user: ActorLike | undefined): void {
    const role = user?.role ?? '';
    if (role !== 'SUPER_ADMIN' && role !== 'BRANCH_ADMIN') {
      throw new ForbiddenException(
        'Only Super Admins or Branch Admins can update or reset WhatsApp templates.',
      );
    }
  }

  private parseCategory(raw: string): WhatsappCategory {
    const upper = String(raw ?? '').trim().toUpperCase();
    if (!(ALL_WHATSAPP_CATEGORIES as readonly string[]).includes(upper)) {
      throw new BadRequestException(`Unsupported WhatsApp category: "${raw}".`);
    }
    return upper as WhatsappCategory;
  }

  private shapeTemplateDto(row: any): WhatsappTemplateDto {
    const category = row.category as WhatsappCategory;
    const def = WHATSAPP_TEMPLATE_DEFAULTS[category];
    const variableOrder = Array.isArray(row.variableOrder)
      ? row.variableOrder.map((v: unknown) => String(v))
      : compileTemplateForMeta(row.body).variableOrder;

    return {
      id: row.id,
      branchId: row.branchId,
      category,
      group: def.group,
      label: def.label,
      description: def.description,
      title: row.title,
      body: row.body,
      metaTemplateName: row.metaTemplateName,
      metaLanguage: row.metaLanguage || 'en',
      variableOrder,
      allowedVariables: def.allowedVariables,
      sampleValues: def.sampleValues,
      metaStatus: row.metaStatus,
      metaRejectionNote: row.metaRejectionNote ?? null,
      version: row.version,
      isActive: Boolean(row.isActive),
      updatedById: row.updatedById ?? null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      updatedAt:
        row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
    };
  }

  private async ensureTemplatesSeeded(branchId: string): Promise<any[]> {
    const existing = await this.prisma.whatsappTemplate.findMany({
      where: { branchId },
    });

    const existingCats = new Set(existing.map((t) => t.category));
    const missing = ALL_WHATSAPP_CATEGORIES.filter((cat) => !existingCats.has(cat));

    if (missing.length > 0) {
      const providerMode = this.getProviderMode();
      await this.prisma.whatsappTemplate.createMany({
        data: missing.map((cat) => {
          const def = WHATSAPP_TEMPLATE_DEFAULTS[cat];
          const { variableOrder } = compileTemplateForMeta(def.defaultBody);
          return {
            branchId,
            category: cat,
            title: def.defaultTitle,
            body: def.defaultBody,
            metaTemplateName: `${def.metaTemplateBaseName}_v1`,
            metaLanguage: 'en',
            variableOrder: variableOrder as Prisma.InputJsonValue,
            metaStatus: providerMode === 'MOCK' ? 'APPROVED' : 'DRAFT',
            metaRejectionNote: null,
            version: 1,
            isActive: true,
          };
        }),
        skipDuplicates: true,
      });
    }

    const all = await this.prisma.whatsappTemplate.findMany({
      where: { branchId },
    });

    const orderMap = new Map(ALL_WHATSAPP_CATEGORIES.map((c, idx) => [c, idx]));
    return all.sort(
      (a, b) =>
        (orderMap.get(a.category as WhatsappCategory) ?? 99) -
        (orderMap.get(b.category as WhatsappCategory) ?? 99),
    );
  }

  async getTemplates(branchId: string): Promise<WhatsappTemplateDto[]> {
    const rows = await this.ensureTemplatesSeeded(branchId);
    return rows.map((row) => this.shapeTemplateDto(row));
  }

  async updateTemplate(
    branchId: string,
    rawCategory: string,
    input: UpdateWhatsappTemplateInput,
    user: ActorLike | undefined,
  ): Promise<WhatsappTemplateDto> {
    this.assertTemplateAdmin(user);
    const category = this.parseCategory(rawCategory);
    const def = WHATSAPP_TEMPLATE_DEFAULTS[category];

    const validation = validateTemplateVariables(category, input.body);
    if (!validation.valid) {
      throw new BadRequestException(
        `Disallowed variable(s) [${validation.invalidVars.map((v) => `{{${v}}}`).join(', ')}]. Allowed for ${category}: ${def.allowedVariables.map((v) => `{{${v}}}`).join(', ')}.`,
      );
    }

    await this.ensureTemplatesSeeded(branchId);
    const current = await this.prisma.whatsappTemplate.findUnique({
      where: { branchId_category: { branchId, category } },
    });
    if (!current) {
      throw new NotFoundException(`WhatsApp template ${category} not found for this branch.`);
    }

    const nextVersion = current.version + 1;
    const nextLanguage = (input.metaLanguage || current.metaLanguage || 'en').trim();
    const nextMetaName = `${def.metaTemplateBaseName}_v${nextVersion}`;
    const { variableOrder } = compileTemplateForMeta(input.body);
    const providerMode = this.getProviderMode();
    const actorId = user?.id || user?.sub || null;

    let metaStatus: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' =
      providerMode === 'MOCK' ? 'APPROVED' : 'DRAFT';
    let metaRejectionNote: string | null = null;

    if (providerMode === 'CLOUD_API' && input.submitToMeta !== false) {
      const wabaId = this.configService.get('WHATSAPP_WABA_ID')?.trim();
      const accessToken = this.configService.get('WHATSAPP_ACCESS_TOKEN')?.trim();
      if (!wabaId || !accessToken) {
        metaStatus = 'DRAFT';
        metaRejectionNote =
          'Template saved locally; configure WHATSAPP_WABA_ID and WHATSAPP_ACCESS_TOKEN to submit to Meta.';
      } else {
        try {
          const metaResp = await submitMetaTemplate({
            wabaId,
            accessToken,
            category,
            metaTemplateName: nextMetaName,
            metaLanguage: nextLanguage,
            body: input.body,
          });
          metaStatus = metaResp.status === 'APPROVED' ? 'APPROVED' : 'PENDING';
          metaRejectionNote = null;
        } catch (err: any) {
          metaStatus = 'REJECTED';
          metaRejectionNote =
            err instanceof MetaApiError
              ? err.message
              : err?.message || 'Meta template submission failed.';
        }
      }
    }

    const updated = await this.prisma.whatsappTemplate.update({
      where: { id: current.id },
      data: {
        title: input.title ?? current.title,
        body: input.body,
        metaTemplateName: nextMetaName,
        metaLanguage: nextLanguage,
        variableOrder: variableOrder as Prisma.InputJsonValue,
        metaStatus,
        metaRejectionNote,
        version: nextVersion,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedById: actorId,
      },
    });

    return this.shapeTemplateDto(updated);
  }

  async resetTemplate(
    branchId: string,
    rawCategory: string,
    user: ActorLike | undefined,
  ): Promise<WhatsappTemplateDto> {
    this.assertTemplateAdmin(user);
    const category = this.parseCategory(rawCategory);
    const def = WHATSAPP_TEMPLATE_DEFAULTS[category];
    return this.updateTemplate(
      branchId,
      category,
      {
        title: def.defaultTitle,
        body: def.defaultBody,
        metaLanguage: 'en',
        isActive: true,
        submitToMeta: false,
      },
      user,
    );
  }

  private toCandidateBase(student: any): WhatsappCandidateBase {
    const contact = resolveStudentParentContact(student);
    const activeEnrollment = Array.isArray(student.enrollments) ? student.enrollments[0] : null;
    return {
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`.trim(),
      enrollmentNumber: student.enrollmentNumber,
      batchId: activeEnrollment?.batchId ?? activeEnrollment?.batch?.id ?? null,
      batchName: activeEnrollment?.batch?.name ?? null,
      parentName: contact.recipientName,
      parentRelation: contact.recipientRelation,
      rawPhone: contact.rawPhone,
      normalizedPhone: contact.normalizedPhone,
      hasValidPhone: Boolean(contact.normalizedPhone),
    };
  }

  async getAbsentCandidates(
    branchId: string,
    dateStr?: string,
    batchId?: string,
  ): Promise<WhatsappAbsentCandidateDto[]> {
    const targetDateStr =
      dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
        ? dateStr.trim()
        : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    const dateObj = new Date(targetDateStr);
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        branchId,
        date: dateObj,
        status: 'ABSENT',
        ...(batchId ? { batchId } : {}),
        student: { deletedAt: null, status: 'ENROLLED' },
      },
      include: {
        batch: { select: { id: true, name: true } },
        student: {
          include: {
            guardians: { orderBy: { isPrimary: 'desc' } },
          },
        },
      },
      orderBy: [
        { student: { firstName: 'asc' } },
        { student: { lastName: 'asc' } },
      ],
      take: 500,
    });

    const seen = new Set<string>();
    const out: WhatsappAbsentCandidateDto[] = [];
    for (const rec of records) {
      if (seen.has(rec.studentId)) continue;
      seen.add(rec.studentId);
      const contact = resolveStudentParentContact(rec.student);
      out.push({
        studentId: rec.student.id,
        studentName: `${rec.student.firstName} ${rec.student.lastName}`.trim(),
        enrollmentNumber: rec.student.enrollmentNumber,
        batchId: rec.batchId,
        batchName: rec.batch?.name ?? null,
        parentName: contact.recipientName,
        parentRelation: contact.recipientRelation,
        rawPhone: contact.rawPhone,
        normalizedPhone: contact.normalizedPhone,
        hasValidPhone: Boolean(contact.normalizedPhone),
        date: targetDateStr,
        remarks: rec.remarks ?? null,
      });
    }

    return out;
  }

  async getExamResultCandidates(
    branchId: string,
    examId: string,
    batchId?: string,
  ): Promise<WhatsappExamResultCandidateDto[]> {
    const exam = await this.prisma.exam.findFirst({
      where: {
        id: examId,
        branchId,
        ...(batchId ? { batchId } : {}),
      },
      include: {
        subjects: true,
        batch: { select: { id: true, name: true } },
      },
    });

    if (!exam) {
      throw new NotFoundException('Exam not found in this branch.');
    }

    const results = await this.prisma.examResult.findMany({
      where: {
        examId: exam.id,
        student: { branchId, deletedAt: null },
      },
      include: {
        subject: true,
        student: {
          include: {
            guardians: { orderBy: { isPrimary: 'desc' } },
          },
        },
      },
    });

    const computed = this.computeExamStudentAggregates(exam, results);
    return computed.map((entry) => {
      const contact = resolveStudentParentContact(entry.student);
      return {
        studentId: entry.studentId,
        studentName: entry.studentName,
        enrollmentNumber: entry.enrollmentNumber,
        batchId: exam.batchId,
        batchName: exam.batch?.name ?? null,
        parentName: contact.recipientName,
        parentRelation: contact.recipientRelation,
        rawPhone: contact.rawPhone,
        normalizedPhone: contact.normalizedPhone,
        hasValidPhone: Boolean(contact.normalizedPhone),
        examId: exam.id,
        examName: exam.name,
        marksObtained: entry.totalObtained,
        maxMarks: entry.maxMarks,
        marksSummary: entry.marksSummary,
        percentage: entry.percentageText,
        rank: entry.rank,
        isAbsent: entry.allAbsent,
      };
    });
  }

  async getFineComplaintCandidates(
    branchId: string,
    type: 'FINE' | 'COMPLAINT',
    batchId?: string,
    search?: string,
  ): Promise<{
    records: WhatsappFineComplaintCandidateDto[];
    students: WhatsappCandidateBase[];
  }> {
    const trimmedSearch = search?.trim();

    const [records, students] = await Promise.all([
      this.prisma.studentFineComplaint.findMany({
        where: {
          branchId,
          type,
          student: {
            deletedAt: null,
            ...(batchId
              ? { enrollments: { some: { batchId, status: 'ACTIVE', deletedAt: null } } }
              : {}),
            ...(trimmedSearch
              ? {
                  OR: [
                    { firstName: { contains: trimmedSearch, mode: 'insensitive' } },
                    { lastName: { contains: trimmedSearch, mode: 'insensitive' } },
                    { enrollmentNumber: { contains: trimmedSearch, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
        },
        include: {
          student: {
            include: {
              guardians: { orderBy: { isPrimary: 'desc' } },
              enrollments: {
                where: { status: 'ACTIVE', deletedAt: null },
                take: 1,
                include: { batch: { select: { id: true, name: true } } },
              },
            },
          },
        },
        orderBy: [{ incidentDate: 'desc' }, { createdAt: 'desc' }],
        take: 100,
      }),
      this.prisma.student.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: 'ENROLLED',
          ...(batchId
            ? { enrollments: { some: { batchId, status: 'ACTIVE', deletedAt: null } } }
            : {}),
          ...(trimmedSearch
            ? {
                OR: [
                  { firstName: { contains: trimmedSearch, mode: 'insensitive' } },
                  { lastName: { contains: trimmedSearch, mode: 'insensitive' } },
                  { enrollmentNumber: { contains: trimmedSearch, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          guardians: { orderBy: { isPrimary: 'desc' } },
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            take: 1,
            include: { batch: { select: { id: true, name: true } } },
          },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        take: 150,
      }),
    ]);

    return {
      records: records.map((rec) => {
        const base = this.toCandidateBase(rec.student);
        return {
          ...base,
          recordId: rec.id,
          type,
          title: rec.title,
          description: rec.description,
          incidentDate: rec.incidentDate.toISOString().slice(0, 10),
          fineAmountPaise: rec.fineAmount,
          status: rec.status,
        };
      }),
      students: students.map((st) => this.toCandidateBase(st)),
    };
  }

  private computeExamStudentAggregates(exam: any, results: any[]) {
    const totalMax =
      (exam.subjects ?? []).reduce((sum: number, s: any) => sum + Number(s.maxMarks || 0), 0) ||
      Number(exam.totalMarks || 0);

    const byStudent = new Map<
      string,
      {
        studentId: string;
        student: any;
        studentName: string;
        enrollmentNumber: string;
        totalObtained: number;
        maxMarks: number;
        allAbsent: boolean;
      }
    >();

    for (const r of results) {
      const existing = byStudent.get(r.studentId) ?? {
        studentId: r.studentId,
        student: r.student,
        studentName: `${r.student.firstName} ${r.student.lastName}`.trim(),
        enrollmentNumber: r.student.enrollmentNumber,
        totalObtained: 0,
        maxMarks: totalMax,
        allAbsent: true,
      };
      const isAbs = Boolean(r.isAbsent);
      if (!isAbs) {
        existing.allAbsent = false;
        existing.totalObtained += Number(r.marksObtained ?? 0);
      }
      byStudent.set(r.studentId, existing);
    }

    const sorted = Array.from(byStudent.values()).sort(
      (a, b) => b.totalObtained - a.totalObtained,
    );

    let lastScore: number | null = null;
    let currentRank = 0;

    return sorted.map((entry, idx) => {
      const rounded = Math.round(entry.totalObtained * 100) / 100;
      if (lastScore === null || rounded !== lastScore) {
        currentRank = idx + 1;
        lastScore = rounded;
      }
      const pct = entry.maxMarks > 0 ? Math.round((rounded / entry.maxMarks) * 1000) / 10 : 0;
      return {
        ...entry,
        totalObtained: rounded,
        rank: currentRank,
        percentageText: pct.toFixed(1),
        marksSummary: entry.allAbsent ? `Absent / ${entry.maxMarks}` : `${rounded} / ${entry.maxMarks}`,
      };
    });
  }

  private async hydrateDispatchRecipients(
    branchId: string,
    input: PreviewWhatsappInput,
  ): Promise<{
    template: WhatsappTemplateDto;
    validRecipients: WhatsappPreviewRecipientDto[];
    skippedRecipients: WhatsappSkippedRecipientDto[];
  }> {
    const category = input.category;
    const templates = await this.ensureTemplatesSeeded(branchId);
    const rawTemplate = templates.find((t) => t.category === category);
    if (!rawTemplate) {
      throw new NotFoundException(`WhatsApp template for ${category} could not be initialized.`);
    }
    if (!rawTemplate.isActive) {
      throw new BadRequestException(
        `Template "${rawTemplate.title}" is currently disabled. Activate it before sending.`,
      );
    }

    const template = this.shapeTemplateDto(rawTemplate);
    const variableOrder =
      template.variableOrder.length > 0
        ? template.variableOrder
        : compileTemplateForMeta(template.body).variableOrder;

    const uniqueStudentIds = Array.from(new Set(input.studentIds));
    const [branch, settings, students] = await Promise.all([
      this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true, name: true },
      }),
      this.prisma.instituteSettings.findUnique({
        where: { branchId },
        select: { displayName: true },
      }),
      this.prisma.student.findMany({
        where: { id: { in: uniqueStudentIds }, branchId, deletedAt: null },
        include: {
          guardians: { orderBy: { isPrimary: 'desc' } },
          session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            take: 1,
            include: { batch: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    const instituteName = settings?.displayName?.trim() || branch?.name?.trim() || 'NKC Institute';
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const context = input.context ?? {};

    // Category-specific hydration maps
    let examAggregateMap = new Map<
      string,
      { examName: string; marksSummary: string; percentageText: string; rank: number }
    >();
    if (category === 'EXAM_RESULT') {
      if (!context.examId) {
        throw new BadRequestException('Please select an exam before sending Exam Result alerts.');
      }
      const exam = await this.prisma.exam.findFirst({
        where: { id: context.examId, branchId },
        include: { subjects: true },
      });
      if (!exam) {
        throw new NotFoundException('Selected exam not found in this branch.');
      }
      const examResults = await this.prisma.examResult.findMany({
        where: { examId: exam.id, student: { branchId, deletedAt: null } },
        include: { subject: true, student: true },
      });
      const ranked = this.computeExamStudentAggregates(exam, examResults);
      for (const r of ranked) {
        examAggregateMap.set(r.studentId, {
          examName: exam.name,
          marksSummary: r.marksSummary,
          percentageText: r.percentageText,
          rank: r.rank,
        });
      }
    }

    let latestFinesComplaintsMap = new Map<
      string,
      { title: string; description: string; fineAmount: number; incidentDate: Date }
    >();
    if (category === 'FINE' || category === 'COMPLAIN') {
      const targetType = category === 'FINE' ? 'FINE' : 'COMPLAINT';
      const records = await this.prisma.studentFineComplaint.findMany({
        where: {
          branchId,
          studentId: { in: uniqueStudentIds },
          type: targetType,
        },
        orderBy: [{ incidentDate: 'desc' }, { createdAt: 'desc' }],
      });
      for (const rec of records) {
        if (!latestFinesComplaintsMap.has(rec.studentId)) {
          latestFinesComplaintsMap.set(rec.studentId, rec);
        }
      }
    }

    let installmentsByStudent = new Map<string, any[]>();
    let referenceSession: { id: string; name: string; startDate: Date; isCurrent: boolean } | null =
      null;
    if (isFeeWhatsappCategory(category)) {
      const [sessions, installments] = await Promise.all([
        this.prisma.academicSession.findMany({
          where: { branchId, isActive: true },
          orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
          select: { id: true, name: true, startDate: true, isCurrent: true },
        }),
        this.prisma.feeInstallment.findMany({
          where: {
            studentId: { in: uniqueStudentIds },
            student: { branchId, deletedAt: null },
            status: { in: ['PENDING', 'PARTIALLY_PAID', 'OVERDUE'] },
          },
          include: {
            session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
            feeStructure: {
              select: {
                id: true,
                name: true,
                sessionId: true,
                session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
              },
            },
          },
          orderBy: { dueDate: 'asc' },
        }),
      ]);

      referenceSession =
        (context.sessionId ? sessions.find((s) => s.id === context.sessionId) : undefined) ??
        sessions.find((s) => s.isCurrent) ??
        sessions[0] ??
        null;

      for (const inst of installments) {
        const list = installmentsByStudent.get(inst.studentId) ?? [];
        list.push(inst);
        installmentsByStudent.set(inst.studentId, list);
      }
    }

    let contextBatchName: string | null = null;
    if (context.batchId) {
      const b = await this.prisma.batch.findFirst({
        where: { id: context.batchId, branchId },
        select: { name: true },
      });
      contextBatchName = b?.name ?? null;
    }

    const now = new Date();
    const defaultDateFormatted = formatDisplayDateIst(context.date || now);
    const validRecipients: WhatsappPreviewRecipientDto[] = [];
    const skippedRecipients: WhatsappSkippedRecipientDto[] = [];

    for (const studentId of uniqueStudentIds) {
      const student = studentMap.get(studentId);
      if (!student) {
        skippedRecipients.push({
          studentId,
          studentName: 'Unknown Student',
          enrollmentNumber: '-',
          batchName: null,
          rawPhone: null,
          reason: 'Student not found in active branch',
        });
        continue;
      }

      const studentName = `${student.firstName} ${student.lastName}`.trim();
      const batchName = contextBatchName || student.enrollments?.[0]?.batch?.name || 'Active Batch';
      const contact = resolveStudentParentContact(student);

      if (!contact.normalizedPhone) {
        skippedRecipients.push({
          studentId,
          studentName,
          enrollmentNumber: student.enrollmentNumber,
          batchName,
          rawPhone: contact.rawPhone,
          reason: contact.skipReason || 'Invalid or missing phone number',
        });
        continue;
      }

      const override = context.studentOverrides?.[studentId];
      let varValues: Record<string, string> | null = null;
      let skipReason: string | null = null;

      if (category === 'ABSENT') {
        varValues = {
          institute_name: instituteName,
          student_name: studentName,
          batch_name: batchName,
          date: formatDisplayDateIst(override?.date || context.date || now),
        };
      } else if (category === 'EXAM_RESULT') {
        const examAgg = examAggregateMap.get(studentId);
        if (!examAgg) {
          skipReason = 'No exam marks recorded for this student';
        } else {
          varValues = {
            institute_name: instituteName,
            student_name: studentName,
            exam_name: examAgg.examName,
            marks_summary: examAgg.marksSummary,
            percentage: examAgg.percentageText,
            rank: String(examAgg.rank),
          };
        }
      } else if (category === 'FINE') {
        const storedFine = latestFinesComplaintsMap.get(studentId);
        const amountPaise =
          override?.fineAmountPaise ?? context.fineAmountPaise ?? storedFine?.fineAmount ?? 0;
        const fineReason =
          override?.fineReason ||
          context.fineReason ||
          storedFine?.title ||
          storedFine?.description;

        if (!fineReason || amountPaise <= 0) {
          skipReason = 'Fine amount and reason are required for this student';
        } else {
          varValues = {
            institute_name: instituteName,
            student_name: studentName,
            fine_amount: formatRupeesFromPaise(amountPaise),
            fine_reason: fineReason,
            date: formatDisplayDateIst(
              override?.date || context.date || storedFine?.incidentDate || now,
            ),
          };
        }
      } else if (category === 'COMPLAIN') {
        const storedComplaint = latestFinesComplaintsMap.get(studentId);
        const details =
          override?.complaintDetails ||
          context.complaintDetails ||
          storedComplaint?.description ||
          storedComplaint?.title;

        if (!details) {
          skipReason = 'Complaint details are required for this student';
        } else {
          varValues = {
            institute_name: instituteName,
            student_name: studentName,
            complaint_details: details,
            date: formatDisplayDateIst(
              override?.date || context.date || storedComplaint?.incidentDate || now,
            ),
          };
        }
      } else if (category === 'FEE_DEFAULTER') {
        const studentInstallments = installmentsByStudent.get(studentId) ?? [];
        const carryover = computeStudentCarryoverSummary(
          studentInstallments,
          referenceSession ?? student.session ?? null,
          student.session ?? null,
          now,
        );
        const dueAmountPaise =
          carryover.overdueAmount > 0
            ? carryover.overdueAmount
            : carryover.totalCombinedDueAmount;

        if (dueAmountPaise <= 0) {
          skipReason = 'No pending or overdue fee balance found';
        } else {
          const earliest =
            carryover.earliestOverdueDate ??
            (studentInstallments[0]?.dueDate ? new Date(studentInstallments[0].dueDate) : null);
          const sessionName =
            override?.sessionName ||
            referenceSession?.name ||
            student.session?.name ||
            'Current Session';

          varValues = {
            institute_name: instituteName,
            student_name: studentName,
            due_amount: formatRupeesFromPaise(dueAmountPaise),
            due_date: earliest ? formatDisplayDateIst(earliest) : defaultDateFormatted,
            session_name: sessionName,
          };
        }
      } else if (category === 'PREVIOUS_FEE_DEFAULTER') {
        const studentInstallments = installmentsByStudent.get(studentId) ?? [];
        const carryover = computeStudentCarryoverSummary(
          studentInstallments,
          referenceSession ?? student.session ?? null,
          student.session ?? null,
          now,
        );
        if (!carryover.hasPreviousSessionDues || carryover.previousSessionDueAmount <= 0) {
          skipReason = 'No previous session carryover dues found';
        } else {
          const prevNames =
            carryover.previousSessionDueBreakdown
              .map((b) => b.sessionName)
              .filter(Boolean)
              .join(', ') || 'Previous Session';

          varValues = {
            institute_name: instituteName,
            student_name: studentName,
            previous_session: prevNames,
            previous_due_amount: formatRupeesFromPaise(carryover.previousSessionDueAmount),
            total_due_amount: formatRupeesFromPaise(carryover.totalCombinedDueAmount),
          };
        }
      }

      if (skipReason || !varValues) {
        skippedRecipients.push({
          studentId,
          studentName,
          enrollmentNumber: student.enrollmentNumber,
          batchName,
          rawPhone: contact.rawPhone,
          reason: skipReason || 'Missing template data',
        });
        continue;
      }

      const renderedMessage = renderWhatsappMessage(template.body, varValues);
      const params = variableOrder.map((varKey) => sanitizeMetaParam(varValues![varKey]));

      validRecipients.push({
        studentId,
        studentName,
        enrollmentNumber: student.enrollmentNumber,
        batchName,
        recipientName: contact.recipientName,
        recipientRelation: contact.recipientRelation,
        rawPhone: contact.rawPhone!,
        normalizedPhone: contact.normalizedPhone,
        renderedMessage,
        params,
      });
    }

    return { template, validRecipients, skippedRecipients };
  }

  async previewDispatch(
    branchId: string,
    input: PreviewWhatsappInput,
    ability?: AppAbility,
  ): Promise<WhatsappPreviewResponseDto> {
    if (isFeeWhatsappCategory(input.category) && ability && !ability.can(Action.Read, 'FeeInstallment')) {
      throw new ForbiddenException(
        'You do not have permission to send fee defaulter WhatsApp reminders.',
      );
    }

    const { template, validRecipients, skippedRecipients } =
      await this.hydrateDispatchRecipients(branchId, input);

    return {
      category: input.category,
      providerMode: this.getProviderMode(),
      template,
      totalSelected: Array.from(new Set(input.studentIds)).length,
      validCount: validRecipients.length,
      skippedCount: skippedRecipients.length,
      validRecipients,
      skippedRecipients,
      firstPreview: validRecipients[0] ?? null,
    };
  }

  async dispatchBulk(
    branchId: string,
    input: DispatchWhatsappInput,
    user: ActorLike | undefined,
    ability?: AppAbility,
    auditContext?: { ip?: string; userAgent?: string },
  ): Promise<WhatsappDispatchResponseDto> {
    if (isFeeWhatsappCategory(input.category) && ability && !ability.can(Action.Read, 'FeeInstallment')) {
      throw new ForbiddenException(
        'You do not have permission to send fee defaulter WhatsApp reminders.',
      );
    }

    const trimmedKey = input.idempotencyKey?.trim();
    const cacheKey = trimmedKey ? `idempotency:wa-dispatch:${branchId}:${trimmedKey}` : null;
    if (cacheKey && this.redis) {
      const existingRaw = await this.redis.get(cacheKey).catch(() => null);
      if (existingRaw) {
        if (existingRaw === 'PROCESSING') {
          throw new BadRequestException('This WhatsApp dispatch request is already being processed.');
        }
        return JSON.parse(existingRaw) as WhatsappDispatchResponseDto;
      }
      await this.redis.set(cacheKey, 'PROCESSING', 'EX', 60, 'NX').catch(() => null);
    }

    try {
      const { template, validRecipients, skippedRecipients } =
        await this.hydrateDispatchRecipients(branchId, input);

      const batchJobId = randomUUID();
      const providerMode = this.getProviderMode();
      const actorId = user?.id || user?.sub || null;

      if (validRecipients.length === 0) {
        const emptyRes: WhatsappDispatchResponseDto = {
          batchJobId,
          category: input.category,
          providerMode,
          totalSelected: Array.from(new Set(input.studentIds)).length,
          queuedCount: 0,
          skippedCount: skippedRecipients.length,
          skippedRecipients,
          queuedLogIds: [],
        };
        if (cacheKey && this.redis) {
          await this.redis.del(cacheKey).catch(() => null);
        }
        return emptyRes;
      }

      const createdLogs = await this.prisma.$transaction(async (tx) => {
        const inserted: Array<{ id: string; recipient: WhatsappPreviewRecipientDto }> = [];
        for (const rec of validRecipients) {
          const created = await tx.whatsappLog.create({
            data: {
              branchId,
              batchJobId,
              studentId: rec.studentId,
              category: input.category,
              recipientPhone: rec.normalizedPhone,
              recipientName: rec.recipientName,
              templateName: template.metaTemplateName,
              renderedMessage: rec.renderedMessage,
              providerMode,
              status: 'QUEUED',
              sentById: actorId,
            },
            select: { id: true },
          });
          inserted.push({ id: created.id, recipient: rec });
        }

        await tx.auditLog.create({
          data: {
            userId: actorId,
            branchId,
            studentId: inserted.length === 1 ? inserted[0].recipient.studentId : null,
            actorName: user?.name?.trim() || user?.email || null,
            actorRole: user?.role || null,
            module: 'WHATSAPP',
            action: AuditAction.WHATSAPP_DISPATCH,
            entity: 'WhatsappLog',
            entityId: batchJobId,
            summary: `Queued ${inserted.length} WhatsApp ${input.category} alert(s)${skippedRecipients.length > 0 ? ` (${skippedRecipients.length} skipped)` : ''}`,
            newData: {
              batchJobId,
              category: input.category,
              providerMode,
              queuedCount: inserted.length,
              skippedCount: skippedRecipients.length,
            } as unknown as Prisma.InputJsonValue,
            ipAddress: auditContext?.ip || null,
            userAgent: auditContext?.userAgent || null,
          },
        });

        return inserted;
      });

      const queuedLogIds = createdLogs.map((l) => l.id);
      if (this.dispatchQueue) {
        try {
          await this.dispatchQueue.addBulk(
            createdLogs.map(({ id, recipient }) => ({
              name: 'send-whatsapp-alert',
              data: {
                logId: id,
                branchId,
                toPhone: recipient.normalizedPhone,
                metaTemplateName: template.metaTemplateName,
                metaLanguage: template.metaLanguage,
                bodyParams: recipient.params,
              },
              opts: {
                jobId: `wa_${id}`,
                attempts: 3,
                backoff: { type: 'exponential', delay: 2000 },
                removeOnComplete: { count: 2000, age: 86400 },
                removeOnFail: { count: 5000, age: 604800 },
              },
            })),
          );
        } catch (queueErr: any) {
          this.logger.error(
            `Failed to enqueue WhatsApp BullMQ jobs for batch ${batchJobId}: ${queueErr?.message}`,
          );
          await this.prisma.whatsappLog.updateMany({
            where: { id: { in: queuedLogIds }, branchId },
            data: {
              status: 'FAILED',
              errorMessage: `Queue dispatch failure: ${queueErr?.message || 'Redis unavailable'}`,
            },
          });
          throw queueErr;
        }
      }

      const response: WhatsappDispatchResponseDto = {
        batchJobId,
        category: input.category,
        providerMode,
        totalSelected: Array.from(new Set(input.studentIds)).length,
        queuedCount: queuedLogIds.length,
        skippedCount: skippedRecipients.length,
        skippedRecipients,
        queuedLogIds,
      };

      if (cacheKey && this.redis) {
        await this.redis.set(cacheKey, JSON.stringify(response), 'EX', 300).catch(() => null);
      }

      return response;
    } catch (err) {
      if (cacheKey && this.redis) {
        await this.redis.del(cacheKey).catch(() => null);
      }
      throw err;
    }
  }

  async retryLog(
    branchId: string,
    logId: string,
    ability?: AppAbility,
  ): Promise<WhatsappLogDto> {
    const existing = await this.prisma.whatsappLog.findFirst({
      where: { id: logId, branchId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, enrollmentNumber: true } },
        sentBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException('WhatsApp delivery log not found in this branch.');
    }

    if (
      isFeeWhatsappCategory(existing.category as WhatsappCategory) &&
      ability &&
      !ability.can(Action.Read, 'FeeInstallment')
    ) {
      throw new ForbiddenException(
        'You do not have permission to retry fee defaulter WhatsApp reminders.',
      );
    }

    if (existing.status !== 'FAILED' && existing.status !== 'QUEUED') {
      throw new BadRequestException(
        `Cannot retry a message with status "${existing.status}".`,
      );
    }

    const templates = await this.ensureTemplatesSeeded(branchId);
    const tpl = templates.find((t) => t.category === existing.category);
    const templateBody = tpl?.body ?? existing.renderedMessage;
    const variableOrder = Array.isArray(tpl?.variableOrder)
      ? tpl.variableOrder.map((v: unknown) => String(v))
      : compileTemplateForMeta(templateBody).variableOrder;

    const bodyParams = extractParamsForRetry(
      templateBody,
      variableOrder,
      existing.renderedMessage,
    );

    const providerMode = this.getProviderMode();
    const updated = await this.prisma.whatsappLog.update({
      where: { id: existing.id },
      data: {
        status: 'QUEUED',
        providerMode,
        errorMessage: null,
        metaMessageId: null,
      },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, enrollmentNumber: true } },
        sentBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (this.dispatchQueue) {
      await this.dispatchQueue.add(
        'send-whatsapp-alert',
        {
          logId: existing.id,
          branchId,
          toPhone: existing.recipientPhone,
          metaTemplateName: tpl?.metaTemplateName ?? existing.templateName,
          metaLanguage: tpl?.metaLanguage ?? 'en',
          bodyParams,
        },
        {
          jobId: `wa_${existing.id}_retry_${Date.now()}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 2000, age: 86400 },
          removeOnFail: { count: 5000, age: 604800 },
        },
      );
    }

    return this.shapeLogDto(updated);
  }

  private shapeLogDto(row: any): WhatsappLogDto {
    return {
      id: row.id,
      branchId: row.branchId,
      batchJobId: row.batchJobId ?? null,
      studentId: row.studentId ?? null,
      studentName: row.student
        ? `${row.student.firstName} ${row.student.lastName}`.trim()
        : null,
      enrollmentNumber: row.student?.enrollmentNumber ?? null,
      category: row.category,
      recipientPhone: row.recipientPhone,
      recipientName: row.recipientName ?? null,
      templateName: row.templateName,
      renderedMessage: row.renderedMessage,
      providerMode: row.providerMode,
      metaMessageId: row.metaMessageId ?? null,
      status: row.status,
      errorMessage: row.errorMessage ?? null,
      sentById: row.sentById ?? null,
      sentByName: row.sentBy?.name?.trim() || row.sentBy?.email || null,
      sentAt: row.sentAt instanceof Date ? row.sentAt.toISOString() : row.sentAt ?? null,
      deliveredAt:
        row.deliveredAt instanceof Date ? row.deliveredAt.toISOString() : row.deliveredAt ?? null,
      readAt: row.readAt instanceof Date ? row.readAt.toISOString() : row.readAt ?? null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    };
  }

  async getLogs(
    branchId: string,
    query: WhatsappLogQueryInput,
  ): Promise<WhatsappLogsListResponseDto> {
    const page = query.page || 1;
    const limit = query.limit || 25;
    const skip = (page - 1) * limit;

    const where: Prisma.WhatsappLogWhereInput = {
      branchId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.batchJobId ? { batchJobId: query.batchJobId } : {}),
    };

    if (query.startDate || query.endDate) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (query.startDate) {
        const d = new Date(`${query.startDate.trim()}T00:00:00.000+05:30`);
        if (!Number.isNaN(d.getTime())) createdAt.gte = d;
      }
      if (query.endDate) {
        const d = new Date(`${query.endDate.trim()}T23:59:59.999+05:30`);
        if (!Number.isNaN(d.getTime())) createdAt.lte = d;
      }
      if (createdAt.gte || createdAt.lte) {
        where.createdAt = createdAt;
      }
    }

    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { recipientPhone: { contains: s, mode: 'insensitive' } },
        { recipientName: { contains: s, mode: 'insensitive' } },
        { renderedMessage: { contains: s, mode: 'insensitive' } },
        {
          student: {
            OR: [
              { firstName: { contains: s, mode: 'insensitive' } },
              { lastName: { contains: s, mode: 'insensitive' } },
              { enrollmentNumber: { contains: s, mode: 'insensitive' } },
            ],
          },
        },
      ];
    }

    const baseBranchWhere: Prisma.WhatsappLogWhereInput = {
      branchId,
      ...(query.category ? { category: query.category } : {}),
      ...(where.createdAt ? { createdAt: where.createdAt } : {}),
    };

    const [items, total, grouped] = await Promise.all([
      this.prisma.whatsappLog.findMany({
        where,
        include: {
          student: {
            select: { id: true, firstName: true, lastName: true, enrollmentNumber: true },
          },
          sentBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.whatsappLog.count({ where }),
      this.prisma.whatsappLog.groupBy({
        by: ['status'],
        where: baseBranchWhere,
        _count: { id: true },
      }),
    ]);

    const summary = {
      queued: 0,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
    };

    for (const g of grouped) {
      const count = g._count.id;
      if (g.status === 'QUEUED') summary.queued = count;
      else if (g.status === 'SENT') summary.sent = count;
      else if (g.status === 'DELIVERED') summary.delivered = count;
      else if (g.status === 'READ') summary.read = count;
      else if (g.status === 'FAILED') summary.failed = count;
    }

    return {
      items: items.map((row) => this.shapeLogDto(row)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      providerMode: this.getProviderMode(),
      summary,
    };
  }

  verifyWebhookChallenge(
    mode?: string,
    verifyToken?: string,
    challenge?: string,
  ): string {
    const expected = this.configService.get('WHATSAPP_VERIFY_TOKEN')?.trim();
    if (!expected) {
      throw new ForbiddenException('WHATSAPP_VERIFY_TOKEN is not configured.');
    }
    if (mode !== 'subscribe' || !verifyToken || !challenge) {
      throw new ForbiddenException('Invalid webhook verification parameters.');
    }
    const providedBuf = Buffer.from(verifyToken, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid webhook verify token.');
    }
    return challenge;
  }

  async processWebhook(
    rawBody: Buffer | string | undefined,
    signatureHeader: string | undefined,
    payload: any,
  ): Promise<{ received: true; updatedCount: number }> {
    const appSecret = this.configService.get('WHATSAPP_APP_SECRET')?.trim();
    const isValidSig = verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret);
    if (!isValidSig) {
      throw new UnauthorizedException('Invalid Meta WhatsApp webhook signature.');
    }

    if (this.redis) {
      await this.redis
        .set('whatsapp:last_webhook_at', new Date().toISOString())
        .catch(() => null);
    }

    const entries = Array.isArray(payload?.entry) ? payload.entry : [];
    let updatedCount = 0;

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
        for (const st of statuses) {
          const metaMessageId = typeof st?.id === 'string' ? st.id.trim() : '';
          const rawStatus = typeof st?.status === 'string' ? st.status.toUpperCase() : '';
          if (!metaMessageId) continue;

          const mappedStatus: WhatsappDeliveryStatus | null =
            rawStatus === 'SENT' ||
            rawStatus === 'DELIVERED' ||
            rawStatus === 'READ' ||
            rawStatus === 'FAILED'
              ? rawStatus
              : null;

          if (!mappedStatus) continue;

          const errors = Array.isArray(st?.errors) ? st.errors : [];
          const errorMessage =
            errors.length > 0
              ? errors
                  .map((e: any) => e?.error_data?.details || e?.title || e?.message || 'Delivery failed')
                  .join('; ')
              : null;

          const tsSeconds = Number(st?.timestamp);
          const eventAt =
            Number.isFinite(tsSeconds) && tsSeconds > 0
              ? new Date(tsSeconds * 1000)
              : new Date();

          const rowsAffected = await this.prisma.$queryRaw<Array<{ updated: number }>>`
            SELECT update_whatsapp_log_status_by_meta_id(
              ${metaMessageId}::varchar,
              ${mappedStatus}::"WhatsappDeliveryStatus",
              ${errorMessage}::text,
              ${eventAt}::timestamptz
            ) AS updated
          `;
          updatedCount += Number(rowsAffected?.[0]?.updated ?? 0);
        }
      }
    }

    return { received: true, updatedCount };
  }

  // ─── Settings Diagnostics, Connection Health, Sync & Usage Analytics ────────

  private assertSettingsAdmin(user: ActorLike | undefined): void {
    const role = user?.role ?? '';
    if (role !== 'SUPER_ADMIN' && role !== 'BRANCH_ADMIN') {
      throw new ForbiddenException(
        'Only Super Admins or Branch Admins can view or manage WhatsApp API settings and usage.',
      );
    }
  }

  private readWhatsappEnvConfig() {
    const accessToken = this.configService.get('WHATSAPP_ACCESS_TOKEN')?.trim() || '';
    const phoneNumberId = this.configService.get('WHATSAPP_PHONE_NUMBER_ID')?.trim() || '';
    const wabaId = this.configService.get('WHATSAPP_WABA_ID')?.trim() || '';
    const appSecret = this.configService.get('WHATSAPP_APP_SECRET')?.trim() || '';
    const verifyToken = this.configService.get('WHATSAPP_VERIFY_TOKEN')?.trim() || '';

    return {
      accessToken,
      phoneNumberId,
      wabaId,
      appSecret,
      verifyToken,
      secrets: [accessToken, appSecret, verifyToken],
      checklist: {
        accessToken: Boolean(accessToken),
        phoneNumberId: Boolean(phoneNumberId),
        wabaId: Boolean(wabaId),
        appSecret: Boolean(appSecret),
        verifyToken: Boolean(verifyToken),
      },
    };
  }

  private getMetaStatusCacheKey(phoneNumberId: string): string {
    const hash = createHash('sha256').update(phoneNumberId).digest('hex').slice(0, 12);
    return `whatsapp:settings:meta_health:${hash}`;
  }

  private summarizeTemplates(
    rows: Array<{ metaStatus: string }>,
  ): WhatsappSettingsStatusResponse['templateSummary'] {
    const summary = {
      total: rows.length,
      approved: 0,
      pending: 0,
      rejected: 0,
      draft: 0,
    };

    for (const row of rows) {
      if (row.metaStatus === 'APPROVED') summary.approved += 1;
      else if (row.metaStatus === 'PENDING') summary.pending += 1;
      else if (row.metaStatus === 'REJECTED') summary.rejected += 1;
      else summary.draft += 1;
    }

    return summary;
  }

  private mapRemoteTemplateStatus(
    remoteStatus: string,
    fallback: WhatsappTemplateStatus,
  ): WhatsappTemplateStatus {
    const upper = remoteStatus.trim().toUpperCase();
    if (upper === 'APPROVED') return 'APPROVED';
    if (upper === 'PENDING' || upper === 'IN_APPEAL') return 'PENDING';
    if (upper === 'REJECTED' || upper === 'DISABLED' || upper === 'PAUSED') return 'REJECTED';
    return fallback;
  }

  private async resolveLastWebhookAt(branchId: string): Promise<string | null> {
    if (this.redis) {
      const cached = await this.redis.get('whatsapp:last_webhook_at').catch(() => null);
      if (cached && cached.trim()) {
        return cached.trim();
      }
    }

    const latest = await this.prisma.whatsappLog
      .findFirst({
        where: {
          branchId,
          OR: [{ deliveredAt: { not: null } }, { readAt: { not: null } }],
        },
        orderBy: [{ readAt: 'desc' }, { deliveredAt: 'desc' }],
        select: { deliveredAt: true, readAt: true },
      })
      .catch(() => null);

    if (!latest) return null;
    const candidates = [latest.deliveredAt, latest.readAt].filter(
      (d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()),
    );
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.getTime() - a.getTime());
    return candidates[0].toISOString();
  }

  private async resolveQueueCounts(): Promise<WhatsappSettingsStatusResponse['queue']> {
    const base: WhatsappSettingsStatusResponse['queue'] = {
      name: WHATSAPP_DISPATCH_QUEUE,
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      rateLimitPerSec: WHATSAPP_QUEUE_RATE_LIMIT_PER_SEC,
    };

    if (!this.dispatchQueue) {
      return base;
    }

    try {
      const counts = await Promise.race([
        this.dispatchQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (!counts) return base;

      return {
        ...base,
        waiting: Number(counts.waiting ?? 0),
        active: Number(counts.active ?? 0),
        completed: Number(counts.completed ?? 0),
        failed: Number(counts.failed ?? 0),
        delayed: Number(counts.delayed ?? 0),
      };
    } catch {
      return base;
    }
  }

  private async resolveConnectionHealth(refresh: boolean): Promise<{
    ok: boolean;
    latencyMs: number;
    providerMode: WhatsappProviderMode;
    env: ReturnType<WhatsappService['readWhatsappEnvConfig']>;
    connection: WhatsappConnectionInfoDto;
    error?: string;
  }> {
    const providerMode = this.getProviderMode();
    const env = this.readWhatsappEnvConfig();
    const maskedPhoneNumberId = maskSensitiveIdentifier(env.phoneNumberId);
    const maskedWabaId = maskSensitiveIdentifier(env.wabaId);
    const nowIso = new Date().toISOString();

    if (providerMode === 'MOCK') {
      const connection: WhatsappConnectionInfoDto = {
        status: 'MOCK_ACTIVE',
        displayPhoneNumber: '+91 98765 00000 (Mock Sandbox)',
        verifiedBusinessName: 'NKC Institute (Mock Sandbox)',
        qualityRating: 'GREEN',
        messagingLimitTier: 'TIER_1K',
        maskedPhoneNumberId: maskedPhoneNumberId ?? '****0000',
        maskedWabaId: maskedWabaId ?? '****0000',
        lastCheckedAt: nowIso,
      };
      return { ok: true, latencyMs: 1, providerMode, env, connection };
    }

    if (!env.accessToken || !env.phoneNumberId) {
      const errorMessage =
        'Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the backend server.';
      const connection: WhatsappConnectionInfoDto = {
        status: 'MISCONFIGURED',
        maskedPhoneNumberId,
        maskedWabaId,
        lastCheckedAt: nowIso,
        errorMessage,
      };
      return { ok: false, latencyMs: 1, providerMode, env, connection, error: errorMessage };
    }

    const cacheKey = this.getMetaStatusCacheKey(env.phoneNumberId);
    if (!refresh && this.redis) {
      const cachedRaw = await this.redis.get(cacheKey).catch(() => null);
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as WhatsappConnectionInfoDto;
          if (parsed && parsed.status === 'CONNECTED') {
            return {
              ok: true,
              latencyMs: 1,
              providerMode,
              env,
              connection: {
                ...parsed,
                maskedPhoneNumberId,
                maskedWabaId,
              },
            };
          }
        } catch {
          // Ignore malformed cache entry and re-query Meta cleanly
        }
      }
    }

    const startedAt = Date.now();
    try {
      const health = await fetchMetaPhoneHealth({
        phoneNumberId: env.phoneNumberId,
        accessToken: env.accessToken,
        appSecret: env.appSecret,
        verifyToken: env.verifyToken,
      });

      const connection: WhatsappConnectionInfoDto = {
        status: 'CONNECTED',
        displayPhoneNumber: health.displayPhoneNumber,
        verifiedBusinessName: health.verifiedBusinessName,
        qualityRating: health.qualityRating,
        messagingLimitTier: health.messagingLimitTier,
        maskedPhoneNumberId,
        maskedWabaId,
        lastCheckedAt: new Date().toISOString(),
      };

      if (this.redis) {
        await this.redis.set(cacheKey, JSON.stringify(connection), 'EX', 300).catch(() => null);
      }

      return {
        ok: true,
        latencyMs: health.latencyMs,
        providerMode,
        env,
        connection,
      };
    } catch (err: unknown) {
      const errorMessage = sanitizeMetaErrorMessage(err, env.secrets);
      const connection: WhatsappConnectionInfoDto = {
        status: 'ERROR',
        maskedPhoneNumberId,
        maskedWabaId,
        lastCheckedAt: new Date().toISOString(),
        errorMessage,
      };
      return {
        ok: false,
        latencyMs: Math.max(1, Date.now() - startedAt),
        providerMode,
        env,
        connection,
        error: errorMessage,
      };
    }
  }

  async getSettingsStatus(
    branchId: string,
    refresh = false,
    user?: ActorLike,
  ): Promise<WhatsappSettingsStatusResponse> {
    this.assertSettingsAdmin(user);

    const [healthResult, templateRows, queue, lastWebhookReceivedAt] = await Promise.all([
      this.resolveConnectionHealth(refresh),
      this.ensureTemplatesSeeded(branchId),
      this.resolveQueueCounts(),
      this.resolveLastWebhookAt(branchId),
    ]);

    return {
      providerMode: healthResult.providerMode,
      connection: healthResult.connection,
      envChecklist: healthResult.env.checklist,
      webhook: {
        callbackPath: '/api/v1/whatsapp/webhook',
        verifyTokenConfigured: healthResult.env.checklist.verifyToken,
        signatureCheckEnabled: healthResult.env.checklist.appSecret,
        lastWebhookReceivedAt,
      },
      queue,
      templateSummary: this.summarizeTemplates(templateRows),
    };
  }

  async testConnection(
    _branchId: string,
    user?: ActorLike,
  ): Promise<WhatsappTestConnectionResponse> {
    this.assertSettingsAdmin(user);
    const result = await this.resolveConnectionHealth(true);

    return {
      ok: result.ok,
      latencyMs: result.latencyMs,
      providerMode: result.providerMode,
      connection: result.connection,
      ...(result.error ? { error: result.error } : {}),
    };
  }

  async syncTemplatesFromMeta(
    branchId: string,
    user?: ActorLike,
  ): Promise<WhatsappSyncTemplatesResponse> {
    this.assertSettingsAdmin(user);
    const localRows = await this.ensureTemplatesSeeded(branchId);
    const providerMode = this.getProviderMode();
    const env = this.readWhatsappEnvConfig();

    if (providerMode === 'MOCK') {
      return {
        ok: true,
        providerMode: 'MOCK',
        message: 'Mock test mode active — synchronized local branch templates cleanly.',
        matchedCount: localRows.length,
        updatedCount: 0,
        templateSummary: this.summarizeTemplates(localRows),
        templates: localRows.map((row) => this.shapeTemplateDto(row)),
      };
    }

    if (!env.wabaId || !env.accessToken) {
      return {
        ok: false,
        providerMode: 'CLOUD_API',
        message:
          'Configure WHATSAPP_WABA_ID and WHATSAPP_ACCESS_TOKEN on the backend server to sync templates from Meta.',
        matchedCount: 0,
        updatedCount: 0,
        templateSummary: this.summarizeTemplates(localRows),
        templates: localRows.map((row) => this.shapeTemplateDto(row)),
      };
    }

    try {
      const remoteTemplates = await fetchMetaTemplates({
        wabaId: env.wabaId,
        accessToken: env.accessToken,
        appSecret: env.appSecret,
        verifyToken: env.verifyToken,
      });

      const byNameAndLang = new Map<string, (typeof remoteTemplates)[number]>();
      const byNameOnly = new Map<string, (typeof remoteTemplates)[number]>();
      for (const remote of remoteTemplates) {
        const lowerName = remote.name.toLowerCase();
        if (!byNameOnly.has(lowerName)) {
          byNameOnly.set(lowerName, remote);
        }
        if (remote.language) {
          byNameAndLang.set(`${lowerName}:${remote.language.toLowerCase()}`, remote);
        }
      }

      let matchedCount = 0;
      let updatedCount = 0;

      for (const row of localRows) {
        const lowerName = String(row.metaTemplateName || '').toLowerCase();
        const lowerLang = String(row.metaLanguage || 'en').toLowerCase();
        const remote =
          byNameAndLang.get(`${lowerName}:${lowerLang}`) ?? byNameOnly.get(lowerName);
        if (!remote) continue;

        matchedCount += 1;
        const nextStatus = this.mapRemoteTemplateStatus(
          remote.status,
          row.metaStatus as WhatsappTemplateStatus,
        );
        const nextRejectionNote =
          nextStatus === 'REJECTED'
            ? remote.rejectedReason ?? row.metaRejectionNote ?? 'Rejected by Meta template review.'
            : null;

        if (
          nextStatus !== row.metaStatus ||
          (nextRejectionNote ?? null) !== (row.metaRejectionNote ?? null)
        ) {
          await this.prisma.whatsappTemplate.update({
            where: { id: row.id },
            data: {
              metaStatus: nextStatus,
              metaRejectionNote: nextRejectionNote,
            },
          });
          updatedCount += 1;
        }
      }

      const refreshedRows = await this.ensureTemplatesSeeded(branchId);
      return {
        ok: true,
        providerMode: 'CLOUD_API',
        message:
          matchedCount === 0
            ? 'Connected to Meta Business Manager; no matching branch template names found yet.'
            : `Synced ${matchedCount} matching template(s) from Meta (${updatedCount} updated).`,
        matchedCount,
        updatedCount,
        templateSummary: this.summarizeTemplates(refreshedRows),
        templates: refreshedRows.map((row) => this.shapeTemplateDto(row)),
      };
    } catch (err: unknown) {
      const safeMsg = sanitizeMetaErrorMessage(err, env.secrets);
      return {
        ok: false,
        providerMode: 'CLOUD_API',
        message: safeMsg,
        matchedCount: 0,
        updatedCount: 0,
        templateSummary: this.summarizeTemplates(localRows),
        templates: localRows.map((row) => this.shapeTemplateDto(row)),
      };
    }
  }

  async getUsageStats(
    branchId: string,
    monthInput?: string,
    user?: ActorLike,
  ): Promise<WhatsappUsageStatsResponse> {
    this.assertSettingsAdmin(user);

    const now = new Date();
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    const currentMonth = todayIst.slice(0, 7);
    const month =
      monthInput && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput.trim())
        ? monthInput.trim()
        : currentMonth;

    const [yearStr, monthStr] = month.split('-');
    const yearNum = Number(yearStr);
    const monthNum = Number(monthStr);
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();

    const startDate = `${month}-01`;
    const endDate = `${month}-${String(daysInMonth).padStart(2, '0')}`;
    const monthStartUtc = new Date(`${startDate}T00:00:00.000+05:30`);
    const monthEndUtc = new Date(`${endDate}T23:59:59.999+05:30`);
    const todayStartUtc = new Date(`${todayIst}T00:00:00.000+05:30`);
    const todayEndUtc = new Date(`${todayIst}T23:59:59.999+05:30`);

    const [todaySent, monthLogs] = await Promise.all([
      this.prisma.whatsappLog.count({
        where: {
          branchId,
          createdAt: { gte: todayStartUtc, lte: todayEndUtc },
          status: { in: ['SENT', 'DELIVERED', 'READ'] },
        },
      }),
      this.prisma.whatsappLog.findMany({
        where: {
          branchId,
          createdAt: { gte: monthStartUtc, lte: monthEndUtc },
        },
        select: {
          category: true,
          status: true,
          providerMode: true,
          createdAt: true,
        },
      }),
    ]);

    let queued = 0;
    let sent = 0;
    let delivered = 0;
    let read = 0;
    let failed = 0;
    let nonFailedAll = 0;
    let nonFailedCloud = 0;

    const categoryMap = new Map<WhatsappCategory, WhatsappUsageCategoryItem>(
      ALL_WHATSAPP_CATEGORIES.map((category) => [
        category,
        { category, total: 0, delivered: 0, failed: 0 },
      ]),
    );

    const lastDayToSeed =
      month === currentMonth
        ? Number(todayIst.slice(8, 10))
        : month < currentMonth
          ? daysInMonth
          : 0;

    const dailyMap = new Map<string, WhatsappUsageDailyPoint>();
    for (let day = 1; day <= lastDayToSeed; day += 1) {
      const dateStr = `${month}-${String(day).padStart(2, '0')}`;
      dailyMap.set(dateStr, { date: dateStr, sent: 0, delivered: 0, failed: 0 });
    }

    const istDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

    for (const row of monthLogs) {
      if (row.status === 'QUEUED') queued += 1;
      else if (row.status === 'SENT') sent += 1;
      else if (row.status === 'DELIVERED') delivered += 1;
      else if (row.status === 'READ') read += 1;
      else if (row.status === 'FAILED') failed += 1;

      if (row.status !== 'FAILED') {
        nonFailedAll += 1;
        if (row.providerMode === 'CLOUD_API') {
          nonFailedCloud += 1;
        }
      }

      const catItem = categoryMap.get(row.category as WhatsappCategory);
      if (catItem) {
        catItem.total += 1;
        if (row.status === 'DELIVERED' || row.status === 'READ') {
          catItem.delivered += 1;
        } else if (row.status === 'FAILED') {
          catItem.failed += 1;
        }
      }

      const dayKey = istDateFormatter.format(row.createdAt);
      const dayEntry = dailyMap.get(dayKey) ?? {
        date: dayKey,
        sent: 0,
        delivered: 0,
        failed: 0,
      };
      if (row.status === 'SENT' || row.status === 'DELIVERED' || row.status === 'READ') {
        dayEntry.sent += 1;
      }
      if (row.status === 'DELIVERED' || row.status === 'READ') {
        dayEntry.delivered += 1;
      } else if (row.status === 'FAILED') {
        dayEntry.failed += 1;
      }
      dailyMap.set(dayKey, dayEntry);
    }

    const monthTotal = monthLogs.length;
    const dispatchedTotal = sent + delivered + read + failed;
    const cumulativeDelivered = delivered + read;

    const deliveryRatePercent =
      dispatchedTotal > 0
        ? Math.round((cumulativeDelivered / dispatchedTotal) * 1000) / 10
        : 0;
    const readRatePercent =
      dispatchedTotal > 0
        ? Math.round((read / dispatchedTotal) * 1000) / 10
        : 0;

    const gstInclusiveRateInr = WHATSAPP_META_UTILITY_BASE_INR * WHATSAPP_META_GST_MULTIPLIER;
    const roundInr = (val: number) => Math.round(val * 100) / 100;

    return {
      period: {
        month,
        startDate,
        endDate,
      },
      totals: {
        todaySent,
        monthTotal,
        queued,
        sent,
        delivered,
        read,
        failed,
        deliveryRatePercent,
        readRatePercent,
        actualEstimatedCostInr: roundInr(nonFailedCloud * gstInclusiveRateInr),
        projectedCloudCostInr: roundInr(nonFailedAll * gstInclusiveRateInr),
      },
      byCategory: ALL_WHATSAPP_CATEGORIES.map((category) => categoryMap.get(category)!),
      dailySeries: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
}
