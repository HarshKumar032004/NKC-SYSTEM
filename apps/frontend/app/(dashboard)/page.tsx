import { Suspense } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Building2,
  Calendar,
  CalendarCheck,
  ClipboardList,
  Clock3,
  FilePlus2,
  GraduationCap,
  IndianRupee,
  MapPin,
  UserPlus,
  Users,
} from 'lucide-react';

import { serverFetch } from '@/lib/api/server';
import { getSession } from '@/lib/auth/server';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState } from '@/components/ui/state-patterns';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DashboardTrends,
  type AttendanceTrendRow,
  type FinancialSummaryRow,
  type MonthlyCashflowRow,
} from '@/components/dashboard/dashboard-trends';

interface BranchSummary {
  id: string;
  name: string;
}

interface TodayClassSession {
  id: string;
  batchId?: string;
  startTime?: string;
  endTime?: string;
  batch?: {
    id?: string;
    name?: string;
    session?: { id: string; name: string } | null;
  } | null;
  teacher?: { name?: string; firstName?: string; lastName?: string } | null;
  room?: {
    id?: string;
    name?: string;
    roomType?: string;
    floor?: string | null;
    building?: string | null;
  } | null;
}

interface PendingFeeRow {
  id: string;
  amount: number | string;
  dueDate: string;
  student?: { firstName?: string; lastName?: string } | null;
}

interface RecentAdmissionRow {
  id: string;
  firstName?: string;
  lastName?: string;
  admissionDate?: string | null;
  enrollments?: Array<{ batch?: { name?: string } | null }>;
}

interface UpcomingExamRow {
  id: string;
  name: string;
  examDate: string;
  batch?: { id?: string; name?: string } | null;
}

interface RecentNoticeRow {
  id: string;
  title: string;
  body: string;
  audience?: string;
  publishedAt?: string | null;
}

interface DashboardKpisResponse {
  financialSummary?: FinancialSummaryRow[];
  attendanceTrends?: AttendanceTrendRow[];
  realtime?: {
    totalStudents?: number;
    activeLeads?: number;
    revenueThisMonth?: number;
    todayClasses?: TodayClassSession[];
    pendingFees?: PendingFeeRow[];
    recentAdmissions?: RecentAdmissionRow[];
    upcomingExams?: UpcomingExamRow[];
    recentNotices?: RecentNoticeRow[];
    financialSnapshot?: {
      feeCollectedThisMonth: number;
      maintenanceTotalThisMonth: number;
      maintenancePaidThisMonth: number;
      maintenancePendingPayables: number;
      pendingBillsCount: number;
      openRepairsCount: number;
      payrollPaidThisMonth: number;
      operatingOutflowThisMonth: number;
      netSurplusThisMonth: number;
      monthlyCashflow?: MonthlyCashflowRow[];
      topPendingPayables?: Array<{
        id: string;
        title: string;
        category: string;
        vendorName: string | null;
        pendingAmount: number;
        expenseDate: string;
      }>;
    };
  };
}

const AUDIENCE_LABELS = new Map<string, string>([
  ['ALL', 'Everyone'],
  ['STUDENTS', 'Students'],
  ['FACULTY', 'Faculty'],
  ['STAFF', 'Staff'],
]);

function getIstGreeting(): string {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(new Date());
  const hour = Number.parseInt(hourStr, 10);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getIstTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDate(value: string | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(
    'en-IN',
    options ?? {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }
  ).format(new Date(value));
}

function formatTime(value?: string): string {
  return value?.slice(0, 5) ?? '—';
}

function audienceLabel(audience?: string): string {
  if (!audience) return 'Notice';
  return AUDIENCE_LABELS.get(audience) ?? audience;
}

function DashboardLoading() {
  return (
    <div className="flex flex-col gap-7" role="status" aria-live="polite" aria-busy="true">
      {/* Hero Skeleton */}
      <div className="rounded-2xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-28 rounded-md" />
              <Skeleton className="h-5 w-36 rounded-md" />
            </div>
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72" />
          </div>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-32 rounded-lg" />
            ))}
          </div>
        </div>
      </div>

      {/* 4 KPI Cards Skeleton */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-9 rounded-lg" />
            </div>
            <Skeleton className="mt-4 h-8 w-24" />
            <Skeleton className="mt-2 h-3.5 w-36" />
          </div>
        ))}
      </div>

      {/* Trends Charts Skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-border bg-card p-6 shadow-xs lg:col-span-7">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-2 h-3.5 w-60" />
          <Skeleton className="mt-6 h-64 w-full rounded-xl" />
        </div>
        <div className="rounded-xl border border-border bg-card p-6 shadow-xs lg:col-span-5">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="mt-2 h-3.5 w-52" />
          <Skeleton className="mt-6 h-64 w-full rounded-xl" />
        </div>
      </div>

      {/* Schedule & Outstanding Fees Skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="space-y-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-52" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: 4 }).map((_, row) => (
              <Skeleton key={row} className="h-14 w-full rounded-lg" />
            ))}
          </CardContent>
        </Card>
        <Card className="lg:col-span-5">
          <CardHeader className="space-y-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-48" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: 4 }).map((_, row) => (
              <Skeleton key={row} className="h-12 w-full rounded-lg" />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function SectionHeading({
  title,
  description,
  href,
  hrefLabel = 'View all',
  headingId,
  badge,
}: {
  title: string;
  description?: string;
  href?: string;
  hrefLabel?: string;
  headingId?: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className="text-base font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {badge}
        </div>
        {description && (
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        )}
      </div>
      {href && (
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {hrefLabel}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

const QUICK_ACTIONS = [
  { label: 'New Student', href: '/students/new', icon: UserPlus },
  { label: 'Mark Attendance', href: '/attendance', icon: CalendarCheck },
  { label: 'Collect Fee', href: '/fees', icon: IndianRupee },
  { label: 'Record Lead', href: '/admissions', icon: FilePlus2 },
] as const;

async function DashboardData({ activeBranchId }: { activeBranchId: string }) {
  let data: DashboardKpisResponse;
  let branches: BranchSummary[] = [];

  try {
    const [kpiData, branchList] = await Promise.all([
      serverFetch(`/reports/kpis?branchId=${activeBranchId}`, {
        next: { tags: ['dashboard-kpis', activeBranchId], revalidate: 60 },
      }) as Promise<DashboardKpisResponse>,
      (serverFetch('/branches').catch(() => []) as Promise<BranchSummary[]>),
    ]);
    data = kpiData;
    branches = Array.isArray(branchList) ? branchList : [];
  } catch {
    return (
      <ErrorState
        title="Dashboard unavailable"
        description="There was an error fetching the current branch dashboard."
      />
    );
  }

  const realtime = data?.realtime;
  const activeBranchName = branches.find((b) => b.id === activeBranchId)?.name;
  const todayIso = getIstTodayIso();
  const todayLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const kpiCards = [
    {
      title: 'Total students',
      value: (realtime?.totalStudents ?? 0).toLocaleString('en-IN'),
      description: 'Currently enrolled in branch',
      subMetric: 'Active roster',
      icon: Users,
      accentBar: 'bg-primary',
      iconBox: 'border-primary/20 bg-primary-subtle text-primary',
      badgeVariant: 'primary' as const,
      href: '/students',
    },
    {
      title: 'Active leads',
      value: (realtime?.activeLeads ?? 0).toLocaleString('en-IN'),
      description: 'New and contacted prospects',
      subMetric: 'Admissions pipeline',
      icon: GraduationCap,
      accentBar: 'bg-info',
      iconBox: 'border-info/20 bg-info-subtle text-info',
      badgeVariant: 'info' as const,
      href: '/admissions',
    },
    {
      title: 'Revenue this month',
      value: formatCurrencyFromPaise(realtime?.revenueThisMonth),
      description: 'Settled fee invoices (MTD)',
      subMetric: `${realtime?.pendingFees?.length ?? 0} pending top dues`,
      icon: IndianRupee,
      accentBar: 'bg-success',
      iconBox: 'border-success/20 bg-success-subtle text-success',
      badgeVariant: 'success' as const,
      href: '/fees',
    },
    {
      title: 'Classes today',
      value: (realtime?.todayClasses?.length ?? 0).toLocaleString('en-IN'),
      description: 'Scheduled timetable sessions',
      subMetric: 'Today register',
      icon: Calendar,
      accentBar: 'bg-highlight',
      iconBox: 'border-amber-500/25 bg-highlight-subtle text-highlight',
      badgeVariant: 'warning' as const,
      href: '/attendance',
    },
  ];

  const todayClasses = realtime?.todayClasses ?? [];
  const pendingFees = realtime?.pendingFees ?? [];
  const recentAdmissions = realtime?.recentAdmissions ?? [];
  const upcomingExams = realtime?.upcomingExams ?? [];
  const recentNotices = realtime?.recentNotices ?? [];

  return (
    <div className="page-enter flex flex-col gap-7">
      {/* ── HERO GREETING & QUICK-ACTION STRIP ── */}
      <section
        aria-label="Dashboard header and quick actions"
        className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs sm:p-6"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-primary-subtle px-2.5 py-0.5 text-[11px] font-medium text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                {activeBranchName ?? 'Active Branch'}
              </span>
              <span className="numeric inline-flex items-center rounded-md border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {todayLabel}
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {getIstGreeting()}
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Real-time branch overview across student enrolments, fee collections, and today&apos;s academic schedule.
            </p>
          </div>

          <nav aria-label="Quick actions" className="flex flex-wrap items-center gap-2">
            {QUICK_ACTIONS.map(({ label, href, icon: ActionIcon }) => (
              <Link
                key={href}
                href={href}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-background/70 px-3 py-2 text-xs font-medium text-foreground shadow-xs transition-[background-color,border-color,transform,box-shadow] duration-150 hover:border-primary/35 hover:bg-primary-subtle/50 hover:shadow-sm active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ActionIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
        </div>
      </section>

      {/* ── KPI METRIC ROW (4-CARD BENTO TOP STRIP) ── */}
      <section aria-labelledby="dashboard-kpis-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-kpis-heading" className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Institute overview
          </h2>
          <span className="text-xs text-muted-foreground">Live branch metrics</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpiCards.map(
            ({
              title,
              value,
              description,
              subMetric,
              icon: Icon,
              accentBar,
              iconBox,
              badgeVariant,
              href,
            }) => (
              <Link
                key={title}
                href={href}
                className="group min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
              >
                <Card
                  variant="interactive"
                  className="relative h-full min-w-0 overflow-hidden group-hover:-translate-y-0.5"
                >
                  <div className={`h-[3px] w-full ${accentBar}`} aria-hidden="true" />
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-muted-foreground">{title}</p>
                        <p className="numeric mt-2.5 truncate text-2xl font-semibold tracking-tight text-foreground sm:text-[1.65rem]">
                          {value}
                        </p>
                      </div>
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconBox}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <span className="truncate text-xs text-muted-foreground">{description}</span>
                      <Badge variant={badgeVariant} className="numeric shrink-0 text-[10px]">
                        {subMetric}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            )
          )}
        </div>
      </section>

      {/* ── OPERATING EXPENSES & CASHFLOW SNAPSHOT ── */}
      {data?.realtime?.financialSnapshot ? (
        <section aria-labelledby="dashboard-cashflow-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="dashboard-cashflow-heading"
              className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground"
            >
              Monthly cashflow &amp; expenses
            </h2>
            <span className="text-xs text-muted-foreground">
              Fees vs maintenance &amp; payroll outflow
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Link href="/fees" className="group block">
              <Card className="transition-colors group-hover:border-primary/40">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Fee Inflow (Month)</span>
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div className="numeric mt-2 text-xl font-bold text-foreground">
                    {formatCurrencyFromPaise(data.realtime.financialSnapshot.feeCollectedThisMonth)}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">Settled student fee receipts</p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/maintenance" className="group block">
              <Card className="transition-colors group-hover:border-primary/40">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Maintenance Outflow</span>
                    <Badge
                      variant={
                        data.realtime.financialSnapshot.pendingBillsCount > 0
                          ? 'warning'
                          : 'secondary'
                      }
                      className="numeric text-[10px]"
                    >
                      {data.realtime.financialSnapshot.pendingBillsCount} unpaid
                    </Badge>
                  </div>
                  <div className="numeric mt-2 text-xl font-bold text-foreground">
                    {formatCurrencyFromPaise(
                      data.realtime.financialSnapshot.maintenancePaidThisMonth,
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatCurrencyFromPaise(
                      data.realtime.financialSnapshot.maintenancePendingPayables,
                    )}{' '}
                    pending payables · {data.realtime.financialSnapshot.openRepairsCount} open
                  </p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/hr/payroll" className="group block">
              <Card className="transition-colors group-hover:border-primary/40">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Payroll Settled (Month)</span>
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div className="numeric mt-2 text-xl font-bold text-foreground">
                    {formatCurrencyFromPaise(data.realtime.financialSnapshot.payrollPaidThisMonth)}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Faculty &amp; support staff salaries paid
                  </p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/reports" className="group block">
              <Card className="transition-colors group-hover:border-primary/40">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Net Surplus (Month)</span>
                    <Badge
                      variant={
                        data.realtime.financialSnapshot.netSurplusThisMonth >= 0
                          ? 'success'
                          : 'destructive'
                      }
                      className="text-[10px]"
                    >
                      {data.realtime.financialSnapshot.netSurplusThisMonth >= 0
                        ? 'Surplus'
                        : 'Deficit'}
                    </Badge>
                  </div>
                  <div
                    className={`numeric mt-2 text-xl font-bold ${
                      data.realtime.financialSnapshot.netSurplusThisMonth >= 0
                        ? 'text-primary'
                        : 'text-destructive'
                    }`}
                  >
                    {formatCurrencyFromPaise(data.realtime.financialSnapshot.netSurplusThisMonth)}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Outflow:{' '}
                    {formatCurrencyFromPaise(
                      data.realtime.financialSnapshot.operatingOutflowThisMonth,
                    )}
                  </p>
                </CardContent>
              </Card>
            </Link>
          </div>
        </section>
      ) : null}

      {/* ── PRIMARY VISUALS: FINANCIAL & ATTENDANCE TRENDS ── */}
      <section aria-labelledby="dashboard-trends-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-trends-heading" className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Financial &amp; attendance trends
          </h2>
          <span className="text-xs text-muted-foreground">Historical velocity</span>
        </div>

        <DashboardTrends
          financialSummary={data?.financialSummary ?? []}
          attendanceTrends={data?.attendanceTrends ?? []}
          monthlyCashflow={data?.realtime?.financialSnapshot?.monthlyCashflow ?? []}
        />
      </section>

      {/* ── OPERATIONAL BENTO: SCHEDULE TIMELINE & OUTSTANDING FEES ── */}
      <section aria-labelledby="dashboard-operations-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-operations-heading" className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Today&apos;s operations
          </h2>
          <span className="text-xs text-muted-foreground">Schedule &amp; receivables</span>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Today's Schedule Timeline */}
          <Card className="min-w-0 overflow-hidden lg:col-span-7">
            <CardHeader>
              <SectionHeading
                title="Today's schedule"
                description="Timetable sessions active today — click through to mark attendance"
                href="/timetable"
                hrefLabel="Full timetable"
                badge={
                  todayClasses.length > 0 ? (
                    <Badge variant="primary" className="numeric">
                      {todayClasses.length} sessions
                    </Badge>
                  ) : null
                }
              />
            </CardHeader>
            <CardContent className="pt-0">
              {todayClasses.length > 0 ? (
                <ol className="relative space-y-3 pl-5 before:absolute before:bottom-3 before:left-[7px] before:top-3 before:w-px before:bg-border">
                  {todayClasses.map((session) => {
                    const teacherName =
                      session.teacher?.name ??
                      ([session.teacher?.firstName, session.teacher?.lastName]
                        .filter(Boolean)
                        .join(' ') || 'Instructor TBD');
                    const targetBatchId = session.batchId ?? session.batch?.id;
                    const attendanceHref = targetBatchId
                      ? `/attendance/${targetBatchId}?date=${todayIso}`
                      : '/attendance';

                    return (
                      <li key={session.id} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-5 top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-card bg-primary shadow-xs"
                        />
                        <Link
                          href={attendanceHref}
                          className="group flex flex-col gap-3 rounded-xl border border-border/80 bg-background/50 p-3.5 transition-[background-color,border-color,box-shadow] duration-150 hover:border-primary/35 hover:bg-muted/40 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex min-w-[5.25rem] shrink-0 flex-col items-center rounded-lg border border-primary/20 bg-primary-subtle px-2.5 py-1.5 text-center">
                              <Clock3 className="mb-0.5 h-3 w-3 text-primary" aria-hidden="true" />
                              <span className="numeric text-xs font-semibold text-primary">
                                {formatTime(session.startTime)}
                              </span>
                              {session.endTime && (
                                <span className="numeric text-[10px] text-muted-foreground">
                                  to {formatTime(session.endTime)}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                                {session.batch?.name ?? 'Unnamed batch'}
                                {session.batch?.session?.name ? ` (${session.batch.session.name})` : ''}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {teacherName}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center justify-between gap-2.5 sm:justify-end">
                            <Badge variant="outline" className="max-w-[11rem] truncate text-[11px]">
                              {session.room?.name
                                ? `${session.room.name}${session.room.floor ? ` · ${session.room.floor}` : ''}`
                                : 'No room'}
                            </Badge>
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                              Attendance
                              <ArrowRight
                                className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                                aria-hidden="true"
                              />
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <EmptyState
                  icon={Calendar}
                  title="No classes today"
                  description="There are no timetable sessions scheduled for this branch today."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>

          {/* Outstanding Fees */}
          <Card className="min-w-0 overflow-hidden lg:col-span-5">
            <CardHeader>
              <SectionHeading
                title="Outstanding fees"
                description="Highest pending invoices requiring follow-up"
                href="/fees"
                hrefLabel="Fee ledger"
                badge={
                  pendingFees.length > 0 ? (
                    <Badge variant="error" className="numeric">
                      {pendingFees.length} due
                    </Badge>
                  ) : null
                }
              />
            </CardHeader>
            <CardContent className="pt-0">
              {pendingFees.length > 0 ? (
                <div className="divide-y divide-border/80">
                  {pendingFees.map((fee) => (
                    <Link
                      key={fee.id}
                      href="/fees"
                      className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 -mx-2 transition-colors hover:bg-muted/50 first:mt-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-rose-500"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {fee.student?.firstName} {fee.student?.lastName}
                          </p>
                          <p className="numeric mt-0.5 text-xs text-muted-foreground">
                            Due {formatDate(fee.dueDate)}
                          </p>
                        </div>
                      </div>
                      <span className="numeric shrink-0 text-sm font-semibold text-destructive">
                        {formatCurrencyFromPaise(fee.amount)}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={IndianRupee}
                  title="No outstanding fees"
                  description="All fee installments for this branch are settled."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* ── FOLLOW-UP QUEUE: ADMISSIONS & EXAMS ── */}
      <section aria-labelledby="dashboard-follow-up-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-follow-up-heading" className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Follow-up queue
          </h2>
          <span className="text-xs text-muted-foreground">Recent admissions &amp; upcoming exams</span>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="min-w-0 overflow-hidden lg:col-span-5">
            <CardHeader>
              <SectionHeading
                title="Recent admissions"
                description="Most recently enrolled students"
                href="/students"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {recentAdmissions.length > 0 ? (
                <div className="divide-y divide-border/80">
                  {recentAdmissions.map((student) => (
                    <Link
                      key={student.id}
                      href={`/students/${student.id}`}
                      className="group flex items-center justify-between gap-3 rounded-lg px-2 py-3 -mx-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                            {student.firstName} {student.lastName}
                          </p>
                          {student.admissionDate && (
                            <time
                              className="numeric mt-0.5 block text-[11px] text-muted-foreground"
                              dateTime={student.admissionDate}
                            >
                              Admitted {formatDate(student.admissionDate)}
                            </time>
                          )}
                        </div>
                      </div>
                      <Badge variant="secondary" className="max-w-[7.5rem] shrink-0 truncate text-[10px]">
                        {student.enrollments?.[0]?.batch?.name ?? 'No batch'}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={GraduationCap}
                  title="No recent admissions"
                  description="Newly enrolled students will appear here."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 overflow-hidden lg:col-span-7">
            <CardHeader>
              <SectionHeading
                title="Upcoming exams"
                description="Next scheduled assessments"
                href="/exams"
              />
            </CardHeader>
            <CardContent className="pt-0">
              {upcomingExams.length > 0 ? (
                <div className="divide-y divide-border/80">
                  {upcomingExams.map((exam) => (
                    <Link
                      key={exam.id}
                      href={`/exams/${exam.id}/marks-entry`}
                      className="group flex items-center justify-between gap-3 rounded-lg px-2 py-3 -mx-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-teal-500"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                            {exam.name}
                          </p>
                          <time
                            className="numeric mt-0.5 block text-xs text-muted-foreground"
                            dateTime={exam.examDate}
                          >
                            {formatDate(exam.examDate)}
                          </time>
                        </div>
                      </div>
                      <Badge variant="info" className="max-w-[9rem] shrink-0 truncate text-[10px]">
                        {exam.batch?.name ?? 'No batch'}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={ClipboardList}
                  title="No upcoming exams"
                  description="Scheduled exams will appear here when published."
                  className="border-0 bg-transparent py-8"
                />
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* ── NOTICE BOARD ── */}
      <section aria-labelledby="dashboard-notices-heading">
        <Card>
          <CardHeader>
            <SectionHeading
              headingId="dashboard-notices-heading"
              title="Notice board"
              description="Recent announcements published for this branch"
            />
          </CardHeader>
          <CardContent className="pt-0">
            {recentNotices.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-3">
                {recentNotices.map((notice) => (
                  <article
                    key={notice.id}
                    className="flex flex-col justify-between rounded-xl border border-border/80 border-l-2 border-l-primary bg-muted/30 p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2.5">
                        <h3 className="min-w-0 text-sm font-semibold text-foreground">
                          {notice.title}
                        </h3>
                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                          {audienceLabel(notice.audience)}
                        </Badge>
                      </div>
                      <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {notice.body}
                      </p>
                    </div>
                    {notice.publishedAt && (
                      <time
                        className="numeric mt-3 block text-[10px] text-muted-foreground"
                        dateTime={notice.publishedAt}
                      >
                        Published {formatDate(notice.publishedAt)}
                      </time>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Bell}
                title="No active notices"
                description="Branch notices will appear here when published."
                className="border-0 bg-transparent py-8"
              />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const session = await getSession();
  const activeBranchId = cookieStore.get('activeBranchId')?.value || session?.branchId;

  if (!activeBranchId) {
    return (
      <EmptyState
        icon={Building2}
        title="Select a branch"
        description="Choose an active branch from the application shell to view its dashboard."
      />
    );
  }

  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardData activeBranchId={activeBranchId} />
    </Suspense>
  );
}
