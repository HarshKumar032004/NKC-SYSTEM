'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Eye,
  IndianRupee,
  Layers,
  Loader2,
  Plus,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useCourses } from '@/lib/hooks/use-courses';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTableFilter } from '@/components/ui/data-table-filter';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface FeeInstallmentItem {
  id: string;
  amountDue: number;
  amountPaid: number;
  dueDate: string;
  status: string;
}

interface FeeLedgerStudent {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  phone?: string | null;
  course?: { id: string; name: string } | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  feeInstallments: FeeInstallmentItem[];
}

interface FeeStructureItem {
  id: string;
  name: string;
  totalAmount: number;
  isArchived: boolean;
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
}

const feeStructureSchema = z.object({
  courseId: z.string().uuid('Course is required'),
  sessionId: z.string().uuid('Academic session is required'),
  name: z.string().trim().min(2, 'Template name must be at least 2 characters'),
  totalAmount: z
    .string()
    .trim()
    .refine((value) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) && parsed > 0;
    }, 'Enter a valid amount greater than ₹0'),
});

type FeeStructureFormValues = z.infer<typeof feeStructureSchema>;

function summarizeStudentFees(student: FeeLedgerStudent) {
  let totalDue = 0;
  let totalPaid = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let hasOverdue = false;
  let nextDueDate: Date | null = null;
  let earliestOverdueDate: Date | null = null;

  for (const inst of student.feeInstallments ?? []) {
    totalDue += inst.amountDue;
    totalPaid += inst.amountPaid;

    if (inst.status === 'OVERDUE') {
      hasOverdue = true;
      overdueCount += 1;
      overdueAmount += Math.max(0, inst.amountDue - inst.amountPaid);
      if (inst.dueDate) {
        const d = new Date(inst.dueDate);
        if (!earliestOverdueDate || d < earliestOverdueDate) {
          earliestOverdueDate = d;
        }
      }
    }

    if (inst.status === 'PENDING' || inst.status === 'PARTIALLY_PAID' || inst.status === 'OVERDUE') {
      const dDate = new Date(inst.dueDate);
      if (!nextDueDate || dDate < nextDueDate) {
        nextDueDate = dDate;
      }
    }
  }

  const computedStatus = hasOverdue
    ? 'OVERDUE'
    : totalDue > 0 && totalDue === totalPaid
      ? 'PAID'
      : 'PENDING';

  const balance = Math.max(0, totalDue - totalPaid);
  const collectionPct = totalDue > 0 ? Math.round((totalPaid / totalDue) * 100) : 0;

  return {
    totalDue,
    totalPaid,
    balance,
    overdueAmount,
    overdueCount,
    hasOverdue,
    nextDueDate,
    earliestOverdueDate,
    computedStatus,
    collectionPct,
  };
}

export default function FeesGlobalLedgerPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [isNewStructureOpen, setIsNewStructureOpen] = useState(false);
  const [copiedStudentId, setCopiedStudentId] = useState<string | null>(null);
  const [nameAutoSuggested, setNameAutoSuggested] = useState(true);

  const { sessions, currentSession } = useAcademicSessions();
  const { courses } = useCourses();

  const structureForm = useForm<FeeStructureFormValues>({
    resolver: zodResolver(feeStructureSchema),
    defaultValues: {
      courseId: '',
      sessionId: '',
      name: '',
      totalAmount: '',
    },
  });

  const watchedStructureAmount = structureForm.watch('totalAmount');

  const {
    data: students = [],
    isLoading: loadingLedger,
    isFetching,
    isError: ledgerError,
    refetch: refetchLedger,
  } = useQuery<FeeLedgerStudent[]>({
    queryKey: ['fees-ledger', activeBranchId, sessionFilter],
    queryFn: async () => {
      const res = await apiClient.get<FeeLedgerStudent[]>('/fees', {
        params: {
          branchId: activeBranchId,
          ...(sessionFilter !== 'ALL' ? { sessionId: sessionFilter } : {}),
        },
      });
      return res.data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const {
    data: feeStructures = [],
    isLoading: loadingStructures,
    isError: structuresError,
    refetch: refetchStructures,
  } = useQuery<FeeStructureItem[]>({
    queryKey: ['fees-structures', activeBranchId, sessionFilter],
    queryFn: async () => {
      const res = await apiClient.get<FeeStructureItem[]>('/fees/structures', {
        params: {
          branchId: activeBranchId,
          ...(sessionFilter !== 'ALL' ? { sessionId: sessionFilter } : {}),
        },
      });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  const createStructureMutation = useMutation({
    mutationFn: async (data: { name: string; totalAmount: number; sessionId: string }) => {
      await apiClient.post('/fees/structures', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees-structures'] });
      setIsNewStructureOpen(false);
      structureForm.reset({
        courseId: '',
        sessionId: currentSession?.id ?? sessions[0]?.id ?? '',
        name: '',
        totalAmount: '',
      });
      setNameAutoSuggested(true);
      toast.success('Fee structure created.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create fee structure.'));
    },
  });

  const handleOpenNewStructure = (open: boolean) => {
    setIsNewStructureOpen(open);
    if (open) {
      structureForm.reset({
        courseId: '',
        sessionId:
          sessionFilter !== 'ALL'
            ? sessionFilter
            : currentSession?.id ?? sessions[0]?.id ?? '',
        name: '',
        totalAmount: '',
      });
      setNameAutoSuggested(true);
    }
  };

  const handleCopyReminder = async (
    student: FeeLedgerStudent,
    overdueAmount: number,
    earliestDueDate: Date | null,
  ) => {
    const studentName = `${student.firstName} ${student.lastName}`.trim();
    const formattedAmount = formatCurrencyFromPaise(overdueAmount);
    const dueLabel = earliestDueDate
      ? earliestDueDate.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : 'immediately';

    const message = `Dear Parent/Guardian, this is a reminder that fee payment of ${formattedAmount} for ${studentName} (due ${dueLabel}) is overdue. Please clear the pending dues at the earliest. – NKC Institute`;

    try {
      await navigator.clipboard.writeText(message);
      setCopiedStudentId(student.id);
      toast.success(`Payment reminder copied for ${studentName}`);
      setTimeout(() => {
        setCopiedStudentId((prev) => (prev === student.id ? null : prev));
      }, 2000);
    } catch {
      toast.error('Unable to access clipboard. Please copy details from the student ledger.');
    }
  };

  const handleCreateStructure = (values: FeeStructureFormValues) => {
    const numericRupees = Number.parseFloat(values.totalAmount);
    createStructureMutation.mutate({
      name: values.name.trim(),
      totalAmount: Math.round(numericRupees * 100),
      sessionId: values.sessionId,
    });
  };

  const structurePreviewPaise = useMemo(() => {
    const parsed = Number.parseFloat(watchedStructureAmount || '');
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [watchedStructureAmount]);

  const metrics = useMemo(() => {
    let totalBilled = 0;
    let totalCollected = 0;
    let overdueTotal = 0;
    let pendingAccounts = 0;
    let overdueAccounts = 0;

    for (const student of students) {
      const summary = summarizeStudentFees(student);
      totalBilled += summary.totalDue;
      totalCollected += summary.totalPaid;
      if (summary.hasOverdue) {
        overdueAccounts += 1;
        overdueTotal += summary.overdueAmount;
      } else if (summary.balance > 0) {
        pendingAccounts += 1;
      }
    }

    const pendingDues = Math.max(0, totalBilled - totalCollected);
    const collectionRate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0;

    return {
      totalBilled,
      totalCollected,
      pendingDues,
      overdueTotal,
      pendingAccounts,
      overdueAccounts,
      collectionRate,
    };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const searchQuery = (filters.search || '').trim().toLowerCase();
    return students.filter((student) => {
      if (searchQuery) {
        const matchesName =
          student.firstName.toLowerCase().includes(searchQuery) ||
          student.lastName.toLowerCase().includes(searchQuery) ||
          student.enrollmentNumber?.toLowerCase().includes(searchQuery);
        if (!matchesName) return false;
      }

      if (filters.feeStatus) {
        const summary = summarizeStudentFees(student);
        if (summary.computedStatus !== filters.feeStatus) return false;
      }

      return true;
    });
  }, [filters.feeStatus, filters.search, students]);

  const defaulters = useMemo(
    () =>
      students.filter((student) =>
        (student.feeInstallments ?? []).some((inst) => inst.status === 'OVERDUE'),
      ),
    [students],
  );

  const filterOptions = [
    {
      id: 'feeStatus',
      label: 'Fee Status',
      options: [
        { label: 'Pending', value: 'PENDING' },
        { label: 'Overdue', value: 'OVERDUE' },
        { label: 'Paid', value: 'PAID' },
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fees Command Center"
        description="Track branch receivables, collection efficiency, overdue reminders, and tuition fee templates."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sessionFilter} onValueChange={setSessionFilter}>
            <SelectTrigger className="w-48 bg-card" aria-label="Filter fees by academic session">
              <CalendarRange className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <SelectValue placeholder="All Sessions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Academic Sessions</SelectItem>
              {sessions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  <span className="numeric">{s.name}</span>
                  {s.isCurrent ? ' (Current)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {isFetching && !loadingLedger && (
            <Badge variant="secondary" className="gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Syncing
            </Badge>
          )}
        </div>
      </PageHeader>

      {loadingLedger ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={6} />
          </div>
        </div>
      ) : ledgerError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetchLedger} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Financial KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-t-2 border-t-primary/50">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Billed
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(metrics.totalBilled)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Across <span className="numeric font-medium text-foreground">{students.length}</span>{' '}
                  student ledgers
                </p>
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-emerald-500">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Collected
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrencyFromPaise(metrics.totalCollected)}
                </div>
                <div className="mt-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Collection rate</span>
                    <span className="numeric font-semibold text-emerald-700 dark:text-emerald-300">
                      {metrics.collectionRate}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 dark:bg-emerald-500"
                      style={{ width: `${Math.min(100, metrics.collectionRate)}%` }}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-amber-500">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Pending Dues
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-amber-700 dark:text-amber-300">
                  {formatCurrencyFromPaise(metrics.pendingDues)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">
                    {metrics.pendingAccounts}
                  </span>{' '}
                  upcoming active balances
                </p>
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-rose-500">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Overdue Accounts
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-rose-700 dark:text-rose-400">
                  {formatCurrencyFromPaise(metrics.overdueTotal)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-semibold text-rose-700 dark:text-rose-300">
                    {metrics.overdueAccounts}
                  </span>{' '}
                  accounts requiring follow-up
                </p>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="ledger" className="w-full space-y-4">
            <TabsList className="grid w-full max-w-md grid-cols-3 sm:inline-grid sm:w-auto">
              <TabsTrigger value="ledger" className="gap-1.5">
                Fee Ledgers
                <span className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  {students.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="defaulters" className="gap-1.5">
                Defaulters
                <span className="numeric rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  {defaulters.length}
                </span>
              </TabsTrigger>
              {userRole === 'SUPER_ADMIN' && (
                <TabsTrigger value="structures" className="gap-1.5">
                  Fee Structures
                  <span className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {feeStructures.length}
                  </span>
                </TabsTrigger>
              )}
            </TabsList>

            {/* Tab 1: Fee Ledgers */}
            <TabsContent value="ledger" className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs [&>div]:mb-0">
                <DataTableFilter
                  searchPlaceholder="Search students by name or enrollment ID..."
                  filters={filterOptions}
                  onFilterChange={setFilters}
                />
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                {filteredStudents.length === 0 ? (
                  <EmptyState
                    type={filters.search || filters.feeStatus ? 'search' : 'fees'}
                    action={
                      filters.search || filters.feeStatus
                        ? { label: 'Clear filters', onClick: () => setFilters({}) }
                        : undefined
                    }
                  />
                ) : (
                  <Table aria-label="Student fee ledgers">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Student</TableHead>
                        <TableHead className="text-right">Total Fee</TableHead>
                        <TableHead className="text-right">Paid</TableHead>
                        <TableHead className="text-right">Balance</TableHead>
                        <TableHead>Next Due</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredStudents.map((student) => {
                        const summary = summarizeStudentFees(student);
                        const initials = `${student.firstName.charAt(0)}${student.lastName.charAt(0)}`.toUpperCase();

                        return (
                          <TableRow key={student.id}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <Avatar className="h-8 w-8 rounded-lg border border-border">
                                  <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
                                    {initials}
                                  </AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="font-medium text-foreground">
                                    {student.firstName} {student.lastName}
                                  </div>
                                  <div className="numeric text-xs text-muted-foreground">
                                    {student.enrollmentNumber || 'No Enrol ID'}
                                  </div>
                                  {(student.course?.name || student.session?.name) && (
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      {student.course?.name && (
                                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                          {student.course.name}
                                        </Badge>
                                      )}
                                      {student.session?.name && (
                                        <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
                                          {student.session.name}
                                        </Badge>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="numeric text-right font-medium text-foreground">
                              {formatCurrencyFromPaise(summary.totalDue)}
                            </TableCell>
                            <TableCell className="numeric text-right font-medium text-emerald-700 dark:text-emerald-400">
                              <div>{formatCurrencyFromPaise(summary.totalPaid)}</div>
                              <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-muted">
                                <div
                                  className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                                  style={{ width: `${summary.collectionPct}%` }}
                                />
                              </div>
                            </TableCell>
                            <TableCell className="numeric text-right font-semibold text-foreground">
                              {formatCurrencyFromPaise(summary.balance)}
                            </TableCell>
                            <TableCell className="numeric text-xs text-muted-foreground">
                              {summary.nextDueDate
                                ? summary.nextDueDate.toLocaleDateString('en-IN', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                : 'Settled'}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={summary.computedStatus} />
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {summary.balance > 0 ? (
                                  <Button size="sm" asChild>
                                    <Link href={`/fees/${student.id}`}>
                                      <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                                      Collect Payment
                                    </Link>
                                  </Button>
                                ) : (
                                  <Button variant="ghost" size="sm" asChild>
                                    <Link href={`/fees/${student.id}`}>
                                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                      View Ledger
                                    </Link>
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>

            {/* Tab 2: Defaulters */}
            <TabsContent value="defaulters">
              <Card className="overflow-hidden border-rose-500/25">
                <CardHeader className="border-b border-border bg-rose-500/5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base text-rose-700 dark:text-rose-300">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Overdue Defaulters Queue
                      </CardTitle>
                      <CardDescription>
                        Copy templated parent reminders or open the ledger to collect pending dues.
                      </CardDescription>
                    </div>
                    <Badge variant="error" className="numeric">
                      {defaulters.length} overdue {defaulters.length === 1 ? 'account' : 'accounts'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {defaulters.length === 0 ? (
                    <EmptyState
                      type="fees"
                      title="Zero overdue accounts"
                      description="All billed student installments for this branch are up to date."
                    />
                  ) : (
                    <Table aria-label="Overdue student accounts">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Student</TableHead>
                          <TableHead>Contact Phone</TableHead>
                          <TableHead>Earliest Due</TableHead>
                          <TableHead className="text-right">Overdue Balance</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {defaulters.map((student) => {
                          const summary = summarizeStudentFees(student);
                          const isCopied = copiedStudentId === student.id;
                          const initials = `${student.firstName.charAt(0)}${student.lastName.charAt(0)}`.toUpperCase();

                          return (
                            <TableRow key={student.id}>
                              <TableCell>
                                <div className="flex items-center gap-3">
                                  <Avatar className="h-8 w-8 rounded-lg border border-rose-500/25">
                                    <AvatarFallback className="rounded-lg bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-rose-300">
                                      {initials}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div>
                                    <div className="font-medium text-foreground">
                                      {student.firstName} {student.lastName}
                                    </div>
                                    <div className="numeric text-xs text-muted-foreground">
                                      {summary.overdueCount} overdue{' '}
                                      {summary.overdueCount === 1 ? 'installment' : 'installments'}
                                    </div>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="numeric text-sm text-muted-foreground">
                                {student.phone || 'N/A'}
                              </TableCell>
                              <TableCell className="numeric text-xs text-muted-foreground">
                                {summary.earliestOverdueDate
                                  ? summary.earliestOverdueDate.toLocaleDateString('en-IN', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })
                                  : 'N/A'}
                              </TableCell>
                              <TableCell className="numeric text-right font-bold text-rose-700 dark:text-rose-400">
                                {formatCurrencyFromPaise(summary.overdueAmount)}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      handleCopyReminder(
                                        student,
                                        summary.overdueAmount,
                                        summary.earliestOverdueDate,
                                      )
                                    }
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check
                                          className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                                          aria-hidden="true"
                                        />
                                        Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                        Copy Reminder
                                      </>
                                    )}
                                  </Button>
                                  <Button size="sm" asChild>
                                    <Link href={`/fees/${student.id}`}>
                                      Collect Payment
                                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Link>
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Tab 3: Fee Structures (SuperAdmin) */}
            {userRole === 'SUPER_ADMIN' && (
              <TabsContent value="structures">
                <Card className="overflow-hidden">
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                        Fee Structures Configuration
                      </CardTitle>
                      <CardDescription>
                        Standardized course fee templates assigned at student admission.
                      </CardDescription>
                    </div>

                    <Dialog open={isNewStructureOpen} onOpenChange={handleOpenNewStructure}>
                      <DialogTrigger asChild>
                        <Button size="sm">
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          New Structure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                          <DialogTitle>Create Fee Structure</DialogTitle>
                          <DialogDescription>
                            Link a course track and academic session to a standardized tuition fee template.
                          </DialogDescription>
                        </DialogHeader>
                        <Form {...structureForm}>
                          <form
                            onSubmit={structureForm.handleSubmit(handleCreateStructure)}
                            className="space-y-4 pt-2"
                          >
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <FormField
                                control={structureForm.control}
                                name="courseId"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>
                                      Course Track <span className="text-destructive">*</span>
                                    </FormLabel>
                                    <Select
                                      value={field.value}
                                      onValueChange={(value) => {
                                        field.onChange(value);
                                        const selectedCourse = courses.find((c) => c.id === value);
                                        if (selectedCourse && nameAutoSuggested) {
                                          structureForm.setValue(
                                            'name',
                                            `${selectedCourse.name} Tuition`,
                                            { shouldValidate: true },
                                          );
                                        }
                                      }}
                                    >
                                      <FormControl>
                                        <SelectTrigger>
                                          <SelectValue placeholder="Select course" />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        {courses.map((course) => (
                                          <SelectItem key={course.id} value={course.id}>
                                            {course.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />

                              <FormField
                                control={structureForm.control}
                                name="sessionId"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>
                                      Academic Session <span className="text-destructive">*</span>
                                    </FormLabel>
                                    <Select value={field.value} onValueChange={field.onChange}>
                                      <FormControl>
                                        <SelectTrigger>
                                          <SelectValue placeholder="Select session" />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        {sessions.map((s) => (
                                          <SelectItem key={s.id} value={s.id}>
                                            <span className="numeric">{s.name}</span>
                                            {s.isCurrent ? ' (Current)' : ''}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            </div>

                            <FormField
                              control={structureForm.control}
                              name="name"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>
                                    Template Name <span className="text-destructive">*</span>
                                  </FormLabel>
                                  <FormControl>
                                    <Input
                                      placeholder="e.g. Class 10 PCM, Target JEE"
                                      {...field}
                                      onChange={(e) => {
                                        setNameAutoSuggested(e.target.value.trim() === '');
                                        field.onChange(e);
                                      }}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={structureForm.control}
                              name="totalAmount"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>
                                    Total Amount (₹) <span className="text-destructive">*</span>
                                  </FormLabel>
                                  <FormControl>
                                    <div className="relative">
                                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                                        ₹
                                      </span>
                                      <NumericInput
                                        allowDecimal
                                        maxDecimals={2}
                                        placeholder="45000"
                                        className="pl-7"
                                        name={field.name}
                                        ref={field.ref}
                                        onBlur={field.onBlur}
                                        value={field.value}
                                        onValueChange={field.onChange}
                                      />
                                    </div>
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            {structurePreviewPaise > 0 && (
                              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                                <p className="font-medium text-foreground">Enrollment schedule preview</p>
                                <div className="mt-1.5 flex items-center justify-between text-muted-foreground">
                                  <span>Lump Sum (1×)</span>
                                  <span className="numeric font-semibold text-foreground">
                                    {formatCurrencyFromPaise(structurePreviewPaise)}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center justify-between text-muted-foreground">
                                  <span>2-Installment Plan (50% × 2)</span>
                                  <span className="numeric font-medium text-foreground">
                                    {formatCurrencyFromPaise(Math.round(structurePreviewPaise / 2))} +{' '}
                                    {formatCurrencyFromPaise(
                                      structurePreviewPaise - Math.round(structurePreviewPaise / 2),
                                    )}
                                  </span>
                                </div>
                              </div>
                            )}

                            <DialogFooter className="pt-2">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => handleOpenNewStructure(false)}
                                disabled={createStructureMutation.isPending}
                              >
                                Cancel
                              </Button>
                              <Button type="submit" isLoading={createStructureMutation.isPending}>
                                {createStructureMutation.isPending ? 'Creating…' : 'Create Structure'}
                              </Button>
                            </DialogFooter>
                          </form>
                        </Form>
                      </DialogContent>
                    </Dialog>
                  </CardHeader>
                  <CardContent className="p-0">
                    {loadingStructures ? (
                      <TableSkeleton rows={4} columns={4} />
                    ) : structuresError ? (
                      <EmptyState type="error" retry={refetchStructures} />
                    ) : feeStructures.length === 0 ? (
                      <EmptyState
                        type="fees"
                        title="No fee structures configured"
                        description="Create your first fee template to enable streamlined admissions."
                        action={{
                          label: 'New Structure',
                          onClick: () => handleOpenNewStructure(true),
                        }}
                      />
                    ) : (
                      <Table aria-label="Fee structures">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Template Name</TableHead>
                            <TableHead>Academic Session</TableHead>
                            <TableHead className="text-right">Total Amount</TableHead>
                            <TableHead>Status</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {feeStructures.map((struct) => (
                            <TableRow key={struct.id}>
                              <TableCell className="font-medium text-foreground">
                                {struct.name}
                              </TableCell>
                              <TableCell>
                                {struct.session?.name ? (
                                  <Badge
                                    variant={struct.session.isCurrent ? 'default' : 'secondary'}
                                    className="numeric"
                                  >
                                    {struct.session.name}
                                  </Badge>
                                ) : (
                                  <span className="text-xs italic text-muted-foreground">Unscoped</span>
                                )}
                              </TableCell>
                              <TableCell className="numeric text-right font-semibold text-foreground">
                                {formatCurrencyFromPaise(struct.totalAmount)}
                              </TableCell>
                              <TableCell>
                                <Badge variant={struct.isArchived ? 'inactive' : 'success'} showDot>
                                  {struct.isArchived ? 'Archived' : 'Active'}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            )}
          </Tabs>
        </>
      )}
    </div>
  );
}
