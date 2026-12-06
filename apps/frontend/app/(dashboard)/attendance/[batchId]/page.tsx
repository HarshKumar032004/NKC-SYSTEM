'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, CheckCheck, Keyboard, Send } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { startRouteProgress } from '@/components/ui/route-progress';
import { TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

type AttendanceStatusValue = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

const STATUS_OPTIONS: readonly AttendanceStatusValue[] = [
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
];

interface RosterEnrollment {
  id: string;
  studentId: string;
  batch?: {
    id: string;
    name: string;
  } | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    enrollmentNumber: string;
  };
}

interface ExistingAttendanceRecord {
  studentId: string;
  status: AttendanceStatusValue;
}

export default function RapidFireAttendancePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const batchId = params.batchId as string;
  const dateParam = searchParams.get('date') || new Date().toISOString().split('T')[0];

  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [date, setDate] = useState(dateParam);

  // Local state for tracking attendance in memory
  const [records, setRecords] = useState<Record<string, AttendanceStatusValue>>({});

  // Reset records cleanly when date changes
  useEffect(() => {
    setRecords((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, [date]);

  const [focusedIndex, setFocusedIndex] = useState(0);
  const rowRefs = useRef<Map<number, HTMLTableRowElement | null>>(new Map());

  const {
    data: enrollments = [],
    isLoading: enrollmentsLoading,
    isError: enrollmentsError,
    refetch: refetchEnrollments,
  } = useQuery<RosterEnrollment[]>({
    queryKey: ['enrollments', batchId, activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<RosterEnrollment[]>(
        `/students/enrollments/batch/${batchId}`,
        {
          params: { status: 'ACTIVE', branchId: activeBranchId },
        },
      );
      return res.data;
    },
    enabled: !!batchId && !!activeBranchId,
  });

  // CRITICAL: No unstable inline `= []` default on existingRecords
  const { data: existingRecords } = useQuery<ExistingAttendanceRecord[]>({
    queryKey: ['attendance-records', batchId, date, activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<ExistingAttendanceRecord[]>('/attendance/records', {
        params: { batchId, date, branchId: activeBranchId },
      });
      return res.data;
    },
    enabled: !!batchId && !!date && !!activeBranchId,
  });

  // Sync existing records into local state without infinite render loops
  useEffect(() => {
    if (!existingRecords) return;

    if (existingRecords.length > 0) {
      const nextMap = Object.fromEntries(
        existingRecords.map((r) => [r.studentId, r.status]),
      ) as Record<string, AttendanceStatusValue>;
      setRecords(nextMap);
    } else {
      setRecords((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    }
  }, [existingRecords]);

  const recordsMap = useMemo(() => new Map(Object.entries(records)), [records]);

  const saveMutation = useMutation({
    mutationFn: async (payload: {
      batchId: string;
      date: string;
      records: Array<{ studentId: string; status: AttendanceStatusValue }>;
    }) => {
      return apiClient.post('/attendance/bulk', payload);
    },
    onSuccess: () => {
      toast.success('Attendance saved and synced.');
      queryClient.invalidateQueries({ queryKey: ['attendance-records', batchId, date] });
      queryClient.invalidateQueries({ queryKey: ['attendance-rollup', activeBranchId, batchId, date] });
      queryClient.invalidateQueries({ queryKey: ['attendance-rollups-batch', activeBranchId] });
      startRouteProgress();
      router.push('/attendance');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save attendance.'));
    },
  });

  const handleSubmit = useCallback(() => {
    const payloadRecords = enrollments.map((e) => ({
      studentId: e.student.id,
      status: recordsMap.get(e.student.id) || ('PRESENT' as AttendanceStatusValue),
    }));

    saveMutation.mutate({
      batchId,
      date,
      records: payloadRecords,
    });
  }, [batchId, date, enrollments, recordsMap, saveMutation]);

  // Global keydown listener for Rapid-Fire Entry (preserves records & date in deps)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (enrollments.length === 0) return;

      const currentStudent = enrollments.at(focusedIndex);
      if (!currentStudent) return;

      const markStatus = (status: AttendanceStatusValue) => {
        setRecords((prev) => ({ ...prev, [currentStudent.student.id]: status }));
        if (focusedIndex < enrollments.length - 1) {
          setFocusedIndex(focusedIndex + 1);
        }
      };

      switch (e.key.toLowerCase()) {
        case 'p':
          markStatus('PRESENT');
          break;
        case 'a':
          markStatus('ABSENT');
          break;
        case 'l':
          markStatus('LATE');
          break;
        case 'e':
          markStatus('EXCUSED');
          break;
        case 'arrowdown':
          e.preventDefault();
          if (focusedIndex < enrollments.length - 1) setFocusedIndex(focusedIndex + 1);
          break;
        case 'arrowup':
          e.preventDefault();
          if (focusedIndex > 0) setFocusedIndex(focusedIndex - 1);
          break;
        case 'enter':
          e.preventDefault();
          handleSubmit();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusedIndex, enrollments, records, date, handleSubmit]);

  // Auto-scroll to focused row
  useEffect(() => {
    const el = rowRefs.current.get(focusedIndex);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusedIndex]);

  const markStudentStatus = (studentId: string, status: AttendanceStatusValue) => {
    setRecords((prev) => ({ ...prev, [studentId]: status }));
  };

  const handleMarkAllPresent = () => {
    if (enrollments.length === 0) return;
    const allPresent = Object.fromEntries(
      enrollments.map((enrollment) => [enrollment.student.id, 'PRESENT' as AttendanceStatusValue]),
    );
    setRecords(allPresent);
    toast.success(`Marked ${enrollments.length} students present`);
  };

  const tally = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let unmarked = 0;

    for (const enrollment of enrollments) {
      const status = recordsMap.get(enrollment.student.id);
      if (status === 'PRESENT') present += 1;
      else if (status === 'ABSENT') absent += 1;
      else if (status === 'LATE') late += 1;
      else if (status === 'EXCUSED') excused += 1;
      else unmarked += 1;
    }

    return {
      total: enrollments.length,
      present,
      absent,
      late,
      excused,
      unmarked,
    };
  }, [enrollments, recordsMap]);

  const batchTitle = enrollments.at(0)?.batch?.name || 'Class Attendance Register';

  return (
    <div className="flex flex-col gap-5">
      {/* Sticky Live Tally & Action Header */}
      <div className="sticky top-0 z-20 rounded-xl border border-border bg-card/95 p-4 shadow-sm backdrop-blur-md">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" asChild className="-ml-2 h-7 px-2 text-muted-foreground">
                <Link href="/attendance">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Attendance Hub
                </Link>
              </Button>
            </div>
            <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
              {batchTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex items-center">
              <Label htmlFor="roster-date" className="sr-only">
                Attendance date
              </Label>
              <Calendar
                className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="roster-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="numeric h-9 w-[160px] bg-background pl-8"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleMarkAllPresent}
              disabled={enrollmentsLoading || enrollments.length === 0 || saveMutation.isPending}
            >
              <CheckCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Mark All Present
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                startRouteProgress();
                router.push('/attendance');
              }}
            >
              Cancel
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handleSubmit}
              isLoading={saveMutation.isPending}
              disabled={enrollmentsLoading || enrollments.length === 0}
            >
              {!saveMutation.isPending && <Send className="h-3.5 w-3.5" aria-hidden="true" />}
              {saveMutation.isPending ? 'Saving…' : 'Save & Broadcast'}
            </Button>
          </div>
        </div>

        {/* Live Tally Pills */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success" className="px-2.5 py-1">
              <span>Present</span>
              <span className="numeric font-bold">{tally.present}</span>
            </Badge>
            <Badge variant="error" className="px-2.5 py-1">
              <span>Absent</span>
              <span className="numeric font-bold">{tally.absent}</span>
            </Badge>
            <Badge variant="warning" className="px-2.5 py-1">
              <span>Late</span>
              <span className="numeric font-bold">{tally.late}</span>
            </Badge>
            <Badge variant="info" className="px-2.5 py-1">
              <span>Excused</span>
              <span className="numeric font-bold">{tally.excused}</span>
            </Badge>
            <Badge variant="secondary" className="px-2.5 py-1">
              <span>Unmarked</span>
              <span className="numeric font-bold">{tally.unmarked}</span>
            </Badge>
          </div>

          <div className="hidden items-center gap-2 text-xs text-muted-foreground xl:flex">
            <Keyboard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Shortcuts:</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              P
            </kbd>
            <span>Present</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              A
            </kbd>
            <span>Absent</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              L
            </kbd>
            <span>Late</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              E
            </kbd>
            <span>Excused</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              Enter
            </kbd>
            <span>Save</span>
          </div>
        </div>
      </div>

      {/* Interactive Roster Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {enrollmentsLoading ? (
          <TableSkeleton rows={8} columns={4} />
        ) : enrollmentsError ? (
          <EmptyState type="error" retry={refetchEnrollments} />
        ) : enrollments.length === 0 ? (
          <EmptyState
            type="students"
            title="No active students in this batch"
            description="Assign active student enrollments to this batch before marking attendance."
            action={{ label: 'Back to Attendance Hub', href: '/attendance' }}
          />
        ) : (
          <div className="max-h-[calc(100vh-270px)] overflow-y-auto">
            <Table aria-label="Interactive student attendance register">
              <TableHeader className="sticky top-0 z-10 bg-muted/95 backdrop-blur-sm">
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Enrollment No.</TableHead>
                  <TableHead>Attendance Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {enrollments.map((enrollment, idx) => {
                  const isFocused = idx === focusedIndex;
                  const status = recordsMap.get(enrollment.student.id);
                  const initials = `${enrollment.student.firstName.charAt(0)}${enrollment.student.lastName.charAt(0)}`.toUpperCase();

                  return (
                    <TableRow
                      key={enrollment.student.id}
                      ref={(el) => {
                        rowRefs.current.set(idx, el);
                      }}
                      className={cn(
                        'cursor-pointer transition-colors',
                        isFocused && 'bg-primary-subtle/70 hover:bg-primary-subtle/80',
                      )}
                      onClick={() => setFocusedIndex(idx)}
                    >
                      <TableCell className="numeric font-medium text-muted-foreground">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'h-2 w-2 rounded-full transition-colors',
                              isFocused ? 'bg-primary' : 'bg-transparent',
                            )}
                            aria-hidden="true"
                          />
                          {idx + 1}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8 rounded-lg border border-border">
                            <AvatarFallback className="rounded-lg bg-muted text-xs font-semibold text-foreground">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-medium text-foreground">
                            {enrollment.student.firstName} {enrollment.student.lastName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="numeric text-xs text-muted-foreground">
                        {enrollment.student.enrollmentNumber}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          {STATUS_OPTIONS.map((pillType) => (
                            <StatusBadge
                              key={pillType}
                              type={pillType}
                              isActive={status === pillType}
                              onSelect={() => {
                                setFocusedIndex(idx);
                                markStudentStatus(enrollment.student.id, pillType);
                              }}
                            />
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({
  type,
  isActive,
  onSelect,
}: {
  type: AttendanceStatusValue;
  isActive: boolean;
  onSelect: () => void;
}) {
  const getColors = () => {
    switch (type) {
      case 'PRESENT':
        return isActive
          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-500 dark:bg-emerald-500 dark:text-emerald-950'
          : 'border-border bg-muted/60 text-muted-foreground hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-foreground';
      case 'ABSENT':
        return isActive
          ? 'border-rose-600 bg-rose-600 text-white shadow-xs dark:border-rose-500 dark:bg-rose-500 dark:text-white'
          : 'border-border bg-muted/60 text-muted-foreground hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-foreground';
      case 'LATE':
        return isActive
          ? 'border-amber-500 bg-amber-500 text-amber-950 shadow-xs dark:border-amber-400 dark:bg-amber-400 dark:text-amber-950'
          : 'border-border bg-muted/60 text-muted-foreground hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-foreground';
      case 'EXCUSED':
        return isActive
          ? 'border-teal-600 bg-teal-600 text-white shadow-xs dark:border-teal-500 dark:bg-teal-500 dark:text-teal-950'
          : 'border-border bg-muted/60 text-muted-foreground hover:border-teal-500/40 hover:bg-teal-500/10 hover:text-foreground';
    }
  };

  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className={cn(
        'cursor-pointer rounded-md border px-3 py-1 text-xs font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        getColors(),
      )}
    >
      {type}
    </button>
  );
}
