import { Injectable, NotFoundException, BadRequestException, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CreateStudentDto, UpdateStudentDto, StudentFilterQueryDto } from '@nkc/shared-types';
import { User, AuditAction } from '@prisma/client';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { maskPii } from '../../utils/mask-pii.util';
import * as crypto from 'crypto';

@Injectable()
export class StudentsService {
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client,
    private readonly configService: ConfigService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.bucketName = this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }



  private async signPhotoUrl(photoUrl: string | null): Promise<string | null> {
    if (!photoUrl) return null;
    if (photoUrl.startsWith('r2/')) {
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: photoUrl,
      });
      return await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });
    }
    return photoUrl;
  }

  // Local helper for AuditLogs since there's no AuditLog service yet
  private async logAudit(
    tx: any, 
    userId: string, 
    action: AuditAction, 
    entityId: string, 
    oldData: any, 
    newData: any,
    auditContext?: { ip?: string; userAgent?: string }
  ) {
    await tx.auditLog.create({
      data: {
        userId,
        action,
        entity: 'Student',
        entityId,
        oldData: oldData ? JSON.stringify(oldData) : null,
        newData: newData ? JSON.stringify(newData) : null,
        ipAddress: auditContext?.ip || null,
        userAgent: auditContext?.userAgent || null,
      },
    });
  }

  async createStudent(dto: CreateStudentDto, activeBranchId: string, user: User, auditContext?: { ip?: string; userAgent?: string }) {
    // 1. Get atomic incremental sequence from Redis
    const seqKey = `seq:student:${activeBranchId}`;
    let seqNumber = await this.redis.incr(seqKey);

    // If first time, seed from DB count (graceful fallback)
    if (seqNumber === 1) {
      const dbCount = await this.prisma.student.count({ where: { branchId: activeBranchId } });
      await this.redis.set(seqKey, dbCount + 1);
      seqNumber = dbCount + 1;
    }

    const enrollmentNumber = `NKC-${user.branchId.substring(0, 4)}-${new Date().getFullYear()}-${seqNumber.toString().padStart(4, '0')}`;

    // Fetch batch to get course baseFee
    const batch = await this.prisma.batch.findUnique({
      where: { id: dto.batchId },
      include: { course: true }
    });
    if (!batch) throw new BadRequestException('Invalid batch ID');

    // Fetch branch to get hostelFee and messFee
    const branch = await this.prisma.branch.findUnique({
      where: { id: activeBranchId }
    });
    if (!branch) throw new BadRequestException('Branch not found');



    const createdStudent = await this.prisma.$transaction(async (tx) => {
      const student = await tx.student.create({
        data: {
          enrollmentNumber,
          firstName: dto.firstName,
          lastName: dto.lastName,
          dob: dto.dob,
          gender: dto.gender,
          bloodGroup: dto.bloodGroup,
          branchId: activeBranchId, // Enforced tenant isolation
          photoUrl: dto.photoUrl || null,
          address: dto.address || null,
          email: dto.email || null,
          phone: dto.phone || null,
          aadharNumber: dto.aadharNumber || null,
          admissionDate: dto.admissionDate,
          previousSchool: dto.previousSchool || null,
          isHosteler: dto.isHosteler,
          discountPercent: dto.discountPercent,
          paymentType: dto.paymentType,
          guardians: {
            create: dto.guardians.map((g: any) => ({
              name: g.name,
              relationship: g.relationship,
              phone: g.phone,
              email: g.email,
              occupation: g.occupation,
              isPrimary: g.isPrimary,
            })),
          },
          enrollments: {
            create: {
              batchId: dto.batchId,
              status: 'ACTIVE',
            },
          },
        },
        include: { guardians: true, enrollments: true },
      });

      // Create Fee Installments based on selected fee structures
      if (dto.feeStructureIds && dto.feeStructureIds.length > 0) {
        const structures = await tx.feeStructure.findMany({
          where: { id: { in: dto.feeStructureIds }, branchId: activeBranchId }
        });
        
        const installmentsToCreate = [];
        
        for (const struct of structures) {
          const structAmount = struct.totalAmount; // cents
          const discountedAmount = Math.max(0, structAmount - Math.floor(structAmount * (dto.discountPercent || 0) / 100));
          
          if (dto.paymentType === 'INSTALLMENT') {
            // Split into 2 installments
            const halfFee = Math.floor(discountedAmount / 2);
            installmentsToCreate.push({
              studentId: student.id,
              feeStructureId: struct.id,
              amountDue: halfFee,
              dueDate: new Date(new Date().setMonth(new Date().getMonth() + 1)),
            });
            installmentsToCreate.push({
              studentId: student.id,
              feeStructureId: struct.id,
              amountDue: discountedAmount - halfFee,
              dueDate: new Date(new Date().setMonth(new Date().getMonth() + 4)),
            });
          } else {
            // Lump sum - single installment
            installmentsToCreate.push({
              studentId: student.id,
              feeStructureId: struct.id,
              amountDue: discountedAmount,
              dueDate: new Date(new Date().setDate(new Date().getDate() + 15)), // 15 days from now
            });
          }
        }
        
        if (installmentsToCreate.length > 0) {
          await tx.feeInstallment.createMany({ data: installmentsToCreate });
        }
      }

      if (dto.leadId) {
        await tx.lead.update({
          where: { id: dto.leadId },
          data: { status: 'CONVERTED' }
        });
      }

      await this.logAudit(tx, user.id, 'CREATE', student.id, null, student, auditContext);
      student.photoUrl = await this.signPhotoUrl(student.photoUrl);
      return student;
    }, { timeout: 15000 });

    try {
      this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId: activeBranchId });
    } catch {
      // Non-fatal cache invalidation error
    }

    return createdStudent;
  }

  async findAll(query: StudentFilterQueryDto, activeBranchId: string) {
    const where: any = {
      branchId: activeBranchId,
      deletedAt: null,
    };

    if (query.status) {
      where.status = query.status;
    }

    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { enrollmentNumber: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.batchId) {
      where.enrollments = {
        some: { batchId: query.batchId },
      };
    }

    if ((query as any).isHosteler !== undefined) {
      where.isHosteler = String((query as any).isHosteler) === 'true';
    }

    if ((query as any).feeStatus) {
      if ((query as any).feeStatus === 'OVERDUE' || (query as any).feeStatus === 'PENDING') {
        where.feeInstallments = { some: { status: (query as any).feeStatus } };
      } else if ((query as any).feeStatus === 'PAID') {
        where.feeInstallments = { every: { status: 'PAID' } };
      }
    }

    const takeLimit = query.take ? Number(query.take) : 100;

    const students = await this.prisma.student.findMany({
      where,
      take: takeLimit + 1, // Fetch one extra to determine if there are more
      ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
      orderBy: [
        { createdAt: 'desc' },
        { id: 'asc' }
      ],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        enrollmentNumber: true,
        phone: true,
        status: true,
        createdAt: true,
        enrollments: { 
          select: { 
            id: true, 
            status: true,
            batch: { select: { id: true, name: true } } 
          } 
        },
      },
    });

    const hasMore = students.length > takeLimit;
    const data = hasMore ? students.slice(0, -1) : students;
    const nextCursor = hasMore ? data[data.length - 1].id : null;

    return {
      data,
      meta: {
        hasMore,
        nextCursor,
      },
    };
  }

  async findOne(id: string, activeBranchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id, branchId: activeBranchId, deletedAt: null },
      include: {
        guardians: true,
        enrollments: { include: { batch: { include: { course: true } } } },
        documents: true,
        examResults: { include: { exam: true, subject: true } }
      },
    });

    if (!student) {
      throw new NotFoundException(`Student with ID ${id} not found in your branch`);
    }

    // Fetch audit history manually
    const audits = await this.prisma.auditLog.findMany({
      where: { entity: 'Student', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        action: true,
        createdAt: true,
        user: { select: { email: true } }
      },
    });

    const shapedStudent = {
      ...student,
      photoUrl: await this.signPhotoUrl(student.photoUrl),
      guardians: student.guardians.map(g => ({
        id: g.id,
        name: g.name,
        relationship: g.relationship,
        phone: g.phone
      })),
      documents: student.documents.map(doc => ({
        id: doc.id,
        fileName: doc.fileName,
        uploadedAt: doc.uploadedAt,
        sizeBytes: doc.sizeBytes
      })),
      examResults: student.examResults.map(result => ({
        id: result.id,
        marksObtained: result.marksObtained,
        examId: result.examId,
        exam: { name: result.exam.name, examDate: result.exam.examDate },
        subject: { name: result.subject.name, maxMarks: result.subject.maxMarks }
      })),
      auditHistory: audits
    };

    return shapedStudent;
  }

  async update(id: string, dto: UpdateStudentDto, activeBranchId: string, user: User, auditContext?: { ip?: string; userAgent?: string }) {
    const student = await this.prisma.student.findFirst({
      where: { id, branchId: activeBranchId, deletedAt: null },
    });

    if (!student) {
      throw new NotFoundException(`Student not found`);
    }

    return await this.prisma.$transaction(async (tx) => {
      const dataToUpdate = { ...dto } as any;
      const incomingGuardians = dataToUpdate.guardians;
      const incomingBatchId = dataToUpdate.batchId;
      
      delete dataToUpdate.guardians;
      delete dataToUpdate.enrollments;
      delete dataToUpdate.batchId;
      delete dataToUpdate.skills;
      
      if (incomingGuardians && Array.isArray(incomingGuardians)) {
        const existingGuardians = await tx.guardian.findMany({ where: { studentId: id } });
        const existingIds = existingGuardians.map((g: any) => g.id);
        
        const incomingIds = incomingGuardians.filter((g: any) => g.id).map((g: any) => g.id);
        
        // Ownership validation: reject if incoming ID doesn't belong to this student
        const invalidIds = incomingIds.filter((id: string) => !existingIds.includes(id));
        if (invalidIds.length > 0) {
          throw new BadRequestException(`Invalid guardian IDs provided: ${invalidIds.join(', ')}`);
        }

        const toCreate = incomingGuardians.filter((g: any) => !g.id);
        const toUpdate = incomingGuardians.filter((g: any) => g.id && existingIds.includes(g.id));
        const toDeleteIds = existingIds.filter((extId: string) => !incomingIds.includes(extId));
        
        dataToUpdate.guardians = {
          ...(toDeleteIds.length > 0 && { deleteMany: { id: { in: toDeleteIds } } }),
          ...(toCreate.length > 0 && {
            create: toCreate.map((g: any) => ({
              name: g.name,
              relationship: g.relationship,
              phone: g.phone,
              email: g.email,
              occupation: g.occupation,
              isPrimary: g.isPrimary,
            })),
          }),
          ...(toUpdate.length > 0 && {
            update: toUpdate.map((g: any) => ({
              where: { id: g.id },
              data: {
                name: g.name,
                relationship: g.relationship,
                phone: g.phone,
                email: g.email,
                occupation: g.occupation,
                isPrimary: g.isPrimary,
              },
            })),
          }),
        };
      }
      
      if (incomingBatchId) {
        // Find current active enrollment
        const currentActive = await tx.enrollment.findFirst({
          where: { studentId: id, status: 'ACTIVE' }
        });
        
        if (!currentActive || currentActive.batchId !== incomingBatchId) {
          if (currentActive) {
            // Deactivate old
            await tx.enrollment.update({
              where: { id: currentActive.id },
              data: { status: 'TRANSFERRED' }
            });
          }
          // Create new enrollment
          dataToUpdate.enrollments = {
            create: {
              batchId: incomingBatchId,
              status: 'ACTIVE'
            }
          };
        }
      }

      const updatedStudent = await tx.student.update({
        where: { id },
        data: dataToUpdate,
        include: { guardians: true, enrollments: true }
      });

      await this.logAudit(tx, user.id, 'UPDATE', student.id, student, updatedStudent, auditContext);
      updatedStudent.photoUrl = await this.signPhotoUrl(updatedStudent.photoUrl);
      return updatedStudent;
    });
  }

  async generateUploadIntent(studentId: string, fileMeta: { fileName: string; mimeType: string; sizeBytes: number }, activeBranchId: string, isPhoto = false) {
    // Verify student exists and belongs to branch
    const student = await this.prisma.student.findFirst({
      where: { 
        id: studentId, 
        branchId: activeBranchId, 
        deletedAt: null 
      },
    });
    if (!student) throw new NotFoundException('Student not found');

    // Validate MIME type
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowedMimes.includes(fileMeta.mimeType)) {
      throw new BadRequestException('Unsupported file type');
    }

    // Validate size (10MB limit)
    const MAX_SIZE = 10 * 1024 * 1024;
    if (fileMeta.sizeBytes > MAX_SIZE) {
      throw new BadRequestException('File size exceeds the 10MB limit');
    }

    // Generate secure fileKey
    const uuid = crypto.randomUUID();
    const folder = isPhoto ? 'photos' : 'documents';
    const fileKey = `r2/students/${studentId}/${folder}/${uuid}`;

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
      ContentType: fileMeta.mimeType,
      ContentLength: fileMeta.sizeBytes,
    });

    const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });

    return { uploadUrl, fileKey };
  }

  async confirmDocumentUpload(studentId: string, fileKey: string, documentType: string, activeBranchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { 
        id: studentId, 
        branchId: activeBranchId, 
        deletedAt: null 
      },
    });
    if (!student) throw new NotFoundException('Student not found');

    // Ensure the fileKey actually belongs to this student to prevent cross-student linking
    if (!fileKey.startsWith(`r2/students/${studentId}/`)) {
      throw new BadRequestException('Invalid file key for this student');
    }

    // Verify the object exists in R2 and fetch its metadata
    try {
      const headResult = await this.s3Client.send(new HeadObjectCommand({
        Bucket: this.bucketName,
        Key: fileKey,
      }));

      // Create document record if it's not a photo (photos are updated on the student model directly if needed, 
      // but in this flow, they might just want the URL, or we should handle it here?
      // Wait, if it's a photo, the frontend updates it via PATCH /students/:id. 
      // So confirmDocument is ONLY for documents.
      if (fileKey.includes('/documents/')) {
        const document = await this.prisma.document.create({
          data: {
            studentId,
            fileName: documentType,
            fileKey,
            mimeType: headResult.ContentType || 'application/octet-stream',
            sizeBytes: headResult.ContentLength || 0,
          },
        });
        return { document };
      } else {
        // If it's a photo, just return the confirmed key so frontend can PATCH
        return { fileKey };
      }
    } catch (error) {
      throw new BadRequestException('File not found in storage or upload failed. Please try again.');
    }
  }

  async generatePresignedDownloadUrl(studentId: string, documentId: string, activeBranchId: string) {
    const document = await this.prisma.document.findFirst({
      where: { 
        id: documentId, 
        studentId,
        student: { branchId: activeBranchId }
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.fileKey.startsWith('r2/')) {
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: document.fileKey,
      });
      const downloadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });
      return { downloadUrl };
    } else {
      // Legacy Supabase documents
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dctnbaxvjwolehmqmkdx.supabase.co';
      const url = `${supabaseUrl}/storage/v1/object/public/documents/${document.fileKey}`;
      return { downloadUrl: url };
    }
  }

  async getEnrollmentsByBatch(branchId: string, batchId: string, status?: string) {
    const where: any = {
      batchId,
      student: { branchId },
      ...(status ? { status } : {}),
    };

    const enrollments = await this.prisma.enrollment.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            enrollmentNumber: true,
            status: true,
            photoUrl: true,
          }
        }
      },
      orderBy: {
        student: { firstName: 'asc' }
      }
    });
    
    // Sign photo URLs concurrently
    await Promise.all(
      enrollments.map(async (e) => {
        if (e.student) {
          e.student.photoUrl = await this.signPhotoUrl(e.student.photoUrl);
        }
      })
    );

    return enrollments;
  }
}
