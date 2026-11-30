'use client';

import { useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loading } from '@/components/ui/loading';
import { toast } from 'sonner';

interface RankedStudent {
  id?: string;
  name: string;
  total: number;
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

export default function ExamResultsPage() {
  const params = useParams();
  const router = useRouter();
  const examId = params.examId as string;
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const { data: rankings, isLoading: rankingsLoading } = useQuery<RankingsResponse>({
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
        passRate: 0,
        averagePct: 0,
        distribution: [] as Array<{ band: string; students: number }>,
      };
    }

    const maxMarks =
      exam?.totalMarks ||
      exam?.subjects?.reduce((sum, s) => sum + s.maxMarks, 0) ||
      Math.max(rankings?.highest || 0, 1);

    const passingTotal =
      exam?.subjects?.reduce((sum, s) => sum + s.passingMarks, 0) || Math.ceil(maxMarks * 0.35);

    let passCount = 0;
    const bands = {
      '90-100%': 0,
      '75-89%': 0,
      '60-74%': 0,
      '40-59%': 0,
      '<40%': 0,
    };

    for (const student of students) {
      if (student.total >= passingTotal) {
        passCount += 1;
      }
      const pct = maxMarks > 0 ? (student.total / maxMarks) * 100 : 0;
      if (pct >= 90) bands['90-100%'] += 1;
      else if (pct >= 75) bands['75-89%'] += 1;
      else if (pct >= 60) bands['60-74%'] += 1;
      else if (pct >= 40) bands['40-59%'] += 1;
      else bands['<40%'] += 1;
    }

    return {
      gradedCount: students.length,
      maxMarks,
      passRate: Math.round((passCount / students.length) * 100),
      averagePct: maxMarks > 0 ? Math.round(((rankings?.average || 0) / maxMarks) * 100) : 0,
      distribution: Object.entries(bands).map(([band, count]) => ({
        band,
        students: count,
      })),
    };
  }, [exam, rankings]);

  const handleDownloadReport = async (studentId?: string) => {
    if (!studentId) {
      toast.error('Student identifier is unavailable for this ranking entry.');
      return;
    }
    try {
      const { data } = await apiClient.get(`/exams/${examId}/report-card/${studentId}`);
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to generate report card');
    }
  };

  if (rankingsLoading) return <Loading variant="page" text="Loading analytics..." />;

  const students = rankings?.students ?? [];

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {exam?.name ? `${exam.name} — Results & Analytics` : 'Exam Results & Analytics'}
          </h1>
          {analytics.maxMarks > 0 && (
            <p className="text-sm text-content-muted">Maximum marks: {analytics.maxMarks}</p>
          )}
        </div>
        <Button variant="outline" onClick={() => router.push('/exams')}>
          Back to Exams
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-content-muted">Highest Score</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="numeric text-3xl font-bold text-green-600">
              {rankings?.highest ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-content-muted">Lowest Score</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="numeric text-3xl font-bold text-red-600">
              {students.length > 0 ? (rankings?.lowest ?? 0) : 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-content-muted">Class Average</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="numeric text-3xl font-bold text-blue-600">
              {Math.round(rankings?.average ?? 0)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-content-muted">Median Score</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="numeric text-3xl font-bold text-purple-600">
              {rankings?.median ?? 0}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Score Distribution</CardTitle>
            <CardDescription>
              {analytics.gradedCount > 0
                ? `${analytics.gradedCount} graded • ${analytics.passRate}% pass rate • ${analytics.averagePct}% avg`
                : 'Distribution appears once marks are recorded.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[300px]">
            {analytics.gradedCount === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-content-muted">
                <BarChart3 className="h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="text-sm font-medium">No marks recorded yet</p>
                <p className="max-w-[220px] text-xs">
                  Enter marks for this exam to inspect pass rate and score distribution.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.distribution}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="band" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="students" name="Students" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col overflow-hidden lg:col-span-2">
          <CardHeader>
            <CardTitle>Student Ranks</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto border-t p-0">
            <Table>
              <TableHeader className="bg-surface-muted">
                <TableRow>
                  <TableHead className="w-16">Rank</TableHead>
                  <TableHead>Student Name</TableHead>
                  <TableHead className="text-right">Total Marks</TableHead>
                  <TableHead className="text-right">Percentage</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="p-8 text-center text-content-muted">
                      No ranked student marks found for this exam yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  students.map((s, idx) => {
                    const pct =
                      analytics.maxMarks > 0
                        ? Math.round((s.total / analytics.maxMarks) * 100)
                        : 0;
                    return (
                      <TableRow key={s.id || `${s.name}-${idx}`}>
                        <TableCell className="numeric font-bold">{idx + 1}</TableCell>
                        <TableCell>{s.name}</TableCell>
                        <TableCell className="numeric text-right">{s.total}</TableCell>
                        <TableCell className="numeric text-right">{pct}%</TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!s.id}
                            onClick={() => handleDownloadReport(s.id)}
                          >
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
    </div>
  );
}
