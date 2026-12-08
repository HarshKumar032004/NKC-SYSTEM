'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';

export interface RoomOptionRecord {
  id: string;
  branchId?: string;
  name: string;
  capacity?: number;
  roomType?: string;
  floor?: string | null;
  building?: string | null;
  facilities?: string[];
  isActive?: boolean;
  isArchived?: boolean;
}

export function useRooms<T extends RoomOptionRecord = RoomOptionRecord>(options?: {
  activeOnly?: boolean;
  enabled?: boolean;
}) {
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';
  const callerEnabled = options?.enabled ?? true;

  const query = useQuery<T[]>({
    queryKey: ['rooms', effectiveBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<T[]>('/operations/rooms', {
        params: effectiveBranchId ? { branchId: effectiveBranchId } : undefined,
      });
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(user && (user.role !== 'SUPER_ADMIN' || effectiveBranchId) && callerEnabled),
    staleTime: 5 * 60 * 1000,
  });

  const allRooms = useMemo(() => query.data ?? [], [query.data]);

  const rooms = useMemo(() => {
    if (!options?.activeOnly) return allRooms;
    return allRooms.filter((r) => r.isActive !== false && !r.isArchived);
  }, [allRooms, options?.activeOnly]);

  return {
    rooms,
    allRooms,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
