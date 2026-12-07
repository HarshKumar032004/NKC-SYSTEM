import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateInstituteSettingsDto } from './settings.dto';

const DEFAULT_WORKING_DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
];

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getInstituteSettings(branchId: string) {
    const existing = await this.prisma.instituteSettings.findUnique({
      where: { branchId },
    });
    if (existing) {
      return existing;
    }

    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: {
        id: true,
        name: true,
        code: true,
        email: true,
        contactPhone: true,
        address: true,
        city: true,
        state: true,
        zipCode: true,
      },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found.');
    }

    return this.prisma.instituteSettings.upsert({
      where: { branchId },
      update: {},
      create: {
        branchId,
        displayName: branch.name || 'NKC Institute',
        supportEmail: branch.email || null,
        supportPhone: branch.contactPhone || null,
        address: branch.address || null,
        city: branch.city || null,
        state: branch.state || null,
        pincode: branch.zipCode || null,
        workingDays: DEFAULT_WORKING_DAYS,
        openingTime: '08:00',
        closingTime: '19:00',
        attendanceCutoffTime: '10:30',
        defaultGracePeriodDays: 7,
        receiptPrefix: 'NKC-REC',
        enrollmentPrefix: 'NKC',
        currencyCode: 'INR',
        lowStockDefaultThreshold: 10,
      },
    });
  }

  async updateInstituteSettings(
    branchId: string,
    dto: UpdateInstituteSettingsDto,
    user: { id?: string; role?: string; branchId?: string },
  ) {
    if (!user || (user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_ADMIN')) {
      throw new ForbiddenException('Only Branch Admins or Super Admins can modify institute settings.');
    }

    if (user.role !== 'SUPER_ADMIN' && user.branchId && user.branchId !== branchId) {
      throw new ForbiddenException('You cannot modify settings for another branch.');
    }

    const current = await this.getInstituteSettings(branchId);

    const nextOpening = dto.openingTime ?? current.openingTime;
    const nextClosing = dto.closingTime ?? current.closingTime;
    if (nextOpening >= nextClosing) {
      throw new BadRequestException('Opening time must be earlier than closing time.');
    }

    if (dto.displayName !== undefined && !dto.displayName.trim()) {
      throw new BadRequestException('Institute display name cannot be blank.');
    }

    return this.prisma.instituteSettings.update({
      where: { branchId },
      data: {
        ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
        ...(dto.tagline !== undefined ? { tagline: dto.tagline } : {}),
        ...(dto.supportEmail !== undefined ? { supportEmail: dto.supportEmail } : {}),
        ...(dto.supportPhone !== undefined ? { supportPhone: dto.supportPhone } : {}),
        ...(dto.website !== undefined ? { website: dto.website } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.city !== undefined ? { city: dto.city } : {}),
        ...(dto.state !== undefined ? { state: dto.state } : {}),
        ...(dto.pincode !== undefined ? { pincode: dto.pincode } : {}),
        ...(dto.workingDays !== undefined ? { workingDays: dto.workingDays } : {}),
        ...(dto.openingTime !== undefined ? { openingTime: dto.openingTime } : {}),
        ...(dto.closingTime !== undefined ? { closingTime: dto.closingTime } : {}),
        ...(dto.attendanceCutoffTime !== undefined
          ? { attendanceCutoffTime: dto.attendanceCutoffTime }
          : {}),
        ...(dto.defaultGracePeriodDays !== undefined
          ? { defaultGracePeriodDays: dto.defaultGracePeriodDays }
          : {}),
        ...(dto.receiptPrefix !== undefined
          ? { receiptPrefix: dto.receiptPrefix.trim() || 'NKC-REC' }
          : {}),
        ...(dto.enrollmentPrefix !== undefined
          ? { enrollmentPrefix: dto.enrollmentPrefix.trim() || 'NKC' }
          : {}),
        ...(dto.currencyCode !== undefined
          ? { currencyCode: dto.currencyCode.trim().toUpperCase() || 'INR' }
          : {}),
        ...(dto.lowStockDefaultThreshold !== undefined
          ? { lowStockDefaultThreshold: dto.lowStockDefaultThreshold }
          : {}),
      },
    });
  }
}
