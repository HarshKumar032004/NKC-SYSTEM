import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as argon2 from 'argon2';
import { IsEmail, IsOptional, IsString, IsStrongPassword, IsUUID } from 'class-validator';
import { checkPwnedPassword } from '../../utils/pwned-password.util';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { TrimString } from '../../common/dto/trim.decorator';

export class CreateUserDto {
  @TrimString()
  @IsEmail()
  email!: string;

  @IsString()
  @IsStrongPassword(
    {
      minLength: 12,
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

  @IsUUID()
  roleId!: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(branchId: string) {
    return this.prisma.user.findMany({
      where: { branchId },
      include: { role: true },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
  }

  async getRoles() {
    return this.prisma.role.findMany({
      orderBy: { name: 'asc' }
    });
  }

  async create(dto: CreateUserDto, currentUser: JwtPayload) {
    const targetRole = await this.prisma.role.findUnique({ where: { id: dto.roleId } });
    if (!targetRole) {
      throw new BadRequestException('Invalid role ID.');
    }

    if (targetRole.name === 'SUPER_ADMIN' && currentUser?.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only SUPER_ADMIN can assign SUPER_ADMIN role');
    }

    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new BadRequestException('Email already in use.');
    }

    const isPwned = await checkPwnedPassword(dto.password);
    if (isPwned) {
      throw new BadRequestException('This password has been exposed in a data breach. Please choose a different, secure password.');
    }

    if (!dto.branchId) {
      throw new BadRequestException('Branch ID is required.');
    }

    const passwordHash = await argon2.hash(dto.password);
    
    return this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        roleId: dto.roleId,
        branchId: dto.branchId,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        isActive: true,
        createdAt: true,
        role: true,
      }
    });
  }

  async toggleStatus(id: string, branchId: string, currentUser: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!user || user.branchId !== branchId) {
      throw new NotFoundException('User not found');
    }

    const actorId = currentUser.id || currentUser.sub;
    if (user.id === actorId) {
      throw new ForbiddenException('You cannot deactivate your own account');
    }

    if (user.role?.name === 'SUPER_ADMIN' && currentUser.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only SUPER_ADMIN can change the status of a SUPER_ADMIN account');
    }

    return this.prisma.user.update({
      where: { id },
      data: { isActive: !user.isActive },
      select: { id: true, isActive: true }
    });
  }
}
