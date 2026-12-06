'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, Keyboard, Save, Users } from 'lucide-react';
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

interface ExamDetail {
  id: string;
  name: string;
  batchId: string;
  examDate: string;
  totalMarks: number;
  status: string;
  batch?: { id: string; name: string } | null;
  subjects: SubjectDef[];
}

interface EnrollmentRow {
  id: string;
  studentId: string;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    enrollmentNumber: string;
  };
}

export default function MarksEntryPage() {
  const params = useParams();
  const router = useRouter();
  const examId = params.examId as string;
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const {
    data: exam,
    isLoading: examLoading,
    isError: examError,
    refetch: refetchExam,
  } = useQuery<ExamDetail>({
    queryKey: ['exam', examId],
    queryFn: async () =>
      (await apiClient.get<ExamDetail>(`/exams/${examId}`, { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!examId && !!activeBranchId,
  });

  const {
    data: enrollments = [],
    isLoading: enrollmentsLoading,
    isError: enrollmentsError,
    refetch: refetchEnrollments,
  } = useQuery<EnrollmentRow[]>({
    queryKey: ['enrollments-for-exam', exam?.batchId],
    queryFn: async () =>
      (
        await apiClient.get<EnrollmentRow[]>(`/students/enrollments/batch/${exam?.batchId}`, {
          params: { branchId: activeBranchId },
        })
      ).data,
    enabled: !!exam?.batchId && !!activeBranchId,
  });

  const subjects = useMemo(() => exam?.subjects ?? [], [exam?.subjects]);

  // Editable marks map keyed by `${studentId}_${subjectId}`
  const [marks, setMarks] = useState<Map<string, string>>(() => new Map());

  const handleMarkChange = (studentId: string, subjectId: string, value: string) => {
    setMarks((prev) => {
      const next = new Map(prev);
      next.set(`${studentId}_${subjectId}`, value);
      return next;
    });
  };

  const examMaxTotal = useMemo(
    () => exam?.totalMarks || subjects.reduce((sum, s) => sum + s.maxMarks, 0),
    [exam?.totalMarks, subjects],
  );

  const gradingSummary = useMemo(() => {
    const totalCells = enrollments.length * subjects.length;
    let filledCells = 0;
    let invalidCells = 0;

    for (const enr of enrollments) {
      for (const sub of subjects) {
        const raw = marks.get(`${enr.studentId}_${sub.id}`) ?? '';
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
  }, [enrollments, marks, subjects]);

  const columns = useMemo<ColumnDef<EnrollmentRow>[]>(
    () => [
      {
        accessorKey: 'enrollmentNumber',
        header: 'Enrol. No.',
        cell: (info) => (
          <span className="numeric text-xs text-muted-foreground">
            {info.row.original.student.enrollmentNumber}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Student Name',
        cell: (info) => (
          <span className="font-medium text-foreground">
            {info.row.original.student.firstName} {info.row.original.student.lastName}
          </span>
        ),
      },
      ...subjects.map<ColumnDef<EnrollmentRow>>((sub) => ({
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
          const key = `${row.original.studentId}_${sub.id}`;
          const val = marks.get(key) ?? '';
          const numVal = Number(val);
          const isInvalid =
            val !== '' && (Number.isNaN(numVal) || numVal < 0 || numVal > sub.maxMarks);

          return (
            <div className="flex items-center gap-1.5">
              <NumericInput
                allowDecimal
                maxDecimals={2}
                value={val}
                onValueChange={(value) => handleMarkChange(row.original.studentId, sub.id, value)}
                aria-invalid={isInvalid}
                className={cn(
                  'h-8 w-24 bg-background text-center',
                  isInvalid &&
                    'border-destructive bg-destructive-subtle/40 text-destructive focus-visible:border-destructive',
                )}
                aria-label={`Marks for ${row.original.student.firstName} in ${sub.name}`}
              />
            </div>
          );
        },
      })),
      {
        id: 'liveTotal',
        header: () => <span className="block text-right">Total</span>,
        cell: ({ row }) => {
          let rowSum = 0;
          let hasAnyEntry = false;
          for (const sub of subjects) {
            const raw = marks.get(`${row.original.studentId}_${sub.id}`) ?? '';
            if (raw.trim() !== '') {
              hasAnyEntry = true;
              const num = Number(raw);
              if (!Number.isNaN(num)) rowSum += num;
            }
          }

          return (
            <div className="numeric text-right font-semibold text-foreground">
              {hasAnyEntry ? rowSum : '—'}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                /{examMaxTotal}
              </span>
            </div>
          );
        },
      },
    ],
    [examMaxTotal, marks, subjects],
  );

  const table = useReactTable({
    data: enrollments,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      for (const sub of subjects) {
        await apiClient.post(`/exams/${examId}/marks`, {
          subjectId: sub.id,
          marks: enrollments.map((enr) => ({
            studentId: enr.studentId,
            marksObtained: Number(marks.get(`${enr.studentId}_${sub.id}`) ?? 0),
          })),
        });
      }
    },
    onSuccess: () => {
      toast.success('Marks saved.');
      startRouteProgress();
      router.push('/exams');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save marks. Please try again.'));
    },
  });

  const handleSave = () => {
    if (gradingSummary.invalidCells > 0) {
      toast.error('Please fix out-of-range marks before saving.');
      return;
    }
    saveMutation.mutate();
  };

  const isPageLoading = examLoading || enrollmentsLoading;
  const hasError = examError || enrollmentsError;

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
                <BreadcrumbPage>{exam?.name ?? 'Marks Entry'}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={exam?.name ?? 'Marks Entry'}
        description={
          exam
            ? `Batch: ${exam.batch?.name ?? '—'} · Scheduled for ${new Date(exam.examDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
            : 'Enter student subject marks rapidly with keyboard navigation.'
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            startRouteProgress();
            router.push('/exams');
          }}
          aria-label="Go back to exams list"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </Button>
        <Button
          size="sm"
          onClick={handleSave}
          isLoading={saveMutation.isPending}
          disabled={isPageLoading || enrollments.length === 0 || subjects.length === 0}
          aria-label="Save marks"
        >
          {!saveMutation.isPending && <Save className="h-3.5 w-3.5" aria-hidden="true" />}
          {saveMutation.isPending ? 'Saving Marks…' : 'Save Marks'}
        </Button>
      </PageHeader>

      {/* Live Grading Strip */}
      {!isPageLoading && !hasError && exam && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {exam.status && <StatusBadge status={exam.status} />}
            <Badge variant="outline" className="gap-1.5">
              <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="numeric">{enrollments.length}</span> students
            </Badge>
            <Badge variant="outline" className="gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="numeric">{subjects.length}</span> subjects
            </Badge>
            <Badge variant="primary" className="numeric">
              Max Total: {examMaxTotal}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {gradingSummary.invalidCells > 0 ? (
              <Badge variant="error" className="gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="numeric">{gradingSummary.invalidCells}</span> out-of-range{' '}
                {gradingSummary.invalidCells === 1 ? 'entry' : 'entries'}
              </Badge>
            ) : (
              <Badge variant="success" className="gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="numeric">
                  {gradingSummary.filledCells}/{gradingSummary.totalCells}
                </span>{' '}
                cells filled ({gradingSummary.completionPct}%)
              </Badge>
            )}
          </div>
        </div>
      )}

      {/* Marks Spreadsheet Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="max-h-[calc(100vh-270px)] overflow-auto">
          {isPageLoading ? (
            <TableSkeleton rows={8} columns={4} />
          ) : hasError ? (
            <EmptyState
              type="error"
              retry={() => {
                refetchExam();
                refetchEnrollments();
              }}
            />
          ) : enrollments.length === 0 ? (
            <EmptyState
              type="students"
              title="No students enrolled"
              description="This batch currently has no active student enrollments."
              action={{ label: 'Back to Exams', href: '/exams' }}
            />
          ) : (
            <Table aria-label={`Marks entry for ${exam?.name ?? 'exam'}`}>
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

        {!isPageLoading && !hasError && enrollments.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-2.5">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Keyboard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>
                <span className="numeric font-medium text-foreground">{enrollments.length}</span>{' '}
                {enrollments.length === 1 ? 'student' : 'students'} · Press{' '}
                <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                  Tab
                </kbd>{' '}
                to jump across cells
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Blank cells default to <span className="numeric font-medium text-foreground">0</span> on submit.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
