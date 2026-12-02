'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export interface CourseRecord {
  id: string;
  branchId: string;
  name: string;
  code: string;
  semester?: number;
  baseFee?: number | string | null;
  isActive?: boolean;
}

export function useCourses() {
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';

  const query = useQuery<CourseRecord[]>({
    queryKey: ['courses', effectiveBranchId || 'all'],
    queryFn: async () => {
      const { data } = await apiClient.get<CourseRecord[]>('/operations/courses');
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && (user.role !== 'SUPER_ADMIN' || effectiveBranchId)),
    staleTime: 5 * 60 * 1000,
  });

  const courses = useMemo(() => query.data ?? [], [query.data]);

  return {
    courses,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}
