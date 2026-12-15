'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Clock,
  DollarSign,
  IndianRupee,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface TeacherProfile {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  specialization: string | null;
  qualification: string | null;
  joiningDate: string;
  baseSalary: number;
  hourlyRate: number;
  user?: {
    email: string;
    isActive: boolean;
  } | null;
  employee?: {
    id: string;
    employeeCode: string;
    category: string;
    designation: string | null;
    department: string | null;
    status: string;
    photoUrl: string | null;
  } | null;
  teacherSubjects: Array<{ subject: { name: string } }>;
  payrollRecords: Array<{
    id: string;
    month: number;
    year: number;
    amountPaid: number;
    bonus: number;
    deductions: number;
    status: string;
    paymentDate: string | null;
  }>;
}

interface TimetableSession {
  id: string;
  teacherId: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  batch?: { name: string; session?: { name: string } | null } | null;
  room?: { name: string } | null;
}

interface WorkloadResponse {
  totalHours: number;
  totalMinutes: number;
}

const ORDERED_DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

const DAY_ORDER = new Map<string, number>(ORDERED_DAYS.map((day, index) => [day, index + 1]));

const DAY_LABELS = new Map<string, string>([
  ['MONDAY', 'Monday'],
  ['TUESDAY', 'Tuesday'],
  ['WEDNESDAY', 'Wednesday'],
  ['THURSDAY', 'Thursday'],
  ['FRIDAY', 'Friday'],
  ['SATURDAY', 'Saturday'],
  ['SUNDAY', 'Sunday'],
]);

function parseMinutesBetween(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function getPayrollBadgeVariant(status: string) {
  if (status === 'PAID') return 'success' as const;
  if (status === 'PROCESSED') return 'info' as const;
  return 'warning' as const;
}

export default function TeacherProfilePage({
  params,
}: {
  params: Promise<{ teacherId: string }>;
}) {
  const { teacherId } = use(params);
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const currentYear = new Date().getFullYear();
  const [workloadMonth, setWorkloadMonth] = useState(new Date().getMonth() + 1);
  const [workloadYear, setWorkloadYear] = useState(currentYear);

  const yearOptions = useMemo(
    () => [currentYear - 2, currentYear - 1, currentYear, currentYear + 1],
    [currentYear],
  );

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editErrors, setEditErrors] = useState<{ name?: string; phone?: string }>({});
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    address: '',
    specialization: '',
    baseSalary: '',
    hourlyRate: '',
  });

  const {
    data: teacher,
    isLoading,
    isError,
    refetch,
  } = useQuery<TeacherProfile>({
    queryKey: ['teacher', teacherId],
    queryFn: async () => {
      const { data } = await apiClient.get<TeacherProfile>(`/hr/teachers/${teacherId}`);
      return data;
    },
    enabled: !!teacherId,
  });

  const { data: workload } = useQuery<WorkloadResponse>({
    queryKey: ['teacher-workload', teacherId, workloadMonth, workloadYear],
    queryFn: async () => {
      const { data } = await apiClient.get<WorkloadResponse>(
        `/hr/teachers/${teacherId}/workload`,
        {
          params: { month: workloadMonth, year: workloadYear },
        },
      );
      return data;
    },
    enabled: !!teacherId,
  });

  const { data: allSessions = [], isLoading: scheduleLoading } = useQuery<TimetableSession[]>({
    queryKey: ['timetable-sessions', activeBranchId],
    queryFn: async () => (await apiClient.get<TimetableSession[]>('/timetable')).data,
    enabled: !!activeBranchId,
  });

  const teacherSessions = useMemo(() => {
    return allSessions
      .filter((s) => s.teacherId === teacherId)
      .slice()
      .sort((a, b) => {
        const dayDiff = (DAY_ORDER.get(a.dayOfWeek) ?? 99) - (DAY_ORDER.get(b.dayOfWeek) ?? 99);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [allSessions, teacherId]);

  const weeklySummary = useMemo(() => {
    let totalMinutes = 0;
    const grouped = new Map<string, TimetableSession[]>();

    for (const session of teacherSessions) {
      totalMinutes += parseMinutesBetween(session.startTime, session.endTime);
      const list = grouped.get(session.dayOfWeek) ?? [];
      list.push(session);
      grouped.set(session.dayOfWeek, list);
    }

    const weeklyHours = (totalMinutes / 60).toFixed(1);
    const activeDays = grouped.size;
    // Standard 24h benchmark for visual weekly utilization indicator
    const utilizationPct = Math.min(100, Math.round((totalMinutes / (24 * 60)) * 100));

    return {
      sessionCount: teacherSessions.length,
      weeklyHours,
      activeDays,
      utilizationPct,
      groupedDays: ORDERED_DAYS.filter((day) => grouped.has(day)).map((day) => ({
        day,
        label: DAY_LABELS.get(day) ?? day,
        sessions: grouped.get(day) ?? [],
      })),
    };
  }, [teacherSessions]);

  const updateTeacherMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      phone?: string;
      address?: string;
      specialization?: string;
      baseSalary: number;
      hourlyRate: number;
    }) => (await apiClient.patch<TeacherProfile>(`/hr/teachers/${teacherId}`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teacher', teacherId] });
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      if (teacher?.employee?.id) {
        queryClient.invalidateQueries({ queryKey: ['employee', teacher.employee.id] });
      }
      setIsEditOpen(false);
      toast.success('Teacher profile updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update teacher profile.'));
    },
  });

  const openEditModal = () => {
    if (!teacher) return;
    setEditErrors({});
    setEditForm({
      name: teacher.name,
      phone: teacher.phone ?? '',
      address: teacher.address ?? '',
      specialization: teacher.specialization ?? '',
      baseSalary: (teacher.baseSalary / 100).toFixed(2),
      hourlyRate: (teacher.hourlyRate / 100).toFixed(2),
    });
    setIsEditOpen(true);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { name?: string; phone?: string } = {};
    const trimmedName = editForm.name.trim();
    const trimmedPhone = editForm.phone.trim();

    if (trimmedName.length < 2) {
      errors.name = 'Teacher name must be at least 2 characters.';
    }
    if (trimmedPhone && !/^[+\d\s()-]{7,20}$/.test(trimmedPhone)) {
      errors.phone = 'Enter a valid phone number (7–20 digits/symbols).';
    }

    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please check teacher details.');
      return;
    }

    setEditErrors({});
    updateTeacherMutation.mutate({
      name: trimmedName,
      phone: trimmedPhone,
      address: editForm.address.trim(),
      specialization: editForm.specialization.trim(),
      baseSalary: Math.max(0, Math.round(Number(editForm.baseSalary || 0) * 100)),
      hourlyRate: Math.max(0, Math.round(Number(editForm.hourlyRate || 0) * 100)),
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-xl" />
        <KpiCardSkeleton count={4} />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !teacher) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            type={isError ? 'error' : 'staff'}
            title={isError ? 'Failed to load faculty profile' : 'Teacher not found'}
            description="Check the faculty identifier or return to the HR directory."
            retry={isError ? refetch : undefined}
            action={{ label: 'Back to Faculty Directory', href: '/hr' }}
          />
        </CardContent>
      </Card>
    );
  }

  const isHourly = teacher.hourlyRate > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/hr">HR &amp; Faculty</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{teacher.name}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={teacher.name}
        description={
          teacher.specialization || 'Faculty Member · Schedule, workload, and payroll overview'
        }
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/hr">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Directory
          </Link>
        </Button>
        {teacher.employee?.id ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={`/employees/${teacher.employee.id}`}>
              Employee File &amp; Docs
            </Link>
          </Button>
        ) : null}
        <Button variant="default" size="sm" onClick={openEditModal}>
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Edit Profile
        </Button>
      </PageHeader>

      {/* Executive Faculty Hero */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-center">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar className="h-16 w-16 rounded-2xl border border-primary/25">
              {teacher.employee?.photoUrl ? (
                <AvatarImage src={teacher.employee.photoUrl} alt={teacher.name} />
              ) : null}
              <AvatarFallback className="rounded-2xl bg-primary-subtle text-lg font-bold text-primary">
                {getInitials(teacher.name)}
              </AvatarFallback>
            </Avatar>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold text-foreground">{teacher.name}</h2>
                {teacher.employee?.employeeCode ? (
                  <Badge variant="outline" className="font-mono">
                    {teacher.employee.employeeCode}
                  </Badge>
                ) : null}
                <Badge variant={isHourly ? 'warning' : 'info'}>
                  {isHourly ? 'Hourly Visiting' : 'Fixed Salaried'}
                </Badge>
                {teacher.user ? (
                  <Badge variant={teacher.user.isActive ? 'success' : 'inactive'} showDot>
                    {teacher.user.isActive ? 'Portal Active' : 'Portal Disabled'}
                  </Badge>
                ) : (
                  <Badge variant="secondary">No Login</Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                {teacher.user?.email && (
                  <span className="inline-flex items-center gap-1.5 text-foreground">
                    <Mail className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    {teacher.user.email}
                  </span>
                )}
                {teacher.phone && (
                  <span className="numeric inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    {teacher.phone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  Joined{' '}
                  <span className="numeric font-medium text-foreground">
                    {format(new Date(teacher.joiningDate), 'MMM yyyy')}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="w-full space-y-2 rounded-xl border border-border bg-muted/35 p-4 lg:max-w-xs">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Weekly Recurring Load</span>
              <span className="numeric font-bold text-primary">
                {weeklySummary.weeklyHours} hrs · {weeklySummary.sessionCount} classes
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${weeklySummary.utilizationPct}%` }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Active across <span className="numeric font-medium">{weeklySummary.activeDays}</span>{' '}
              teaching {weeklySummary.activeDays === 1 ? 'day' : 'days'} per week
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Compensation & Assignment KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Base Salary
            </CardTitle>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
              <IndianRupee className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="numeric text-2xl font-bold text-foreground">
              {formatCurrencyFromPaise(teacher.baseSalary)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Monthly base compensation</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Hourly Rate
            </CardTitle>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="numeric text-2xl font-bold text-foreground">
              {formatCurrencyFromPaise(teacher.hourlyRate)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Per taught session hour</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Assigned Subjects
            </CardTitle>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="numeric text-2xl font-bold text-foreground">
              {teacher.teacherSubjects.length}
            </div>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {teacher.teacherSubjects.map((ts) => ts.subject.name).join(', ') || 'None assigned'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Payroll Cycles
            </CardTitle>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="numeric text-2xl font-bold text-foreground">
              {teacher.payrollRecords.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Recorded pay periods</p>
          </CardContent>
        </Card>
      </div>

      {/* Organized Detail Tabs */}
      <Tabs defaultValue="schedule" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-lg grid-cols-3 sm:inline-grid sm:w-auto">
          <TabsTrigger value="schedule" className="gap-1.5">
            Timetable Schedule
            <span className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
              {weeklySummary.sessionCount}
            </span>
          </TabsTrigger>
          <TabsTrigger value="workload">Workload Analytics</TabsTrigger>
          <TabsTrigger value="payroll" className="gap-1.5">
            Payroll History
            <span className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
              {teacher.payrollRecords.length}
            </span>
          </TabsTrigger>
        </TabsList>

        {/* Live Timetable Schedule Tab */}
        <TabsContent value="schedule">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
              <div>
                <CardTitle className="text-base">Weekly Timetable Schedule</CardTitle>
                <CardDescription>
                  Live recurring classes synced directly from the branch timetable.
                </CardDescription>
              </div>
              <Badge variant="primary" className="numeric">
                {weeklySummary.sessionCount} sessions · {weeklySummary.weeklyHours} hrs/week
              </Badge>
            </CardHeader>
            <CardContent className="p-6">
              {scheduleLoading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading weekly schedule">
                  {[0, 1, 2, 3].map((slot) => (
                    <div key={slot} className="space-y-3 rounded-xl border border-border bg-muted/25 p-4">
                      <div className="flex items-center justify-between border-b border-border/70 pb-2">
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-5 w-16 rounded-full" />
                      </div>
                      <Skeleton className="h-14 w-full rounded-lg" />
                      <Skeleton className="h-14 w-full rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : weeklySummary.groupedDays.length === 0 ? (
                <EmptyState
                  type="attendance"
                  title="No recurring timetable sessions"
                  description="Assign sessions for this faculty member in the Timetable view."
                  action={{ label: 'Open Timetable', href: '/timetable' }}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {weeklySummary.groupedDays.map((group) => (
                    <div
                      key={group.day}
                      className="rounded-xl border border-border bg-muted/25 p-4"
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-border/70 pb-2">
                        <span className="text-sm font-semibold text-foreground">{group.label}</span>
                        <Badge variant="secondary" className="numeric text-[10px]">
                          {group.sessions.length}{' '}
                          {group.sessions.length === 1 ? 'session' : 'sessions'}
                        </Badge>
                      </div>

                      <div className="space-y-2.5">
                        {group.sessions.map((session) => (
                          <div
                            key={session.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 shadow-xs"
                          >
                            <div className="min-w-0 space-y-1">
                              <p className="truncate font-medium text-foreground">
                                {session.batch?.name || 'Batch'}
                                {session.batch?.session?.name
                                  ? ` · ${session.batch.session.name}`
                                  : ''}
                              </p>
                              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {session.room?.name || 'Assigned Room'}
                              </p>
                            </div>
                            <span className="numeric inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/25 bg-primary-subtle px-2 py-1 text-xs font-semibold text-primary">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {session.startTime} – {session.endTime}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Workload Analytics Tab */}
        <TabsContent value="workload">
          <Card>
            <CardHeader className="border-b border-border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Monthly Verified Workload</CardTitle>
                  <CardDescription>
                    Delivered teaching hours verified against marked batch attendance.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={String(workloadMonth)}
                    onValueChange={(v) => setWorkloadMonth(Number(v))}
                  >
                    <SelectTrigger className="w-[140px] bg-background" aria-label="Workload month">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <SelectItem key={m} value={String(m)}>
                          {format(new Date(2000, m - 1), 'MMMM')}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={String(workloadYear)}
                    onValueChange={(v) => setWorkloadYear(Number(v))}
                  >
                    <SelectTrigger className="numeric w-[100px] bg-background" aria-label="Workload year">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)} className="numeric">
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6">
              {workload ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/35 p-8 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-primary/25 bg-primary-subtle text-primary">
                    <Clock className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="numeric text-5xl font-black tracking-tight text-primary">
                    {workload.totalHours}{' '}
                    <span className="font-sans text-xl font-semibold text-muted-foreground">
                      hours
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    <span className="numeric font-medium text-foreground">
                      {workload.totalMinutes}
                    </span>{' '}
                    verified minutes in {format(new Date(workloadYear, workloadMonth - 1), 'MMMM yyyy')}
                  </p>

                  {teacher.hourlyRate > 0 && (
                    <div className="mt-6 w-full max-w-sm border-t border-border pt-5">
                      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Estimated Hourly Payout
                      </p>
                      <p className="numeric mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                        {formatCurrencyFromPaise((workload.totalMinutes / 60) * teacher.hourlyRate)}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-56 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Calculating monthly workload…
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Payroll History Tab */}
        <TabsContent value="payroll">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="text-base">Payroll Records</CardTitle>
              <CardDescription>Historical salary &amp; payout dispatches for this faculty member.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {teacher.payrollRecords.length > 0 ? (
                <div className="divide-y divide-border">
                  {teacher.payrollRecords.map((record) => {
                    const netTotal = record.amountPaid + record.bonus - record.deductions;
                    return (
                      <div
                        key={record.id}
                        className="flex flex-wrap items-center justify-between gap-4 p-4 transition-colors hover:bg-muted/35"
                      >
                        <div className="flex items-center gap-3.5">
                          <div
                            className={cn(
                              'flex h-10 w-10 items-center justify-center rounded-xl border',
                              record.status === 'PAID'
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : record.status === 'PROCESSED'
                                  ? 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300'
                                  : 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
                            )}
                          >
                            <DollarSign className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div>
                            <p className="font-semibold text-foreground">
                              {format(new Date(record.year, record.month - 1), 'MMMM yyyy')}
                            </p>
                            <p className="numeric mt-0.5 text-xs text-muted-foreground">
                              Base {formatCurrencyFromPaise(record.amountPaid)} · Bonus{' '}
                              <span className="text-emerald-700 dark:text-emerald-400">
                                +{formatCurrencyFromPaise(record.bonus)}
                              </span>{' '}
                              · Deductions{' '}
                              <span className="text-rose-700 dark:text-rose-400">
                                −{formatCurrencyFromPaise(record.deductions)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 text-right">
                          <div>
                            <p className="numeric text-base font-bold text-foreground">
                              {formatCurrencyFromPaise(netTotal)}
                            </p>
                            {record.paymentDate && (
                              <p className="numeric text-[11px] text-muted-foreground">
                                Paid {format(new Date(record.paymentDate), 'dd MMM yyyy')}
                              </p>
                            )}
                          </div>
                          <Badge variant={getPayrollBadgeVariant(record.status)} showDot>
                            {record.status}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  type="fees"
                  title="No payroll history yet"
                  description="Monthly payroll drafts and settlements will appear here once generated."
                  action={{ label: 'Go to Payroll Processing', href: '/hr/payroll' }}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Profile Modal */}
      <Dialog
        open={isEditOpen}
        onOpenChange={(open) => {
          if (!updateTeacherMutation.isPending) {
            setIsEditOpen(open);
          }
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit Teacher Profile</DialogTitle>
            <DialogDescription>
              Update contact details, specialization, and compensation rates (converted to paise).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-teacher-name">
                Full Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="edit-teacher-name"
                required
                aria-invalid={!!editErrors.name}
                disabled={updateTeacherMutation.isPending}
                value={editForm.name}
                onChange={(e) => {
                  setEditErrors((prev) => ({ ...prev, name: undefined }));
                  setEditForm((prev) => ({ ...prev, name: e.target.value }));
                }}
              />
              {editErrors.name && (
                <p className="text-xs font-medium text-destructive">{editErrors.name}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-phone">Phone</Label>
                <Input
                  id="edit-teacher-phone"
                  className="numeric"
                  aria-invalid={!!editErrors.phone}
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.phone}
                  onChange={(e) => {
                    setEditErrors((prev) => ({ ...prev, phone: undefined }));
                    setEditForm((prev) => ({ ...prev, phone: e.target.value }));
                  }}
                />
                {editErrors.phone && (
                  <p className="text-xs font-medium text-destructive">{editErrors.phone}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-spec">Specialization</Label>
                <Input
                  id="edit-teacher-spec"
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.specialization}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, specialization: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-teacher-address">Address</Label>
              <Textarea
                id="edit-teacher-address"
                disabled={updateTeacherMutation.isPending}
                value={editForm.address}
                onChange={(e) => setEditForm((prev) => ({ ...prev, address: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-salary">Base Salary (₹/month)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="edit-teacher-salary"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0.00"
                    className="pl-7"
                    disabled={updateTeacherMutation.isPending}
                    value={editForm.baseSalary}
                    onValueChange={(value) =>
                      setEditForm((prev) => ({
                        ...prev,
                        baseSalary: value,
                      }))
                    }
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-rate">Hourly Rate (₹/hr)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="edit-teacher-rate"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0.00"
                    className="pl-7"
                    disabled={updateTeacherMutation.isPending}
                    value={editForm.hourlyRate}
                    onValueChange={(value) =>
                      setEditForm((prev) => ({
                        ...prev,
                        hourlyRate: value,
                      }))
                    }
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={updateTeacherMutation.isPending}
                onClick={() => setIsEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={updateTeacherMutation.isPending}>
                {updateTeacherMutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
