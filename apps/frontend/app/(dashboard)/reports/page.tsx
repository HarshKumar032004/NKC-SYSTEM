'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  BarChart2,
  CalendarCheck,
  CheckCircle2,
  Download,
  DownloadCloud,
  FileSpreadsheet,
  GraduationCap,
  IndianRupee,
  Loader2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { createAppSocket } from '@/lib/socket';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { useTheme } from '@/components/theme/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type ExportType = 'students' | 'leads' | 'feeInvoices';

interface FinancialSummaryRow {
  month?: string | Date;
  total_collected?: number | string | null;
  total_transactions?: number | string | null;
}

interface AcademicFunnelRow {
  source?: string | null;
  status?: string | null;
  lead_count?: number | string | null;
  name?: string | null;
  value?: number | string | null;
}

interface AttendanceTrendRow {
  week?: string | Date;
  present_count?: number | string | null;
  absent_count?: number | string | null;
  present?: number | string | null;
  absent?: number | string | null;
}

interface ReportsKpisResponse {
  financialSummary?: FinancialSummaryRow[];
  academicFunnel?: AcademicFunnelRow[];
  attendanceTrends?: AttendanceTrendRow[];
  realtime?: {
    totalStudents?: number;
    activeLeads?: number;
    revenueThisMonth?: number;
    todayClasses?: unknown[];
  };
}

interface ExportJobStatus {
  type: ExportType;
  url: string;
  completedAt: string;
}

interface AcademicPerformanceResponse {
  summary: {
    totalExams: number;
    evaluatedSubmissions: number;
    totalResultRows: number;
    averagePercentage: number;
    passRate: number;
  };
  exams: Array<{
    examId: string;
    name: string;
    examDate: string;
    status: string;
    totalMarks: number;
    session?: { id: string; name: string; isCurrent?: boolean } | null;
    batch?: { id: string; name: string } | null;
    course?: { id: string; name: string; code?: string | null } | null;
    enrolledCount: number;
    studentsEvaluated: number;
    passCount: number;
    passRate: number;
    averagePercentage: number;
    highestPercentage: number;
    lowestPercentage: number;
  }>;
  subjectAverages: Array<{
    subjectName: string;
    examCount: number;
    attempts: number;
    averagePercentage: number;
    passRate: number;
  }>;
}

interface FilterBatchOption {
  id: string;
  name: string;
  sessionId?: string | null;
}

const EXPORT_STUDIO_ITEMS: Array<{
  type: ExportType;
  title: string;
  description: string;
  columns: string;
  icon: typeof GraduationCap;
}> = [
  {
    type: 'students',
    title: 'Students Directory',
    description: 'Enrolled roster with admission numbers, batch status, and contact metadata.',
    columns: 'Enrollment No · Full Name · Phone · Status · Batch',
    icon: GraduationCap,
  },
  {
    type: 'leads',
    title: 'Admissions Leads',
    description: 'Full CRM pipeline export grouped by lead source, stage, and follow-up state.',
    columns: 'Lead Name · Phone · Source · Course · Funnel Stage',
    icon: UserPlus,
  },
  {
    type: 'feeInvoices',
    title: 'Fee Invoices',
    description: 'Branch billing & payment settlement records in integer INR formats.',
    columns: 'Student · Fee Structure · Amount · Due Date · Status',
    icon: IndianRupee,
  },
];

function formatCompactInr(rupees: number): string {
  if (!Number.isFinite(rupees) || rupees <= 0) return '₹0';
  if (rupees >= 10_000_000) return `₹${(rupees / 10_000_000).toFixed(1)}Cr`;
  if (rupees >= 100_000) return `₹${(rupees / 100_000).toFixed(1)}L`;
  if (rupees >= 1_000) return `₹${Math.round(rupees / 1_000)}k`;
  return `₹${Math.round(rupees)}`;
}

function RevenueTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: { label: string; collectedPaise: number; transactions: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">{point.label}</p>
      <div className="mt-1 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Collected</span>
          <span className="numeric font-bold text-primary">
            {formatCurrencyFromPaise(point.collectedPaise)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Transactions</span>
          <span className="numeric font-medium text-foreground">{point.transactions}</span>
        </div>
      </div>
    </div>
  );
}

function FunnelTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: { name: string; value: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">{point.name}</p>
      <p className="mt-0.5 text-muted-foreground">
        Leads: <span className="numeric font-bold text-foreground">{point.value}</span>
      </p>
    </div>
  );
}

function AttendanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: { label: string; present: number; absent: number } }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">Week of {point.label}</p>
      <div className="mt-1 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Present</span>
          <span className="numeric font-bold text-primary">{point.present}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Absent</span>
          <span className="numeric font-bold text-highlight">{point.absent}</span>
        </div>
      </div>
    </div>
  );
}

export default function ReportsDashboard() {
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const [isExporting, setIsExporting] = useState<ExportType | null>(null);
  const [readyExports, setReadyExports] = useState<Map<ExportType, ExportJobStatus>>(
    () => new Map(),
  );
  const [perfSessionId, setPerfSessionId] = useState<string>('ALL');
  const [perfBatchId, setPerfBatchId] = useState<string>('ALL');

  const { sessions } = useAcademicSessions();

  const { data: batches = [] } = useQuery<FilterBatchOption[]>({
    queryKey: ['batches', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<FilterBatchOption[]>('/operations/batches', { params: { branchId: activeBranchId } })).data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const filteredBatches = useMemo(
    () =>
      perfSessionId === 'ALL'
        ? batches
        : batches.filter((b) => b.sessionId === perfSessionId),
    [batches, perfSessionId],
  );

  const { data: academicPerf, isLoading: perfLoading } = useQuery<AcademicPerformanceResponse>({
    queryKey: ['academic-performance', activeBranchId, perfSessionId, perfBatchId],
    queryFn: async () =>
      (
        await apiClient.get<AcademicPerformanceResponse>('/reports/academic-performance', {
          params: {
            branchId: activeBranchId,
            ...(perfSessionId !== 'ALL' ? { sessionId: perfSessionId } : {}),
            ...(perfBatchId !== 'ALL' ? { batchId: perfBatchId } : {}),
          },
        })
      ).data,
    enabled: !!activeBranchId,
  });

  const {
    data: kpis,
    isLoading,
    isError,
    refetch,
  } = useQuery<ReportsKpisResponse>({
    queryKey: ['dashboard-kpis', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<ReportsKpisResponse>('/reports/kpis', { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!activeBranchId,
  });

  useEffect(() => {
    if (!user || !activeBranchId) return;

    const socket = createAppSocket('/notifications');
    if (!socket) return;

    socket.on(
      'notification.received',
      (notification: { type?: string; metadata?: { url?: string; exportType?: ExportType } }) => {
        if (notification.type === 'REPORT_EXPORT_READY' && notification.metadata?.url) {
          const url = notification.metadata.url;
          setIsExporting((currentType) => {
            const targetType = notification.metadata?.exportType ?? currentType;
            if (targetType) {
              setReadyExports((prev) => {
                const next = new Map(prev);
                next.set(targetType, {
                  type: targetType,
                  url,
                  completedAt: new Date().toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                });
                return next;
              });
            }
            return null;
          });

          toast.success(
            <div>
              Report CSV ready.{' '}
              <a
                href={url}
                className="font-semibold underline"
                target="_blank"
                rel="noreferrer"
              >
                Download here
              </a>
            </div>,
            { duration: 10000 },
          );
        } else if (notification.type === 'REPORT_EXPORT_FAILED') {
          setIsExporting(null);
          toast.error('Report export failed. Please try again.');
        }
      },
    );

    return () => {
      socket.disconnect();
    };
  }, [activeBranchId, user]);

  const handleExport = async (type: ExportType) => {
    try {
      setIsExporting(type);
      await apiClient.post('/reports/export', { type, branchId: activeBranchId });
      toast.info('Export job queued. Download link will appear shortly.');
    } catch (error: unknown) {
      setIsExporting(null);
      toast.error(getApiErrorMessage(error, 'Failed to trigger export.'));
    }
  };

  const revenueData = useMemo(() => {
    const byMonth = new Map<
      string,
      { label: string; collectedPaise: number; collectedRupees: number; transactions: number; ts: number }
    >();

    for (const row of kpis?.financialSummary ?? []) {
      if (!row?.month) continue;
      const d = new Date(row.month);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const paise = Number(row.total_collected ?? 0);
      const tx = Number(row.total_transactions ?? 0);
      const existing = byMonth.get(key);
      if (existing) {
        existing.collectedPaise += paise;
        existing.collectedRupees = existing.collectedPaise / 100;
        existing.transactions += tx;
      } else {
        byMonth.set(key, {
          label: new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit' }).format(d),
          collectedPaise: paise,
          collectedRupees: paise / 100,
          transactions: tx,
          ts: d.getTime(),
        });
      }
    }

    return Array.from(byMonth.values()).sort((a, b) => a.ts - b.ts);
  }, [kpis?.financialSummary]);

  const funnelData = useMemo(() => {
    const bySource = new Map<string, number>();
    for (const row of kpis?.academicFunnel ?? []) {
      const label = (row.source || row.name || 'Direct').replaceAll('_', ' ');
      const count = Number(row.lead_count ?? row.value ?? 0);
      bySource.set(label, (bySource.get(label) ?? 0) + (Number.isFinite(count) ? count : 0));
    }

    return Array.from(bySource.entries())
      .map(([name, value]) => ({ name, value }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [kpis?.academicFunnel]);

  const attendanceData = useMemo(() => {
    const byWeek = new Map<string, { label: string; present: number; absent: number; ts: number }>();
    for (const row of kpis?.attendanceTrends ?? []) {
      if (!row?.week) continue;
      const d = new Date(row.week);
      if (Number.isNaN(d.getTime())) continue;
      const key = d.toISOString().slice(0, 10);
      const present = Number(row.present_count ?? row.present ?? 0);
      const absent = Number(row.absent_count ?? row.absent ?? 0);
      const existing = byWeek.get(key);
      if (existing) {
        existing.present += present;
        existing.absent += absent;
      } else {
        byWeek.set(key, {
          label: new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d),
          present,
          absent,
          ts: d.getTime(),
        });
      }
    }
    return Array.from(byWeek.values()).sort((a, b) => a.ts - b.ts);
  }, [kpis?.attendanceTrends]);

  const palette = isDark
    ? {
        emerald: '#14B8A6',
        amber: '#F59E0B',
        teal: '#2DD4BF',
        rose: '#F43F5E',
        stone: '#78716C',
        grid: '#272B2F',
        tick: '#A8A29E',
        cursorFill: 'rgba(20, 184, 166, 0.08)',
      }
    : {
        emerald: '#0F766E',
        amber: '#D97706',
        teal: '#0D9488',
        rose: '#BE123C',
        stone: '#78716C',
        grid: '#E7E5E0',
        tick: '#64605A',
        cursorFill: 'rgba(15, 118, 110, 0.06)',
      };

  const donutColors = [
    palette.emerald,
    palette.amber,
    palette.teal,
    palette.stone,
    palette.rose,
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports & Export Studio"
        description="Executive branch analytics across revenue, lead sources, attendance velocity, and async CSV exports."
      />

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Skeleton className="h-80 rounded-xl" />
            <Skeleton className="h-80 rounded-xl" />
          </div>
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Revenue (MTD)
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrencyFromPaise(kpis?.realtime?.revenueThisMonth ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Settled invoices this month</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Students
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {kpis?.realtime?.totalStudents ?? 0}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Currently enrolled</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Leads
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {kpis?.realtime?.activeLeads ?? 0}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">New &amp; contacted prospects</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Classes Today
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {kpis?.realtime?.todayClasses?.length ?? 0}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Scheduled timetable sessions</p>
              </CardContent>
            </Card>
          </div>

          {/* Data Export Studio Cards */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
                  Data Export Studio
                </h2>
                <p className="text-xs text-muted-foreground">
                  Stream cursor-paginated branch exports directly to secure R2 CSV links.
                </p>
              </div>
              {isExporting && (
                <Badge variant="primary" className="gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Processing CSV export…
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {EXPORT_STUDIO_ITEMS.map((item) => {
                const Icon = item.icon;
                const readyJob = readyExports.get(item.type);
                const isRunning = isExporting === item.type;

                return (
                  <Card
                    key={item.type}
                    variant="interactive"
                    className="flex flex-col justify-between"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/20 bg-primary-subtle text-primary">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <Badge variant="outline">CSV</Badge>
                      </div>
                      <CardTitle className="mt-2 text-base">{item.title}</CardTitle>
                      <CardDescription className="text-xs">{item.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 pt-0">
                      <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                        {item.columns}
                      </p>

                      {readyJob && (
                        <Button variant="secondary" size="sm" className="w-full" asChild>
                          <a href={readyJob.url} target="_blank" rel="noreferrer">
                            <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            Download Ready ({readyJob.completedAt})
                          </a>
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant={readyJob ? 'outline' : 'default'}
                        size="sm"
                        className="w-full"
                        onClick={() => handleExport(item.type)}
                        disabled={!!isExporting}
                      >
                        {isRunning ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Generating Export…
                          </>
                        ) : (
                          <>
                            <DownloadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                            Export CSV
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Warm Editorial Analytics Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Revenue Collection */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Revenue Collection</CardTitle>
                <CardDescription>Monthly aggregated fee settlements (INR)</CardDescription>
              </CardHeader>
              <CardContent className="h-80">
                {revenueData.length === 0 ? (
                  <EmptyState
                    type="fees"
                    title="No revenue data yet"
                    description="Completed monthly fee transactions will display once recorded."
                  />
                ) : !mounted ? (
                  <Skeleton className="h-full w-full rounded-lg" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={revenueData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={{ stroke: palette.grid }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatCompactInr}
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip cursor={{ fill: palette.cursorFill }} content={<RevenueTooltip />} />
                      <Bar
                        dataKey="collectedRupees"
                        name="Revenue"
                        fill={palette.emerald}
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Lead Sources Funnel */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Lead Sources Funnel</CardTitle>
                <CardDescription>Prospective student acquisition channel mix</CardDescription>
              </CardHeader>
              <CardContent className="h-80">
                {funnelData.length === 0 ? (
                  <EmptyState
                    type="generic"
                    title="No lead source data"
                    description="Admissions inquiries will display across channels once logged."
                  />
                ) : !mounted ? (
                  <Skeleton className="h-full w-full rounded-lg" />
                ) : (
                  <div className="flex h-full flex-col items-center justify-between gap-4 sm:flex-row">
                    <div className="h-56 w-full sm:h-64 sm:w-3/5">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={funnelData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={52}
                            outerRadius={84}
                            paddingAngle={3}
                          >
                            {funnelData.map((entry, idx) => (
                              <Cell
                                key={entry.name}
                                fill={donutColors.at(idx % donutColors.length) ?? palette.emerald}
                              />
                            ))}
                          </Pie>
                          <Tooltip content={<FunnelTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="w-full space-y-2 sm:w-2/5">
                      {funnelData.map((entry, idx) => (
                        <div key={entry.name} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 truncate text-foreground">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  donutColors.at(idx % donutColors.length) ?? palette.emerald,
                              }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{entry.name}</span>
                          </span>
                          <span className="numeric font-semibold text-muted-foreground">
                            {entry.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Attendance Trends */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BarChart2 className="h-4 w-4 text-primary" aria-hidden="true" />
                    Weekly Attendance Velocity
                  </CardTitle>
                  <CardDescription>
                    Aggregated present vs. absent attendance marks per week
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
                    Present
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="h-2.5 w-2.5 rounded-full bg-highlight" aria-hidden="true" />
                    Absent
                  </span>
                </div>
              </CardHeader>
              <CardContent className="h-80">
                {attendanceData.length === 0 ? (
                  <EmptyState
                    type="attendance"
                    title="No attendance trend data"
                    description="Weekly presence and absence trends will display once classes are marked."
                  />
                ) : !mounted ? (
                  <Skeleton className="h-full w-full rounded-lg" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={attendanceData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="reportPresentFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={palette.emerald} stopOpacity={0.25} />
                          <stop offset="95%" stopColor={palette.emerald} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={{ stroke: palette.grid }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={42}
                      />
                      <Tooltip content={<AttendanceTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="present"
                        stroke={palette.emerald}
                        strokeWidth={2}
                        fill="url(#reportPresentFill)"
                      />
                      <Area
                        type="monotone"
                        dataKey="absent"
                        stroke={palette.amber}
                        strokeWidth={2}
                        fillOpacity={0}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Live Academic & Exam Performance */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Award className="h-4 w-4 text-primary" aria-hidden="true" />
                    Exam &amp; Cohort Performance (Live)
                  </CardTitle>
                  <CardDescription>
                    Real-time exam pass rates, cohort averages, and subject benchmarks filtered by session &amp; batch
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={perfSessionId}
                    onValueChange={(val) => {
                      setPerfSessionId(val);
                      setPerfBatchId('ALL');
                    }}
                  >
                    <SelectTrigger className="w-44 bg-background" aria-label="Filter academic performance by session">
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
                  <Select value={perfBatchId} onValueChange={setPerfBatchId}>
                    <SelectTrigger className="w-44 bg-background" aria-label="Filter academic performance by batch">
                      <SelectValue placeholder="All Batches" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Batches</SelectItem>
                      {filteredBatches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                {perfLoading ? (
                  <Skeleton className="h-44 w-full rounded-xl" />
                ) : !academicPerf || academicPerf.exams.length === 0 ? (
                  <EmptyState
                    type="exams"
                    title="No exams recorded for the selected filters"
                    description="Schedule exams and record student marks to populate live cohort analytics."
                    className="py-6"
                  />
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Exams analyzed
                        </p>
                        <p className="numeric mt-1 text-xl font-bold text-foreground">
                          {academicPerf.summary.totalExams}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Evaluated entries
                        </p>
                        <p className="numeric mt-1 text-xl font-bold text-foreground">
                          {academicPerf.summary.evaluatedSubmissions}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Overall average
                        </p>
                        <p className="numeric mt-1 text-xl font-bold text-primary">
                          {academicPerf.summary.averagePercentage.toFixed(1)}%
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Cohort pass rate
                        </p>
                        <p className="numeric mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                          {academicPerf.summary.passRate.toFixed(1)}%
                        </p>
                      </div>
                    </div>

                    {academicPerf.subjectAverages.length > 0 && mounted && (
                      <div className="h-60 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={academicPerf.subjectAverages}
                            margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
                          >
                            <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="subjectName"
                              tick={{ fill: palette.tick, fontSize: 11 }}
                              axisLine={{ stroke: palette.grid }}
                              tickLine={false}
                            />
                            <YAxis
                              domain={[0, 100]}
                              tick={{ fill: palette.tick, fontSize: 11 }}
                              axisLine={false}
                              tickLine={false}
                              width={36}
                            />
                            <Bar
                              dataKey="averagePercentage"
                              name="Avg %"
                              fill={palette.emerald}
                              radius={[6, 6, 0, 0]}
                              maxBarSize={44}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}

                    <div className="overflow-x-auto rounded-xl border border-border">
                      <Table className="data-table">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Exam</TableHead>
                            <TableHead>Batch &amp; Session</TableHead>
                            <TableHead className="text-right">Evaluated</TableHead>
                            <TableHead className="text-right">Avg %</TableHead>
                            <TableHead className="text-right">Pass Rate</TableHead>
                            <TableHead className="text-right">Details</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {academicPerf.exams.map((exam) => (
                            <TableRow key={exam.examId}>
                              <TableCell className="font-medium text-foreground">
                                {exam.name}
                                {exam.course?.name && (
                                  <span className="block text-xs font-normal text-muted-foreground">
                                    {exam.course.name}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {exam.batch?.name && (
                                    <Badge variant="outline">{exam.batch.name}</Badge>
                                  )}
                                  {exam.session?.name && (
                                    <Badge variant="secondary" className="numeric">
                                      {exam.session.name}
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="numeric text-right">
                                {exam.studentsEvaluated}/{exam.enrolledCount}
                              </TableCell>
                              <TableCell className="numeric text-right font-semibold text-foreground">
                                {exam.averagePercentage.toFixed(1)}%
                              </TableCell>
                              <TableCell className="numeric text-right">
                                <Badge variant={exam.passRate >= 60 ? 'success' : 'warning'}>
                                  {exam.passRate.toFixed(1)}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <Button variant="ghost" size="sm" asChild>
                                  <Link href={`/exams/${exam.examId}/results`}>View</Link>
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
