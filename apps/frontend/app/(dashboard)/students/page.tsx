'use client';

import { Suspense, useCallback, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Filter, GraduationCap, Layers, Loader2, Plus, UserCheck, Users, X } from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useCourses } from '@/lib/hooks/use-courses';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataTableFilter } from '@/components/ui/data-table-filter';
import { PageHeader } from '@/components/ui/page-header';
import { cn } from '@/lib/utils';
import { StudentList, type StudentListItem } from './components/student-list';
import StudentsLoading from './loading';

const FILTER_KEYS = ['search', 'status', 'sessionId', 'courseId', 'batchId', 'isHosteler', 'feeStatus'] as const;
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

  const sessionId = params.get('sessionId');
  if (sessionId) {
    if (!UUID_PATTERN.test(sessionId)) {
      invalidKeys.push('sessionId');
    } else {
      filters.sessionId = sessionId;
    }
  } else if (sessionId !== null) {
    invalidKeys.push('sessionId');
  }

  const courseId = params.get('courseId');
  if (courseId) {
    if (!UUID_PATTERN.test(courseId)) {
      invalidKeys.push('courseId');
    } else {
      filters.courseId = courseId;
    }
  } else if (courseId !== null) {
    invalidKeys.push('courseId');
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

  const { allSessions } = useAcademicSessions();
  const { courses } = useCourses();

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
    staleTime: 5 * 60 * 1000,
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
    placeholderData: keepPreviousData,
  });

  const students = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data],
  );

  const summaryStats = useMemo(() => {
    const enrolled = students.filter((s) => s.status === 'ENROLLED').length;
    const batchAssigned = students.filter((s) =>
      s.enrollments?.some((e) => e.status === 'ACTIVE' && e.batch?.name)
    ).length;
    const activeFilterCount = Object.keys(filters).length;
    return {
      loaded: students.length,
      enrolled,
      batchAssigned,
      activeFilterCount,
    };
  }, [students, filters]);

  const filterOptions = useMemo(
    () => [
      {
        id: 'sessionId',
        label: 'Academic Session',
        options: allSessions.map((session) => ({
          label: `${session.name}${session.isCurrent ? ' (Current)' : ''}`,
          value: session.id,
        })),
      },
      {
        id: 'courseId',
        label: 'Course',
        options: courses.map((course) => ({ label: course.name, value: course.id })),
      },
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
    [allSessions, batches, courses],
  );

  const clearFilters = useCallback(() => replaceFilterUrl({}), [replaceFilterUrl]);
  const hasActiveFilters = Object.keys(filters).length > 0;

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Students"
        description="Search, filter, and manage student enrollments and academic records."
      >
        <div className="flex items-center gap-2.5">
          {isFetching && !isLoading && (
            <Loader2
              className="h-4 w-4 animate-spin text-muted-foreground"
              aria-label="Refreshing student list"
            />
          )}
          <Button asChild size="sm">
            <Link href="/students/new" prefetch={false}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Enroll Student
            </Link>
          </Button>
        </div>
      </PageHeader>

      {/* ── SUMMARY STRIP ── */}
      <section aria-label="Directory summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Loaded Students',
            value: summaryStats.loaded.toLocaleString('en-IN'),
            icon: Users,
            tone: 'border-primary/20 bg-primary-subtle text-primary',
          },
          {
            label: 'Enrolled Status',
            value: summaryStats.enrolled.toLocaleString('en-IN'),
            icon: UserCheck,
            tone: 'border-success/20 bg-success-subtle text-success',
          },
          {
            label: 'Batch Assigned',
            value: summaryStats.batchAssigned.toLocaleString('en-IN'),
            icon: GraduationCap,
            tone: 'border-info/20 bg-info-subtle text-info',
          },
          {
            label: 'Active Batches',
            value: batches.length.toLocaleString('en-IN'),
            icon: Layers,
            tone: 'border-amber-500/25 bg-highlight-subtle text-highlight',
          },
        ].map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="min-w-0 overflow-hidden">
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
                <p className="numeric mt-1 text-xl font-semibold tracking-tight text-foreground">
                  {value}
                </p>
              </div>
              <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border', tone)}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* ── REFINED FILTER TOOLBAR ── */}
      <section
        aria-label="Student list filters"
        className="rounded-xl border border-border bg-card p-3.5 shadow-xs sm:p-4"
      >
        <div className="[&>div]:mb-0">
          <DataTableFilter
            searchPlaceholder="Search students by name, email, or enrollment ID…"
            filters={filterOptions}
            values={filters}
            onFilterChange={replaceFilterUrl}
            onImmediateFilterChange={replaceFilterUrl}
          />
        </div>
        {hasActiveFilters && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <Filter className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>Active filters:</span>
              {Object.entries(filters).map(([key, val]) => {
                const displayValue =
                  key === 'batchId'
                    ? (batches.find((b) => b.id === val)?.name ?? val)
                    : key === 'sessionId'
                      ? (allSessions.find((s) => s.id === val)?.name ?? val)
                      : key === 'courseId'
                        ? (courses.find((c) => c.id === val)?.name ?? val)
                        : val;
                return (
                  <Badge key={key} variant="primary" className="text-[10px]">
                    {key}: {displayValue}
                  </Badge>
                );
              })}
            </div>
            <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 text-xs">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </Button>
          </div>
        )}
      </section>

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
    <Suspense fallback={<StudentsLoading />}>
      <StudentsPageContent />
    </Suspense>
  );
}
