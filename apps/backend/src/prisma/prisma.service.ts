import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { tenantAls } from '../common/tenant/tenant.context';
import { maskPii } from '../utils/mask-pii.util';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    // In Prisma v5+, $on('query') was removed. Slow-query logging is now
    // handled directly inside the $extends query interceptor below.
    super({
      log: [
        { level: 'error', emit: 'stdout' },
        { level: 'warn', emit: 'stdout' },
      ],
    });

    // Capture the instance so we can use it inside the extension
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const prismaInstance = this;
    const logger = this.logger;
    const isDev = process.env.NODE_ENV !== 'production';
    const initializedItxIds = new Set<string>();

    const extended = this.$extends({
      query: {
        $allModels: {
          async $allOperations(params: any) {
            const { args, query, __internalParams } = params;
            const context = tenantAls.getStore();

            const executeWithContext = async () => {
              if (context?.branchId || context?.bypassRls) {
                const configs: Prisma.PrismaPromise<any>[] = [];
                if (context.branchId) {
                  configs.push(
                    prismaInstance.$queryRaw`SELECT set_config('app.current_branch_id', ${context.branchId}, true)`
                  );
                }
                if (context.bypassRls) {
                  configs.push(
                    prismaInstance.$queryRaw`SELECT set_config('app.bypass_rls', 'true', true)`
                  );
                }

                // If executing within an active interactive transaction, set config once per transaction
                const itxId = __internalParams?.transaction?.id;
                if (__internalParams?.transaction) {
                  if (!itxId || !initializedItxIds.has(itxId)) {
                    for (const config of configs) {
                      await (config as any).requestTransaction(__internalParams.transaction);
                    }
                    if (itxId) {
                      initializedItxIds.add(itxId);
                      if (initializedItxIds.size > 2000) {
                        initializedItxIds.clear();
                      }
                    }
                  }
                  return query(args);
                }

                // Otherwise, execute configs and query in the same transaction
                const results = await prismaInstance.$transaction([...configs, query(args)]);
                return results[results.length - 1];
              }

              return query(args);
            };

            // Slow-query logging (replaces the removed $on('query') API)
            if (isDev) {
              const start = Date.now();
              const result = await executeWithContext();
              const duration = Date.now() - start;
              if (duration > 1000) {
                logger.warn(`Slow query (${duration}ms)`);
              }
              return result;
            }

            return executeWithContext();
          },
        },
        auditLog: {
          async $allOperations({ operation, args, query }) {
            // Apply PII masking from the core for create/update operations
            if ((operation === 'create' || operation === 'update') && args.data) {
              const data = args.data as any;

              if (data.oldData) {
                try {
                  const parsed = typeof data.oldData === 'string' ? JSON.parse(data.oldData) : data.oldData;
                  data.oldData = JSON.stringify(maskPii(parsed));
                } catch (e) {
                  // Ignore parse errors
                }
              }

              if (data.newData) {
                try {
                  const parsed = typeof data.newData === 'string' ? JSON.parse(data.newData) : data.newData;
                  data.newData = JSON.stringify(maskPii(parsed));
                } catch (e) {
                  // Ignore parse errors
                }
              }
            }
            return query(args);
          },
        },
      },
    });

    return extended as unknown as this;
  }

  /**
   * Executes a callback inside an interactive transaction with PostgreSQL RLS
   * context variables (`app.current_branch_id`, `app.bypass_rls`) applied from
   * `tenantAls` so standalone raw SQL queries enforce tenant isolation.
   */
  async withTenantTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const context = tenantAls.getStore();
    return this.$transaction(async (tx) => {
      if (context?.branchId) {
        await tx.$queryRaw`SELECT set_config('app.current_branch_id', ${context.branchId}, true)`;
      }
      if (context?.bypassRls) {
        await tx.$queryRaw`SELECT set_config('app.bypass_rls', 'true', true)`;
      }
      return fn(tx);
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('✅ Prisma connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Prisma disconnected');
  }
}
