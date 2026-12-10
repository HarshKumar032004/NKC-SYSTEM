'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { StudentExamPerformanceResponse } from '@nkc/shared-types';
import { Award, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { apiClient } from '@/lib/api/client';
import { useTheme } from '@/components/theme/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface ImprovementTooltipPayloadItem {
  name?: string;
  value?: number | string;
  payload?: {
    examTitle?: string;
    examDate?: string;
    marksObtained?: number;
    maxMarks?: number;
    percentage?: number;
    batchAveragePercent?: number;
    rank?: number;
    totalStudents?: number;
    subjectName?: string;
    averagePercent?: number;
    latestPercent?: number;
  };
}

function StudentImprovementTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<ImprovementTooltipPayloadItem>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-md">
      <p className="font-semibold text-foreground">{row.examTitle || row.subjectName}</p>
      {row.examDate && (
        <p className="numeric text-[11px] text-muted-foreground">
          {new Date(row.examDate).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </p>
      )}
      <div className="mt-1.5 space-y-0.5">
        {row.percentage !== undefined && (
          <p className="numeric font-semibold text-primary">
            Student: {row.percentage.toFixed(1)}%
            {row.maxMarks ? ` (${row.marksObtained}/${row.maxMarks})` : ''}
          </p>
        )}
        {row.batchAveragePercent !== undefined && (
          <p className="numeric text-muted-foreground">
            Batch Avg: {row.batchAveragePercent.toFixed(1)}%
          </p>
        )}
        {row.rank !== undefined && row.totalStudents !== undefined && (
          <p className="numeric font-medium text-emerald-700 dark:text-emerald-300">
            Rank #{row.rank} of {row.totalStudents}
          </p>
        )}
        {row.averagePercent !== undefined && row.latestPercent !== undefined && (
          <>
            <p className="numeric text-muted-foreground">
              Subject Avg: {row.averagePercent.toFixed(1)}%
            </p>
            <p className="numeric font-semibold text-primary">
              Latest Score: {row.latestPercent.toFixed(1)}%
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export function StudentExamImprovementSection({ studentId }: { studentId: string }) {
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');

  const { data, isLoading } = useQuery<StudentExamPerformanceResponse>({
    queryKey: ['student-exam-performance', studentId],
    queryFn: async () => {
      const res = await apiClient.get<StudentExamPerformanceResponse>(
        `/students/${studentId}/exam-performance`,
      );
      return res.data;
    },
    enabled: Boolean(studentId),
    staleTime: 60_000,
  });

  const activeSubjectData = useMemo(() => {
    if (!data || selectedSubject === 'ALL') return null;
    return (
      data.subjectBreakdown.find(
        (s) => s.subjectName.toLowerCase() === selectedSubject.toLowerCase(),
      ) ?? null
    );
  }, [data, selectedSubject]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!data || data.summary.totalExams === 0) {
    return null;
  }

  const palette = isDark
    ? {
        emerald: '#14B8A6',
        amber: '#F59E0B',
        slate: '#94A3B8',
        grid: '#272B2F',
        tick: '#A8A29E',
      }
    : {
        emerald: '#0F766E',
        amber: '#D97706',
        slate: '#64748B',
        grid: '#E7E5E0',
        tick: '#64605A',
      };

  const delta = data.summary.overallImprovementDelta;

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Overall Improvement
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              {delta >= 0 ? (
                <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              )}
              <span
                className={cn(
                  'numeric text-2xl font-bold',
                  delta > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : delta < 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-foreground',
                )}
              >
                {delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">First vs latest exam</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Best Rank
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              <Award className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span className="numeric text-2xl font-bold text-foreground">
                {data.summary.bestRank !== null ? `#${data.summary.bestRank}` : '—'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Highest batch position</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Overall Average
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-primary">
              {data.summary.overallAveragePercent.toFixed(1)}%
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Across all exams taken</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Exams Taken
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-foreground">
              {data.summary.totalExams}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {data.subjectBreakdown.length} subject(s) tracked
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Overall Exam Improvement vs Batch Average */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Overall Improvement vs Batch Average
          </CardTitle>
          <CardDescription>
            Student percentage trajectory alongside batch average and exam rank across chronological tests.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!mounted ? (
            <Skeleton className="h-64 w-full rounded-xl" />
          ) : (
            <div className="h-64 w-full min-w-0 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={data.overallTimeline}
                  margin={{ left: 0, right: 16, top: 8, bottom: 8 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis
                    dataKey="examTitle"
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    content={(props) => (
                      <StudentImprovementTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<ImprovementTooltipPayloadItem>}
                      />
                    )}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    name="Student %"
                    dataKey="percentage"
                    stroke={palette.emerald}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: palette.emerald, strokeWidth: 0 }}
                    activeDot={{ r: 6, fill: palette.emerald, strokeWidth: 0 }}
                  />
                  <Line
                    type="monotone"
                    name="Batch Avg %"
                    dataKey="batchAveragePercent"
                    stroke={palette.amber}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3, fill: palette.amber, strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Subject-Wise Improvement Graph & Progress Table */}
      {data.subjectBreakdown.length > 0 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Subject-Wise Improvement &amp; Ranks</CardTitle>
              <CardDescription>
                Filter by subject to inspect chronological progress or compare all subject averages vs latest score.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedSubject('ALL')}
                className={cn(
                  'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                  selectedSubject === 'ALL'
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                All Subjects
              </button>
              {data.subjectBreakdown.map((sub) => (
                <button
                  key={sub.subjectName}
                  type="button"
                  onClick={() => setSelectedSubject(sub.subjectName)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                    selectedSubject.toLowerCase() === sub.subjectName.toLowerCase()
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {sub.subjectName}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!mounted ? (
              <Skeleton className="h-60 w-full rounded-xl" />
            ) : activeSubjectData ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">
                    Avg: <strong className="numeric ml-1">{activeSubjectData.averagePercent.toFixed(1)}%</strong>
                  </Badge>
                  <Badge variant="outline">
                    Best Rank: <strong className="numeric ml-1">#{activeSubjectData.bestRank}</strong>
                  </Badge>
                  <Badge
                    variant={
                      activeSubjectData.improvementDelta >= 0 ? 'success' : 'destructive'
                    }
                    className="numeric"
                  >
                    {activeSubjectData.improvementDelta > 0
                      ? `+${activeSubjectData.improvementDelta.toFixed(1)}% trend`
                      : `${activeSubjectData.improvementDelta.toFixed(1)}% trend`}
                  </Badge>
                </div>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={activeSubjectData.history}
                      margin={{ left: 0, right: 16, top: 8, bottom: 8 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={palette.grid} />
                      <XAxis
                        dataKey="examTitle"
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fill: palette.tick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={36}
                      />
                      <Tooltip
                        content={(props) => (
                          <StudentImprovementTooltip
                            active={props.active}
                            payload={props.payload as ReadonlyArray<ImprovementTooltipPayloadItem>}
                          />
                        )}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line
                        type="monotone"
                        name={`${activeSubjectData.subjectName} %`}
                        dataKey="percentage"
                        stroke={palette.emerald}
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: palette.emerald, strokeWidth: 0 }}
                      />
                      <Line
                        type="monotone"
                        name="Batch Avg %"
                        dataKey="batchAveragePercent"
                        stroke={palette.amber}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={{ r: 3, fill: palette.amber, strokeWidth: 0 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.subjectBreakdown}
                    margin={{ left: 0, right: 16, top: 8, bottom: 8 }}
                  >
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={palette.grid} />
                    <XAxis
                      dataKey="subjectName"
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: palette.tick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      content={(props) => (
                        <StudentImprovementTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<ImprovementTooltipPayloadItem>}
                        />
                      )}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      name="Subject Avg %"
                      dataKey="averagePercent"
                      fill={palette.slate}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      name="Latest Score %"
                      dataKey="latestPercent"
                      fill={palette.emerald}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-border">
              <Table aria-label="Subject-wise improvement summary">
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead className="text-right">Exams</TableHead>
                    <TableHead className="text-right">Avg %</TableHead>
                    <TableHead className="text-right">Latest %</TableHead>
                    <TableHead className="text-right">Best Rank</TableHead>
                    <TableHead className="text-right">Improvement</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.subjectBreakdown.map((sub) => (
                    <TableRow key={sub.subjectName}>
                      <TableCell className="font-medium text-foreground">
                        {sub.subjectName}
                      </TableCell>
                      <TableCell className="numeric text-right">{sub.examCount}</TableCell>
                      <TableCell className="numeric text-right">
                        {sub.averagePercent.toFixed(1)}%
                      </TableCell>
                      <TableCell className="numeric text-right font-semibold text-foreground">
                        {sub.latestPercent.toFixed(1)}%
                      </TableCell>
                      <TableCell className="numeric text-right font-semibold text-primary">
                        #{sub.bestRank}
                      </TableCell>
                      <TableCell className="numeric text-right">
                        <Badge
                          variant={
                            sub.improvementDelta > 0
                              ? 'success'
                              : sub.improvementDelta < 0
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {sub.improvementDelta > 0
                            ? `+${sub.improvementDelta.toFixed(1)}%`
                            : `${sub.improvementDelta.toFixed(1)}%`}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
