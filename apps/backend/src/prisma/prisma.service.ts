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
    const initializedItxPromises = new Map<string, Promise<void>>();

    const extended = this.$extends({
      query: {
        $allModels: {
          async $allOperations(params: any) {
            const { args, query, __internalParams } = params;
            const context = tenantAls.getStore();

            const executeWithContext = async () => {
              if (context?.branchId || context?.bypassRls !== undefined) {
                const branchSetting = context.branchId ?? '';
                const bypassSetting = context.bypassRls ? 'true' : 'false';
                const configs: Prisma.PrismaPromise<any>[] = [
                  prismaInstance.$queryRaw`SELECT set_config('app.current_branch_id', ${branchSetting}, true)`,
                  prismaInstance.$queryRaw`SELECT set_config('app.bypass_rls', ${bypassSetting}, true)`,
                ];

                // If executing within an active interactive transaction, initialize GUCs atomically once per tx
                const itxId = __internalParams?.transaction?.id;
                if (__internalParams?.transaction) {
                  if (itxId) {
                    let initPromise = initializedItxPromises.get(itxId);
                    if (!initPromise) {
                      initPromise = (async () => {
                        for (const config of configs) {
                          await (config as any).requestTransaction(__internalParams.transaction);
                        }
                      })().catch((err) => {
                        initializedItxPromises.delete(itxId);
                        throw err;
                      });
                      if (initializedItxPromises.size > 2000) {
                        initializedItxPromises.clear();
                      }
                      initializedItxPromises.set(itxId, initPromise);
                    }
                    await initPromise;
                  } else {
                    for (const config of configs) {
                      await (config as any).requestTransaction(__internalParams.transaction);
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
      await tx.$queryRaw`SELECT set_config('app.current_branch_id', ${context?.branchId ?? ''}, true)`;
      await tx.$queryRaw`SELECT set_config('app.bypass_rls', ${context?.bypassRls ? 'true' : 'false'}, true)`;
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
