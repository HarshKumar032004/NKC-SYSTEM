import * as crypto from 'crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  EmployeeCategory,
  EmployeeDocumentType,
  EmployeeStatus,
  Prisma,
} from '@prisma/client';
import { resolveStaffGroup, TEACHING_EMPLOYEE_CATEGORIES } from '@nkc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { invalidateCachedPresignedUrl } from '../../common/cache/hot-lookup-cache';
import { STORAGE_CLIENT } from '../storage/storage.module';
import {
  ALLOWED_EMPLOYEE_UPLOAD_MIMES,
  ConfirmEmployeeUploadDto,
  CreateEmployeeDto,
  EmployeeUploadIntentDto,
  MAX_EMPLOYEE_UPLOAD_SIZE_BYTES,
  UpdateEmployeeDto,
} from './dto/employees.dto';
import { allocateEmployeeCode, signR2KeyUrl } from './employee-sync.util';

@Injectable()
export class EmployeesService {
  private readonly logger = new Logger(EmployeesService.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(STORAGE_CLIENT) private readonly s3Client?: S3Client,
    @Optional() private readonly configService?: ConfigService,
  ) {
    this.bucketName = this.configService?.get<string>('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }

  private signPhotoUrl(photoUrl?: string | null): Promise<string | null> {
    return signR2KeyUrl(this.s3Client, this.bucketName, photoUrl, 3600);
  }

  private allocateEmployeeCode(
    tx: Prisma.TransactionClient,
    branchId: string,
  ): Promise<string> {
    return allocateEmployeeCode(tx, branchId);
  }

  async findAll(
    branchId: string,
    filters?: {
      group?: 'TEACHING' | 'NON_TEACHING' | 'ALL';
      category?: EmployeeCategory;
      status?: EmployeeStatus;
      search?: string;
    },
  ) {
    const teachingCats = [...TEACHING_EMPLOYEE_CATEGORIES] as EmployeeCategory[];
    const search = filters?.search?.trim();

    const where: Prisma.EmployeeWhereInput = {
      branchId,
      ...(filters?.category ? { category: filters.category } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.group === 'TEACHING'
        ? { category: { in: teachingCats } }
        : filters?.group === 'NON_TEACHING'
          ? { category: { notIn: teachingCats } }
          : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { employeeCode: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { designation: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [employees, allBranchSummaryRows] = await Promise.all([
      this.prisma.employee.findMany({
        where,
        include: {
          teacherProfile: {
            select: {
              id: true,
              specialization: true,
              qualification: true,
              teacherSubjects: { include: { subject: { select: { id: true, name: true } } } },
            },
          },
          user: { select: { id: true, email: true, isActive: true } },
          _count: { select: { documents: true, payrollRecords: true } },
        },
        orderBy: [{ status: 'asc' }, { firstName: 'asc' }, { lastName: 'asc' }],
        take: 250,
      }),
      this.prisma.employee.findMany({
        where: { branchId },
        select: { category: true, status: true, baseSalary: true },
      }),
    ]);

    const signedPhotos = await Promise.all(employees.map((emp) => this.signPhotoUrl(emp.photoUrl)));

    let activeCount = 0;
    let teachingCount = 0;
    let supportCount = 0;
    let monthlySalaryTotal = 0;
    for (const row of allBranchSummaryRows) {
      if (row.status === EmployeeStatus.ACTIVE) {
        activeCount += 1;
        monthlySalaryTotal += row.baseSalary || 0;
      }
      if (resolveStaffGroup(row.category) === 'TEACHING') {
        teachingCount += 1;
      } else {
        supportCount += 1;
      }
    }

    return {
      data: employees.map((emp, idx) => ({
        ...emp,
        rawPhotoKey: emp.photoUrl,
        photoUrl: signedPhotos[idx] ?? null,
        staffGroup: resolveStaffGroup(emp.category),
      })),
      summary: {
        total: allBranchSummaryRows.length,
        active: activeCount,
        teachingCount,
        supportCount,
        monthlySalaryTotal,
      },
    };
  }

  async findOne(id: string, branchId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, branchId },
      include: {
        teacherProfile: {
          select: {
            id: true,
            specialization: true,
            qualification: true,
            baseSalary: true,
            hourlyRate: true,
            teacherSubjects: { include: { subject: { select: { id: true, name: true } } } },
          },
        },
        user: { select: { id: true, email: true, isActive: true } },
        documents: { orderBy: { uploadedAt: 'desc' } },
      },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found in this branch.');
    }

    const [payrollRecords, signedPhotoUrl] = await Promise.all([
      this.prisma.payrollRecord.findMany({
        where: {
          branchId,
          OR: [
            { employeeId: employee.id },
            ...(employee.teacherProfileId ? [{ teacherId: employee.teacherProfileId }] : []),
          ],
        },
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
        take: 36,
      }),
      this.signPhotoUrl(employee.photoUrl),
    ]);

    return {
      ...employee,
      rawPhotoKey: employee.photoUrl,
      photoUrl: signedPhotoUrl,
      staffGroup: resolveStaffGroup(employee.category),
      payrollRecords,
    };
  }

  async create(branchId: string, dto: CreateEmployeeDto) {
    return this.prisma.$transaction(async (tx) => {
      const employeeCode = await this.allocateEmployeeCode(tx, branchId);
      const joiningDate = dto.joiningDate ? new Date(dto.joiningDate) : new Date();
      let teacherProfileId: string | null = null;

      if (dto.category === EmployeeCategory.TEACHER) {
        const teacherProfile = await tx.teacherProfile.create({
          data: {
            branchId,
            name: `${dto.firstName.trim()} ${dto.lastName.trim()}`.trim(),
            phone: dto.phone.trim(),
            address: dto.address?.trim() || null,
            specialization: dto.designation?.trim() || dto.department?.trim() || 'Faculty',
            joiningDate,
            baseSalary: dto.baseSalary ?? 0,
            hourlyRate: dto.hourlyRate ?? 0,
          },
        });
        teacherProfileId = teacherProfile.id;
      }

      const employee = await tx.employee.create({
        data: {
          branchId,
          employeeCode,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          category: dto.category,
          designation: dto.designation?.trim() || null,
          department: dto.department?.trim() || null,
          photoUrl: dto.photoUrl && dto.photoUrl.startsWith('r2/') ? dto.photoUrl : null,
          dob: dto.dob ? new Date(dto.dob) : null,
          gender: dto.gender ?? null,
          bloodGroup: dto.bloodGroup ?? null,
          phone: dto.phone.trim(),
          alternatePhone: dto.alternatePhone?.trim() || null,
          email: dto.email?.trim() || null,
          address: dto.address?.trim() || null,
          city: dto.city?.trim() || null,
          state: dto.state?.trim() || null,
          pincode: dto.pincode?.trim() || null,
          emergencyContactName: dto.emergencyContactName?.trim() || null,
          emergencyContactPhone: dto.emergencyContactPhone?.trim() || null,
          joiningDate,
          employmentType: dto.employmentType ?? 'FULL_TIME',
          shiftTiming: dto.shiftTiming?.trim() || null,
          baseSalary: dto.baseSalary ?? 0,
          hourlyRate: dto.hourlyRate ?? 0,
          paymentFrequency: dto.paymentFrequency ?? 'MONTHLY',
          bankName: dto.bankName?.trim() || null,
          bankAccountNo: dto.bankAccountNo?.trim() || null,
          ifscCode: dto.ifscCode?.trim()?.toUpperCase() || null,
          upiId: dto.upiId?.trim() || null,
          panNumber: dto.panNumber?.trim()?.toUpperCase() || null,
          govIdType: dto.govIdType?.trim() || null,
          govIdLast4: dto.govIdLast4?.trim() || null,
          status: dto.status ?? 'ACTIVE',
          notes: dto.notes?.trim() || null,
          teacherProfileId,
        },
      });

      return {
        ...employee,
        staffGroup: resolveStaffGroup(employee.category),
      };
    });
  }

  async update(id: string, branchId: string, dto: UpdateEmployeeDto) {
    const existing = await this.prisma.employee.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Employee not found in this branch.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextFirstName = dto.firstName !== undefined ? dto.firstName.trim() : existing.firstName;
      const nextLastName = dto.lastName !== undefined ? dto.lastName.trim() : existing.lastName;
      const nextCategory = dto.category ?? existing.category;
      let nextTeacherProfileId = existing.teacherProfileId;

      if (nextCategory === EmployeeCategory.TEACHER && !nextTeacherProfileId) {
        const createdTeacher = await tx.teacherProfile.create({
          data: {
            branchId,
            userId: existing.userId ?? null,
            name: `${nextFirstName} ${nextLastName}`.trim(),
            phone: dto.phone !== undefined ? dto.phone.trim() : existing.phone,
            address: dto.address !== undefined ? dto.address : existing.address,
            specialization:
              dto.designation !== undefined ? dto.designation : existing.designation || 'Faculty',
            joiningDate: dto.joiningDate ? new Date(dto.joiningDate) : existing.joiningDate,
            baseSalary: dto.baseSalary ?? existing.baseSalary,
            hourlyRate: dto.hourlyRate ?? existing.hourlyRate,
          },
        });
        nextTeacherProfileId = createdTeacher.id;
      } else if (nextTeacherProfileId) {
        await tx.teacherProfile.update({
          where: { id: nextTeacherProfileId },
          data: {
            name: `${nextFirstName} ${nextLastName}`.trim(),
            ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
            ...(dto.address !== undefined ? { address: dto.address } : {}),
            ...(dto.designation !== undefined ? { specialization: dto.designation } : {}),
            ...(dto.baseSalary !== undefined ? { baseSalary: dto.baseSalary } : {}),
            ...(dto.hourlyRate !== undefined ? { hourlyRate: dto.hourlyRate } : {}),
            ...(dto.joiningDate !== undefined ? { joiningDate: new Date(dto.joiningDate) } : {}),
          },
        });
      }

      // Never overwrite raw R2 key with a presigned URL
      const safePhotoKey =
        dto.photoUrl && dto.photoUrl.startsWith('r2/') && !dto.photoUrl.includes('X-Amz-Signature')
          ? dto.photoUrl
          : undefined;

      return tx.employee.update({
        where: { id: existing.id },
        data: {
          firstName: nextFirstName,
          lastName: nextLastName,
          category: nextCategory,
          teacherProfileId: nextTeacherProfileId,
          ...(dto.designation !== undefined ? { designation: dto.designation } : {}),
          ...(dto.department !== undefined ? { department: dto.department } : {}),
          ...(safePhotoKey !== undefined ? { photoUrl: safePhotoKey } : {}),
          ...(dto.dob !== undefined ? { dob: dto.dob ? new Date(dto.dob) : null } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.bloodGroup !== undefined ? { bloodGroup: dto.bloodGroup } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
          ...(dto.alternatePhone !== undefined ? { alternatePhone: dto.alternatePhone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.city !== undefined ? { city: dto.city } : {}),
          ...(dto.state !== undefined ? { state: dto.state } : {}),
          ...(dto.pincode !== undefined ? { pincode: dto.pincode } : {}),
          ...(dto.emergencyContactName !== undefined
            ? { emergencyContactName: dto.emergencyContactName }
            : {}),
          ...(dto.emergencyContactPhone !== undefined
            ? { emergencyContactPhone: dto.emergencyContactPhone }
            : {}),
          ...(dto.joiningDate !== undefined ? { joiningDate: new Date(dto.joiningDate) } : {}),
          ...(dto.employmentType !== undefined ? { employmentType: dto.employmentType } : {}),
          ...(dto.shiftTiming !== undefined ? { shiftTiming: dto.shiftTiming } : {}),
          ...(dto.baseSalary !== undefined ? { baseSalary: dto.baseSalary } : {}),
          ...(dto.hourlyRate !== undefined ? { hourlyRate: dto.hourlyRate } : {}),
          ...(dto.paymentFrequency !== undefined
            ? { paymentFrequency: dto.paymentFrequency }
            : {}),
          ...(dto.bankName !== undefined ? { bankName: dto.bankName } : {}),
          ...(dto.bankAccountNo !== undefined ? { bankAccountNo: dto.bankAccountNo } : {}),
          ...(dto.ifscCode !== undefined
            ? { ifscCode: dto.ifscCode ? dto.ifscCode.toUpperCase() : null }
            : {}),
          ...(dto.upiId !== undefined ? { upiId: dto.upiId } : {}),
          ...(dto.panNumber !== undefined
            ? { panNumber: dto.panNumber ? dto.panNumber.toUpperCase() : null }
            : {}),
          ...(dto.govIdType !== undefined ? { govIdType: dto.govIdType } : {}),
          ...(dto.govIdLast4 !== undefined ? { govIdLast4: dto.govIdLast4 } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      });
    });

    if (existing.photoUrl && updated.photoUrl && existing.photoUrl !== updated.photoUrl) {
      invalidateCachedPresignedUrl(this.bucketName, existing.photoUrl);
    }

    return {
      ...updated,
      rawPhotoKey: updated.photoUrl,
      photoUrl: await this.signPhotoUrl(updated.photoUrl),
      staffGroup: resolveStaffGroup(updated.category),
    };
  }

  async updateStatus(id: string, branchId: string, status: EmployeeStatus) {
    const existing = await this.prisma.employee.findFirst({
      where: { id, branchId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Employee not found in this branch.');
    }

    const updated = await this.prisma.employee.update({
      where: { id: existing.id },
      data: { status },
    });

    return {
      ...updated,
      staffGroup: resolveStaffGroup(updated.category),
    };
  }

  async generateUploadIntent(
    employeeId: string,
    branchId: string,
    dto: EmployeeUploadIntentDto,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, branchId },
      select: { id: true, photoUrl: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in this branch.');
    }
    if (!this.s3Client) {
      throw new BadRequestException('Cloudflare R2 storage client is not configured.');
    }

    if (!ALLOWED_EMPLOYEE_UPLOAD_MIMES.includes(dto.mimeType as any)) {
      throw new BadRequestException('Unsupported file type. Allowed: JPEG, PNG, WebP, or PDF.');
    }
    if (dto.purpose === 'PHOTO' && dto.mimeType === 'application/pdf') {
      throw new BadRequestException('Profile photo must be JPEG, PNG, or WebP.');
    }
    if (
      !Number.isInteger(dto.sizeBytes) ||
      dto.sizeBytes < 1 ||
      dto.sizeBytes > MAX_EMPLOYEE_UPLOAD_SIZE_BYTES
    ) {
      throw new BadRequestException('File size must be between 1 byte and 10MB.');
    }

    const uuid = crypto.randomUUID();
    const folder = dto.purpose === 'PHOTO' ? 'photos' : 'documents';
    const fileKey = `r2/employees/${branchId}/${employeeId}/${folder}/${uuid}`;

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
      ContentType: dto.mimeType,
    });
    const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });

    return { uploadUrl, fileKey };
  }

  async confirmUpload(
    employeeId: string,
    branchId: string,
    dto: ConfirmEmployeeUploadDto,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, branchId },
      select: { id: true, photoUrl: true },
    });
    if (!employee) {
      throw new NotFoundException('Employee not found in this branch.');
    }
    if (!this.s3Client) {
      throw new BadRequestException('Cloudflare R2 storage client is not configured.');
    }
    if (!dto.fileKey.startsWith(`r2/employees/${branchId}/${employeeId}/`)) {
      throw new BadRequestException('Invalid file key for this employee and branch.');
    }

    try {
      const headResult = await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: dto.fileKey,
        }),
      );

      const contentLength = headResult.ContentLength ?? 0;
      const contentType = headResult.ContentType ?? '';

      if (contentLength < 1 || contentLength > MAX_EMPLOYEE_UPLOAD_SIZE_BYTES) {
        throw new BadRequestException('Uploaded file size is invalid or exceeds 10MB.');
      }
      if (!ALLOWED_EMPLOYEE_UPLOAD_MIMES.includes(contentType as any)) {
        throw new BadRequestException('Uploaded file MIME type is not permitted.');
      }

      if (dto.purpose === 'PHOTO') {
        await this.prisma.employee.update({
          where: { id: employeeId },
          data: { photoUrl: dto.fileKey },
        });
        if (employee.photoUrl && employee.photoUrl !== dto.fileKey) {
          invalidateCachedPresignedUrl(this.bucketName, employee.photoUrl);
        }
        invalidateCachedPresignedUrl(this.bucketName, dto.fileKey);
        return {
          fileKey: dto.fileKey,
          photoUrl: await this.signPhotoUrl(dto.fileKey),
        };
      }

      const document = await this.prisma.employeeDocument.create({
        data: {
          branchId,
          employeeId,
          title: dto.title || dto.docType || 'Employee Document',
          docType: dto.docType ?? EmployeeDocumentType.OTHER,
          fileName: dto.fileName || dto.title || 'document',
          fileKey: dto.fileKey,
          mimeType: contentType,
          sizeBytes: contentLength,
        },
      });
      return { document };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.warn(
        `R2 HEAD failed confirming employee upload [${dto.fileKey}]: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new BadRequestException(
        'Uploaded file not found in Cloudflare R2 storage. Please retry upload.',
      );
    }
  }

  async getDocumentDownloadUrl(employeeId: string, docId: string, branchId: string) {
    const doc = await this.prisma.employeeDocument.findFirst({
      where: { id: docId, employeeId, branchId },
    });
    if (!doc) {
      throw new NotFoundException('Employee document not found.');
    }
    if (!this.s3Client) {
      throw new BadRequestException('Cloudflare R2 storage client is not configured.');
    }
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: doc.fileKey,
    });
    const downloadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });
    return { downloadUrl };
  }

  async deleteDocument(employeeId: string, docId: string, branchId: string) {
    const doc = await this.prisma.employeeDocument.findFirst({
      where: { id: docId, employeeId, branchId },
    });
    if (!doc) {
      throw new NotFoundException('Employee document not found.');
    }

    await this.prisma.employeeDocument.delete({
      where: { id: doc.id },
    });
    invalidateCachedPresignedUrl(this.bucketName, doc.fileKey);

    if (this.s3Client && doc.fileKey.startsWith('r2/')) {
      await this.s3Client
        .send(
          new DeleteObjectCommand({
            Bucket: this.bucketName,
            Key: doc.fileKey,
          }),
        )
        .catch(() => undefined);
    }

    return { success: true };
  }
}
