'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, BarChart3, TrendingUp } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/state-patterns';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';

export interface MonthlyCashflowRow {
  key: string;
  month: string;
  year: number;
  feeInflow: number;
  maintenanceOutflow: number;
  payrollOutflow: number;
  totalOutflow: number;
  netSurplus: number;
}

export interface FinancialSummaryRow {
  month?: string | Date;
  total_collected?: number | string | null;
  total_transactions?: number | string | null;
}

export interface AttendanceTrendRow {
  week?: string | Date;
  batch_id?: string;
  total_records?: number | string | null;
  present_count?: number | string | null;
  absent_count?: number | string | null;
}

interface NormalizedFinancialPoint {
  key: string;
  monthLabel: string;
  collectedPaise: number;
  collectedRupees: number;
  transactions: number;
  timestamp: number;
}

interface NormalizedAttendancePoint {
  key: string;
  weekLabel: string;
  present: number;
  absent: number;
  total: number;
  attendanceRate: number;
  timestamp: number;
}

interface ChartTooltipEntry {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string;
  payload?: Record<string, unknown>;
}

function formatCompactInr(rupees: number): string {
  if (!Number.isFinite(rupees) || rupees <= 0) return '₹0';
  if (rupees >= 10_000_000) return `₹${(rupees / 10_000_000).toFixed(1)}Cr`;
  if (rupees >= 100_000) return `₹${(rupees / 100_000).toFixed(1)}L`;
  if (rupees >= 1_000) return `₹${Math.round(rupees / 1_000)}k`;
  return `₹${Math.round(rupees)}`;
}

function normalizeFinancialData(rows: FinancialSummaryRow[]): NormalizedFinancialPoint[] {
  const byMonth = new Map<string, NormalizedFinancialPoint>();

  for (const row of rows) {
    if (!row?.month) continue;
    const date = new Date(row.month);
    if (Number.isNaN(date.getTime())) continue;

    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const collectedPaise = Number(row.total_collected ?? 0);
    const transactions = Number(row.total_transactions ?? 0);
    const existing = byMonth.get(key);

    if (existing) {
      const nextPaise = existing.collectedPaise + (Number.isFinite(collectedPaise) ? collectedPaise : 0);
      existing.collectedPaise = nextPaise;
      existing.collectedRupees = nextPaise / 100;
      existing.transactions += Number.isFinite(transactions) ? transactions : 0;
    } else {
      const safePaise = Number.isFinite(collectedPaise) ? collectedPaise : 0;
      byMonth.set(key, {
        key,
        monthLabel: new Intl.DateTimeFormat('en-IN', {
          month: 'short',
          year: '2-digit',
        }).format(date),
        collectedPaise: safePaise,
        collectedRupees: safePaise / 100,
        transactions: Number.isFinite(transactions) ? transactions : 0,
        timestamp: date.getTime(),
      });
    }
  }

  return Array.from(byMonth.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-12);
}

function normalizeAttendanceData(rows: AttendanceTrendRow[]): NormalizedAttendancePoint[] {
  const byWeek = new Map<string, NormalizedAttendancePoint>();

  for (const row of rows) {
    if (!row?.week) continue;
    const date = new Date(row.week);
    if (Number.isNaN(date.getTime())) continue;

    const key = date.toISOString().slice(0, 10);
    const present = Number(row.present_count ?? 0);
    const absent = Number(row.absent_count ?? 0);
    const total = Number(row.total_records ?? 0);
    const existing = byWeek.get(key);

    if (existing) {
      existing.present += Number.isFinite(present) ? present : 0;
      existing.absent += Number.isFinite(absent) ? absent : 0;
      existing.total += Number.isFinite(total) ? total : 0;
      existing.attendanceRate =
        existing.total > 0 ? Math.round((existing.present / existing.total) * 1000) / 10 : 0;
    } else {
      const safePresent = Number.isFinite(present) ? present : 0;
      const safeAbsent = Number.isFinite(absent) ? absent : 0;
      const safeTotal = Number.isFinite(total) ? total : 0;
      byWeek.set(key, {
        key,
        weekLabel: new Intl.DateTimeFormat('en-IN', {
          day: 'numeric',
          month: 'short',
        }).format(date),
        present: safePresent,
        absent: safeAbsent,
        total: safeTotal,
        attendanceRate: safeTotal > 0 ? Math.round((safePresent / safeTotal) * 1000) / 10 : 0,
        timestamp: date.getTime(),
      });
    }
  }

  return Array.from(byWeek.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-12);
}

function FinancialTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<ChartTooltipEntry>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as NormalizedFinancialPoint | undefined;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3.5 py-2.5 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">{point.monthLabel}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            Collected
          </span>
          <span className="numeric font-semibold text-foreground">
            {formatCurrencyFromPaise(point.collectedPaise)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Transactions</span>
          <span className="numeric font-medium text-muted-foreground">{point.transactions}</span>
        </div>
      </div>
    </div>
  );
}

function AttendanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<ChartTooltipEntry>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as NormalizedAttendancePoint | undefined;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3.5 py-2.5 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">Week of {point.weekLabel}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            Present
          </span>
          <span className="numeric font-semibold text-foreground">{point.present}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-highlight" aria-hidden="true" />
            Absent
          </span>
          <span className="numeric font-semibold text-foreground">{point.absent}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/80 pt-1">
          <span className="text-muted-foreground">Presence rate</span>
          <span className="numeric font-semibold text-primary">{point.attendanceRate}%</span>
        </div>
      </div>
    </div>
  );
}

export function DashboardTrends({
  financialSummary = [],
  attendanceTrends = [],
  monthlyCashflow = [],
}: {
  financialSummary?: FinancialSummaryRow[];
  attendanceTrends?: AttendanceTrendRow[];
  monthlyCashflow?: MonthlyCashflowRow[];
}) {
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const financialData = useMemo(() => normalizeFinancialData(financialSummary), [financialSummary]);
  const attendanceData = useMemo(() => normalizeAttendanceData(attendanceTrends), [attendanceTrends]);
  const cashflowChartData = useMemo(
    () =>
      monthlyCashflow.map((row) => ({
        monthLabel: `${row.month} '${String(row.year).slice(-2)}`,
        inflowRupees: row.feeInflow / 100,
        outflowRupees: row.totalOutflow / 100,
        maintenancePaise: row.maintenanceOutflow,
        payrollPaise: row.payrollOutflow,
        netPaise: row.netSurplus,
      })),
    [monthlyCashflow],
  );
  const hasCashflowSeries = useMemo(
    () =>
      cashflowChartData.some((c) => c.inflowRupees > 0 || c.outflowRupees > 0),
    [cashflowChartData],
  );

  const totalPeriodPaise = useMemo(
    () => financialData.reduce((acc, row) => acc + row.collectedPaise, 0),
    [financialData]
  );

  const latestAttendanceRate = attendanceData.at(-1)?.attendanceRate ?? null;

  const palette = isDark
    ? {
        emerald: '#14B8A6',
        amber: '#F59E0B',
        grid: '#272B2F',
        tick: '#A8A29E',
        cursorFill: 'rgba(20, 184, 166, 0.08)',
      }
    : {
        emerald: '#0F766E',
        amber: '#D97706',
        grid: '#E7E5E0',
        tick: '#64605A',
        cursorFill: 'rgba(15, 118, 110, 0.06)',
      };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* ── MONTHLY FEE COLLECTIONS (BAR CHART) ── */}
      <Card className="min-w-0 overflow-hidden lg:col-span-7">
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">
                {hasCashflowSeries ? 'Fee inflow vs operating outflow' : 'Fee collections'}
              </CardTitle>
              {financialData.length > 0 && (
                <Badge variant="success" className="numeric">
                  {formatCurrencyFromPaise(totalPeriodPaise)}
                </Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              {hasCashflowSeries
                ? '6-month fee receipts compared against settled maintenance & payroll'
                : 'Monthly settled tuition and boarding fee receipts'}
            </CardDescription>
          </div>
          <Link
            href="/reports"
            className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Analytics
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="pt-2">
          {!mounted ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : hasCashflowSeries ? (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={cashflowChartData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="monthLabel"
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    dy={6}
                  />
                  <YAxis
                    tickFormatter={(val: number) => formatCompactInr(val)}
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    cursor={{ fill: palette.cursorFill, radius: 6 }}
                    formatter={(value: unknown, name: unknown) => [
                      formatCurrencyFromPaise(Math.round(Number(value ?? 0) * 100)),
                      String(name),
                    ]}
                  />
                  <Bar
                    dataKey="inflowRupees"
                    name="Fee Inflow"
                    fill={palette.emerald}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    dataKey="outflowRupees"
                    name="Maintenance + Payroll"
                    fill={palette.amber}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : financialData.length > 0 ? (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={financialData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke={palette.grid}
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="monthLabel"
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    dy={6}
                  />
                  <YAxis
                    tickFormatter={(val: number) => formatCompactInr(val)}
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    cursor={{ fill: palette.cursorFill, radius: 6 }}
                    content={(tooltipProps) => (
                      <FinancialTooltip
                        active={tooltipProps.active}
                        payload={tooltipProps.payload as ReadonlyArray<ChartTooltipEntry>}
                      />
                    )}
                  />
                  <Bar
                    dataKey="collectedRupees"
                    name="Collected"
                    fill={palette.emerald}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={BarChart3}
              title="No fee collection trends yet"
              description="Settled monthly fee collections will appear here once transactions are recorded."
              className="h-64 border-0 bg-transparent py-6"
            />
          )}
        </CardContent>
      </Card>

      {/* ── WEEKLY ATTENDANCE TREND (AREA CHART) ── */}
      <Card className="min-w-0 overflow-hidden lg:col-span-5">
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Attendance pulse</CardTitle>
              {latestAttendanceRate !== null && (
                <Badge variant="info" className="numeric">
                  {latestAttendanceRate}% latest
                </Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              Weekly present vs absent records across batches
            </CardDescription>
          </div>
          <Link
            href="/attendance"
            className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Registers
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="pt-2">
          {!mounted ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : attendanceData.length > 0 ? (
            <div className="space-y-3">
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={attendanceData}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="emeraldAttendanceFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette.emerald} stopOpacity={0.22} />
                        <stop offset="95%" stopColor={palette.emerald} stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke={palette.grid}
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="weekLabel"
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      dy={6}
                    />
                    <YAxis
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                    />
                    <Tooltip
                      cursor={{ stroke: palette.grid, strokeWidth: 1, strokeDasharray: '4 4' }}
                      content={(tooltipProps) => (
                        <AttendanceTooltip
                          active={tooltipProps.active}
                          payload={tooltipProps.payload as ReadonlyArray<ChartTooltipEntry>}
                        />
                      )}
                    />
                    <Area
                      type="monotone"
                      dataKey="present"
                      name="Present"
                      stroke={palette.emerald}
                      strokeWidth={2}
                      fill="url(#emeraldAttendanceFill)"
                      activeDot={{ r: 5, fill: palette.emerald, strokeWidth: 0 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="absent"
                      name="Absent"
                      stroke={palette.amber}
                      strokeWidth={2}
                      fillOpacity={0}
                      fill="transparent"
                      activeDot={{ r: 4, fill: palette.amber, strokeWidth: 0 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="flex items-center justify-end gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                  Present
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-highlight" aria-hidden="true" />
                  Absent
                </span>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={TrendingUp}
              title="No attendance trends yet"
              description="Weekly attendance velocity will display once batch registers are marked."
              className="h-64 border-0 bg-transparent py-6"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
