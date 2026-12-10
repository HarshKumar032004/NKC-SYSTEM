'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BranchResponse } from '@nkc/shared-types';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export function useBranches(options?: {
  activeOnly?: boolean;
  enabled?: boolean;
}) {
  const user = useAuthStore((s) => s.user);
  const callerEnabled = options?.enabled ?? true;
  const activeOnly = options?.activeOnly ?? true;

  const query = useQuery<BranchResponse[]>({
    queryKey: ['branches'],
    queryFn: async () => {
      const { data } = await apiClient.get<BranchResponse[]>('/branches');
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && callerEnabled),
    staleTime: 5 * 60 * 1000,
  });

  const branches = useMemo(() => {
    const all = query.data ?? [];
    if (!activeOnly) return all;
    return all.filter((b) => b.isActive !== false);
  }, [query.data, activeOnly]);

  return {
    branches,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}
