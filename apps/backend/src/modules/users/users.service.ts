import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsStrongPassword,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AuditAction } from '@prisma/client';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type CredentialEmailDeliveryResult,
} from '@nkc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { checkPwnedPassword } from '../../utils/pwned-password.util';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { EmptyToUndefined, TrimString } from '../../common/dto/trim.decorator';
import { tenantAls } from '../../common/tenant/tenant.context';
import { invalidateAuthUserCache } from '../../common/cache/hot-lookup-cache';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';

export class CreateUserDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Full name is required.' })
  @MinLength(2, { message: 'Full name must be at least 2 characters.' })
  @MaxLength(150, { message: 'Full name must not exceed 150 characters.' })
  name!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Phone number is required.' })
  @Matches(/^[0-9+\-()\s]{7,20}$/, {
    message: 'Phone number must contain 7 to 20 valid digits or symbols.',
  })
  phone!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(100, { message: 'Designation must not exceed 100 characters.' })
  designation?: string;

  @TrimString()
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;

  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`,
  })
  @Matches(/^\S+$/, {
    message: 'Password must not contain spaces or whitespace.',
  })
  @IsStrongPassword(
    {
      minLength: PASSWORD_MIN_LENGTH,
      minLowercase: 1,
      minUppercase: 1,
      minNumbers: 1,
      minSymbols: 1,
    },
    {
      message:
        'Password must be at least 12 characters long, and contain lowercase, uppercase, numbers, and symbols.',
    },
  )
  password!: string;

  @IsUUID('4', { message: 'Please select a valid staff role.' })
  roleId!: string;

  @IsOptional()
  @IsUUID('4', { message: 'Please select a valid branch.' })
  branchId?: string;

  @IsOptional()
  @IsBoolean()
  sendCredentialsEmail?: boolean;
}

export class UpdateUserDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Full name cannot be empty.' })
  @MinLength(2, { message: 'Full name must be at least 2 characters.' })
  @MaxLength(150, { message: 'Full name must not exceed 150 characters.' })
  name?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Phone number cannot be empty.' })
  @Matches(/^[0-9+\-()\s]{7,20}$/, {
    message: 'Phone number must contain 7 to 20 valid digits or symbols.',
  })
  phone?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(100, { message: 'Designation must not exceed 100 characters.' })
  designation?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Please select a valid staff role.' })
  roleId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Please select a valid branch.' })
  branchId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

const USER_SAFE_SELECT = {
  id: true,
  name: true,
  phone: true,
  designation: true,
  email: true,
  branchId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: true,
} as const;

export interface BranchSummary {
  id: string;
  name: string;
  code: string;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  private async resolveInstituteDisplayName(
    branchId: string,
    fallbackBranchName: string,
  ): Promise<string> {
    if (
      !this.prisma.instituteSettings ||
      typeof (this.prisma.instituteSettings as any).findUnique !== 'function'
    ) {
      return fallbackBranchName;
    }

    const current = tenantAls.getStore();
    const settings = await tenantAls
      .run({ branchId, bypassRls: false, requestId: current?.requestId }, async () =>
        this.prisma.instituteSettings.findUnique({
          where: { branchId },
          select: { displayName: true },
        }),
      )
      .catch(() => null);

    return settings?.displayName?.trim() || fallbackBranchName;
  }

  private async verifyActiveBranch(branchId: string): Promise<BranchSummary> {
    if (!this.prisma.branch || typeof (this.prisma.branch as any).findFirst !== 'function') {
      return { id: branchId, name: 'Assigned Branch', code: 'BRANCH' };
    }

    const current = tenantAls.getStore();
    const branch = await tenantAls.run(
      { branchId, bypassRls: false, requestId: current?.requestId },
      async () =>
        await this.prisma.branch.findFirst({
          where: { id: branchId, isActive: true },
          select: { id: true, name: true, code: true },
        }),
    );

    if (!branch) {
      throw new BadRequestException('Selected branch does not exist or is inactive.');
    }

    return branch;
  }

  private async getBranchMap(branchIds: string[]): Promise<Map<string, BranchSummary>> {
    const uniqueIds = Array.from(new Set(branchIds.filter(Boolean)));
    const map = new Map<string, BranchSummary>();
    if (uniqueIds.length === 0 || !this.prisma.branch || typeof this.prisma.branch.findMany !== 'function') {
      return map;
    }

    const current = tenantAls.getStore();
    const branches = await tenantAls.run(
      { branchId: undefined, bypassRls: true, requestId: current?.requestId },
      async () =>
        await this.prisma.branch.findMany({
          where: { id: { in: uniqueIds } },
          select: { id: true, name: true, code: true },
        }),
    );

    for (const branch of branches) {
      map.set(branch.id, branch);
    }
    return map;
  }

  async findAll(branchId: string, currentUser?: JwtPayload, allBranches = false) {
    const includeAllBranches = currentUser?.role === 'SUPER_ADMIN' && allBranches;

    const users = await this.prisma.user.findMany({
      where: {
        ...(includeAllBranches ? {} : { branchId }),
        role: { name: { not: 'STUDENT' } },
      },
      select: USER_SAFE_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const branchMap = await this.getBranchMap(users.map((u) => u.branchId));
    return users.map((u) => ({
      ...u,
      branch: branchMap.get(u.branchId) ?? null,
    }));
  }

  async getRoles() {
    return this.prisma.role.findMany({
      where: { name: { not: 'STUDENT' } },
      orderBy: { name: 'asc' },
    });
  }

  async create(
    dto: CreateUserDto,
    currentUser: JwtPayload,
    auditContext?: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const targetRole = await this.prisma.role.findUnique({ where: { id: dto.roleId } });
    if (!targetRole) {
      throw new BadRequestException('Selected role does not exist.');
    }

    if (targetRole.name === 'STUDENT') {
      throw new BadRequestException('STUDENT role cannot be assigned to institute staff.');
    }

    if (targetRole.name === 'SUPER_ADMIN' && currentUser?.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only SUPER_ADMIN can assign the SUPER_ADMIN role.');
    }

    let resolvedBranchId: string;
    if (currentUser?.role === 'SUPER_ADMIN') {
      const candidate = dto.branchId?.trim();
      if (!candidate) {
        throw new BadRequestException('Please select a branch for this staff member.');
      }
      resolvedBranchId = candidate;
    } else {
      if (!currentUser?.branchId) {
        throw new ForbiddenException('Your account does not have an assigned branch.');
      }
      if (dto.branchId && dto.branchId.trim() !== currentUser.branchId) {
        throw new ForbiddenException('You can only create staff members within your assigned branch.');
      }
      resolvedBranchId = currentUser.branchId;
    }

    const branch = await this.verifyActiveBranch(resolvedBranchId);

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing =
      typeof (this.prisma.user as any).findFirst === 'function'
        ? await (this.prisma.user as any).findFirst({
            where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
            select: { id: true },
          })
        : await this.prisma.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
          });

    if (existing) {
      throw new ConflictException('This email address is already registered.');
    }

    const isPwned = await checkPwnedPassword(dto.password);
    if (isPwned) {
      throw new BadRequestException(
        'This password has been exposed in a data breach. Please choose a different, secure password.',
      );
    }

    const passwordHash = await argon2.hash(dto.password);

    const currentAls = tenantAls.getStore();
    const created = await tenantAls.run(
      {
        branchId: resolvedBranchId,
        bypassRls: currentUser?.role === 'SUPER_ADMIN',
        requestId: currentAls?.requestId,
      },
      async () =>
        this.prisma.user.create({
          data: {
            name: dto.name.trim(),
            phone: dto.phone.trim(),
            designation: dto.designation?.trim() || null,
            email: normalizedEmail,
            passwordHash,
            roleId: dto.roleId,
            branchId: resolvedBranchId,
            isActive: true,
          },
          select: USER_SAFE_SELECT,
        }),
    );

    const shouldSendEmail = dto.sendCredentialsEmail !== false;
    let credentialEmail: CredentialEmailDeliveryResult;

    if (!shouldSendEmail) {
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
      const instituteName = await this.resolveInstituteDisplayName(resolvedBranchId, branch.name);
      try {
        await this.emailService.sendStaffCredentialsEmail({
          recipientEmail: normalizedEmail,
          fullName: created.name || normalizedEmail,
          roleName: targetRole.name,
          instituteName,
          branchName: branch.name,
          temporaryPassword: dto.password,
          requireMfaSetup: targetRole.name === 'SUPER_ADMIN',
        });
        credentialEmail = {
          attempted: true,
          sent: true,
          recipient: normalizedEmail,
        };
      } catch (err: unknown) {
        const rawErrMsg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to deliver login credentials email right now.';
        const safeErrMsg =
          dto.password && rawErrMsg.includes(dto.password)
            ? 'Email delivery failed.'
            : rawErrMsg;
        this.logger.warn(
          `Staff account ${created.id} created for ${normalizedEmail}, but welcome email dispatch failed: ${safeErrMsg}`,
        );
        credentialEmail = {
          attempted: true,
          sent: false,
          recipient: normalizedEmail,
          errorMessage: safeErrMsg,
        };
      }
    }

    const actorId = currentUser?.id || currentUser?.sub || null;
    const actorName = currentUser?.name?.trim() || currentUser?.email || null;
    const emailOutcome = credentialEmail.sent
      ? 'credentials email sent'
      : credentialEmail.attempted
        ? 'credentials email failed'
        : 'credentials email skipped';
    const auditPayload = {
      userId: actorId,
      branchId: resolvedBranchId,
      branchName: branch.name,
      actorName,
      actorRole: currentUser?.role ?? null,
      module: 'STAFF',
      action: AuditAction.CREATE,
      entity: 'User',
      entityId: created.id,
      summary: `Created staff account (${normalizedEmail}, role: ${targetRole.name}) — ${emailOutcome}`,
      newData: {
        id: created.id,
        name: created.name,
        email: normalizedEmail,
        role: targetRole.name,
        branchId: resolvedBranchId,
        credentialEmailAttempted: credentialEmail.attempted,
        credentialEmailSent: credentialEmail.sent,
      },
      ipAddress: auditContext?.ipAddress ?? null,
      userAgent: auditContext?.userAgent ?? null,
    };

    if (this.auditService) {
      await tenantAls.run(
        {
          branchId: resolvedBranchId,
          bypassRls: currentUser?.role === 'SUPER_ADMIN',
          requestId: currentAls?.requestId,
        },
        async () => {
          await this.auditService!.record(auditPayload);
        },
      );
    } else if (typeof (this.prisma as any).auditLog?.create === 'function') {
      await tenantAls
        .run(
          {
            branchId: resolvedBranchId,
            bypassRls: currentUser?.role === 'SUPER_ADMIN',
            requestId: currentAls?.requestId,
          },
          async () => {
            await (this.prisma as any).auditLog.create({
              data: {
                userId: auditPayload.userId,
                branchId: auditPayload.branchId,
                branchName: auditPayload.branchName,
                actorName: auditPayload.actorName,
                actorRole: auditPayload.actorRole,
                module: auditPayload.module,
                action: auditPayload.action,
                entity: auditPayload.entity,
                entityId: auditPayload.entityId,
                summary: auditPayload.summary,
                newData: auditPayload.newData,
                ipAddress: auditPayload.ipAddress,
                userAgent: auditPayload.userAgent,
              },
            });
          },
        )
        .catch(() => null);
    }

    return {
      ...created,
      branch,
      credentialEmail,
    };
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    _activeBranchId: string,
    currentUser: JwtPayload,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });

    if (!existing) {
      throw new NotFoundException('Staff member not found.');
    }

    if (existing.role?.name === 'STUDENT') {
      throw new ForbiddenException('Student accounts cannot be managed from Staff & Access.');
    }

    if (currentUser?.role !== 'SUPER_ADMIN' && existing.branchId !== currentUser?.branchId) {
      throw new ForbiddenException('You cannot modify staff outside your assigned branch.');
    }

    const actorId = currentUser?.id || currentUser?.sub;
    const isSelf = existing.id === actorId;

    if (existing.role?.name === 'SUPER_ADMIN' && currentUser?.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only SUPER_ADMIN can modify a SUPER_ADMIN account.');
    }

    if (isSelf) {
      if (dto.roleId && dto.roleId !== existing.roleId) {
        throw new ForbiddenException('You cannot change your own role.');
      }
      if (dto.branchId && dto.branchId !== existing.branchId) {
        throw new ForbiddenException('You cannot reassign your own branch.');
      }
      if (dto.isActive === false) {
        throw new ForbiddenException('You cannot deactivate your own account.');
      }
    }

    if (dto.roleId && dto.roleId !== existing.roleId) {
      const targetRole = await this.prisma.role.findUnique({ where: { id: dto.roleId } });
      if (!targetRole) {
        throw new BadRequestException('Selected role does not exist.');
      }
      if (targetRole.name === 'STUDENT') {
        throw new BadRequestException('STUDENT role cannot be assigned to institute staff.');
      }
      if (targetRole.name === 'SUPER_ADMIN' && currentUser?.role !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only SUPER_ADMIN can assign the SUPER_ADMIN role.');
      }
    }

    let resolvedBranchId = existing.branchId;
    if (dto.branchId && dto.branchId.trim() !== existing.branchId) {
      if (currentUser?.role !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only SUPER_ADMIN can transfer staff to another branch.');
      }
      resolvedBranchId = dto.branchId.trim();
      await this.verifyActiveBranch(resolvedBranchId);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
        ...(dto.designation !== undefined
          ? { designation: dto.designation.trim() || null }
          : {}),
        ...(dto.roleId !== undefined ? { roleId: dto.roleId } : {}),
        ...(dto.branchId !== undefined ? { branchId: resolvedBranchId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      select: USER_SAFE_SELECT,
    });

    const branch = await this.verifyActiveBranch(updated.branchId);
    invalidateAuthUserCache(id);
    return {
      ...updated,
      branch,
    };
  }

  async toggleStatus(id: string, branchId: string, currentUser: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });

    if (!user) {
      throw new NotFoundException('Staff member not found.');
    }

    if (user.role?.name === 'STUDENT') {
      throw new ForbiddenException('Student accounts cannot be managed from Staff & Access.');
    }

    if (currentUser?.role !== 'SUPER_ADMIN') {
      if (user.branchId !== currentUser?.branchId && user.branchId !== branchId) {
        throw new ForbiddenException('You cannot modify staff outside your assigned branch.');
      }
    }

    const actorId = currentUser.id || currentUser.sub;
    if (user.id === actorId) {
      throw new ForbiddenException('You cannot deactivate your own account.');
    }

    if (user.role?.name === 'SUPER_ADMIN' && currentUser.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only SUPER_ADMIN can change the status of a SUPER_ADMIN account.',
      );
    }

    const result = await this.prisma.user.update({
      where: { id },
      data: { isActive: !user.isActive },
      select: { id: true, isActive: true },
    });
    invalidateAuthUserCache(id);
    return result;
  }
}
