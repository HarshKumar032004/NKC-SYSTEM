import { Injectable, NotFoundException, BadRequestException, Inject, Optional, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateBranchDto, UpdateBranchDto } from '@nkc/shared-types';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../redis/redis.module';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);
  static readonly CACHE_PREFIX = 'branches:list:';
  static readonly CACHE_TTL = 60; // 60 seconds

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
  ) {}

  private getListCacheKey(userRole: string, userBranchId?: string): string {
    return `${BranchesService.CACHE_PREFIX}${userRole}:${userBranchId || 'global'}`;
  }

  async invalidateBranchListCache(): Promise<void> {
    if (!this.redis) return;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          `${BranchesService.CACHE_PREFIX}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redis.del(...keys);
        }
      } while (cursor !== '0');
    } catch (err: any) {
      this.logger.warn(`Failed to invalidate branch list cache: ${err?.message}`);
    }
  }

  async create(createBranchDto: CreateBranchDto) {
    const existing = await this.prisma.branch.findUnique({
      where: { code: createBranchDto.code },
      select: { id: true },
    });

    if (existing) {
      throw new BadRequestException('Branch with this code already exists');
    }

    const createBranchWithSession = async (tx: any) => {
      const created = await tx.branch.create({
        data: {
          name: createBranchDto.name,
          code: createBranchDto.code,
          address: createBranchDto.address,
          contactPhone: createBranchDto.contactPhone,
          email: createBranchDto.email,
          city: createBranchDto.city,
          state: createBranchDto.state,
          zipCode: createBranchDto.zipCode,
          managerName: createBranchDto.managerName,
          hostelFee: createBranchDto.hostelFee,
          messFee: createBranchDto.messFee,
          isActive: createBranchDto.isActive,
        },
      });

      // Automatically provision the default current academic session for newly created branches
      if (tx.academicSession && typeof tx.academicSession.create === 'function') {
        await tx.academicSession.create({
          data: {
            branchId: created.id,
            name: '2026-27',
            startDate: new Date('2026-04-01T00:00:00.000Z'),
            endDate: new Date('2027-03-31T00:00:00.000Z'),
            isCurrent: true,
            isActive: true,
          },
        });
      }

      return created;
    };

    const created =
      typeof (this.prisma as any).$transaction === 'function'
        ? await (this.prisma as any).$transaction((tx: any) => createBranchWithSession(tx))
        : await createBranchWithSession(this.prisma);

    await this.invalidateBranchListCache();
    return created;
  }

  async findAll(userRole: string, userBranchId: string) {
    if (userRole !== 'SUPER_ADMIN' && !userBranchId) {
      return [];
    }

    const cacheKey = this.getListCacheKey(userRole, userBranchId);
    if (this.redis) {
      try {
        const cached = await this.redis.get(cacheKey);
        if (cached) {
          return JSON.parse(cached);
        }
      } catch (err: any) {
        this.logger.warn(`Redis branch cache read error: ${err?.message}`);
      }
    }

    const branches = await this.prisma.branch.findMany({
      where: {
        id: userRole === 'SUPER_ADMIN' ? undefined : userBranchId,
        isActive: true,
      },
      orderBy: { name: 'asc' },
    });

    if (this.redis) {
      try {
        await this.redis.set(cacheKey, JSON.stringify(branches), 'EX', BranchesService.CACHE_TTL);
      } catch (err: any) {
        this.logger.warn(`Redis branch cache write error: ${err?.message}`);
      }
    }

    return branches;
  }

  async findOne(id: string, userRole: string, userBranchId: string) {
    if (userRole !== 'SUPER_ADMIN' && id !== userBranchId) {
      throw new NotFoundException('Branch not found or access denied');
    }

    const branch = await this.prisma.branch.findUnique({
      where: { id },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    return branch;
  }

  async update(id: string, updateBranchDto: UpdateBranchDto) {
    // Check existence
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      select: { id: true, code: true },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    // Code uniqueness if code is updated
    if (updateBranchDto.code && updateBranchDto.code !== branch.code) {
      const existing = await this.prisma.branch.findUnique({
        where: { code: updateBranchDto.code },
        select: { id: true },
      });
      if (existing) {
        throw new BadRequestException('Branch with this code already exists');
      }
    }

    const updated = await this.prisma.branch.update({
      where: { id },
      data: updateBranchDto,
    });

    await this.invalidateBranchListCache();
    return updated;
  }

  async remove(id: string) {
    // Implement soft delete by setting isActive to false
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    const removed = await this.prisma.branch.update({
      where: { id },
      data: { isActive: false },
    });

    await this.invalidateBranchListCache();
    return removed;
  }
}
