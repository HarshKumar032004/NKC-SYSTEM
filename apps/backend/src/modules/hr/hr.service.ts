import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { S3Client } from '@aws-sdk/client-s3';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AuditAction,
  BankTransactionSourceType,
  PayrollStatus,
  PaymentMethod,
  DayOfWeek,
  Prisma,
  EmployeeCategory,
  EmployeeStatus,
} from '@prisma/client';
import { parse, differenceInMinutes, getDaysInMonth } from 'date-fns';
import {
  resolveStaffGroup,
  TEACHING_EMPLOYEE_CATEGORIES,
  type CredentialEmailDeliveryResult,
} from '@nkc/shared-types';
import { checkPwnedPassword } from '../../utils/pwned-password.util';
import { tenantAls } from '../../common/tenant/tenant.context';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { UtrValidationService } from '../../common/finance/utr-validation.service';
import { CashLedgerService } from '../cash-ledger/cash-ledger.service';
import {
  allocateEmployeeCode,
  signR2KeyUrl,
  splitFullName,
} from '../employees/employee-sync.util';
import { CreateTeacherDto, UpdatePayrollDto, UpdateTeacherDto } from './dto/hr.dto';

@Injectable()
export class HrService {
  private readonly logger = new Logger(HrService.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
    @Optional() @Inject(STORAGE_CLIENT) private readonly s3Client?: S3Client,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly bankAccountsService?: BankAccountsService,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly utrValidation?: UtrValidationService,
    @Optional() private readonly cashLedgerService?: CashLedgerService,
  ) {
    this.bucketName = this.configService?.get<string>('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }

  /**
   * Calculate total minutes a teacher is scheduled to teach in a given month.
   */
  async getTeacherWorkload(teacherId: string, branchId: string, month: number, year: number): Promise<number> {
    const sessions = await this.prisma.timetableSession.findMany({
      where: { teacherId, branchId },
    });

    if (!sessions.length) return 0;

    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 0)); // last day of month

    // Find all attendance records for this branch in this month
    const attendanceRecords = await this.prisma.attendanceRecord.findMany({
      where: {
        branchId,
        date: {
          gte: startDate,
          lte: endDate,
        }
      },
      select: {
        batchId: true,
        date: true
      },
      distinct: ['batchId', 'date']
    });

    // Create a Set of "YYYY-MM-DD_batchId" for fast lookup
    const completedClasses = new Set(
      attendanceRecords.map(r => `${r.date.toISOString().split('T')[0]}_${r.batchId}`)
    );

    let totalMinutes = 0;
    const daysInMonth = getDaysInMonth(new Date(year, month - 1));

    // Map Prisma DayOfWeek enum to JS getDay() integer (0=Sun, 1=Mon, ..., 6=Sat)
    const dayMap: Record<DayOfWeek, number> = {
      SUNDAY: 0,
      MONDAY: 1,
      TUESDAY: 2,
      WEDNESDAY: 3,
      THURSDAY: 4,
      FRIDAY: 5,
      SATURDAY: 6,
    };

    sessions.forEach((session) => {
      const start = parse(session.startTime, 'HH:mm', new Date());
      const end = parse(session.endTime, 'HH:mm', new Date());
      
      const durationMinutes = differenceInMinutes(end, start);
      if (durationMinutes <= 0) return;

      const jsDay = dayMap[session.dayOfWeek];

      for (let day = 1; day <= daysInMonth; day++) {
        // Construct date as UTC midnight to match Prisma's @db.Date parsing
        const date = new Date(Date.UTC(year, month - 1, day));
        
        if (date.getUTCDay() === jsDay) {
          const dateStr = date.toISOString().split('T')[0];
          const key = `${dateStr}_${session.batchId}`;
          if (completedClasses.has(key)) {
            totalMinutes += durationMinutes;
          }
        }
      }
    });

    return totalMinutes;
  }

  /**
   * Automatically calculate and generate payroll records for all active teachers and non-teaching staff.
   */
  async generatePayroll(branchId: string, month: number, year: number) {
    const teachers = await this.prisma.teacherProfile.findMany({
      where: {
        branchId,
        OR: [{ user: { isActive: true } }, { userId: null }],
      },
      include: {
        employee: {
          select: { id: true, status: true },
        },
      },
    });

    let processedCount = 0;

    for (const teacher of teachers) {
      if (teacher.employee && teacher.employee.status !== EmployeeStatus.ACTIVE) {
        continue;
      }

      const linkedEmployeeId = teacher.employee?.id ?? null;
      let existing = await this.prisma.payrollRecord.findUnique({
        where: {
          teacherId_month_year: { teacherId: teacher.id, month, year },
        },
      });
      if (!existing && linkedEmployeeId) {
        existing = await this.prisma.payrollRecord.findUnique({
          where: {
            employeeId_month_year: { employeeId: linkedEmployeeId, month, year },
          },
        });
      }

      if (existing && existing.status !== PayrollStatus.PENDING) {
        continue; // Skip already processed/paid
      }

      let amountPaid = teacher.baseSalary; // Base salary logic (per month)

      if (teacher.hourlyRate > 0) {
        // Hourly rate logic
        const totalMinutes = await this.getTeacherWorkload(teacher.id, branchId, month, year);
        amountPaid = Math.floor((totalMinutes / 60) * teacher.hourlyRate);
      }

      const payrollData = {
        teacherId: teacher.id,
        employeeId: linkedEmployeeId,
        branchId,
        month,
        year,
        amountPaid,
        bonus: 0,
        deductions: 0,
        status: PayrollStatus.PENDING,
      };

      if (existing) {
        await this.prisma.payrollRecord.update({
          where: { id: existing.id },
          data: payrollData,
        });
      } else {
        await this.prisma.payrollRecord.create({
          data: payrollData,
        });
      }
      processedCount++;
    }

    // Generate payroll for active non-teaching / unlinked employees as well
    const nonTeachingEmployees =
      (await (this.prisma as any).employee?.findMany?.({
        where: {
          branchId,
          status: EmployeeStatus.ACTIVE,
          teacherProfileId: null,
        },
      })) ?? [];

    for (const emp of nonTeachingEmployees) {
      const existing = await this.prisma.payrollRecord.findUnique({
        where: {
          employeeId_month_year: { employeeId: emp.id, month, year },
        },
      });

      if (existing && existing.status !== PayrollStatus.PENDING) {
        continue;
      }

      const payrollData = {
        teacherId: null,
        employeeId: emp.id,
        branchId,
        month,
        year,
        amountPaid: emp.baseSalary ?? 0,
        bonus: 0,
        deductions: 0,
        status: PayrollStatus.PENDING,
      };

      if (existing) {
        await this.prisma.payrollRecord.update({
          where: { id: existing.id },
          data: payrollData,
        });
      } else {
        await this.prisma.payrollRecord.create({
          data: payrollData,
        });
      }
      processedCount++;
    }

    if (processedCount > 0) {
      this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    }

    return {
      count: processedCount,
      processedCount,
      message: `Successfully generated payroll for ${processedCount} active employees.`,
    };
  }

  /**
   * Get list of teacher profiles with linked Employee record and signed photo URL.
   */
  async getTeachers(branchId: string) {
    const teachers = await this.prisma.teacherProfile.findMany({
      where: { branchId },
      take: 100,
      include: {
        user: {
          select: { id: true, email: true, isActive: true },
        },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            category: true,
            designation: true,
            department: true,
            status: true,
            photoUrl: true,
          },
        },
        teacherSubjects: {
          include: { subject: true },
        },
        payrollRecords: true,
      },
    });

    const signedPhotos = await Promise.all(
      teachers.map((t) => signR2KeyUrl(this.s3Client, this.bucketName, t.employee?.photoUrl)),
    );

    return teachers.map((t, idx) => ({
      ...t,
      employee: t.employee
        ? {
            ...t.employee,
            photoUrl: signedPhotos[idx] ?? null,
          }
        : null,
    }));
  }

  /**
   * Unified HR overview combining Teaching Faculty & Non-Teaching / Support Staff from Employees.
   */
  async getOverview(
    branchId: string,
    filters?: { group?: 'TEACHING' | 'NON_TEACHING' | 'ALL'; category?: EmployeeCategory },
  ) {
    const employees = await this.prisma.employee.findMany({
      where: { branchId },
      include: {
        teacherProfile: {
          include: {
            teacherSubjects: { include: { subject: true } },
            payrollRecords: {
              orderBy: [{ year: 'desc' }, { month: 'desc' }],
              take: 24,
            },
          },
        },
        user: { select: { id: true, email: true, isActive: true } },
        payrollRecords: {
          orderBy: [{ year: 'desc' }, { month: 'desc' }],
          take: 24,
        },
        _count: { select: { documents: true } },
      },
      orderBy: [{ status: 'asc' }, { firstName: 'asc' }, { lastName: 'asc' }],
      take: 250,
    });

    const signedPhotos = await Promise.all(
      employees.map((emp) => signR2KeyUrl(this.s3Client, this.bucketName, emp.photoUrl)),
    );

    const teachingCats = new Set<EmployeeCategory>(TEACHING_EMPLOYEE_CATEGORIES as EmployeeCategory[]);
    const normalized = employees.map((emp, idx) => {
      const mergedMap = new Map<string, any>();
      for (const rec of emp.payrollRecords ?? []) mergedMap.set(rec.id, rec);
      for (const rec of emp.teacherProfile?.payrollRecords ?? []) mergedMap.set(rec.id, rec);
      const payrollRecords = Array.from(mergedMap.values()).sort((a, b) =>
        b.year !== a.year ? b.year - a.year : b.month - a.month,
      );

      return {
        ...emp,
        rawPhotoKey: emp.photoUrl,
        photoUrl: signedPhotos[idx] ?? null,
        staffGroup: resolveStaffGroup(emp.category),
        isTeaching: teachingCats.has(emp.category),
        payrollRecords,
      };
    });

    const teaching = normalized.filter((e) => e.staffGroup === 'TEACHING');
    const nonTeaching = normalized.filter((e) => e.staffGroup === 'NON_TEACHING');

    let filtered = normalized;
    if (filters?.group === 'TEACHING') filtered = teaching;
    if (filters?.group === 'NON_TEACHING') filtered = nonTeaching;
    if (filters?.category) filtered = filtered.filter((e) => e.category === filters.category);

    const active = normalized.filter((e) => e.status === EmployeeStatus.ACTIVE);
    const monthlySalaryTotal = active.reduce((sum, e) => sum + (e.baseSalary || 0), 0);

    return {
      teaching,
      nonTeaching,
      employees: filtered,
      summary: {
        total: normalized.length,
        active: active.length,
        teachingCount: teaching.length,
        nonTeachingCount: nonTeaching.length,
        monthlySalaryTotal,
      },
    };
  }

  /**
   * Unified payroll ledger for both Teachers and Non-Teaching Employees.
   */
  async getPayrollRecords(
    branchId: string,
    filters?: { month?: number; year?: number; group?: 'TEACHING' | 'NON_TEACHING' | 'ALL' },
  ) {
    const records = await this.prisma.payrollRecord.findMany({
      where: {
        branchId,
        ...(filters?.month ? { month: filters.month } : {}),
        ...(filters?.year ? { year: filters.year } : {}),
      },
      include: {
        teacher: {
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
                category: true,
                designation: true,
                photoUrl: true,
                status: true,
              },
            },
          },
        },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            category: true,
            designation: true,
            photoUrl: true,
            status: true,
          },
        },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });

    const signedPhotos = await Promise.all(
      records.map((r) => {
        const rawKey = r.employee?.photoUrl ?? r.teacher?.employee?.photoUrl;
        return signR2KeyUrl(this.s3Client, this.bucketName, rawKey);
      }),
    );

    const enriched = records.map((r, idx) => {
      const emp = r.employee ?? r.teacher?.employee ?? null;
      const category = emp?.category ?? EmployeeCategory.TEACHER;
      const staffGroup = resolveStaffGroup(category);
      const displayName = emp
        ? `${emp.firstName} ${emp.lastName}`.trim()
        : r.teacher?.name || 'Staff Member';

      return {
        ...r,
        resolvedEmployeeId: emp?.id ?? null,
        resolvedTeacherId: r.teacherId ?? null,
        employeeCode: emp?.employeeCode ?? null,
        employeeName: displayName,
        category,
        designation: emp?.designation ?? r.teacher?.specialization ?? 'Faculty',
        staffGroup,
        photoUrl: signedPhotos[idx] ?? null,
      };
    });

    if (filters?.group === 'TEACHING' || filters?.group === 'NON_TEACHING') {
      return enriched.filter((r) => r.staffGroup === filters.group);
    }
    return enriched;
  }

  /**
   * Create a new teacher (creates User, TeacherProfile, and synchronized Employee record)
   */
  async createTeacher(
    branchId: string,
    data: CreateTeacherDto,
    actor?: { userId?: string | null; name?: string | null; role?: string | null },
  ) {
    // 1. Get the FACULTY role
    const role = await this.prisma.role.findUnique({
      where: { name: 'FACULTY' },
    });

    if (!role) {
      throw new BadRequestException('Teacher role not found in system.');
    }

    const normalizedEmail = data.email?.trim().toLowerCase();

    if (data.createAccount) {
      if (!normalizedEmail || !data.password) {
        throw new BadRequestException('Email and password are required to create an account.');
      }
      if (typeof (this.prisma.user as any)?.findFirst === 'function') {
        const existingUser = await (this.prisma.user as any).findFirst({
          where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
          select: { id: true },
        });
        if (existingUser) {
          throw new ConflictException('This email address is already registered.');
        }
      }
      const isPwned = await checkPwnedPassword(data.password);
      if (isPwned) {
        throw new BadRequestException(
          'This password has been exposed in a data breach. Please choose a different, secure password.',
        );
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      let user = null;

      if (data.createAccount && normalizedEmail && data.password) {
        const argon2 = require('argon2');
        const passwordHash = await argon2.hash(data.password);

        user = await tx.user.create({
          data: {
            name: data.name.trim(),
            phone: data.phone?.trim() || null,
            designation: data.specialization?.trim() || 'Faculty',
            email: normalizedEmail,
            passwordHash,
            roleId: role.id,
            branchId,
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            phone: true,
            designation: true,
            email: true,
            branchId: true,
            isActive: true,
            createdAt: true,
          },
        });
      }

      const joiningDate =
        data.joiningDate || data.joinDate ? new Date((data.joiningDate || data.joinDate)!) : new Date();

      const teacherProfile = await tx.teacherProfile.create({
        data: {
          userId: user?.id || null,
          branchId,
          name: data.name,
          phone: data.phone || null,
          address: data.address || null,
          specialization: data.specialization || null,
          qualification: data.qualification || null,
          baseSalary: data.baseSalary ?? 0,
          hourlyRate: data.hourlyRate ?? 0,
          joiningDate,
        },
      });

      const employeeCode = await allocateEmployeeCode(tx, branchId);
      const { firstName, lastName } = splitFullName(data.name);

      const employee = await tx.employee.create({
        data: {
          branchId,
          employeeCode,
          firstName,
          lastName,
          category: EmployeeCategory.TEACHER,
          designation: data.specialization || 'Faculty',
          phone: data.phone || '0000000000',
          email: normalizedEmail || data.email || null,
          address: data.address || null,
          joiningDate,
          baseSalary: data.baseSalary ?? 0,
          hourlyRate: data.hourlyRate ?? 0,
          status: EmployeeStatus.ACTIVE,
          teacherProfileId: teacherProfile.id,
          userId: user?.id || null,
        },
      });

      return { user, teacherProfile, employee };
    });

    let credentialEmail: CredentialEmailDeliveryResult | undefined;

    if (data.createAccount && created.user && normalizedEmail && data.password) {
      const shouldSend = data.sendCredentialsEmail !== false;
      if (!shouldSend) {
        credentialEmail = {
          attempted: false,
          sent: false,
          recipient: normalizedEmail,
        };
      } else if (!this.emailService) {
        credentialEmail = {
          attempted: true,
          sent: false,
          recipient: normalizedEmail,
          errorMessage: 'Email delivery service is unavailable.',
        };
      } else {
        const currentAls = tenantAls.getStore();
        const [branchRow, settingsRow] = await Promise.all([
          typeof (this.prisma.branch as any)?.findUnique === 'function'
            ? this.prisma.branch
                .findUnique({ where: { id: branchId }, select: { name: true } })
                .catch(() => null)
            : Promise.resolve(null),
          typeof (this.prisma.instituteSettings as any)?.findUnique === 'function'
            ? this.prisma.instituteSettings
                .findUnique({ where: { branchId }, select: { displayName: true } })
                .catch(() => null)
            : Promise.resolve(null),
        ]);
        const branchName = branchRow?.name?.trim() || 'Assigned Campus';
        const instituteName = settingsRow?.displayName?.trim() || branchName;

        try {
          await this.emailService.sendStaffCredentialsEmail({
            recipientEmail: normalizedEmail,
            fullName: data.name.trim(),
            roleName: role.name,
            instituteName,
            branchName,
            temporaryPassword: data.password,
            requireMfaSetup: false,
          });
          credentialEmail = {
            attempted: true,
            sent: true,
            recipient: normalizedEmail,
          };
        } catch (err: unknown) {
          const rawMsg =
            err instanceof Error && err.message
              ? err.message
              : 'Unable to deliver login credentials email right now.';
          const safeMsg =
            data.password && rawMsg.includes(data.password) ? 'Email delivery failed.' : rawMsg;
          this.logger.warn(
            `Teacher account ${created.user.id} created for ${normalizedEmail}, but welcome email dispatch failed: ${safeMsg}`,
          );
          credentialEmail = {
            attempted: true,
            sent: false,
            recipient: normalizedEmail,
            errorMessage: safeMsg,
          };
        }
        void currentAls;
      }
    }

    if (this.auditService) {
      await this.auditService.record({
        userId: actor?.userId ?? null,
        branchId,
        actorName: actor?.name ?? null,
        actorRole: actor?.role ?? null,
        module: 'HR',
        action: AuditAction.CREATE,
        entity: 'TeacherProfile',
        entityId: created.teacherProfile.id,
        summary: `Added teacher "${data.name.trim()}"${credentialEmail ? ` (${credentialEmail.sent ? 'credentials email sent' : credentialEmail.attempted ? 'credentials email failed' : 'credentials email skipped'})` : ''}`,
        newData: {
          teacherProfileId: created.teacherProfile.id,
          employeeId: created.employee.id,
          userId: created.user?.id ?? null,
          email: normalizedEmail ?? null,
          credentialEmailSent: credentialEmail?.sent ?? null,
        },
      });
    }

    return {
      ...created,
      ...(credentialEmail ? { credentialEmail } : {}),
    };
  }

  /**
   * Get specific teacher details including linked Employee record
   */
  async getTeacherById(branchId: string, id: string) {
    const teacher = await this.prisma.teacherProfile.findFirst({
      where: { id, branchId },
      include: {
        user: {
          select: { id: true, email: true, isActive: true },
        },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            category: true,
            designation: true,
            department: true,
            status: true,
            photoUrl: true,
            documents: { orderBy: { uploadedAt: 'desc' } },
          },
        },
        teacherSubjects: {
          include: { subject: true },
        },
        payrollRecords: {
          orderBy: [{ year: 'desc' }, { month: 'desc' }],
        },
      },
    });

    if (!teacher) throw new NotFoundException('Teacher not found');

    const signedPhotoUrl = await signR2KeyUrl(
      this.s3Client,
      this.bucketName,
      teacher.employee?.photoUrl,
    );

    return {
      ...teacher,
      employee: teacher.employee
        ? {
            ...teacher.employee,
            photoUrl: signedPhotoUrl,
          }
        : null,
    };
  }

  /**
   * Update a branch-scoped teacher profile and sync linked Employee record
   */
  async updateTeacher(branchId: string, id: string, data: UpdateTeacherDto) {
    const existing = await this.prisma.teacherProfile.findFirst({
      where: { id, branchId },
      select: { id: true },
    });

    if (!existing) throw new NotFoundException('Teacher not found');

    const updateData: Prisma.TeacherProfileUpdateInput = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.phone !== undefined) updateData.phone = data.phone.trim() || null;
    if (data.address !== undefined) updateData.address = data.address.trim() || null;
    if (data.specialization !== undefined)
      updateData.specialization = data.specialization.trim() || null;
    if (data.baseSalary !== undefined) updateData.baseSalary = data.baseSalary;
    if (data.hourlyRate !== undefined) updateData.hourlyRate = data.hourlyRate;

    const updatedTeacher = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.teacherProfile.update({
        where: { id: existing.id },
        data: updateData,
        include: {
          user: {
            select: { id: true, email: true, isActive: true },
          },
          employee: {
            select: {
              id: true,
              employeeCode: true,
              category: true,
              designation: true,
              status: true,
              photoUrl: true,
            },
          },
          teacherSubjects: {
            include: { subject: true },
          },
          payrollRecords: {
            orderBy: [{ year: 'desc' }, { month: 'desc' }],
          },
        },
      });

      if (updated.employee) {
        const empUpdate: Prisma.EmployeeUpdateInput = {};
        if (data.name !== undefined) {
          const { firstName, lastName } = splitFullName(data.name);
          empUpdate.firstName = firstName;
          empUpdate.lastName = lastName;
        }
        if (data.phone !== undefined) empUpdate.phone = data.phone.trim() || '0000000000';
        if (data.address !== undefined) empUpdate.address = data.address.trim() || null;
        if (data.specialization !== undefined) {
          empUpdate.designation = data.specialization.trim() || null;
        }
        if (data.baseSalary !== undefined) empUpdate.baseSalary = data.baseSalary;
        if (data.hourlyRate !== undefined) empUpdate.hourlyRate = data.hourlyRate;

        if (Object.keys(empUpdate).length > 0) {
          await tx.employee.update({
            where: { id: updated.employee.id },
            data: empUpdate,
          });
        }
      }

      return updated;
    });

    const signedPhotoUrl = await signR2KeyUrl(
      this.s3Client,
      this.bucketName,
      updatedTeacher.employee?.photoUrl,
    );

    return {
      ...updatedTeacher,
      employee: updatedTeacher.employee
        ? {
            ...updatedTeacher.employee,
            photoUrl: signedPhotoUrl,
          }
        : null,
    };
  }

  /**
   * Update a payroll record (bonus, deductions, status)
   */
  async updatePayrollRecord(
    branchId: string,
    id: string,
    data: UpdatePayrollDto,
    actorUserId?: string,
  ) {
    const payroll = await this.prisma.payrollRecord.findFirst({
      where: { id, branchId },
    });

    if (!payroll) throw new NotFoundException('Payroll record not found');

    if (payroll.status === PayrollStatus.PAID) {
      throw new BadRequestException('Cannot modify a payroll record that has already been PAID.');
    }

    const nextBonus = data.bonus ?? payroll.bonus;
    const nextDeductions = data.deductions ?? payroll.deductions;
    const netPayable = Math.max(0, payroll.amountPaid + nextBonus - nextDeductions);
    const shouldDebitBank =
      data.status === PayrollStatus.PAID &&
      Boolean(data.bankAccountId) &&
      Boolean(this.bankAccountsService) &&
      Boolean(actorUserId) &&
      netPayable > 0;

    const resolvedPayrollRef = (data.utrNumber || data.paymentReference)?.trim() || null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (
        data.paymentMode !== PaymentMethod.CASH &&
        resolvedPayrollRef &&
        this.utrValidation
      ) {
        await this.utrValidation.assertNoDuplicateUtrs({
          client: tx,
          utrValues: [resolvedPayrollRef],
          exclude: { payrollRecordId: id },
        });
      }

      const updateData: Prisma.PayrollRecordUpdateInput = {};
      if (data.bonus !== undefined) {
        updateData.bonus = data.bonus;
      }
      if (data.deductions !== undefined) {
        updateData.deductions = data.deductions;
      }
      if (data.paymentMode !== undefined) {
        (updateData as any).paymentMode = data.paymentMode;
      }
      if (resolvedPayrollRef !== null) {
        (updateData as any).paymentReference = resolvedPayrollRef;
      }
      if (data.status !== undefined) {
        updateData.status = data.status;
        if (data.status === PayrollStatus.PAID) {
          updateData.paymentDate = new Date();
        }
      }
      if (data.bankAccountId !== undefined) {
        updateData.bankAccount = data.bankAccountId
          ? { connect: { id: data.bankAccountId } }
          : { disconnect: true };
      }
      if (shouldDebitBank) {
        (updateData as any).bankDeductedAmount = netPayable;
      }

      const saved = await tx.payrollRecord.update({
        where: { id },
        data: updateData,
      });

      if (shouldDebitBank && data.bankAccountId && actorUserId && this.bankAccountsService) {
        await this.bankAccountsService.recordMovementInTx(tx, {
          branchId,
          bankAccountId: data.bankAccountId,
          direction: 'DEBIT',
          amount: netPayable,
          sourceType: BankTransactionSourceType.PAYROLL,
          sourceId: payroll.id,
          referenceNo: resolvedPayrollRef,
          remarks: `Payroll payout (${String(payroll.month).padStart(2, '0')}/${payroll.year})`,
          recordedById: actorUserId,
        });
      }

      if (
        data.status === PayrollStatus.PAID &&
        data.paymentMode === PaymentMethod.CASH &&
        actorUserId &&
        netPayable > 0 &&
        this.cashLedgerService
      ) {
        await this.cashLedgerService.recordAutoSyncInTx(tx, {
          branchId,
          direction: 'OUTFLOW',
          entryType: 'PAID',
          category: 'OTHER',
          customCategory: 'Staff Payroll',
          amount: netPayable,
          description: `Payroll cash payout (${String(payroll.month).padStart(2, '0')}/${payroll.year})`,
          referenceType: 'PAYROLL',
          referenceId: payroll.id,
          recordedById: actorUserId,
        });
      }

      return saved;
    });

    this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    return updated;
  }
}
