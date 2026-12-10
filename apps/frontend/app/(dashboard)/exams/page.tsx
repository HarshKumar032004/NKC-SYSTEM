'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Award,
  BarChart2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  MoreHorizontal,
  PenLine,
  Search,
  X,
} from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

import { ScheduleExamModal } from './components/schedule-exam-modal';

interface ExamRecord {
  id: string;
  name: string;
  examDate: string;
  totalMarks: number;
  status: 'SCHEDULED' | 'DONE' | 'MARKING' | 'PUBLISHED' | string;
  sessionId?: string | null;
  session?: {
    id: string;
    name: string;
    isCurrent?: boolean;
  } | null;
  batch?: {
    id: string;
    name: string;
  } | null;
  room?: {
    id: string;
    name: string;
    roomType?: string;
    floor?: string | null;
    building?: string | null;
  } | null;
  subjects?: Array<{
    id: string;
    name: string;
    maxMarks: number;
  }>;
}

export default function ExamsDashboardPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');

  const { sessions } = useAcademicSessions();

  const {
    data: exams = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<ExamRecord[]>({
    queryKey: ['exams', activeBranchId, sessionFilter],
    queryFn: async () =>
      (
        await apiClient.get<ExamRecord[]>('/exams', {
          params: sessionFilter !== 'ALL' ? { sessionId: sessionFilter } : undefined,
        })
      ).data,
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const stats = useMemo(() => {
    let scheduled = 0;
    let done = 0;
    let marking = 0;
    let published = 0;

    for (const exam of exams) {
      if (exam.status === 'SCHEDULED') scheduled += 1;
      else if (exam.status === 'DONE') done += 1;
      else if (exam.status === 'MARKING') marking += 1;
      else if (exam.status === 'PUBLISHED') published += 1;
    }

    return {
      total: exams.length,
      scheduled,
      done,
      marking,
      published,
    };
  }, [exams]);

  const filteredExams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return exams.filter((exam) => {
      const matchesSearch =
        query === '' ||
        exam.name?.toLowerCase().includes(query) ||
        exam.batch?.name?.toLowerCase().includes(query);

      const matchesStatus = statusFilter === 'ALL' || exam.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [exams, searchQuery, statusFilter]);

  const hasActiveFilters =
    searchQuery !== '' || statusFilter !== 'ALL' || sessionFilter !== 'ALL';

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setSessionFilter('ALL');
  };

  return (
    <div className="flex flex-col gap-6">
      <ScheduleExamModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />

      <PageHeader
        title="Exams & Grading"
        description="Schedule examinations, upload/record subject marks, and track cohort & rank analytics."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/reports#batch-exam-analytics">
            <BarChart2 className="h-4 w-4" aria-hidden="true" />
            Batch Rank Analytics
          </Link>
        </Button>
        <Button size="sm" onClick={() => setIsModalOpen(true)}>
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          Schedule Exam
        </Button>
      </PageHeader>

      {/* Executive Summary Strip */}
      {isLoading ? (
        <KpiCardSkeleton count={5} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card
            variant="interactive"
            className={cn(
              'cursor-pointer',
              statusFilter === 'ALL' && 'border-primary/40 ring-1 ring-primary/20',
            )}
            onClick={() => setStatusFilter('ALL')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Exams
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                <Award className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-foreground">{stats.total}</div>
              <p className="mt-1 text-xs text-muted-foreground">All academic assessments</p>
            </CardContent>
          </Card>

          <Card
            variant="interactive"
            className={cn(
              'cursor-pointer',
              statusFilter === 'SCHEDULED' && 'border-teal-500/40 ring-1 ring-teal-500/20',
            )}
            onClick={() => setStatusFilter('SCHEDULED')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Scheduled
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-teal-700 dark:text-teal-300">
                {stats.scheduled}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Today &amp; upcoming dates</p>
            </CardContent>
          </Card>

          <Card
            variant="interactive"
            className={cn(
              'cursor-pointer',
              statusFilter === 'DONE' && 'border-primary/40 ring-1 ring-primary/20',
            )}
            onClick={() => setStatusFilter('DONE')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Done
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-primary">
                {stats.done}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Conducted · ready for marks</p>
            </CardContent>
          </Card>

          <Card
            variant="interactive"
            className={cn(
              'cursor-pointer',
              statusFilter === 'MARKING' && 'border-amber-500/40 ring-1 ring-amber-500/20',
            )}
            onClick={() => setStatusFilter('MARKING')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                In Marking
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-amber-700 dark:text-amber-300">
                {stats.marking}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Draft marks saved</p>
            </CardContent>
          </Card>

          <Card
            variant="interactive"
            className={cn(
              'cursor-pointer',
              statusFilter === 'PUBLISHED' && 'border-emerald-500/40 ring-1 ring-emerald-500/20',
            )}
            onClick={() => setStatusFilter('PUBLISHED')}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Published
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                {stats.published}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Rankings &amp; PDFs live</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            placeholder="Search exams or batches..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-background pl-9"
            aria-label="Search exams or batches"
          />
        </div>

        {/* Status filter (strict Prisma ExamStatus enum values) */}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40 bg-background" aria-label="Filter by status">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="SCHEDULED">Scheduled</SelectItem>
            <SelectItem value="DONE">Done</SelectItem>
            <SelectItem value="MARKING">Marking</SelectItem>
            <SelectItem value="PUBLISHED">Published</SelectItem>
          </SelectContent>
        </Select>

        <Select value={sessionFilter} onValueChange={setSessionFilter}>
          <SelectTrigger className="w-48 bg-background" aria-label="Filter by academic session">
            <SelectValue placeholder="All Sessions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Sessions</SelectItem>
            {sessions.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                <span className="numeric">{s.name}</span>
                {s.isCurrent ? ' (Current)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {hasActiveFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            aria-label="Clear all filters"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </Button>
        )}

        <div className="ml-auto flex items-center gap-2">
          {isFetching && !isLoading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Refreshing exams" />
          )}
          {!isLoading && !isError && (
            <Badge variant="secondary" className="numeric">
              {filteredExams.length} of {exams.length} exams
            </Badge>
          )}
        </div>
      </div>

      {/* Exams Directory Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {isLoading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : isError ? (
          <EmptyState type="error" retry={refetch} />
        ) : filteredExams.length === 0 ? (
          <EmptyState
            type={hasActiveFilters ? 'search' : 'exams'}
            action={
              hasActiveFilters
                ? { label: 'Clear filters', onClick: clearFilters }
                : { label: 'Schedule Exam', onClick: () => setIsModalOpen(true) }
            }
          />
        ) : (
          <Table aria-label="Exams list">
            <TableHeader>
              <TableRow>
                <TableHead>Exam Name</TableHead>
                <TableHead>Batch</TableHead>
                <TableHead>Session</TableHead>
                <TableHead>Exam Date</TableHead>
                <TableHead className="text-right">Total Marks</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredExams.map((exam) => {
                const subjectCount = exam.subjects?.length ?? 0;
                return (
                  <TableRow key={exam.id}>
                    <TableCell>
                      <div className="font-medium text-foreground">{exam.name}</div>
                      {subjectCount > 0 && (
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          <span className="numeric">{subjectCount}</span>{' '}
                          {subjectCount === 1 ? 'subject' : 'subjects'}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        {exam.batch?.name ? (
                          <Badge variant="outline">{exam.batch.name}</Badge>
                        ) : (
                          <span className="text-xs italic text-muted-foreground">No batch</span>
                        )}
                        {exam.room?.name && (
                          <p className="text-[11px] text-muted-foreground">
                            Room: {exam.room.name}
                            {exam.room.floor ? ` · ${exam.room.floor}` : ''}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {exam.session?.name ? (
                        <Badge
                          variant={exam.session.isCurrent ? 'default' : 'secondary'}
                          className="numeric"
                        >
                          {exam.session.name}
                        </Badge>
                      ) : (
                        <span className="text-xs italic text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell className="numeric text-muted-foreground">
                      {new Date(exam.examDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </TableCell>
                    <TableCell className="numeric text-right font-semibold text-foreground">
                      {exam.totalMarks}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={exam.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
                          <Link href={`/exams/${exam.id}/marks-entry`}>
                            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                            Marks
                          </Link>
                        </Button>
                        <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
                          <Link href={`/exams/${exam.id}/results`}>
                            <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Results
                          </Link>
                        </Button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${exam.name}`}
                              className="sm:hidden"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem asChild>
                              <Link
                                href={`/exams/${exam.id}/marks-entry`}
                                className="flex items-center gap-2"
                              >
                                <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                                Enter Marks
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild>
                              <Link
                                href={`/exams/${exam.id}/results`}
                                className="flex items-center gap-2"
                              >
                                <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                                View Results
                              </Link>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
