'use client';

import { Suspense, useCallback, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { Plus, Loader2 } from 'lucide-react';
import { DataTableFilter } from '@/components/ui/data-table-filter';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import { PageHeader } from '@/components/ui/page-header';
import { StudentList, type StudentListItem } from './components/student-list';

const FILTER_KEYS = ['search', 'status', 'batchId', 'isHosteler', 'feeStatus'] as const;
type StudentFilterKey = (typeof FILTER_KEYS)[number];

const STATUS_VALUES = ['ENROLLED', 'SUSPENDED', 'ALUMNI', 'WITHDRAWN'] as const;
const FEE_STATUS_VALUES = ['PAID', 'PENDING', 'OVERDUE'] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface BatchOption {
  id: string;
  name: string;
}

function isAllowedValue(value: string, allowedValues: readonly string[]) {
  return allowedValues.includes(value);
}

function readStudentFilters(
  searchParamsString: string,
  batches: BatchOption[],
  batchesLoaded: boolean,
) {
  const params = new URLSearchParams(searchParamsString);
  const filters: Record<string, string> = {};
  const invalidKeys: StudentFilterKey[] = [];

  const search = params.get('search');
  if (search) {
    filters.search = search;
  } else if (search !== null) {
    invalidKeys.push('search');
  }

  const status = params.get('status');
  if (status && isAllowedValue(status, STATUS_VALUES)) {
    filters.status = status;
  } else if (status !== null) {
    invalidKeys.push('status');
  }

  const batchId = params.get('batchId');
  if (batchId) {
    const belongsToActiveBranch = batches.some((batch) => batch.id === batchId);
    if (!UUID_PATTERN.test(batchId) || (batchesLoaded && !belongsToActiveBranch)) {
      invalidKeys.push('batchId');
    } else {
      filters.batchId = batchId;
    }
  } else if (batchId !== null) {
    invalidKeys.push('batchId');
  }

  const isHosteler = params.get('isHosteler');
  if (isHosteler === 'true' || isHosteler === 'false') {
    filters.isHosteler = isHosteler;
  } else if (isHosteler !== null) {
    invalidKeys.push('isHosteler');
  }

  const feeStatus = params.get('feeStatus');
  if (feeStatus && isAllowedValue(feeStatus, FEE_STATUS_VALUES)) {
    filters.feeStatus = feeStatus;
  } else if (feeStatus !== null) {
    invalidKeys.push('feeStatus');
  }

  return { filters, invalidKeys };
}

function withoutStudentFilters(params: URLSearchParams, nextFilters: Record<string, string>) {
  FILTER_KEYS.forEach((key) => params.delete(key));
  Object.entries(nextFilters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params;
}

function StudentsPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamsString = searchParams.toString();
  const activeBranchId = useAuthStore((state) => state.activeBranchId);

  const {
    data: batches = [],
    isSuccess: batchesLoaded,
    isError: batchesError,
  } = useQuery<BatchOption[]>({
    queryKey: ['batches', activeBranchId],
    queryFn: async ({ signal }) =>
      (
        await apiClient.get('/operations/batches', {
          params: { branchId: activeBranchId },
          signal,
        })
      ).data,
    enabled: !!activeBranchId,
  });

  const { filters, invalidKeys } = useMemo(
    () => readStudentFilters(searchParamsString, batches, batchesLoaded),
    [batches, batchesLoaded, searchParamsString],
  );

  useEffect(() => {
    if (invalidKeys.length === 0) return;

    const params = new URLSearchParams(searchParamsString);
    invalidKeys.forEach((key) => params.delete(key));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [invalidKeys, pathname, router, searchParamsString]);

  const replaceFilterUrl = useCallback(
    (nextFilters: Record<string, string>) => {
      const params = withoutStudentFilters(
        new URLSearchParams(window.location.search),
        nextFilters,
      );
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const waitingForBatchValidation = Boolean(filters.batchId && !batchesLoaded && !batchesError);

  const {
    data,
    isLoading,
    isFetching,
    isFetchingNextPage,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
  } = useInfiniteQuery({
    queryKey: ['students', activeBranchId, filters],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const res = await apiClient.get<{
        data: StudentListItem[];
        meta: { hasMore: boolean; nextCursor: string | null };
      }>('/students', {
        params: {
          branchId: activeBranchId,
          ...filters,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        signal,
      });
      return res.data;
    },
    getNextPageParam: (lastPage) =>
      lastPage.meta?.hasMore ? (lastPage.meta.nextCursor ?? undefined) : undefined,
    enabled: !!activeBranchId && !waitingForBatchValidation,
  });

  const students = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data]
  );

  const filterOptions = useMemo(
    () => [
      {
        id: 'batchId',
        label: 'Batch',
        options: batches.map((batch) => ({ label: batch.name, value: batch.id })),
      },
      {
        id: 'status',
        label: 'Status',
        options: [
          { label: 'Enrolled', value: 'ENROLLED' },
          { label: 'Suspended', value: 'SUSPENDED' },
          { label: 'Alumni', value: 'ALUMNI' },
          { label: 'Withdrawn', value: 'WITHDRAWN' },
        ],
      },
      {
        id: 'isHosteler',
        label: 'Type',
        options: [
          { label: 'Hosteler', value: 'true' },
          { label: 'Day Scholar', value: 'false' },
        ],
      },
      {
        id: 'feeStatus',
        label: 'Fee Status',
        options: [
          { label: 'Paid', value: 'PAID' },
          { label: 'Pending', value: 'PENDING' },
          { label: 'Overdue', value: 'OVERDUE' },
        ],
      },
    ],
    [batches],
  );

  const clearFilters = useCallback(() => replaceFilterUrl({}), [replaceFilterUrl]);

  const hasActiveFilters = Object.keys(filters).length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Students"
        description="Search and manage student records for the active branch."
      >
        <div className="flex items-center gap-2">
          {isFetching && !isLoading && (
            <Loader2
              className="h-4 w-4 animate-spin text-content-muted"
              aria-label="Refreshing student list"
            />
          )}
          <Button asChild>
            <Link href="/students/new" prefetch={false}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add student
            </Link>
          </Button>
        </div>
      </PageHeader>

      <div
        aria-label="Student list filters"
        className="rounded-lg border border-border bg-surface p-3 sm:p-4"
      >
        <DataTableFilter
          searchPlaceholder="Search students by name or ID..."
          filters={filterOptions}
          values={filters}
          onFilterChange={replaceFilterUrl}
          onImmediateFilterChange={replaceFilterUrl}
        />
      </div>

      <StudentList
        students={students}
        isLoading={isLoading || waitingForBatchValidation}
        isError={isError}
        onRetry={refetch}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
        fetchNextPage={fetchNextPage}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
      />
    </div>
  );
}

export default function StudentsPage() {
  return (
    <Suspense fallback={<Loading variant="page" text="Loading students..." />}>
      <StudentsPageContent />
    </Suspense>
  );
}
