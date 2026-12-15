import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateBranchDto, UpdateBranchDto } from '@nkc/shared-types';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../redis/redis.module';
import { tenantAls } from '../../common/tenant/tenant.context';
import {
  invalidateActiveBranchCache,
  invalidateAuthBranchCache,
} from '../../common/cache/hot-lookup-cache';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);
  static readonly CACHE_PREFIX = 'branches:list:';
  static readonly CACHE_TTL = 60; // 60 seconds

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
  ) {}

  private async runWithGlobalRlsContext<T>(fn: () => Promise<T>): Promise<T> {
    const current = tenantAls.getStore();
    return tenantAls.run(
      {
        branchId: undefined,
        bypassRls: true,
        requestId: current?.requestId,
      },
      async () => await fn(),
    );
  }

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

  private async findBranchByCode(code: string): Promise<{ id: string } | null> {
    const branchDelegate = this.prisma.branch as any;
    if (typeof branchDelegate.findFirst === 'function') {
      return branchDelegate.findFirst({
        where: { code: { equals: code, mode: 'insensitive' } },
        select: { id: true },
      });
    }
    return branchDelegate.findUnique({
      where: { code },
      select: { id: true },
    });
  }

  private async findBranchByName(name: string): Promise<{ id: string } | null> {
    const branchDelegate = this.prisma.branch as any;
    if (typeof branchDelegate.findFirst === 'function') {
      return branchDelegate.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
    }
    return null;
  }

  async create(createBranchDto: CreateBranchDto) {
    const normalizedCode = createBranchDto.code.trim();
    const normalizedName = createBranchDto.name.trim();

    const created = await this.runWithGlobalRlsContext(async () => {
      const existingByCode = await this.findBranchByCode(normalizedCode);
      if (existingByCode) {
        throw new ConflictException(`A branch with code '${normalizedCode}' already exists.`);
      }

      const existingByName = await this.findBranchByName(normalizedName);
      if (existingByName) {
        throw new ConflictException(`A branch named '${normalizedName}' already exists.`);
      }

      const createBranchWithSession = async (tx: any) => {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT set_config('app.bypass_rls', 'true', true)`;
        }

        const branch = await tx.branch.create({
          data: {
            name: normalizedName,
            receiptDisplayName: createBranchDto.receiptDisplayName ?? null,
            academicLevel: createBranchDto.academicLevel ?? 'SENIOR',
            code: normalizedCode,
            address: createBranchDto.address.trim(),
            contactPhone: createBranchDto.contactPhone.trim(),
            email: createBranchDto.email ?? null,
            city: createBranchDto.city ?? null,
            state: createBranchDto.state ?? null,
            zipCode: createBranchDto.zipCode ?? null,
            managerName: createBranchDto.managerName ?? null,
            hostelFee: createBranchDto.hostelFee,
            messFee: createBranchDto.messFee,
            isActive: createBranchDto.isActive,
          },
        });

        // Scope subsequent tenant-owned writes inside the same transaction to the newly created branch
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT set_config('app.current_branch_id', ${branch.id}, true)`;
        }

        // Automatically provision the default current academic session for newly created branches
        if (tx.academicSession && typeof tx.academicSession.create === 'function') {
          await tx.academicSession.create({
            data: {
              branchId: branch.id,
              name: '2026-27',
              startDate: new Date('2026-04-01T00:00:00.000Z'),
              endDate: new Date('2027-03-31T00:00:00.000Z'),
              isCurrent: true,
              isActive: true,
            },
          });
        }

        return branch;
      };

      return typeof (this.prisma as any).$transaction === 'function'
        ? (this.prisma as any).$transaction((tx: any) => createBranchWithSession(tx))
        : createBranchWithSession(this.prisma);
    });

    invalidateActiveBranchCache(created.id);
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

    const executeQuery = async () =>
      await this.prisma.branch.findMany({
        where: {
          id: userRole === 'SUPER_ADMIN' ? undefined : userBranchId,
          isActive: true,
        },
        orderBy: { name: 'asc' },
      });

    const branches =
      userRole === 'SUPER_ADMIN'
        ? await this.runWithGlobalRlsContext(executeQuery)
        : await executeQuery();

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

    const executeQuery = async () =>
      await this.prisma.branch.findUnique({
        where: { id },
      });

    const branch =
      userRole === 'SUPER_ADMIN'
        ? await this.runWithGlobalRlsContext(executeQuery)
        : await executeQuery();

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    return branch;
  }

  async update(id: string, updateBranchDto: UpdateBranchDto) {
    const updated = await this.runWithGlobalRlsContext(async () => {
      const branch = await this.prisma.branch.findUnique({
        where: { id },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }

      if (updateBranchDto.code) {
        const normalizedCode = updateBranchDto.code.trim();
        if (branch.code && normalizedCode.toLowerCase() !== branch.code.toLowerCase()) {
          const existingByCode = await this.findBranchByCode(normalizedCode);
          if (existingByCode && existingByCode.id !== id) {
            throw new ConflictException(`A branch with code '${normalizedCode}' already exists.`);
          }
        }
      }

      if (updateBranchDto.name) {
        const normalizedName = updateBranchDto.name.trim();
        if (branch.name && normalizedName.toLowerCase() !== branch.name.toLowerCase()) {
          const existingByName = await this.findBranchByName(normalizedName);
          if (existingByName && existingByName.id !== id) {
            throw new ConflictException(`A branch named '${normalizedName}' already exists.`);
          }
        }
      }

      return this.prisma.branch.update({
        where: { id },
        data: updateBranchDto,
      });
    });

    invalidateActiveBranchCache(id);
    invalidateAuthBranchCache(id);
    await this.invalidateBranchListCache();
    return updated;
  }

  async remove(id: string) {
    const removed = await this.runWithGlobalRlsContext(async () => {
      const branch = await this.prisma.branch.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }

      return this.prisma.branch.update({
        where: { id },
        data: { isActive: false },
      });
    });

    invalidateActiveBranchCache(id);
    invalidateAuthBranchCache(id);
    await this.invalidateBranchListCache();
    return removed;
  }
}
