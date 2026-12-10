'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  IndianRupee,
  Landmark,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useBatches } from '@/lib/hooks/use-batches';
import { AssignFeePlanDialog } from './components/assign-fee-plan-dialog';
import { BankAccountsTab } from './components/bank-accounts-tab';
import { FeeStructureModal } from './components/fee-structure-modal';
import {
  UnifiedCollectFeeDialog,
  type UnifiedCollectStudentHint,
} from './components/unified-collect-fee-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTableFilter } from '@/components/ui/data-table-filter';
import { EmptyState } from '@/components/ui/empty-state';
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
  chargeType?: string | null;
  label?: string | null;
}

interface PreviousSessionDueItem {
  sessionId: string | null;
  sessionName: string;
  pendingAmount: number;
  overdueCount: number;
}

interface FeeLedgerStudent {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  phone?: string | null;
  isHosteler?: boolean;
  discountPercent?: number | string | null;
  tuitionDiscountPercent?: number;
  tuitionDiscountAmount?: number;
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  enrollments?: Array<{
    id?: string;
    batchId?: string | null;
    batch?: { id: string; name: string } | null;
  }>;
  feeInstallments: FeeInstallmentItem[];
  hasPreviousSessionDues?: boolean;
  previousSessionDueAmount?: number;
  previousSessionDueBreakdown?: PreviousSessionDueItem[];
  currentSessionDueAmount?: number;
  totalCombinedDueAmount?: number;
  isCarryoverDefaulter?: boolean;
  overdueAmount?: number;
  overdueCount?: number;
  earliestOverdueDate?: string | null;
}

interface FeeStructureItem {
  id: string;
  name: string;
  totalAmount: number;
  tuitionAmount?: number;
  hostelAmount?: number;
  messAmount?: number;
  otherAmount?: number;
  admissionTuitionAmount?: number;
  admissionHostelAmount?: number;
  admissionMessAmount?: number;
  admissionOtherAmount?: number;
  defaultInstallments?: number;
  installmentIntervalDays?: number;
  batchId?: string | null;
  isArchived: boolean;
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  batch?: { id: string; name: string } | null;
}

function summarizeStudentFees(student: FeeLedgerStudent) {
  let totalDue = 0;
  let totalPaid = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let hasOverdue = false;
  let nextDueDate: Date | null = null;
  let earliestOverdueDate: Date | null = null;

  for (const inst of student.feeInstallments ?? []) {
    if (inst.status === 'WAIVED') {
      continue;
    }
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

  const [activeTab, setActiveTab] = useState<'ledger' | 'defaulters' | 'bank-accounts' | 'structures'>('ledger');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [isNewStructureOpen, setIsNewStructureOpen] = useState(false);
  const [editingStructure, setEditingStructure] = useState<FeeStructureItem | null>(null);
  const [isAssignPlanOpen, setIsAssignPlanOpen] = useState(false);
  const [collectStudent, setCollectStudent] = useState<UnifiedCollectStudentHint | null>(null);
  const [copiedStudentId, setCopiedStudentId] = useState<string | null>(null);

  const { sessions, currentSession } = useAcademicSessions();
  const { batches } = useBatches();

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

  const { data: defaultersFromApi } = useQuery<FeeLedgerStudent[]>({
    queryKey: ['fees-defaulters', activeBranchId, sessionFilter],
    queryFn: async () => {
      const res = await apiClient.get<FeeLedgerStudent[]>('/fees/defaulters', {
        params: {
          branchId: activeBranchId,
          ...(sessionFilter !== 'ALL' ? { sessionId: sessionFilter } : {}),
        },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const {
    data: feeStructures = [],
    isLoading: loadingStructures,
    isSuccess: structuresLoaded,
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
    enabled: Boolean(
      activeBranchId && (activeTab === 'structures' || isAssignPlanOpen || isNewStructureOpen),
    ),
    staleTime: 2 * 60 * 1000,
  });

  const handleOpenNewStructure = (open: boolean, structureToEdit?: FeeStructureItem | null) => {
    setIsNewStructureOpen(open);
    if (open && structureToEdit) {
      setEditingStructure(structureToEdit);
    } else if (!open) {
      setEditingStructure(null);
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

  const defaulters = useMemo(() => {
    if (Array.isArray(defaultersFromApi)) {
      return defaultersFromApi;
    }
    return students.filter(
      (student) =>
        Boolean(student.hasPreviousSessionDues) ||
        (student.feeInstallments ?? []).some((inst) => inst.status === 'OVERDUE'),
    );
  }, [defaultersFromApi, students]);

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

          {students.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsAssignPlanOpen(true)}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Assign Fee Plan
            </Button>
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

          <Tabs
            value={activeTab}
            onValueChange={(value) =>
              setActiveTab(value as 'ledger' | 'defaulters' | 'bank-accounts' | 'structures')
            }
            className="w-full space-y-4"
          >
            <TabsList className="grid w-full max-w-2xl grid-cols-2 sm:inline-grid sm:w-auto sm:grid-cols-4">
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
              <TabsTrigger value="bank-accounts" className="gap-1.5">
                <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                Bank Accounts
              </TabsTrigger>
              {userRole === 'SUPER_ADMIN' && (
                <TabsTrigger value="structures" className="gap-1.5">
                  Fee Structures
                  {structuresLoaded && (
                    <span className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {feeStructures.length}
                    </span>
                  )}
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
                                  {(student.enrollments?.[0]?.batch?.name ||
                                    student.session?.name ||
                                    (student.tuitionDiscountPercent ?? Number(student.discountPercent ?? 0)) > 0 ||
                                    student.hasPreviousSessionDues) && (
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      {student.enrollments?.[0]?.batch?.name && (
                                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                          {student.enrollments[0].batch.name}
                                        </Badge>
                                      )}
                                      {student.session?.name && (
                                        <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
                                          {student.session.name}
                                        </Badge>
                                      )}
                                      {(student.tuitionDiscountPercent ??
                                        Number(student.discountPercent ?? 0)) > 0 && (
                                        <Badge
                                          variant="success"
                                          className="numeric px-1.5 py-0 text-[10px]"
                                          title="Tuition-only scholarship rebate"
                                        >
                                          {student.tuitionDiscountPercent ??
                                            Number(student.discountPercent ?? 0)}
                                          % Tuition Rebate
                                        </Badge>
                                      )}
                                      {student.hasPreviousSessionDues &&
                                        (student.previousSessionDueAmount ?? 0) > 0 && (
                                          <Badge
                                            variant="warning"
                                            className="numeric border-rose-500/35 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-300"
                                            title={(student.previousSessionDueBreakdown ?? [])
                                              .map(
                                                (b) =>
                                                  `${b.sessionName}: ${formatCurrencyFromPaise(b.pendingAmount)}`,
                                              )
                                              .join(' · ')}
                                          >
                                            Prev. Session Due
                                            {student.previousSessionDueBreakdown?.[0]?.sessionName
                                              ? ` (${student.previousSessionDueBreakdown[0].sessionName})`
                                              : ''}
                                            :{' '}
                                            {formatCurrencyFromPaise(
                                              student.previousSessionDueAmount ?? 0,
                                            )}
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
                                  <>
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() =>
                                        setCollectStudent({
                                          id: student.id,
                                          firstName: student.firstName,
                                          lastName: student.lastName,
                                          enrollmentNumber: student.enrollmentNumber,
                                        })
                                      }
                                    >
                                      <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                                      Collect Fee
                                    </Button>
                                    <Button variant="ghost" size="icon-sm" asChild title="View Ledger">
                                      <Link href={`/fees/${student.id}`}>
                                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                      </Link>
                                    </Button>
                                  </>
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
                          const prevDueAmount = student.previousSessionDueAmount ?? 0;
                          const overdueAmount =
                            student.overdueAmount ?? summary.overdueAmount ?? 0;
                          const totalDueForDefaulter =
                            student.totalCombinedDueAmount ??
                            Math.max(overdueAmount, summary.balance, prevDueAmount);
                          const overdueCount =
                            student.overdueCount ?? summary.overdueCount ?? 0;
                          const earliestOverdue = student.earliestOverdueDate
                            ? new Date(student.earliestOverdueDate)
                            : summary.earliestOverdueDate;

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
                                    <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                                      <span>
                                        {student.firstName} {student.lastName}
                                      </span>
                                      {student.session?.name && (
                                        <Badge variant="outline" className="numeric px-1.5 py-0 text-[10px]">
                                          {student.session.name}
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="numeric text-xs text-muted-foreground">
                                      {overdueCount > 0
                                        ? `${overdueCount} overdue ${overdueCount === 1 ? 'installment' : 'installments'}`
                                        : 'Prior session pending balance'}
                                    </div>
                                    {student.hasPreviousSessionDues && prevDueAmount > 0 && (
                                      <div className="mt-1 flex flex-wrap gap-1">
                                        {(student.previousSessionDueBreakdown?.length
                                          ? student.previousSessionDueBreakdown
                                          : [
                                              {
                                                sessionId: null,
                                                sessionName: 'Prior Session',
                                                pendingAmount: prevDueAmount,
                                                overdueCount: 0,
                                              },
                                            ]
                                        ).map((item) => (
                                          <Badge
                                            key={`${student.id}-${item.sessionName}`}
                                            variant="warning"
                                            className="numeric border-rose-500/35 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-300"
                                          >
                                            Prev. Session Due ({item.sessionName}):{' '}
                                            {formatCurrencyFromPaise(item.pendingAmount)}
                                          </Badge>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="numeric text-sm text-muted-foreground">
                                {student.phone || 'N/A'}
                              </TableCell>
                              <TableCell className="numeric text-xs text-muted-foreground">
                                {earliestOverdue
                                  ? earliestOverdue.toLocaleDateString('en-IN', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })
                                  : 'N/A'}
                              </TableCell>
                              <TableCell className="numeric text-right font-bold text-rose-700 dark:text-rose-400">
                                <div>{formatCurrencyFromPaise(totalDueForDefaulter)}</div>
                                {prevDueAmount > 0 && overdueAmount > 0 && totalDueForDefaulter > prevDueAmount && (
                                  <div className="text-[11px] font-normal text-muted-foreground">
                                    Overdue: {formatCurrencyFromPaise(overdueAmount)}
                                  </div>
                                )}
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
                                        totalDueForDefaulter,
                                        earliestOverdue,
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

            {/* Tab 3: Bank Accounts */}
            <TabsContent value="bank-accounts">
              <BankAccountsTab enabled={activeTab === 'bank-accounts'} />
            </TabsContent>

            {/* Tab 4: Fee Structures (SuperAdmin) */}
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
                        Standardized Session &amp; Batch fee templates assigned at student admission.
                      </CardDescription>
                    </div>

                    <Button size="sm" onClick={() => handleOpenNewStructure(true, null)}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      New Structure
                    </Button>
                  </CardHeader>
                  <CardContent className="p-0">
                    {loadingStructures ? (
                      <TableSkeleton rows={4} columns={6} />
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
                            <TableHead>Session &amp; Batch</TableHead>
                            <TableHead className="text-right">Tuition + Other</TableHead>
                            <TableHead className="text-right">Hostel &amp; Mess</TableHead>
                            <TableHead className="text-right">Full Plan Total</TableHead>
                            <TableHead>Default Plan</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {feeStructures.map((struct) => {
                            const tuitionPart =
                              (struct.tuitionAmount ?? 0) + (struct.otherAmount ?? 0) ||
                              struct.totalAmount;
                            const boardingPart =
                              (struct.hostelAmount ?? 0) + (struct.messAmount ?? 0);
                            return (
                              <TableRow key={struct.id}>
                                <TableCell className="font-medium text-foreground">
                                  {struct.name}
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {struct.session?.name ? (
                                      <Badge
                                        variant={struct.session.isCurrent ? 'default' : 'secondary'}
                                        className="numeric"
                                      >
                                        {struct.session.name}
                                      </Badge>
                                    ) : (
                                      <span className="text-xs italic text-muted-foreground">
                                        Unscoped
                                      </span>
                                    )}
                                    {struct.batch?.name && (
                                      <Badge variant="outline">{struct.batch.name}</Badge>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell className="numeric text-right text-foreground">
                                  {formatCurrencyFromPaise(tuitionPart)}
                                </TableCell>
                                <TableCell className="numeric text-right text-muted-foreground">
                                  {boardingPart > 0
                                    ? `+${formatCurrencyFromPaise(boardingPart)}`
                                    : '—'}
                                </TableCell>
                                <TableCell className="numeric text-right font-semibold text-foreground">
                                  {formatCurrencyFromPaise(struct.totalAmount)}
                                </TableCell>
                                <TableCell className="numeric text-xs text-muted-foreground">
                                  {struct.defaultInstallments ?? 1}× /{' '}
                                  {struct.installmentIntervalDays ?? 30}d
                                </TableCell>
                                <TableCell>
                                  <Badge variant={struct.isArchived ? 'inactive' : 'success'} showDot>
                                    {struct.isArchived ? 'Archived' : 'Active'}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => handleOpenNewStructure(true, struct)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                    Edit
                                  </Button>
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
            )}
          </Tabs>

          <FeeStructureModal
            isOpen={isNewStructureOpen}
            onClose={() => handleOpenNewStructure(false)}
            editingStructure={editingStructure}
            sessions={sessions}
            currentSessionId={currentSession?.id}
            sessionFilter={sessionFilter}
            batches={batches}
          />

          <AssignFeePlanDialog
            isOpen={isAssignPlanOpen}
            onClose={() => setIsAssignPlanOpen(false)}
            studentsList={students}
            feeStructures={feeStructures}
          />

          <UnifiedCollectFeeDialog
            isOpen={Boolean(collectStudent)}
            onClose={() => setCollectStudent(null)}
            student={collectStudent}
          />
        </>
      )}
    </div>
  );
}
