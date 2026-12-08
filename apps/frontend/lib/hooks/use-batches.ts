'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export interface BatchOptionRecord {
  id: string;
  branchId?: string;
  name: string;
  code?: string | null;
  sessionId?: string | null;
  capacity?: number | null;
  isActive?: boolean;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  _count?: { enrollments?: number };
}

export function useBatches<T extends BatchOptionRecord = BatchOptionRecord>(options?: {
  activeOnly?: boolean;
  sessionId?: string | null;
  enabled?: boolean;
}) {
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';
  const callerEnabled = options?.enabled ?? true;

  const query = useQuery<T[]>({
    queryKey: ['batches', effectiveBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<T[]>('/operations/batches', {
        params: effectiveBranchId ? { branchId: effectiveBranchId } : undefined,
      });
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && (user.role !== 'SUPER_ADMIN' || effectiveBranchId) && callerEnabled),
    staleTime: 5 * 60 * 1000,
  });

  const allBatches = useMemo(() => query.data ?? [], [query.data]);

  const batches = useMemo(() => {
    return allBatches.filter((batch) => {
      if (options?.activeOnly && batch.isActive === false) return false;
      if (
        options?.sessionId &&
        options.sessionId !== 'ALL' &&
        batch.sessionId &&
        batch.sessionId !== options.sessionId
      ) {
        return false;
      }
      return true;
    });
  }, [allBatches, options?.activeOnly, options?.sessionId]);

  return {
    batches,
    allBatches,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
