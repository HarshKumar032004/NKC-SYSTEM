'use client';

import Link from 'next/link';
import { CreditCard, Eye, Loader2, MoreHorizontal, Pencil } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
  city?: string | null;
  state?: string | null;
  address?: string | null;
  category?: string | null;
  photoUrl?: string | null;
  status: string;
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  hasPreviousSessionDues?: boolean;
  previousSessionDueAmount?: number;
  previousSessionDueBreakdown?: Array<{
    sessionId: string | null;
    sessionName: string;
    pendingAmount: number;
    overdueCount: number;
  }>;
  totalCombinedDueAmount?: number;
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

function getStudentInitials(firstName: string, lastName: string) {
  const first = firstName?.trim().charAt(0) ?? '';
  const last = lastName?.trim().charAt(0) ?? '';
  return `${first}${last}`.toUpperCase() || 'S';
}

function formatJoinedDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function StudentIdentity({ student }: { student: StudentListItem }) {
  const fullName = `${student.firstName} ${student.lastName}`;
  const hasPhoto = Boolean(student.photoUrl && !student.photoUrl.includes('MASKED'));

  return (
    <div className="flex min-w-[14rem] items-center gap-3">
      <Avatar className="h-9 w-9 shrink-0 rounded-lg border border-border">
        {hasPhoto ? <AvatarImage src={student.photoUrl ?? undefined} alt={fullName} /> : null}
        <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
          {getStudentInitials(student.firstName, student.lastName)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <Link
          href={`/students/${student.id}`}
          className="block truncate font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {fullName}
        </Link>
        <p className="numeric mt-0.5 truncate text-xs text-muted-foreground">
          {student.enrollmentNumber}
        </p>
      </div>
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
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>Student actions</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`/students/${student.id}`}>
            <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            View profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/students/${student.id}/edit`}>
            <Pencil className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Edit details
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/fees/${student.id}`}>
            <CreditCard className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Fee ledger
          </Link>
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
        id: 'contact',
        header: 'Contact',
        cell: ({ row }) => (
          <div className="min-w-[10rem]">
            {row.original.phone ? (
              <p className="numeric whitespace-nowrap text-sm text-foreground">
                {row.original.phone}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">No phone</p>
            )}
            {row.original.email && (
              <p className="max-w-[13rem] truncate text-xs text-muted-foreground">
                {row.original.email}
              </p>
            )}
            {(row.original.city || row.original.state || row.original.address) && (
              <p className="max-w-[13rem] truncate text-xs text-muted-foreground">
                {[row.original.city, row.original.state].filter(Boolean).join(', ') ||
                  row.original.address}
              </p>
            )}
          </div>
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
            <span className="text-xs text-muted-foreground">Not assigned</span>
          );
        },
      },
      {
        id: 'academicSession',
        header: 'Academic Session',
        cell: ({ row }) => {
          const sessionName = row.original.session?.name;
          if (!sessionName) {
            return <span className="text-xs text-muted-foreground">Unassigned</span>;
          }
          return (
            <Badge variant={row.original.session?.isCurrent ? 'default' : 'outline'} className="numeric">
              {sessionName}
            </Badge>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const prevDue = row.original.previousSessionDueAmount ?? 0;
          const prevSessions = (row.original.previousSessionDueBreakdown ?? [])
            .map((b) => `${b.sessionName}: ₹${(b.pendingAmount / 100).toLocaleString('en-IN')}`)
            .join(', ');
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap">
                <StatusBadge status={row.original.status} />
              </span>
              {row.original.hasPreviousSessionDues && prevDue > 0 && (
                <Link
                  href={`/fees/${row.original.id}`}
                  title={prevSessions || 'Previous session pending balance'}
                  className="numeric inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  Prev. Due ₹{(prevDue / 100).toLocaleString('en-IN')}
                </Link>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'createdAt',
        header: 'Joined',
        cell: ({ row }) => (
          <time
            dateTime={row.original.createdAt}
            className="numeric whitespace-nowrap text-xs text-muted-foreground"
          >
            {formatJoinedDate(row.original.createdAt)}
          </time>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs">
              <Link href={`/students/${row.original.id}`}>Profile</Link>
            </Button>
            <StudentActions student={row.original} />
          </div>
        ),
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
  const hasPhoto = Boolean(student.photoUrl && !student.photoUrl.includes('MASKED'));

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="h-10 w-10 shrink-0 rounded-lg border border-border">
            {hasPhoto ? <AvatarImage src={student.photoUrl ?? undefined} alt={studentName} /> : null}
            <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
              {getStudentInitials(student.firstName, student.lastName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <Link
              href={`/students/${student.id}`}
              className="block break-words text-base font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {studentName}
            </Link>
            <p className="numeric mt-0.5 break-words text-xs text-muted-foreground">
              <span className="sr-only">Enrollment number: </span>
              {student.enrollmentNumber}
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <StudentActions student={student} mobile />
        </div>
      </div>

      <div className="border-t border-border/80 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={student.status} />
          {student.hasPreviousSessionDues && (student.previousSessionDueAmount ?? 0) > 0 && (
            <Link
              href={`/fees/${student.id}`}
              className="numeric inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
            >
              Prev. Due ₹{((student.previousSessionDueAmount ?? 0) / 100).toLocaleString('en-IN')}
            </Link>
          )}
          {student.session?.name && (
            <Badge variant="outline" className="numeric">
              {student.session.name}
            </Badge>
          )}
          {batchName ? (
            <Badge
              variant="outline"
              className="max-w-full whitespace-normal break-words font-medium"
            >
              {batchName}
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">No active batch</span>
          )}
        </div>

        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {student.phone ? (
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">Phone</dt>
              <dd className="numeric min-w-0 break-words text-foreground">
                <a
                  href={`tel:${student.phone}`}
                  className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {student.phone}
                </a>
              </dd>
            </div>
          ) : null}
          {student.email ? (
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">Email</dt>
              <dd className="min-w-0 break-words text-muted-foreground">
                <a
                  href={`mailto:${student.email}`}
                  className="break-words underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {student.email}
                </a>
              </dd>
            </div>
          ) : null}
          {!student.phone && !student.email ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">Contact</dt>
              <dd className="text-muted-foreground">No contact details</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">Joined</dt>
            <dd className="numeric text-muted-foreground">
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
      action={{ label: 'Enroll student', href: '/students/new' }}
      className="border-0 py-14"
    />
  );

  return (
    <section aria-labelledby="students-list-heading" className="space-y-4">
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

      {/* ── CURSOR PAGINATION BAR ── */}
      {!isLoading && !isError && students.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs sm:flex-row">
          <p className="text-xs text-muted-foreground">
            Showing <span className="numeric font-semibold text-foreground">{students.length}</span>{' '}
            {students.length === 1 ? 'student' : 'students'}
            {hasNextPage ? ' (more records available)' : ' (all matching records loaded)'}
          </p>

          {hasNextPage && fetchNextPage && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="w-full sm:w-auto"
            >
              {isFetchingNextPage ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Loading more students…
                </>
              ) : (
                'Load more students'
              )}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
