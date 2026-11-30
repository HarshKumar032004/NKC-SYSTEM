'use client';

import Link from 'next/link';
import { Loader2, MoreHorizontal } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';

import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state-patterns';

export interface StudentEnrollment {
  id: string;
  status: string;
  batch?: {
    id: string;
    name: string;
  } | null;
}

export interface StudentListItem {
  id: string;
  enrollmentNumber: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  status: string;
  createdAt: string;
  enrollments?: StudentEnrollment[];
}

export interface StudentListProps {
  students: StudentListItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  fetchNextPage?: () => void;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
}

function getActiveEnrollment(student: StudentListItem) {
  return (
    student.enrollments?.find((enrollment) => enrollment.status === 'ACTIVE') ??
    student.enrollments?.[0]
  );
}

function formatJoinedDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function StudentIdentity({ student }: { student: StudentListItem }) {
  const secondaryIdentity = student.phone || student.email;

  return (
    <div className="min-w-[14rem]">
      <Link
        href={`/students/${student.id}`}
        className="font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
      >
        {student.firstName} {student.lastName}
      </Link>
      {secondaryIdentity ? (
        <p className="mt-0.5 max-w-[18rem] truncate text-xs text-content-muted">
          {secondaryIdentity}
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-content-subtle">No contact details</p>
      )}
    </div>
  );
}

function StudentActions({
  student,
  mobile = false,
}: {
  student: StudentListItem;
  mobile?: boolean;
}) {
  const studentName = `${student.firstName} ${student.lastName}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={mobile ? 'icon' : 'icon-sm'}
          aria-label={`Actions for ${studentName}`}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Student actions</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link href={`/students/${student.id}`}>View profile</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/students/${student.id}/edit`}>Edit details</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StudentTable({
  students,
  isLoading,
  isError,
  onRetry,
  emptyState,
}: {
  students: StudentListItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  emptyState: ReactNode;
}) {
  const columns = useMemo<ColumnDef<StudentListItem>[]>(
    () => [
      {
        id: 'student',
        accessorFn: (row) => `${row.firstName} ${row.lastName}`,
        header: 'Student',
        cell: ({ row }) => <StudentIdentity student={row.original} />,
      },
      {
        accessorKey: 'enrollmentNumber',
        header: 'Enrollment',
        cell: ({ row }) => (
          <span className="numeric whitespace-nowrap font-medium text-foreground">
            {row.original.enrollmentNumber}
          </span>
        ),
      },
      {
        id: 'batch',
        header: 'Active batch',
        cell: ({ row }) => {
          const enrollment = getActiveEnrollment(row.original);
          const batchName = enrollment?.batch?.name;
          return batchName ? (
            <Badge variant="outline" className="max-w-[10rem] truncate font-medium">
              {batchName}
            </Badge>
          ) : (
            <span className="text-content-subtle">Not assigned</span>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Student status',
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            <StatusBadge status={row.original.status} />
          </span>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: 'Joined',
        cell: ({ row }) => (
          <time dateTime={row.original.createdAt} className="whitespace-nowrap text-content-muted">
            {formatJoinedDate(row.original.createdAt)}
          </time>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          return (
            <div className="flex justify-end">
              <StudentActions student={row.original} />
            </div>
          );
        },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: students,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <DataTable
      table={table}
      caption="Students"
      isLoading={isLoading}
      loadingRows={7}
      errorState={
        isError ? (
          <ErrorState
            title="Failed to load students"
            description="There was an error fetching the student list."
            onRetry={onRetry}
            className="border-0"
          />
        ) : undefined
      }
      emptyState={emptyState}
    />
  );
}

function StudentMobileItem({ student }: { student: StudentListItem }) {
  const activeEnrollment = getActiveEnrollment(student);
  const batchName = activeEnrollment?.batch?.name;
  const studentName = `${student.firstName} ${student.lastName}`;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <Link
            href={`/students/${student.id}`}
            className="block break-words text-base font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
          >
            {studentName}
          </Link>
          <p className="mt-1 break-words text-xs text-content-muted">
            <span className="sr-only">Enrollment number: </span>
            {student.enrollmentNumber}
          </p>
        </div>
        <div className="shrink-0">
          <StudentActions student={student} mobile />
        </div>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={student.status} />
          {batchName ? (
            <Badge
              variant="outline"
              className="max-w-full whitespace-normal break-words font-medium"
            >
              {batchName}
            </Badge>
          ) : (
            <span className="text-sm text-content-subtle">No active batch</span>
          )}
        </div>

        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {student.phone ? (
            <div className="min-w-0">
              <dt className="text-xs text-content-subtle">Phone</dt>
              <dd className="min-w-0 break-words text-content-muted">
                <a
                  href={`tel:${student.phone}`}
                  className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                >
                  {student.phone}
                </a>
              </dd>
            </div>
          ) : null}
          {student.email ? (
            <div className="min-w-0">
              <dt className="text-xs text-content-subtle">Email</dt>
              <dd className="min-w-0 break-words text-content-muted">
                <a
                  href={`mailto:${student.email}`}
                  className="break-words underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                >
                  {student.email}
                </a>
              </dd>
            </div>
          ) : null}
          {!student.phone && !student.email ? (
            <div>
              <dt className="text-xs text-content-subtle">Contact</dt>
              <dd className="text-content-muted">No contact details</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-content-subtle">Joined</dt>
            <dd className="text-content-muted">
              <time dateTime={student.createdAt}>{formatJoinedDate(student.createdAt)}</time>
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

export function StudentMobileList({
  students,
  isLoading,
  isError,
  onRetry,
  emptyState,
}: {
  students: StudentListItem[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  emptyState: ReactNode;
}) {
  if (isLoading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="space-y-3">
        {Array.from({ length: 5 }).map((_, index) => (
          <Card key={index} aria-hidden="true" className="space-y-4 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
            </div>
            <div className="border-t border-border pt-3">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-28" />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            </div>
          </Card>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Failed to load students"
        description="There was an error fetching the student list."
        onRetry={onRetry}
        className="border-0"
      />
    );
  }

  if (students.length === 0) {
    return emptyState;
  }

  return (
    <ul aria-label="Student records" className="space-y-3">
      {students.map((student) => (
        <li key={student.id}>
          <StudentMobileItem student={student} />
        </li>
      ))}
    </ul>
  );
}

export function StudentList({
  students,
  isLoading,
  isError,
  onRetry,
  hasActiveFilters,
  onClearFilters,
  fetchNextPage,
  hasNextPage,
  isFetchingNextPage,
}: StudentListProps) {
  const emptyState = hasActiveFilters ? (
    <EmptyState
      type="search"
      title="No students match these filters"
      description="Try adjusting your search or filter criteria."
      action={{ label: 'Clear filters', onClick: onClearFilters }}
      className="border-0 py-14"
    />
  ) : (
    <EmptyState
      type="students"
      action={{ label: 'Add student', href: '/students/new' }}
      className="border-0 py-14"
    />
  );

  return (
    <section aria-labelledby="students-list-heading">
      <h2 id="students-list-heading" className="sr-only">
        Student records
      </h2>
      <div className="hidden lg:block">
        <StudentTable
          students={students}
          isLoading={isLoading}
          isError={isError}
          onRetry={onRetry}
          emptyState={emptyState}
        />
      </div>
      <div className="lg:hidden">
        <StudentMobileList
          students={students}
          isLoading={isLoading}
          isError={isError}
          onRetry={onRetry}
          emptyState={emptyState}
        />
      </div>
      {hasNextPage && fetchNextPage && (
        <div className="mt-4 flex justify-center pb-8">
          <Button
            variant="outline"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                Loading more...
              </>
            ) : (
              'Load more'
            )}
          </Button>
        </div>
      )}
    </section>
  );
}
