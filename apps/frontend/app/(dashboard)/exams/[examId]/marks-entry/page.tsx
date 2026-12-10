'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  AlertCircle,
  ArrowLeft,
  BarChart2,
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  Keyboard,
  Save,
  Send,
  Upload,
  Users,
} from 'lucide-react';
import { CsvMarksUploadDialog } from './components/csv-marks-upload-dialog';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { NumericInput } from '@/components/ui/numeric-input';
import { PageHeader } from '@/components/ui/page-header';
import { startRouteProgress } from '@/components/ui/route-progress';
import { TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface SubjectDef {
  id: string;
  name: string;
  maxMarks: number;
  passingMarks: number;
}

interface RosterStudent {
  id: string;
  rollOrder: number;
  firstName: string;
  lastName: string;
  enrollmentNumber: string;
  results?: Record<
    string,
    {
      marksObtained: number;
      isAbsent?: boolean;
      remarks?: string | null;
    }
  >;
}

interface MarksRosterResponse {
  exam: {
    id: string;
    name: string;
    examDate: string;
    totalMarks: number;
    status: string;
    batchId: string;
    sessionId?: string | null;
  };
  session?: {
    id: string;
    name: string;
    isCurrent?: boolean;
  } | null;
  batch?: {
    id: string;
    name: string;
  } | null;
  room?: {
    id: string;
    name: string;
    roomType?: string;
    floor?: string | null;
    building?: string | null;
    capacity?: number;
  } | null;
  subjects: SubjectDef[];
  students: RosterStudent[];
}

interface CellEntry {
  marks: string;
  isAbsent: boolean;
}

export default function MarksEntryPage() {
  const params = useParams();
  const router = useRouter();
  const examId = params.examId as string;
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const {
    data: roster,
    dataUpdatedAt: rosterUpdatedAt,
    isLoading,
    isError,
    refetch,
  } = useQuery<MarksRosterResponse>({
    queryKey: ['exam-marks-roster', examId, activeBranchId],
    queryFn: async () =>
      (
        await apiClient.get<MarksRosterResponse>(`/exams/${examId}/marks-roster`, {
          params: { branchId: activeBranchId },
        })
      ).data,
    enabled: !!examId && !!activeBranchId,
  });

  const subjects = useMemo(() => roster?.subjects ?? [], [roster?.subjects]);
  const students = useMemo(() => roster?.students ?? [], [roster?.students]);

  const [cells, setCells] = useState<Map<string, CellEntry>>(() => new Map());
  const [hydratedExamKey, setHydratedExamKey] = useState<string>('');
  const [isCsvDialogOpen, setIsCsvDialogOpen] = useState(false);
  const [isDownloadingCsv, setIsDownloadingCsv] = useState(false);

  useEffect(() => {
    const syncKey = roster ? `${roster.exam.id}:${students.length}:${rosterUpdatedAt}` : '';
    if (!roster || hydratedExamKey === syncKey) return;
    const initial = new Map<string, CellEntry>();
    for (const student of roster.students) {
      const savedMap = new Map(Object.entries(student.results ?? {}));
      for (const subject of roster.subjects) {
        const existing = savedMap.get(subject.id);
        if (existing) {
          initial.set(`${student.id}_${subject.id}`, {
            marks: existing.isAbsent ? '0' : String(existing.marksObtained ?? ''),
            isAbsent: Boolean(existing.isAbsent),
          });
        }
      }
    }
    setCells(initial);
    setHydratedExamKey(syncKey);
  }, [roster, rosterUpdatedAt, students.length, hydratedExamKey]);

  const handleDownloadTemplateCsv = async () => {
    try {
      setIsDownloadingCsv(true);
      const res = await apiClient.get(`/exams/${examId}/marks-template.csv`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const slug = (roster?.exam.name || 'exam')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      link.download = `${slug || 'exam'}-marks-template.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success('Marks roster CSV downloaded.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to download marks roster CSV.'));
    } finally {
      setIsDownloadingCsv(false);
    }
  };

  const handleMarkChange = (studentId: string, subjectId: string, value: string) => {
    setCells((prev) => {
      const next = new Map(prev);
      const current = next.get(`${studentId}_${subjectId}`);
      next.set(`${studentId}_${subjectId}`, {
        marks: value,
        isAbsent: current?.isAbsent ?? false,
      });
      return next;
    });
  };

  const toggleAbsent = (studentId: string, subjectId: string) => {
    setCells((prev) => {
      const next = new Map(prev);
      const key = `${studentId}_${subjectId}`;
      const current = next.get(key) ?? { marks: '', isAbsent: false };
      const nextAbsent = !current.isAbsent;
      next.set(key, {
        marks: nextAbsent ? '0' : current.marks,
        isAbsent: nextAbsent,
      });
      return next;
    });
  };

  const examMaxTotal = useMemo(
    () => roster?.exam.totalMarks || subjects.reduce((sum, s) => sum + s.maxMarks, 0),
    [roster?.exam.totalMarks, subjects],
  );

  const gradingSummary = useMemo(() => {
    const totalCells = students.length * subjects.length;
    let filledCells = 0;
    let invalidCells = 0;

    for (const st of students) {
      for (const sub of subjects) {
        const entry = cells.get(`${st.id}_${sub.id}`);
        if (entry?.isAbsent) {
          filledCells += 1;
          continue;
        }
        const raw = entry?.marks ?? '';
        if (raw.trim() !== '') {
          filledCells += 1;
          const numeric = Number(raw);
          if (Number.isNaN(numeric) || numeric < 0 || numeric > sub.maxMarks) {
            invalidCells += 1;
          }
        }
      }
    }

    return {
      totalCells,
      filledCells,
      invalidCells,
      completionPct: totalCells > 0 ? Math.round((filledCells / totalCells) * 100) : 0,
    };
  }, [students, cells, subjects]);

  const columns = useMemo<ColumnDef<RosterStudent>[]>(
    () => [
      {
        accessorKey: 'enrollmentNumber',
        header: 'Enrol. No.',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <span className="numeric block text-xs text-muted-foreground">
              {row.original.enrollmentNumber}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Student Name',
        cell: ({ row }) => (
          <Link
            href={`/students/${row.original.id}`}
            className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
          >
            {row.original.firstName} {row.original.lastName}
          </Link>
        ),
      },
      ...subjects.map<ColumnDef<RosterStudent>>((sub) => ({
        id: sub.id,
        header: () => (
          <div className="space-y-0.5 whitespace-nowrap">
            <div className="text-foreground">{sub.name}</div>
            <div className="numeric text-[10px] font-medium text-muted-foreground">
              Max {sub.maxMarks} · Pass {sub.passingMarks}
            </div>
          </div>
        ),
        cell: ({ row }) => {
          const key = `${row.original.id}_${sub.id}`;
          const entry = cells.get(key) ?? { marks: '', isAbsent: false };
          const numVal = Number(entry.marks);
          const isInvalid =
            !entry.isAbsent &&
            entry.marks !== '' &&
            (Number.isNaN(numVal) || numVal < 0 || numVal > sub.maxMarks);

          return (
            <div className="flex items-center gap-1.5">
              <NumericInput
                allowDecimal
                maxDecimals={2}
                disabled={entry.isAbsent}
                value={entry.isAbsent ? '0' : entry.marks}
                onValueChange={(value) => handleMarkChange(row.original.id, sub.id, value)}
                aria-invalid={isInvalid}
                className={cn(
                  'h-8 w-20 bg-background text-center',
                  entry.isAbsent && 'bg-muted text-muted-foreground opacity-70',
                  isInvalid &&
                    'border-destructive bg-destructive-subtle/40 text-destructive focus-visible:border-destructive',
                )}
                aria-label={`Marks for ${row.original.firstName} in ${sub.name}`}
              />
              <Button
                type="button"
                variant={entry.isAbsent ? 'secondary' : 'outline'}
                size="sm"
                className={cn(
                  'h-8 px-2 text-[11px] font-semibold',
                  entry.isAbsent &&
                    'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
                )}
                onClick={() => toggleAbsent(row.original.id, sub.id)}
                title={entry.isAbsent ? 'Mark Present' : 'Mark Absent'}
              >
                AB
              </Button>
            </div>
          );
        },
      })),
      {
        id: 'liveTotal',
        header: () => <span className="block text-right">Total &amp; %</span>,
        cell: ({ row }) => {
          let rowSum = 0;
          let filledCount = 0;
          let passedAll = subjects.length > 0;

          for (const sub of subjects) {
            const entry = cells.get(`${row.original.id}_${sub.id}`);
            if (!entry || (!entry.isAbsent && entry.marks.trim() === '')) {
              passedAll = false;
              continue;
            }
            filledCount += 1;
            const val = entry.isAbsent ? 0 : Number(entry.marks);
            if (Number.isNaN(val)) {
              passedAll = false;
              continue;
            }
            rowSum += val;
            if (entry.isAbsent || val < sub.passingMarks) {
              passedAll = false;
            }
          }

          const pct =
            examMaxTotal > 0 ? Math.round((rowSum / examMaxTotal) * 1000) / 10 : 0;

          return (
            <div className="flex items-center justify-end gap-2">
              <div className="text-right">
                <p className="numeric text-sm font-semibold text-foreground">
                  {filledCount > 0 ? Math.round(rowSum * 100) / 100 : '—'}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">
                    /{examMaxTotal}
                  </span>
                </p>
                {filledCount > 0 && (
                  <p className="numeric text-[11px] text-muted-foreground">{pct.toFixed(1)}%</p>
                )}
              </div>
              {filledCount === subjects.length && subjects.length > 0 && (
                <Badge variant={passedAll ? 'success' : 'destructive'} className="text-[10px]">
                  {passedAll ? 'Pass' : 'Fail'}
                </Badge>
              )}
            </div>
          );
        },
      },
    ],
    [cells, examMaxTotal, subjects],
  );

  const table = useReactTable({
    data: students,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const saveMutation = useMutation({
    mutationFn: async (publish: boolean) => {
      const entries: Array<{
        studentId: string;
        subjectId: string;
        marksObtained: number;
        isAbsent: boolean;
      }> = [];

      for (const st of students) {
        for (const sub of subjects) {
          const entry = cells.get(`${st.id}_${sub.id}`);
          const isAbsent = Boolean(entry?.isAbsent);
          const raw = entry?.marks?.trim() ?? '';
          if (!isAbsent && raw === '') {
            continue;
          }
          entries.push({
            studentId: st.id,
            subjectId: sub.id,
            marksObtained: isAbsent ? 0 : Number(raw),
            isAbsent,
          });
        }
      }

      if (entries.length === 0) {
        throw new Error('Enter marks or mark absent for at least one student before saving.');
      }

      return (
        await apiClient.post(`/exams/${examId}/results`, {
          entries,
          publish,
        })
      ).data;
    },
    onSuccess: async (_data, publish) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['exam-marks-roster', examId] }),
        queryClient.invalidateQueries({ queryKey: ['exam-rankings', examId] }),
        queryClient.invalidateQueries({ queryKey: ['exams'] }),
        queryClient.invalidateQueries({ queryKey: ['academic-performance'] }),
        queryClient.invalidateQueries({ queryKey: ['student'] }),
      ]);
      toast.success(
        publish
          ? 'Exam results published and synced to student profiles.'
          : 'Exam marks saved and synced.',
      );
      if (publish) {
        startRouteProgress();
        router.push(`/exams/${examId}/results`);
      }
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save marks. Please review entries.'));
    },
  });

  const handleSave = (publish: boolean) => {
    if (gradingSummary.invalidCells > 0) {
      toast.error('Please fix out-of-range marks before saving.');
      return;
    }
    if (gradingSummary.filledCells === 0) {
      toast.error('Enter at least one student mark or absent toggle before saving.');
      return;
    }
    saveMutation.mutate(publish);
  };

  return (
    <div className="flex flex-col gap-5">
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
                <BreadcrumbPage>{roster?.exam.name ?? 'Marks Entry'}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={roster?.exam.name ?? 'Marks Entry'}
        description={
          roster
            ? `${roster.session?.name ? `Session ${roster.session.name} · ` : ''}Batch ${roster.batch?.name ?? '—'} · Scheduled ${new Date(roster.exam.examDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
            : 'Enter marks per subject for all actively enrolled batch students.'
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
          Exams
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/exams/${examId}/results`}>
            <BarChart2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Rankings
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleDownloadTemplateCsv()}
          isLoading={isDownloadingCsv}
          disabled={isLoading || students.length === 0 || subjects.length === 0}
        >
          {!isDownloadingCsv && <Download className="h-3.5 w-3.5" aria-hidden="true" />}
          Download Roster CSV
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsCsvDialogOpen(true)}
          disabled={isLoading || students.length === 0 || subjects.length === 0}
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Upload CSV Marks
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleSave(false)}
          isLoading={saveMutation.isPending}
          disabled={isLoading || students.length === 0 || subjects.length === 0}
        >
          {!saveMutation.isPending && <Save className="h-3.5 w-3.5" aria-hidden="true" />}
          Save Marks
        </Button>
        <Button
          size="sm"
          onClick={() => handleSave(true)}
          isLoading={saveMutation.isPending}
          disabled={isLoading || students.length === 0 || subjects.length === 0}
        >
          {!saveMutation.isPending && <Send className="h-3.5 w-3.5" aria-hidden="true" />}
          Publish Results
        </Button>
      </PageHeader>

      {!isLoading && !isError && roster && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {roster.exam.status && <StatusBadge status={roster.exam.status} />}
            {roster.session?.name && (
              <Badge variant="outline" className="numeric font-medium">
                Session {roster.session.name}
              </Badge>
            )}
            <Badge variant="outline" className="gap-1.5">
              <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="numeric">{students.length}</span> enrolled
            </Badge>
            <Badge variant="outline" className="gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="numeric">{subjects.length}</span> subjects
            </Badge>
            {roster.room?.name && (
              <Badge variant="outline" className="gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                {roster.room.name}
                {roster.room.floor ? ` (${roster.room.floor})` : ''}
              </Badge>
            )}
            <Badge variant="primary" className="numeric">
              Max Total: {examMaxTotal}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {gradingSummary.invalidCells > 0 ? (
              <Badge variant="error" className="gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="numeric">{gradingSummary.invalidCells}</span> out-of-range
              </Badge>
            ) : (
              <Badge variant="success" className="gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="numeric">
                  {gradingSummary.filledCells}/{gradingSummary.totalCells}
                </span>{' '}
                entered ({gradingSummary.completionPct}%)
              </Badge>
            )}
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="max-h-[calc(100vh-285px)] overflow-auto">
          {isLoading ? (
            <TableSkeleton rows={8} columns={4} />
          ) : isError ? (
            <EmptyState type="error" retry={() => refetch()} />
          ) : students.length === 0 ? (
            <EmptyState
              type="students"
              title="No active students enrolled in this batch"
              description="Enroll students into this batch for the selected academic session to begin recording marks."
              action={{ label: 'Back to Exams', href: '/exams' }}
            />
          ) : (
            <Table aria-label={`Marks entry for ${roster?.exam.name ?? 'exam'}`}>
              <TableHeader className="sticky top-0 z-10 border-b border-border bg-muted/95 backdrop-blur-sm">
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id}>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {!isLoading && !isError && students.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-2.5">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Keyboard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>
                <span className="numeric font-medium text-foreground">{students.length}</span>{' '}
                enrolled {students.length === 1 ? 'student' : 'students'} · Press{' '}
                <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                  Tab
                </kbd>{' '}
                to jump across marks cells
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Click <strong className="text-foreground">AB</strong> to mark a student absent (saves 0 with Absent badge).
            </p>
          </div>
        )}
      </div>

      <CsvMarksUploadDialog
        isOpen={isCsvDialogOpen}
        onClose={() => setIsCsvDialogOpen(false)}
        examId={examId}
        examName={roster?.exam.name ?? 'Exam'}
        subjects={subjects}
      />
    </div>
  );
}
