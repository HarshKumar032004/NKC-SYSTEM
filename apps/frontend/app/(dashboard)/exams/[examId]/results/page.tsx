'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  FileText,
  Medal,
  PenLine,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { useTheme } from '@/components/theme/theme-provider';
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
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { startRouteProgress } from '@/components/ui/route-progress';
import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface RankedStudent {
  id?: string;
  enrollmentNumber?: string;
  name: string;
  total: number;
  maxMarks?: number;
  percentage?: number;
  grade?: string;
  passed?: boolean;
}

interface RankingsResponse {
  highest: number;
  lowest: number;
  average: number;
  median: number;
  students: RankedStudent[];
}

interface ExamDetails {
  id: string;
  name: string;
  totalMarks: number;
  subjects: Array<{
    id: string;
    name: string;
    maxMarks: number;
    passingMarks: number;
  }>;
}

interface DistributionBand {
  band: string;
  students: number;
}

function ScoreDistributionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: DistributionBand }>;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">{point.band} Bracket</p>
      <p className="mt-1 flex items-center gap-2 text-muted-foreground">
        <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
        Students: <span className="numeric font-bold text-foreground">{point.students}</span>
      </p>
    </div>
  );
}

export default function ExamResultsPage() {
  const params = useParams();
  const router = useRouter();
  const examId = params.examId as string;
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const {
    data: rankings,
    isLoading: rankingsLoading,
    isError: rankingsError,
    refetch,
  } = useQuery<RankingsResponse>({
    queryKey: ['exam-rankings', activeBranchId, examId],
    queryFn: async () => (await apiClient.get<RankingsResponse>(`/exams/${examId}/rankings`)).data,
    enabled: !!examId && !!activeBranchId,
  });

  const { data: exam } = useQuery<ExamDetails>({
    queryKey: ['exam-details', activeBranchId, examId],
    queryFn: async () => (await apiClient.get<ExamDetails>(`/exams/${examId}`)).data,
    enabled: !!examId && !!activeBranchId,
  });

  const analytics = useMemo(() => {
    const students = rankings?.students ?? [];
    if (students.length === 0) {
      return {
        gradedCount: 0,
        maxMarks: exam?.totalMarks || 0,
        passingTotal: 0,
        passRate: 0,
        averagePct: 0,
        distribution: [] as DistributionBand[],
      };
    }

    const maxMarks =
      exam?.totalMarks ||
      exam?.subjects?.reduce((sum, s) => sum + s.maxMarks, 0) ||
      Math.max(rankings?.highest || 0, 1);

    const passingTotal =
      exam?.subjects?.reduce((sum, s) => sum + s.passingMarks, 0) || Math.ceil(maxMarks * 0.35);

    let passCount = 0;
    const bandOrder = ['90-100%', '75-89%', '60-74%', '40-59%', '<40%'] as const;
    const bands = new Map<string, number>(bandOrder.map((b) => [b, 0]));

    for (const student of students) {
      if (student.total >= passingTotal) {
        passCount += 1;
      }
      const pct = maxMarks > 0 ? (student.total / maxMarks) * 100 : 0;
      const bucket =
        pct >= 90
          ? '90-100%'
          : pct >= 75
            ? '75-89%'
            : pct >= 60
              ? '60-74%'
              : pct >= 40
                ? '40-59%'
                : '<40%';
      bands.set(bucket, (bands.get(bucket) ?? 0) + 1);
    }

    return {
      gradedCount: students.length,
      maxMarks,
      passingTotal,
      passRate: Math.round((passCount / students.length) * 100),
      averagePct: maxMarks > 0 ? Math.round(((rankings?.average || 0) / maxMarks) * 100) : 0,
      distribution: bandOrder.map((band) => ({
        band,
        students: bands.get(band) ?? 0,
      })),
    };
  }, [exam, rankings]);

  const handleDownloadReport = async (studentId?: string) => {
    if (!studentId) {
      toast.error('Student identifier is unavailable for this ranking entry.');
      return;
    }
    setDownloadingId(studentId);
    try {
      const { data } = await apiClient.get<{ url: string }>(
        `/exams/${examId}/report-card/${studentId}`,
      );
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to generate report card.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const chartPalette = isDark
    ? {
        emerald: '#14B8A6',
        grid: '#272B2F',
        tick: '#A8A29E',
        cursorFill: 'rgba(20, 184, 166, 0.08)',
      }
    : {
        emerald: '#0F766E',
        grid: '#E7E5E0',
        tick: '#64605A',
        cursorFill: 'rgba(15, 118, 110, 0.06)',
      };

  const students = rankings?.students ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/exams">Exams &amp; Grading</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{exam?.name ?? 'Results & Analytics'}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={exam?.name ? `${exam.name} — Results & Analytics` : 'Exam Results & Analytics'}
        description={
          analytics.maxMarks > 0
            ? `Maximum score ${analytics.maxMarks} marks · Pass threshold ${analytics.passingTotal} marks`
            : 'Score analytics, cohort distribution, and downloadable PDF report cards.'
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            startRouteProgress();
            router.push('/exams');
          }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Exams
        </Button>
        <Button size="sm" asChild>
          <Link href={`/exams/${examId}/marks-entry`}>
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            Enter Marks
          </Link>
        </Button>
      </PageHeader>

      {rankingsLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Skeleton className="h-[360px] rounded-xl lg:col-span-1" />
            <div className="overflow-hidden rounded-xl border border-border bg-card lg:col-span-2">
              <TableSkeleton rows={6} columns={5} />
            </div>
          </div>
        </div>
      ) : rankingsError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Summary Analytics Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Highest Score
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-3xl font-bold text-emerald-700 dark:text-emerald-400">
                  {rankings?.highest ?? 0}
                  {analytics.maxMarks > 0 && (
                    <span className="ml-1 text-sm font-normal text-muted-foreground">
                      /{analytics.maxMarks}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Top recorded cohort total</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Lowest Score
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <TrendingDown className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-3xl font-bold text-rose-700 dark:text-rose-400">
                  {students.length > 0 ? (rankings?.lowest ?? 0) : 0}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Floor among graded entries</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Class Average
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-3xl font-bold text-primary">
                  {Math.round(rankings?.average ?? 0)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">
                    {analytics.averagePct}%
                  </span>{' '}
                  average proficiency
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Median Score
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-highlight-subtle text-highlight">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-3xl font-bold text-highlight">
                  {rankings?.median ?? 0}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">
                    {analytics.passRate}%
                  </span>{' '}
                  pass rate ({analytics.gradedCount} graded)
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Score Distribution Chart & Leaderboard */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle className="text-base">Score Distribution</CardTitle>
                <CardDescription>
                  {analytics.gradedCount > 0 ? (
                    <span>
                      <span className="numeric font-medium text-foreground">
                        {analytics.gradedCount}
                      </span>{' '}
                      graded ·{' '}
                      <span className="numeric font-medium text-emerald-700 dark:text-emerald-400">
                        {analytics.passRate}%
                      </span>{' '}
                      pass · <span className="numeric">{analytics.averagePct}%</span> avg
                    </span>
                  ) : (
                    'Distribution appears once marks are recorded.'
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[320px]">
                {analytics.gradedCount === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
                    <BarChart3 className="h-8 w-8 opacity-40" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">No marks recorded yet</p>
                    <p className="max-w-[220px] text-xs">
                      Enter marks for this exam to inspect pass rate and score distribution.
                    </p>
                  </div>
                ) : !mounted ? (
                  <Skeleton className="h-full w-full rounded-lg" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.distribution}
                      margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke={chartPalette.grid}
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="band"
                        tick={{ fill: chartPalette.tick, fontSize: 11 }}
                        axisLine={{ stroke: chartPalette.grid }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: chartPalette.tick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: chartPalette.cursorFill }}
                        content={<ScoreDistributionTooltip />}
                      />
                      <Bar
                        dataKey="students"
                        name="Students"
                        fill={chartPalette.emerald}
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col overflow-hidden lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Student Ranks</CardTitle>
                  <CardDescription>
                    Sorted by aggregate total score with official report card generation.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="numeric">
                  {students.length} {students.length === 1 ? 'entry' : 'entries'}
                </Badge>
              </CardHeader>
              <CardContent className="flex-1 overflow-y-auto border-t border-border p-0">
                <Table aria-label="Exam student rankings">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-20">Rank</TableHead>
                      <TableHead>Student Name</TableHead>
                      <TableHead className="text-right">Score</TableHead>
                      <TableHead className="text-right">Percentage</TableHead>
                      <TableHead>Outcome</TableHead>
                      <TableHead className="text-right">Report Card</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="p-0">
                          <EmptyState
                            type="exams"
                            title="No ranked student marks yet"
                            description="Record marks for enrolled students to populate class rankings."
                            action={{
                              label: 'Enter Marks',
                              href: `/exams/${examId}/marks-entry`,
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ) : (
                      students.map((s, idx) => {
                        const rank = idx + 1;
                        const pct =
                          typeof s.percentage === 'number'
                            ? Math.round(s.percentage)
                            : analytics.maxMarks > 0
                              ? Math.round((s.total / analytics.maxMarks) * 100)
                              : 0;
                        const isPassed =
                          typeof s.passed === 'boolean'
                            ? s.passed
                            : s.total >= analytics.passingTotal;
                        const isTopThree = rank <= 3;

                        return (
                          <TableRow key={s.id || `${s.name}-${idx}`}>
                            <TableCell>
                              <span
                                className={cn(
                                  'numeric inline-flex h-7 min-w-[2rem] items-center justify-center gap-1 rounded-md border px-2 text-xs font-bold',
                                  rank === 1 &&
                                    'border-highlight/40 bg-highlight-subtle text-highlight',
                                  rank === 2 && 'border-primary/30 bg-primary-subtle text-primary',
                                  rank === 3 &&
                                    'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300',
                                  !isTopThree && 'border-border bg-muted text-muted-foreground',
                                )}
                              >
                                {isTopThree && <Medal className="h-3 w-3" aria-hidden="true" />}#
                                {rank}
                              </span>
                            </TableCell>
                            <TableCell className="font-medium text-foreground">
                              {s.id ? (
                                <Link
                                  href={`/students/${s.id}`}
                                  className="underline-offset-4 hover:text-primary hover:underline"
                                >
                                  {s.name}
                                </Link>
                              ) : (
                                s.name
                              )}
                              {s.enrollmentNumber && (
                                <span className="numeric block text-[11px] font-normal text-muted-foreground">
                                  {s.enrollmentNumber}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="numeric text-right font-semibold text-foreground">
                              {s.total}
                              {analytics.maxMarks > 0 && (
                                <span className="ml-0.5 text-xs font-normal text-muted-foreground">
                                  /{analytics.maxMarks}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="numeric text-right font-medium text-foreground">
                              {pct}%
                            </TableCell>
                            <TableCell>
                              <Badge variant={isPassed ? 'success' : 'error'} showDot>
                                {isPassed ? 'Passed' : 'Below Pass'}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={!s.id || downloadingId === s.id}
                                isLoading={!!s.id && downloadingId === s.id}
                                onClick={() => handleDownloadReport(s.id)}
                              >
                                {(!s.id || downloadingId !== s.id) && (
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <FileText className="sr-only" aria-hidden="true" />
                                Get PDF
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
