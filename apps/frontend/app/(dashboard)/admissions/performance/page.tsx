'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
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
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  PieChart as PieChartIcon,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { useTheme } from '@/components/theme/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state-patterns';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface LeadAnalyticsItem {
  id: string;
  status: string;
  source?: string | null;
  assignedCounselor?: { id?: string; email?: string | null } | null;
}

interface CounselorMetric {
  name: string;
  Total: number;
  Active: number;
  Converted: number;
  Lost: number;
  conversionRate: number;
}

interface ChartTooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

const LIGHT_DONUT_COLORS = ['#0F766E', '#D97706', '#0D9488', '#57534E', '#BE123C', '#0284C7'];
const DARK_DONUT_COLORS = ['#14B8A6', '#F59E0B', '#2DD4BF', '#A8A29E', '#F43F5E', '#38BDF8'];

function EditorialTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ReadonlyArray<ChartTooltipEntry>;
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3.5 py-2.5 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      {label !== undefined && <p className="font-semibold text-foreground">{String(label)}</p>}
      <div className={cn('space-y-1', label !== undefined && 'mt-1.5')}>
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              {entry.color && (
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color }}
                  aria-hidden="true"
                />
              )}
              {String(entry.name ?? 'Count')}
            </span>
            <span className="numeric font-semibold text-foreground">
              {Number(entry.value ?? 0).toLocaleString('en-IN')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PerformanceSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-live="polite" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="mt-3 h-7 w-16" />
            <Skeleton className="mt-2 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="h-80 p-6">
          <Skeleton className="h-full w-full rounded-xl" />
        </Card>
        <Card className="h-80 p-6">
          <Skeleton className="h-full w-full rounded-xl" />
        </Card>
      </div>
      <Card className="h-80 p-6">
        <Skeleton className="h-full w-full rounded-xl" />
      </Card>
    </div>
  );
}

export default function PerformanceDashboard() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const {
    data: leads = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<LeadAnalyticsItem[]>({
    queryKey: ['leads', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<LeadAnalyticsItem[]>('/admissions/leads', {
        params: { branchId: activeBranchId },
      });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  const analytics = useMemo(() => {
    const statusMap = new Map<string, number>();
    const sourceMap = new Map<string, number>();
    const counselorMap = new Map<string, CounselorMetric>();

    for (const lead of leads) {
      statusMap.set(lead.status, (statusMap.get(lead.status) ?? 0) + 1);

      const src = lead.source?.trim() || 'Direct / Unspecified';
      sourceMap.set(src, (sourceMap.get(src) ?? 0) + 1);

      const counselor = lead.assignedCounselor?.email || 'Unassigned';
      const current = counselorMap.get(counselor) ?? {
        name: counselor,
        Total: 0,
        Active: 0,
        Converted: 0,
        Lost: 0,
        conversionRate: 0,
      };
      current.Total += 1;
      if (lead.status === 'CONVERTED') current.Converted += 1;
      else if (lead.status === 'LOST') current.Lost += 1;
      else current.Active += 1;
      current.conversionRate =
        current.Total > 0 ? Math.round((current.Converted / current.Total) * 1000) / 10 : 0;
      counselorMap.set(counselor, current);
    }

    const totalLeads = leads.length;
    const converted = statusMap.get('CONVERTED') ?? 0;
    const lost = statusMap.get('LOST') ?? 0;
    const activeInPipeline = totalLeads - converted - lost;
    const conversionRate = totalLeads > 0 ? ((converted / totalLeads) * 100).toFixed(1) : '0.0';

    const funnelData = [
      { stage: 'New', count: statusMap.get('NEW') ?? 0 },
      { stage: 'Contacted', count: statusMap.get('CONTACTED') ?? 0 },
      { stage: 'Demo Sched.', count: statusMap.get('DEMO_SCHEDULED') ?? 0 },
      { stage: 'Counseled', count: statusMap.get('COUNSELED') ?? 0 },
      { stage: 'Adm. Pending', count: statusMap.get('ADMISSION_PENDING') ?? 0 },
      { stage: 'Converted', count: converted },
    ];

    const sourceData = Array.from(sourceMap.entries())
      .map(([name, value]) => ({
        name,
        value,
        share: totalLeads > 0 ? Math.round((value / totalLeads) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.value - a.value);

    const counselorData = Array.from(counselorMap.values()).sort((a, b) => b.Total - a.Total);

    return {
      totalLeads,
      activeInPipeline,
      converted,
      conversionRate,
      funnelData,
      sourceData,
      counselorData,
    };
  }, [leads]);

  const palette = isDark
    ? {
        emerald: '#14B8A6',
        teal: '#2DD4BF',
        amber: '#F59E0B',
        rose: '#F43F5E',
        grid: '#272B2F',
        tick: '#A8A29E',
        cursorFill: 'rgba(20, 184, 166, 0.08)',
        donut: DARK_DONUT_COLORS,
      }
    : {
        emerald: '#0F766E',
        teal: '#0D9488',
        amber: '#D97706',
        rose: '#BE123C',
        grid: '#E7E5E0',
        tick: '#64605A',
        cursorFill: 'rgba(15, 118, 110, 0.06)',
        donut: LIGHT_DONUT_COLORS,
      };

  if (isLoading) return <PerformanceSkeleton />;

  if (isError) {
    return (
      <ErrorState
        title="Failed to load performance analytics"
        description="Unable to load admissions conversion data for this branch."
        onRetry={refetch}
      />
    );
  }

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Admissions Performance"
        description="Stage-by-stage funnel velocity, acquisition channels, and counselor conversion efficiency."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/admissions">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Pipeline
          </Link>
        </Button>
      </PageHeader>

      {/* ── KPI SUMMARY STRIP ── */}
      <section aria-label="Performance KPIs" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Total Inquiries',
            value: analytics.totalLeads.toLocaleString('en-IN'),
            hint: 'All branch leads',
            icon: Users,
            accent: 'border-primary/20 bg-primary-subtle text-primary',
          },
          {
            label: 'Active Pipeline',
            value: analytics.activeInPipeline.toLocaleString('en-IN'),
            hint: 'In progress across stages',
            icon: TrendingUp,
            accent: 'border-amber-500/25 bg-highlight-subtle text-highlight',
          },
          {
            label: 'Converted Enrollments',
            value: analytics.converted.toLocaleString('en-IN'),
            hint: 'Successfully admitted',
            icon: CheckCircle2,
            accent: 'border-success/20 bg-success-subtle text-success',
          },
          {
            label: 'Conversion Rate',
            value: `${analytics.conversionRate}%`,
            hint: 'Lead-to-student yield',
            icon: UserCheck,
            accent: 'border-info/20 bg-info-subtle text-info',
          },
        ].map(({ label, value, hint, icon: Icon, accent }) => (
          <Card key={label} className="min-w-0 overflow-hidden">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  <p className="numeric mt-2 text-2xl font-semibold tracking-tight text-foreground">
                    {value}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
                </div>
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', accent)}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* ── FUNNEL & SOURCE CHARTS ── */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">Conversion Funnel</CardTitle>
            <CardDescription>Lead volume distribution across admissions stages</CardDescription>
          </CardHeader>
          <CardContent>
            {!mounted ? (
              <Skeleton className="h-72 w-full rounded-xl" />
            ) : analytics.totalLeads > 0 ? (
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.funnelData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="stage"
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      dy={6}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={38}
                    />
                    <Tooltip
                      cursor={{ fill: palette.cursorFill, radius: 6 }}
                      content={(tooltipProps) => (
                        <EditorialTooltip
                          active={tooltipProps.active}
                          label={tooltipProps.label}
                          payload={tooltipProps.payload as ReadonlyArray<ChartTooltipEntry>}
                        />
                      )}
                    />
                    <Bar
                      dataKey="count"
                      name="Leads"
                      fill={palette.emerald}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={42}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState
                icon={BarChart3}
                title="No funnel data"
                description="Create leads in the pipeline to visualize stage conversion."
                className="h-72 border-0 bg-transparent"
              />
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Lead Sources</CardTitle>
            <CardDescription>Inbound acquisition channels by volume</CardDescription>
          </CardHeader>
          <CardContent>
            {!mounted ? (
              <Skeleton className="h-72 w-full rounded-xl" />
            ) : analytics.sourceData.length > 0 ? (
              <div className="space-y-4">
                <div className="h-52 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.sourceData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={54}
                        outerRadius={82}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {analytics.sourceData.map((entry, index) => (
                          <Cell
                            key={entry.name}
                            fill={palette.donut.at(index % palette.donut.length) ?? palette.emerald}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        content={(tooltipProps) => (
                          <EditorialTooltip
                            active={tooltipProps.active}
                            payload={tooltipProps.payload as ReadonlyArray<ChartTooltipEntry>}
                          />
                        )}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <ul className="space-y-1.5 border-t border-border/70 pt-3">
                  {analytics.sourceData.slice(0, 5).map((source, index) => (
                    <li
                      key={source.name}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="inline-flex min-w-0 items-center gap-2 text-foreground">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              palette.donut.at(index % palette.donut.length) ?? palette.emerald,
                          }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{source.name}</span>
                      </span>
                      <span className="numeric shrink-0 font-medium text-muted-foreground">
                        {source.value} ({source.share}%)
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <EmptyState
                icon={PieChartIcon}
                title="No source data"
                description="Lead source attribution will appear here as inquiries arrive."
                className="h-72 border-0 bg-transparent"
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── COUNSELOR PERFORMANCE CHART & BREAKDOWN TABLE ── */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">Counselor Performance</CardTitle>
          <CardDescription>
            Lead assignments, active pipeline, and conversion yield per counselor
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {!mounted ? (
            <Skeleton className="h-72 w-full rounded-xl" />
          ) : analytics.counselorData.length > 0 ? (
            <>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.counselorData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      dy={6}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={38}
                    />
                    <Tooltip
                      cursor={{ fill: palette.cursorFill, radius: 6 }}
                      content={(tooltipProps) => (
                        <EditorialTooltip
                          active={tooltipProps.active}
                          label={tooltipProps.label}
                          payload={tooltipProps.payload as ReadonlyArray<ChartTooltipEntry>}
                        />
                      )}
                    />
                    <Bar
                      dataKey="Converted"
                      fill={palette.emerald}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="Active"
                      fill={palette.amber}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="Lost"
                      fill={palette.rose}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-hidden rounded-xl border border-border">
                <Table className="data-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Counselor</TableHead>
                      <TableHead className="text-right">Total Leads</TableHead>
                      <TableHead className="text-right">Active</TableHead>
                      <TableHead className="text-right">Converted</TableHead>
                      <TableHead className="text-right">Lost</TableHead>
                      <TableHead className="text-right">Win Rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {analytics.counselorData.map((row) => (
                      <TableRow key={row.name}>
                        <TableCell className="font-medium text-foreground">{row.name}</TableCell>
                        <TableCell className="numeric text-right">{row.Total}</TableCell>
                        <TableCell className="numeric text-right">{row.Active}</TableCell>
                        <TableCell className="numeric text-right font-semibold text-success">
                          {row.Converted}
                        </TableCell>
                        <TableCell className="numeric text-right text-destructive">
                          {row.Lost}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge
                            variant={row.conversionRate >= 25 ? 'success' : 'secondary'}
                            className="numeric"
                          >
                            {row.conversionRate}%
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : (
            <EmptyState
              icon={Users}
              title="No counselor data"
              description="Counselor metrics will display once leads are assigned."
              className="h-64 border-0 bg-transparent"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
