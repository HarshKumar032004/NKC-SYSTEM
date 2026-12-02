'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export interface AcademicSessionRecord {
  id: string;
  branchId: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export function useAcademicSessions(options?: { activeOnly?: boolean }) {
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';

  const query = useQuery<AcademicSessionRecord[]>({
    queryKey: ['academic-sessions', effectiveBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<AcademicSessionRecord[]>('/operations/sessions');
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && (user.role !== 'SUPER_ADMIN' || effectiveBranchId)),
    staleTime: 5 * 60 * 1000,
  });

  const allSessions = useMemo(() => query.data ?? [], [query.data]);
  const activeSessions = useMemo(
    () => allSessions.filter((s) => s.isActive),
    [allSessions],
  );
  const sessions = useMemo(
    () => (options?.activeOnly ? activeSessions : allSessions),
    [activeSessions, allSessions, options?.activeOnly],
  );
  const currentSession = useMemo(
    () =>
      allSessions.find((s) => s.isCurrent && s.isActive) ??
      allSessions.find((s) => s.isCurrent) ??
      activeSessions[0] ??
      allSessions[0] ??
      null,
    [allSessions, activeSessions],
  );

  return {
    sessions,
    allSessions,
    activeSessions,
    currentSession,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
