'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BankAccountSummary } from '@nkc/shared-types';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export function useBankAccounts(options?: {
  includeInactive?: boolean;
  enabled?: boolean;
}) {
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';
  const callerEnabled = options?.enabled ?? true;
  const includeInactive = options?.includeInactive ?? false;

  const query = useQuery<BankAccountSummary[]>({
    queryKey: ['bank-accounts', effectiveBranchId, includeInactive],
    queryFn: async () => {
      const { data } = await apiClient.get<BankAccountSummary[]>('/bank-accounts', {
        params: {
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
          ...(includeInactive ? { includeInactive: 'true' } : {}),
        },
      });
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && (user.role !== 'SUPER_ADMIN' || effectiveBranchId) && callerEnabled),
    staleTime: 30 * 1000,
  });

  const accounts = useMemo(() => query.data ?? [], [query.data]);

  return {
    accounts,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}
