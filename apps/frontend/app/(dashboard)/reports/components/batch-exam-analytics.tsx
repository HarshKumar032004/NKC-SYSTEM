'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { BatchExamAnalyticsResponse } from '@nkc/shared-types';
import { ArrowUpRight, Award, BarChart3, Trophy } from 'lucide-react';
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
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { useTheme } from '@/components/theme/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface BatchTooltipPayloadItem {
  name?: string;
  value?: number | string;
  payload?: {
    sessionName?: string;
    batchName?: string;
    studentCount?: number;
    examCount?: number;
    averagePercent?: number;
    top10AveragePercent?: number;
    highestPercent?: number;
    passPercent?: number;
    examTitle?: string;
    appearedCount?: number;
  };
}

function BatchAnalyticsTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<BatchTooltipPayloadItem>;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-md">
      <p className="font-semibold text-foreground">
        {row.examTitle || `${row.batchName || 'Cohort'} (${row.sessionName || ''})`}
      </p>
      <div className="mt-1 space-y-0.5">
        {row.averagePercent !== undefined && (
          <p className="numeric text-muted-foreground">
            Batch Average: <strong className="text-foreground">{row.averagePercent.toFixed(1)}%</strong>
          </p>
        )}
        {row.top10AveragePercent !== undefined && (
          <p className="numeric text-primary font-semibold">
            Top-10 Avg: {row.top10AveragePercent.toFixed(1)}%
          </p>
        )}
        {row.highestPercent !== undefined && (
          <p className="numeric text-emerald-700 dark:text-emerald-300 font-semibold">
            Highest Score: {row.highestPercent.toFixed(1)}%
          </p>
        )}
        {row.passPercent !== undefined && (
          <p className="numeric text-muted-foreground">
            Pass Rate: {row.passPercent.toFixed(1)}% ({row.studentCount} students)
          </p>
        )}
      </div>
    </div>
  );
}

export function BatchExamAnalyticsCard() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { sessions } = useAcademicSessions();
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const [selectedBatchName, setSelectedBatchName] = useState('ALL');
  const [selectedSessionId, setSelectedSessionId] = useState('ALL');
  const [selectedSubject, setSelectedSubject] = useState('ALL');
  const [selectedExamId, setSelectedExamId] = useState('LATEST');

  const { data, isLoading } = useQuery<BatchExamAnalyticsResponse>({
    queryKey: [
      'batch-exam-performance',
      activeBranchId,
      selectedBatchName,
      selectedSessionId,
      selectedSubject,
      selectedExamId,
    ],
    queryFn: async () => {
      const res = await apiClient.get<BatchExamAnalyticsResponse>(
        '/reports/batch-exam-performance',
        {
          params: {
            ...(selectedBatchName !== 'ALL' ? { batchName: selectedBatchName } : {}),
            ...(selectedSessionId !== 'ALL' ? { sessionId: selectedSessionId } : {}),
            ...(selectedSubject !== 'ALL' ? { subject: selectedSubject } : {}),
            ...(selectedExamId !== 'LATEST' ? { examId: selectedExamId } : {}),
          },
        },
      );
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    staleTime: 30_000,
  });

  const palette = isDark
    ? {
        emerald: '#14B8A6',
        teal: '#0EA5E9',
        amber: '#F59E0B',
        slate: '#94A3B8',
        grid: '#272B2F',
        tick: '#A8A29E',
      }
    : {
        emerald: '#0F766E',
        teal: '#0284C7',
        amber: '#D97706',
        slate: '#64748B',
        grid: '#E7E5E0',
        tick: '#64605A',
      };

  return (
    <Card id="batch-exam-analytics" className="lg:col-span-2">
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Trophy className="h-4 w-4 text-primary" aria-hidden="true" />
            Batch &amp; Session Rank-Wise Exam Comparison
          </CardTitle>
          <CardDescription>
            Compare a batch cohort across Academic Sessions (e.g., 2025-26 vs 2026-27) by Average %, Top-10 Rankers Average %, Highest Score %, and Leaderboard ranks.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={selectedBatchName}
            onValueChange={(val) => {
              setSelectedBatchName(val);
              setSelectedExamId('LATEST');
            }}
          >
            <SelectTrigger className="w-44 bg-background" aria-label="Select Batch Cohort">
              <SelectValue placeholder="All Batches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Batches</SelectItem>
              {(data?.availableBatches ?? []).map((b) => (
                <SelectItem key={b.batchName} value={b.batchName}>
                  {b.batchName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={selectedSessionId}
            onValueChange={(val) => {
              setSelectedSessionId(val);
              setSelectedExamId('LATEST');
            }}
          >
            <SelectTrigger className="w-44 bg-background" aria-label="Select Academic Session">
              <SelectValue placeholder="All Sessions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Compare All Sessions</SelectItem>
              {sessions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  <span className="numeric">{s.name}</span>
                  {s.isCurrent ? ' (Current)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {(data?.availableSubjects?.length ?? 0) > 0 && (
            <Select value={selectedSubject} onValueChange={setSelectedSubject}>
              <SelectTrigger className="w-40 bg-background" aria-label="Filter Subject">
                <SelectValue placeholder="All Subjects" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Subjects</SelectItem>
                {(data?.availableSubjects ?? []).map((sub) => (
                  <SelectItem key={sub} value={sub}>
                    {sub}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {(data?.examsList?.length ?? 0) > 0 && (
            <Select value={selectedExamId} onValueChange={setSelectedExamId}>
              <SelectTrigger className="w-48 bg-background" aria-label="Select Leaderboard Exam">
                <SelectValue placeholder="Latest Exam" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="LATEST">Latest Evaluated Exam</SelectItem>
                {(data?.examsList ?? []).map((ex) => (
                  <SelectItem key={ex.examId} value={ex.examId}>
                    {ex.examTitle} ({ex.sessionName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {isLoading ? (
          <Skeleton className="h-72 w-full rounded-xl" />
        ) : !data || data.examProgression.length === 0 ? (
          <EmptyState
            type="exams"
            title="No exam analytics available for these filters"
            description="Select another batch or record exam marks to compare cohorts across sessions."
            className="py-8"
          />
        ) : (
          <>
            {/* Session-Wise Batch Comparison Chart */}
            {data.sessionComparison.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <BarChart3 className="h-4 w-4 text-primary" />
                    Session-Wise Batch Score &amp; Top-10 Rankers Comparison
                  </h4>
                  <Badge variant="secondary" className="numeric">
                    {data.sessionComparison.length} cohort session(s)
                  </Badge>
                </div>

                {mounted && (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.sessionComparison}
                        margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="sessionName"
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
                        <Tooltip
                          content={(props) => (
                            <BatchAnalyticsTooltip
                              active={props.active}
                              payload={props.payload as ReadonlyArray<BatchTooltipPayloadItem>}
                            />
                          )}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar
                          name="Batch Average %"
                          dataKey="averagePercent"
                          fill={palette.slate}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={38}
                        />
                        <Bar
                          name="Top-10 Rankers Avg %"
                          dataKey="top10AveragePercent"
                          fill={palette.emerald}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={38}
                        />
                        <Bar
                          name="Highest Score %"
                          dataKey="highestPercent"
                          fill={palette.amber}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={38}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}

            {/* Exam-by-Exam Progression Chart + Rank Distribution */}
            {data.examProgression.length > 0 && mounted && (
              <div className="space-y-3 border-t border-border pt-5">
                <h4 className="text-sm font-semibold text-foreground">
                  Exam-by-Exam Batch Progression (Average % vs Top-10 Rankers %)
                </h4>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={data.examProgression}
                      margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="examTitle"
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
                      <Tooltip
                        content={(props) => (
                          <BatchAnalyticsTooltip
                            active={props.active}
                            payload={props.payload as ReadonlyArray<BatchTooltipPayloadItem>}
                          />
                        )}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line
                        type="monotone"
                        name="Batch Avg %"
                        dataKey="averagePercent"
                        stroke={palette.teal}
                        strokeWidth={2}
                        dot={{ r: 3.5, fill: palette.teal }}
                      />
                      <Line
                        type="monotone"
                        name="Top-10 Avg %"
                        dataKey="top10AveragePercent"
                        stroke={palette.emerald}
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: palette.emerald }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Rank-Wise Leaderboard */}
            <div className="space-y-3 border-t border-border pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Award className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  Rank-Wise Leaderboard
                </h4>
                {data.rankLeaderboard[0] && (
                  <Badge variant="outline" className="text-xs">
                    {data.rankLeaderboard[0].examTitle} · {data.rankLeaderboard[0].batchName} ({data.rankLeaderboard[0].sessionName})
                  </Badge>
                )}
              </div>

              {data.rankLeaderboard.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No marks evaluated yet for the selected exam.
                </p>
              ) : (
                <div className="max-h-80 overflow-auto rounded-xl border border-border">
                  <Table aria-label="Batch exam rank leaderboard">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-16">Rank</TableHead>
                        <TableHead>Enrol. No.</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Batch &amp; Session</TableHead>
                        <TableHead className="text-right">Marks</TableHead>
                        <TableHead className="text-right">Score %</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rankLeaderboard.map((entry) => (
                        <TableRow key={`${entry.examId}-${entry.studentId}`}>
                          <TableCell className="numeric font-bold text-foreground">
                            <Badge
                              variant={
                                entry.rank <= 3
                                  ? 'success'
                                  : entry.rank <= 10
                                    ? 'primary'
                                    : 'outline'
                              }
                              className="numeric"
                            >
                              #{entry.rank}
                            </Badge>
                          </TableCell>
                          <TableCell className="numeric text-xs text-muted-foreground">
                            {entry.enrollmentNo}
                          </TableCell>
                          <TableCell>
                            <Link
                              href={`/students/${entry.studentId}`}
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              {entry.studentName}
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {entry.batchName} · <span className="numeric">{entry.sessionName}</span>
                          </TableCell>
                          <TableCell className="numeric text-right text-xs">
                            {entry.marksObtained} / {entry.maxMarks}
                          </TableCell>
                          <TableCell className="numeric text-right font-semibold text-foreground">
                            {entry.percentage.toFixed(1)}%
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
