'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  MapPin,
  Radio,
  Unlock,
  Users,
  UserCheck,
  UserX,
} from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTableFilter } from '@/components/ui/data-table-filter';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface ScheduleSession {
  id: string;
  batchId: string;
  startTime: string;
  endTime: string;
  batch?: {
    id: string;
    name: string;
  } | null;
  room?: {
    name: string;
  } | null;
  teacher?: {
    name?: string | null;
  } | null;
}

interface BatchRollup {
  PRESENT: number;
  ABSENT: number;
  LATE: number;
  EXCUSED: number;
  TOTAL: number;
}

export default function AttendanceDashboardPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const user = useAuthStore((s) => s.user);

  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [wsRoomJoined, setWsRoomJoined] = useState(false);

  const {
    data: schedule = [],
    isLoading: scheduleLoading,
    isFetching,
    isError: scheduleError,
    refetch,
  } = useQuery<ScheduleSession[]>({
    queryKey: ['attendance-schedule', activeBranchId, date],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<ScheduleSession[]>('/attendance/schedule', {
        params: { date, branchId: activeBranchId },
        signal,
      });
      return res.data;
    },
    enabled: !!user && !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const batchIds = useMemo(
    () => Array.from(new Set(schedule.map((s) => s.batchId))).join(','),
    [schedule],
  );

  const { data: rollups = {} } = useQuery<Record<string, BatchRollup>>({
    queryKey: ['attendance-rollups-batch', activeBranchId, batchIds, date],
    queryFn: async ({ signal }) => {
      if (!batchIds) return {};
      const res = await apiClient.get<Record<string, BatchRollup>>('/attendance/rollups-batch', {
        params: { batchIds, date, branchId: activeBranchId },
        signal,
      });
      return res.data;
    },
    enabled: !!activeBranchId && !!batchIds,
  });

  // Subscribe to real-time attendance updates for the active branch
  useEffect(() => {
    if (!user || !activeBranchId || user.role === 'STUDENT') {
      setWsConnected(false);
      setWsRoomJoined(false);
      return;
    }

    const socketBaseUrl =
      process.env.NEXT_PUBLIC_API_URL?.replace('/api/v1', '') || 'http://localhost:3001';

    const socket = io(`${socketBaseUrl}/attendance`, {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket'],
    });

    socket.on('connect', () => {
      setWsConnected(true);
      socket.emit('joinBranch', activeBranchId);
    });

    socket.on('joinedRoom', () => {
      setWsRoomJoined(true);
    });

    socket.on('attendance.updated', () => {
      queryClient.invalidateQueries({
        queryKey: ['attendance-rollups-batch', activeBranchId],
      });
    });

    socket.on('disconnect', () => {
      setWsConnected(false);
      setWsRoomJoined(false);
    });

    socket.on('connect_error', () => {
      setWsConnected(false);
      setWsRoomJoined(false);
    });

    return () => {
      socket.disconnect();
      setWsConnected(false);
      setWsRoomJoined(false);
    };
  }, [activeBranchId, queryClient, user]);

  const rollupsMap = useMemo(() => {
    const map = new Map<string, BatchRollup>();
    Object.entries(rollups).forEach(([id, value]) => {
      map.set(id, value);
    });
    return map;
  }, [rollups]);

  const summary = useMemo(() => {
    const seenBatches = new Set<string>();
    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;
    let totalExcused = 0;
    let totalMarked = 0;
    let markedBatches = 0;

    for (const session of schedule) {
      if (seenBatches.has(session.batchId)) continue;
      seenBatches.add(session.batchId);
      const rollup = rollupsMap.get(session.batchId);
      if (rollup) {
        totalPresent += rollup.PRESENT || 0;
        totalAbsent += rollup.ABSENT || 0;
        totalLate += rollup.LATE || 0;
        totalExcused += rollup.EXCUSED || 0;
        totalMarked += rollup.TOTAL || 0;
        if ((rollup.TOTAL || 0) > 0) {
          markedBatches += 1;
        }
      }
    }

    const avgRate =
      totalMarked > 0 ? Math.round(((totalPresent + totalLate) / totalMarked) * 100) : 0;

    return {
      totalSessions: schedule.length,
      totalPresent,
      totalAbsent,
      totalLate,
      totalExcused,
      totalMarked,
      markedBatches,
      uniqueBatches: seenBatches.size,
      avgRate,
    };
  }, [rollupsMap, schedule]);

  const filteredSchedule = useMemo(() => {
    return schedule.filter((session) => {
      const searchVal = (filters.search || '').trim().toLowerCase();
      if (searchVal) {
        const batchMatch = session.batch?.name?.toLowerCase().includes(searchVal);
        const roomMatch = session.room?.name?.toLowerCase().includes(searchVal);
        if (!batchMatch && !roomMatch) return false;
      }

      if (filters.status) {
        const rollup = rollupsMap.get(session.batchId);
        const hasRecords = (rollup?.TOTAL ?? 0) > 0;
        if (filters.status === 'MARKED' && !hasRecords) return false;
        if (filters.status === 'PENDING' && hasRecords) return false;
      }

      return true;
    });
  }, [filters.search, filters.status, rollupsMap, schedule]);

  const isLiveSubscribed = wsConnected && wsRoomJoined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Attendance Hub"
        description="Monitor daily scheduled sessions, live rollups, and open rapid-fire class registers."
      >
        <Badge variant={isLiveSubscribed ? 'success' : 'secondary'} className="h-8 gap-1.5 px-2.5">
          <Radio
            className={cn('h-3.5 w-3.5', isLiveSubscribed ? 'animate-pulse' : 'opacity-60')}
            aria-hidden="true"
          />
          {isLiveSubscribed ? 'Live updates active' : wsConnected ? 'Syncing room…' : 'Polling mode'}
        </Badge>

        <div className="flex items-center gap-2">
          <Label htmlFor="attendance-hub-date" className="sr-only">
            Attendance date
          </Label>
          <div className="relative flex items-center">
            <Calendar
              className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="attendance-hub-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="numeric h-9 w-[164px] bg-card pl-8"
              aria-label="Select attendance date"
            />
          </div>
          {isFetching && !scheduleLoading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Refreshing" />
          )}
        </div>
      </PageHeader>

      {scheduleLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="mb-3 flex items-center justify-between">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-5 w-20" />
                </div>
                <Skeleton className="mb-4 h-4 w-40" />
                <div className="grid grid-cols-2 gap-2">
                  <Skeleton className="h-12 w-full rounded-lg" />
                  <Skeleton className="h-12 w-full rounded-lg" />
                </div>
                <Skeleton className="mt-4 h-9 w-full rounded-md" />
              </div>
            ))}
          </div>
        </div>
      ) : scheduleError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Rollup Summary Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Sessions Today
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.totalSessions}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">{summary.markedBatches}</span>{' '}
                  of <span className="numeric">{summary.uniqueBatches}</span> batches marked
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Avg Attendance
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {summary.avgRate}%
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 dark:bg-emerald-500"
                    style={{ width: `${Math.min(100, Math.max(0, summary.avgRate))}%` }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Present &amp; Late
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {summary.totalPresent}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-amber-700 dark:text-amber-300">
                    {summary.totalLate}
                  </span>{' '}
                  late ·{' '}
                  <span className="numeric font-medium text-teal-700 dark:text-teal-300">
                    {summary.totalExcused}
                  </span>{' '}
                  excused
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Absent Alerts
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <UserX className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-rose-700 dark:text-rose-400">
                  {summary.totalAbsent}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Across <span className="numeric font-medium text-foreground">{summary.totalMarked}</span>{' '}
                  total entries
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Register Filter */}
          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs [&>div]:mb-0">
            <DataTableFilter
              searchPlaceholder="Search schedule by batch or room..."
              onFilterChange={setFilters}
              filters={[
                {
                  id: 'status',
                  label: 'Register Status',
                  options: [
                    { label: 'Marked', value: 'MARKED' },
                    { label: 'Pending', value: 'PENDING' },
                  ],
                },
              ]}
            />
          </div>

          {/* Schedule & Batch Rollup Cards */}
          {schedule.length === 0 ? (
            <Card>
              <CardContent className="p-0">
                <EmptyState
                  type="attendance"
                  title="No sessions scheduled for this date"
                  description="Pick another date above or verify the weekly timetable for assigned classes."
                  action={{ label: 'View Timetable', href: '/timetable' }}
                />
              </CardContent>
            </Card>
          ) : filteredSchedule.length === 0 ? (
            <Card>
              <CardContent className="p-0">
                <EmptyState
                  type="search"
                  title="No matching class sessions"
                  description="Adjust your batch/room query or register filter."
                  action={{ label: 'Clear filters', onClick: () => setFilters({}) }}
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredSchedule.map((session) => (
                <SessionAttendanceCard
                  key={session.id}
                  session={session}
                  date={date}
                  rollup={rollupsMap.get(session.batchId)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SessionAttendanceCard({
  session,
  date,
  rollup,
}: {
  session: ScheduleSession;
  date: string;
  rollup?: BatchRollup;
}) {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_ADMIN';
  const [isLocked, setIsLocked] = useState(!isAdmin);
  const [lockReason, setLockReason] = useState('Checking register window…');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMountedRef = useRef(true);

  const checkLock = useCallback(() => {
    if (!isMountedRef.current) return;

    if (isAdmin) {
      setIsLocked(false);
      setLockReason('Admin override active');
      return;
    }

    const today = new Date();
    const targetDate = new Date(date);

    if (today.toDateString() !== targetDate.toDateString()) {
      setIsLocked(true);
      setLockReason('Teachers can mark today only');
      return;
    }

    const parseTime = (timeStr: string) => {
      const [hours, minutes] = timeStr.split(':').map(Number);
      const d = new Date();
      d.setHours(hours, minutes, 0, 0);
      return d;
    };

    const start = parseTime(session.startTime);
    const end = parseTime(session.endTime);
    const endWindow = new Date(end.getTime() + 30 * 60000);

    if (today < start) {
      setIsLocked(true);
      setLockReason(`Unlocks at ${session.startTime}`);
    } else if (today > endWindow) {
      setIsLocked(true);
      setLockReason(`Window closed (${endWindow.toTimeString().substring(0, 5)})`);
    } else {
      setIsLocked(false);
      setLockReason('Register unlocked');
    }
  }, [date, isAdmin, session.endTime, session.startTime]);

  useEffect(() => {
    isMountedRef.current = true;
    checkLock();
    intervalRef.current = setInterval(checkLock, 60000);

    return () => {
      isMountedRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [checkLock]);

  const totalMarked = rollup?.TOTAL ?? 0;
  const presentCount = rollup?.PRESENT ?? 0;
  const absentCount = rollup?.ABSENT ?? 0;
  const lateCount = rollup?.LATE ?? 0;
  const isMarked = totalMarked > 0;
  const presentPct = totalMarked > 0 ? Math.round((presentCount / totalMarked) * 100) : 0;

  return (
    <Card
      variant="interactive"
      className={cn(
        'flex flex-col justify-between overflow-hidden',
        !isLocked && 'border-primary/35',
        isLocked && 'opacity-90',
      )}
    >
      <CardHeader className="space-y-3 pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="numeric inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
            <Clock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            {session.startTime} – {session.endTime}
          </span>

          <Badge variant={isMarked ? 'success' : 'pending'} showDot>
            {isMarked ? 'Marked' : 'Pending'}
          </Badge>
        </div>

        <div>
          <CardTitle className="text-base font-semibold text-foreground">
            {session.batch?.name || 'Unnamed Batch'}
          </CardTitle>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 text-foreground">
              <MapPin className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
              {session.room?.name || 'Unassigned Room'}
            </span>
            {session.teacher?.name && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Users className="h-3 w-3" aria-hidden="true" />
                {session.teacher.name}
              </span>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3.5 pb-4">
        {!rollup ? (
          <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/30 p-3">
            <Skeleton className="h-2 w-full" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Presence progress</span>
                <span className="numeric font-semibold text-foreground">
                  {isMarked ? `${presentPct}%` : 'Not marked'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 dark:bg-emerald-500"
                  style={{ width: `${presentPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-2 text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-500/15 dark:text-emerald-300">
                <span>Present</span>
                <strong className="numeric text-sm font-bold">{presentCount}</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-2 text-rose-800 dark:border-rose-400/20 dark:bg-rose-500/15 dark:text-rose-300">
                <span>Absent</span>
                <strong className="numeric text-sm font-bold">{absentCount}</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:border-amber-400/20 dark:bg-amber-500/15 dark:text-amber-300">
                <span>Late</span>
                <strong className="numeric text-sm font-bold">{lateCount}</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted px-2.5 py-2 text-foreground">
                <span className="text-muted-foreground">Total Marked</span>
                <strong className="numeric text-sm font-bold">{totalMarked}</strong>
              </div>
            </div>
          </>
        )}
      </CardContent>

      <CardFooter className="flex flex-col gap-2 border-t border-border/70 bg-muted/25 px-6 py-3">
        <div className="flex w-full items-center justify-between text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            {isLocked ? (
              <Lock className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            ) : (
              <Unlock className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            )}
            {lockReason}
          </span>
        </div>

        {isLocked ? (
          <Button className="w-full" variant="secondary" disabled>
            {lockReason}
          </Button>
        ) : (
          <Button asChild className="w-full">
            <Link href={`/attendance/${session.batchId}?date=${date}`}>
              {isMarked ? 'Update Attendance' : 'Mark Attendance'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
