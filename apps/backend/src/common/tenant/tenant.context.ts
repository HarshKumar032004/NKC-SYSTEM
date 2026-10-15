import { AsyncLocalStorage } from 'async_hooks';

export interface TenantContext {
  branchId?: string;
  bypassRls?: boolean;
  requestId?: string;
}

export const tenantAls = new AsyncLocalStorage<TenantContext>();
