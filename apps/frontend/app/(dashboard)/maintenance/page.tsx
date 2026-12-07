'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYMENT_MODES,
  EXPENSE_PAYMENT_MODE_LABELS,
  EXPENSE_PAYMENT_STATUSES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_WORK_STATUSES,
  type ExpenseCategory,
  type ExpensePaymentMode,
  type ExpensePaymentStatus,
  type MaintenancePriority,
  type MaintenanceWorkStatus,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Textarea } from '@/components/ui/textarea';

interface MaintenanceRoomSummary {
  id: string;
  name: string;
  roomType?: string;
  floor?: string | null;
  building?: string | null;
  capacity?: number;
}

interface MaintenanceExpense {
  id: string;
  title: string;
  category: ExpenseCategory;
  priority: MaintenancePriority;
  workStatus: MaintenanceWorkStatus;
  paymentStatus: ExpensePaymentStatus;
  amount: number;
  paidAmount: number;
  paymentMode: ExpensePaymentMode | null;
  paymentReference?: string | null;
  expenseDate: string;
  paidDate?: string | null;
  vendorName?: string | null;
  vendorPhone?: string | null;
  invoiceNumber?: string | null;
  explanation?: string | null;
  notes?: string | null;
  roomId?: string | null;
  room?: MaintenanceRoomSummary | null;
  status: 'PENDING' | 'RESOLVED' | string;
  createdAt: string;
  resolvedAt?: string | null;
}

interface MaintenanceSummaryResponse {
  totalThisMonth: number;
  paidThisMonth: number;
  pendingPayables: number;
  pendingBillsCount: number;
  openRepairsCount: number;
  totalCount: number;
}

interface ExpenseFormState {
  title: string;
  category: ExpenseCategory;
  priority: MaintenancePriority;
  workStatus: MaintenanceWorkStatus;
  paymentStatus: ExpensePaymentStatus;
  amountRupees: string;
  paidAmountRupees: string;
  paymentMode: ExpensePaymentMode;
  paymentReference: string;
  expenseDate: string;
  paidDate: string;
  vendorName: string;
  vendorPhone: string;
  invoiceNumber: string;
  roomId: string;
  explanation: string;
  notes: string;
}

const CATEGORY_LABELS = new Map<string, string>(Object.entries(EXPENSE_CATEGORY_LABELS));
const MODE_LABELS = new Map<string, string>(Object.entries(EXPENSE_PAYMENT_MODE_LABELS));

const PRIORITY_LABELS = new Map<string, string>([
  ['LOW', 'Low'],
  ['MEDIUM', 'Medium'],
  ['HIGH', 'High'],
  ['URGENT', 'Urgent'],
]);

const WORK_STATUS_LABELS = new Map<string, string>([
  ['REPORTED', 'Reported'],
  ['IN_PROGRESS', 'In Progress'],
  ['COMPLETED', 'Completed'],
  ['CANCELLED', 'Cancelled'],
]);

const PAY_STATUS_LABELS = new Map<string, string>([
  ['UNPAID', 'Unpaid'],
  ['PARTIAL', 'Partial'],
  ['PAID', 'Paid'],
]);

function makeDefaultExpenseForm(): ExpenseFormState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    title: '',
    category: 'ELECTRICAL',
    priority: 'MEDIUM',
    workStatus: 'COMPLETED',
    paymentStatus: 'PAID',
    amountRupees: '',
    paidAmountRupees: '',
    paymentMode: 'CASH',
    paymentReference: '',
    expenseDate: today,
    paidDate: today,
    vendorName: '',
    vendorPhone: '',
    invoiceNumber: '',
    roomId: 'NONE',
    explanation: '',
    notes: '',
  };
}

function expenseToForm(exp: MaintenanceExpense): ExpenseFormState {
  return {
    title: exp.title,
    category: exp.category,
    priority: exp.priority ?? 'MEDIUM',
    workStatus: exp.workStatus ?? 'COMPLETED',
    paymentStatus: exp.paymentStatus ?? 'PAID',
    amountRupees: (exp.amount / 100).toString(),
    paidAmountRupees: exp.paidAmount > 0 ? (exp.paidAmount / 100).toString() : '',
    paymentMode: exp.paymentMode ?? 'CASH',
    paymentReference: exp.paymentReference ?? '',
    expenseDate: (exp.expenseDate || exp.createdAt).slice(0, 10),
    paidDate: exp.paidDate ? exp.paidDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
    vendorName: exp.vendorName ?? '',
    vendorPhone: exp.vendorPhone ?? '',
    invoiceNumber: exp.invoiceNumber ?? '',
    roomId: exp.roomId ?? 'NONE',
    explanation: exp.explanation ?? '',
    notes: exp.notes ?? '',
  };
}

function getPriorityVariant(priority: MaintenancePriority): 'secondary' | 'info' | 'warning' | 'destructive' {
  switch (priority) {
    case 'URGENT':
      return 'destructive';
    case 'HIGH':
      return 'warning';
    case 'LOW':
      return 'secondary';
    default:
      return 'info';
  }
}

function getPaymentVariant(status: ExpensePaymentStatus): 'success' | 'warning' | 'destructive' {
  switch (status) {
    case 'PAID':
      return 'success';
    case 'PARTIAL':
      return 'warning';
    default:
      return 'destructive';
  }
}

export default function MaintenanceExpensesPage() {
  const router = useRouter();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [workFilter, setWorkFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<ExpenseFormState>(() => makeDefaultExpenseForm());

  const [payingExpense, setPayingExpense] = useState<MaintenanceExpense | null>(null);
  const [payStatusInput, setPayStatusInput] = useState<ExpensePaymentStatus>('PAID');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payModeInput, setPayModeInput] = useState<ExpensePaymentMode>('UPI');
  const [payRefInput, setPayRefInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [payNotesInput, setPayNotesInput] = useState('');

  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const {
    data: expenses = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<MaintenanceExpense[]>({
    queryKey: ['maintenance-expenses', activeBranchId, search, paymentFilter, workFilter, categoryFilter],
    queryFn: async () => {
      const res = await apiClient.get<MaintenanceExpense[]>('/maintenance', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(paymentFilter !== 'ALL' ? { paymentStatus: paymentFilter } : {}),
          ...(workFilter !== 'ALL' ? { workStatus: workFilter } : {}),
          ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
        },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
    placeholderData: keepPreviousData,
  });

  const { data: summary } = useQuery<MaintenanceSummaryResponse>({
    queryKey: ['maintenance-summary', activeBranchId],
    queryFn: async () => (await apiClient.get<MaintenanceSummaryResponse>('/maintenance/summary')).data,
    enabled: Boolean(activeBranchId),
  });

  const { data: rooms = [] } = useQuery<MaintenanceRoomSummary[]>({
    queryKey: ['rooms', activeBranchId],
    queryFn: async () => (await apiClient.get<MaintenanceRoomSummary[]>('/operations/rooms')).data,
    enabled: Boolean(activeBranchId),
    staleTime: 5 * 60 * 1000,
  });

  const invalidateAllMaintenanceAndDashboard = () => {
    queryClient.invalidateQueries({ queryKey: ['maintenance-expenses'] });
    queryClient.invalidateQueries({ queryKey: ['maintenance-summary'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
    router.refresh();
  };

  const saveExpenseMutation = useMutation({
    mutationFn: async () => {
      const totalRupees = Number.parseFloat(formState.amountRupees);
      const totalPaise = Math.round(totalRupees * 100);
      const paidPaise =
        formState.paymentStatus === 'PARTIAL'
          ? Math.round((Number.parseFloat(formState.paidAmountRupees) || 0) * 100)
          : formState.paymentStatus === 'PAID'
            ? totalPaise
            : 0;

      const payload = {
        title: formState.title.trim(),
        category: formState.category,
        priority: formState.priority,
        workStatus: formState.workStatus,
        paymentStatus: formState.paymentStatus,
        amount: totalPaise,
        ...(formState.paymentStatus === 'PARTIAL' ? { paidAmount: paidPaise } : {}),
        ...(formState.paymentStatus !== 'UNPAID' ? { paymentMode: formState.paymentMode } : {}),
        paymentReference: formState.paymentReference.trim() || undefined,
        expenseDate: formState.expenseDate || undefined,
        paidDate:
          formState.paymentStatus !== 'UNPAID' && formState.paidDate ? formState.paidDate : undefined,
        vendorName: formState.vendorName.trim() || undefined,
        vendorPhone: formState.vendorPhone.trim() || undefined,
        invoiceNumber: formState.invoiceNumber.trim() || undefined,
        roomId: formState.roomId !== 'NONE' ? formState.roomId : undefined,
        explanation: formState.explanation.trim() || undefined,
        notes: formState.notes.trim() || undefined,
      };

      if (editingId) {
        await apiClient.patch(`/maintenance/${editingId}`, payload);
      } else {
        await apiClient.post('/maintenance', payload);
      }
    },
    onSuccess: () => {
      invalidateAllMaintenanceAndDashboard();
      setFormDialogOpen(false);
      setEditingId(null);
      setFormState(makeDefaultExpenseForm());
      toast.success(
        editingId
          ? 'Maintenance expense updated & synced to dashboard.'
          : 'Maintenance expense logged & synced to dashboard.',
      );
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save maintenance expense.'));
    },
  });

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payingExpense) return;
      const paidPaise =
        payStatusInput === 'PARTIAL'
          ? Math.round((Number.parseFloat(payAmountInput) || 0) * 100)
          : payingExpense.amount;

      await apiClient.post(`/maintenance/${payingExpense.id}/mark-paid`, {
        paymentStatus: payStatusInput,
        paidAmount: paidPaise,
        paymentMode: payModeInput,
        paymentReference: payRefInput.trim() || undefined,
        paidDate: payDateInput || undefined,
        notes: payNotesInput.trim() || undefined,
      });
    },
    onSuccess: () => {
      invalidateAllMaintenanceAndDashboard();
      setPayingExpense(null);
      toast.success('Expense payment recorded and dashboard cashflow updated.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to record payment.'));
    },
  });

  const resolveExpenseMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.patch(`/maintenance/${id}/resolve`, {});
    },
    onSuccess: () => {
      invalidateAllMaintenanceAndDashboard();
      toast.success('Ticket completed and marked fully paid.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to resolve ticket.'));
    },
    onSettled: () => {
      setResolvingId(null);
    },
  });

  const openCreateModal = () => {
    setEditingId(null);
    setFormState(makeDefaultExpenseForm());
    setFormDialogOpen(true);
  };

  const openEditModal = (exp: MaintenanceExpense) => {
    setEditingId(exp.id);
    setFormState(expenseToForm(exp));
    setFormDialogOpen(true);
  };

  const openPaymentModal = (exp: MaintenanceExpense) => {
    setPayingExpense(exp);
    setPayStatusInput('PAID');
    setPayAmountInput((Math.max(0, exp.amount - exp.paidAmount) / 100).toString());
    setPayModeInput(exp.paymentMode ?? 'UPI');
    setPayRefInput(exp.paymentReference ?? '');
    setPayDateInput(new Date().toISOString().slice(0, 10));
    setPayNotesInput(exp.notes ?? '');
  };

  const handleSaveExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formState.title.trim().length < 2) {
      toast.error('Please enter a descriptive expense or repair title.');
      return;
    }
    const totalRupees = Number.parseFloat(formState.amountRupees);
    if (!Number.isFinite(totalRupees) || totalRupees <= 0) {
      toast.error('Total bill amount must be greater than ₹0.');
      return;
    }
    if (formState.paymentStatus === 'PARTIAL') {
      const paidRupees = Number.parseFloat(formState.paidAmountRupees);
      if (!Number.isFinite(paidRupees) || paidRupees <= 0 || paidRupees >= totalRupees) {
        toast.error('Partial paid amount must be greater than ₹0 and less than total bill.');
        return;
      }
    }
    saveExpenseMutation.mutate();
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingExpense) return;
    if (payStatusInput === 'PARTIAL') {
      const paidPaise = Math.round((Number.parseFloat(payAmountInput) || 0) * 100);
      if (paidPaise <= 0 || paidPaise >= payingExpense.amount) {
        toast.error('Partial amount paid must be greater than ₹0 and less than total bill.');
        return;
      }
    }
    recordPaymentMutation.mutate();
  };

  const kpis = useMemo(
    () =>
      summary ?? {
        totalThisMonth: 0,
        paidThisMonth: 0,
        pendingPayables: 0,
        pendingBillsCount: 0,
        openRepairsCount: 0,
        totalCount: expenses.length,
      },
    [summary, expenses.length],
  );

  const hasFilters =
    search.trim() !== '' ||
    paymentFilter !== 'ALL' ||
    workFilter !== 'ALL' ||
    categoryFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Facility Maintenance &amp; Expenses"
        description="Track campus repairs, vendor invoices, payment settlements, and live operating outflows."
      >
        {isFetching && !isLoading && (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Syncing
          </Badge>
        )}
        <Button size="sm" onClick={openCreateModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Log Maintenance Expense
        </Button>
      </PageHeader>

      {isLoading && !expenses.length ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={7} />
          </div>
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Bills This Month
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(kpis.totalThisMonth)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Total expenses billed this month</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Paid Outflow (Month)
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-primary">
                  {formatCurrencyFromPaise(kpis.paidThisMonth)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Synced directly to Dashboard net cashflow</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Pending Payables
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-destructive">
                  {formatCurrencyFromPaise(kpis.pendingPayables)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-semibold">{kpis.pendingBillsCount}</span> unpaid /
                  partial vendor bills
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Open Repairs
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-foreground">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {kpis.openRepairsCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Reported or in-progress works</p>
              </CardContent>
            </Card>
          </div>

          {/* Filters */}
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6 lg:flex-row lg:items-center">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, vendor name, bill no..."
                  className="pl-9"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                  <SelectTrigger className="w-[150px]">
                    <SelectValue placeholder="Payment status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Payments</SelectItem>
                    {EXPENSE_PAYMENT_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {PAY_STATUS_LABELS.get(st) ?? st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={workFilter} onValueChange={setWorkFilter}>
                  <SelectTrigger className="w-[155px]">
                    <SelectValue placeholder="Work status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Work Statuses</SelectItem>
                    {MAINTENANCE_WORK_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {WORK_STATUS_LABELS.get(st) ?? st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="w-[185px]">
                    <SelectValue placeholder="All categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Categories</SelectItem>
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABELS.get(cat) ?? cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasFilters ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setPaymentFilter('ALL');
                      setWorkFilter('ALL');
                      setCategoryFilter('ALL');
                    }}
                  >
                    <X className="mr-1 h-3.5 w-3.5" /> Clear
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* Expenses Ledger */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {expenses.length === 0 ? (
              <EmptyState
                type={hasFilters ? 'search' : 'generic'}
                title={hasFilters ? 'No matching expenses' : 'No maintenance expenses logged'}
                description={
                  hasFilters
                    ? 'Adjust or clear filters to view other bills and tickets.'
                    : 'Log vendor bills, utility payments, or campus repairs to track operational cashflow.'
                }
                action={
                  hasFilters
                    ? {
                        label: 'Clear filters',
                        onClick: () => {
                          setSearch('');
                          setPaymentFilter('ALL');
                          setWorkFilter('ALL');
                          setCategoryFilter('ALL');
                        },
                      }
                    : { label: 'Log Maintenance Expense', onClick: openCreateModal }
                }
              />
            ) : (
              <Table aria-label="Facility maintenance and expense ledger">
                <TableHeader>
                  <TableRow>
                    <TableHead>Expense Date</TableHead>
                    <TableHead>Title, Vendor &amp; Location</TableHead>
                    <TableHead>Category &amp; Priority</TableHead>
                    <TableHead>Work Status</TableHead>
                    <TableHead className="text-right">Bill &amp; Paid</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {expenses.map((exp) => {
                    const catLabel = CATEGORY_LABELS.get(exp.category) ?? exp.category;
                    const priorityLabel = PRIORITY_LABELS.get(exp.priority) ?? exp.priority;
                    const workLabel = WORK_STATUS_LABELS.get(exp.workStatus) ?? exp.workStatus;
                    const payLabel = PAY_STATUS_LABELS.get(exp.paymentStatus) ?? exp.paymentStatus;
                    const paidAmt =
                      exp.paymentStatus === 'PAID'
                        ? exp.paidAmount > 0
                          ? exp.paidAmount
                          : exp.amount
                        : exp.paidAmount;
                    const balance = Math.max(0, exp.amount - paidAmt);
                    const isPaid = exp.paymentStatus === 'PAID';
                    const isResolved = exp.status === 'RESOLVED';

                    return (
                      <TableRow key={exp.id}>
                        <TableCell className="numeric whitespace-nowrap text-xs text-muted-foreground">
                          {new Date(exp.expenseDate || exp.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">{exp.title}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            {exp.vendorName ? (
                              <span>
                                Vendor: <strong className="font-medium text-foreground">{exp.vendorName}</strong>
                              </span>
                            ) : null}
                            {exp.invoiceNumber ? (
                              <span className="font-mono">Bill #{exp.invoiceNumber}</span>
                            ) : null}
                            {exp.room?.name ? (
                              <span className="font-medium text-primary">
                                Room: {exp.room.name}
                                {exp.room.floor ? ` (${exp.room.floor})` : ''}
                              </span>
                            ) : null}
                          </div>
                          {exp.explanation ? (
                            <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-muted-foreground">
                              {exp.explanation}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium">{catLabel}</span>
                            <Badge variant={getPriorityVariant(exp.priority)} className="w-fit text-[10px]">
                              {priorityLabel}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={exp.workStatus === 'COMPLETED' ? 'success' : 'secondary'}>
                            {workLabel}
                          </Badge>
                        </TableCell>
                        <TableCell className="numeric text-right">
                          <div className="font-semibold text-foreground">
                            {formatCurrencyFromPaise(exp.amount)}
                          </div>
                          {balance > 0 ? (
                            <div className="text-[11px] text-destructive">
                              Due {formatCurrencyFromPaise(balance)}
                              {paidAmt > 0 ? ` · Paid ${formatCurrencyFromPaise(paidAmt)}` : ''}
                            </div>
                          ) : (
                            <div className="text-[11px] text-primary">Settled in full</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <Badge variant={getPaymentVariant(exp.paymentStatus)} className="w-fit" showDot>
                              {payLabel}
                            </Badge>
                            {exp.paymentMode ? (
                              <span className="text-[11px] text-muted-foreground">
                                {MODE_LABELS.get(exp.paymentMode) ?? exp.paymentMode}
                                {exp.paymentReference ? ` · ${exp.paymentReference}` : ''}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(exp)}
                              title="Edit expense"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            {!isPaid ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openPaymentModal(exp)}
                              >
                                <Banknote className="mr-1 h-3.5 w-3.5 text-primary" />
                                Pay
                              </Button>
                            ) : null}
                            {!isResolved ? (
                              <Button
                                size="sm"
                                variant="outline"
                                isLoading={resolvingId === exp.id}
                                disabled={resolveExpenseMutation.isPending}
                                onClick={() => {
                                  setResolvingId(exp.id);
                                  resolveExpenseMutation.mutate(exp.id);
                                }}
                              >
                                {resolvingId !== exp.id && (
                                  <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-primary" />
                                )}
                                Resolve
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        </>
      )}

      {/* Create / Edit Expense Dialog */}
      <Dialog open={formDialogOpen} onOpenChange={setFormDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-primary" aria-hidden="true" />
              {editingId ? 'Edit Maintenance Expense' : 'Log Maintenance / Operating Expense'}
            </DialogTitle>
            <DialogDescription>
              Track vendor invoices, repair tickets, room location, and paid vs pending settlement status.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveExpenseSubmit} className="space-y-4 pt-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="exp-title">
                  Title / Description <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="exp-title"
                  required
                  value={formState.title}
                  onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                  placeholder="e.g. Room 204 Split AC Gas Refill or Electricity Bill"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-category">Category *</Label>
                <Select
                  value={formState.category}
                  onValueChange={(v) => setFormState({ ...formState, category: v as ExpenseCategory })}
                >
                  <SelectTrigger id="exp-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABELS.get(cat) ?? cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-date">Expense / Bill Date *</Label>
                <Input
                  id="exp-date"
                  type="date"
                  value={formState.expenseDate}
                  onChange={(e) => setFormState({ ...formState, expenseDate: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-priority">Priority</Label>
                <Select
                  value={formState.priority}
                  onValueChange={(v) =>
                    setFormState({ ...formState, priority: v as MaintenancePriority })
                  }
                >
                  <SelectTrigger id="exp-priority">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MAINTENANCE_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PRIORITY_LABELS.get(p) ?? p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-work-status">Work Status</Label>
                <Select
                  value={formState.workStatus}
                  onValueChange={(v) =>
                    setFormState({ ...formState, workStatus: v as MaintenanceWorkStatus })
                  }
                >
                  <SelectTrigger id="exp-work-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MAINTENANCE_WORK_STATUSES.map((ws) => (
                      <SelectItem key={ws} value={ws}>
                        {WORK_STATUS_LABELS.get(ws) ?? ws}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 rounded-xl border border-border bg-muted/30 p-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="exp-amount">Total Bill Amount (₹) *</Label>
                <NumericInput
                  id="exp-amount"
                  allowDecimal
                  maxDecimals={2}
                  value={formState.amountRupees}
                  onValueChange={(val) => setFormState({ ...formState, amountRupees: val })}
                  placeholder="e.g. 4500"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-pay-status">Payment Status *</Label>
                <Select
                  value={formState.paymentStatus}
                  onValueChange={(v) =>
                    setFormState({ ...formState, paymentStatus: v as ExpensePaymentStatus })
                  }
                >
                  <SelectTrigger id="exp-pay-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_PAYMENT_STATUSES.map((ps) => (
                      <SelectItem key={ps} value={ps}>
                        {PAY_STATUS_LABELS.get(ps) ?? ps}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {formState.paymentStatus === 'PARTIAL' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="exp-paid-amount">Paid Advance Amount (₹) *</Label>
                  <NumericInput
                    id="exp-paid-amount"
                    allowDecimal
                    maxDecimals={2}
                    value={formState.paidAmountRupees}
                    onValueChange={(val) => setFormState({ ...formState, paidAmountRupees: val })}
                    placeholder="e.g. 2000"
                  />
                </div>
              ) : null}

              {formState.paymentStatus !== 'UNPAID' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="exp-pay-mode">Payment Mode *</Label>
                    <Select
                      value={formState.paymentMode}
                      onValueChange={(v) =>
                        setFormState({ ...formState, paymentMode: v as ExpensePaymentMode })
                      }
                    >
                      <SelectTrigger id="exp-pay-mode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EXPENSE_PAYMENT_MODES.map((m) => (
                          <SelectItem key={m} value={m}>
                            {MODE_LABELS.get(m) ?? m}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="exp-paid-date">Payment Date</Label>
                    <Input
                      id="exp-paid-date"
                      type="date"
                      value={formState.paidDate}
                      onChange={(e) => setFormState({ ...formState, paidDate: e.target.value })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="exp-pay-ref">UTR / Cheque / Ref No.</Label>
                    <Input
                      id="exp-pay-ref"
                      value={formState.paymentReference}
                      onChange={(e) =>
                        setFormState({ ...formState, paymentReference: e.target.value })
                      }
                      placeholder="Optional reference number"
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="exp-vendor">Vendor / Technician</Label>
                <Input
                  id="exp-vendor"
                  value={formState.vendorName}
                  onChange={(e) => setFormState({ ...formState, vendorName: e.target.value })}
                  placeholder="Vendor or shop name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="exp-vendor-phone">Vendor Phone</Label>
                <Input
                  id="exp-vendor-phone"
                  value={formState.vendorPhone}
                  onChange={(e) => setFormState({ ...formState, vendorPhone: e.target.value })}
                  placeholder="Contact number"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="exp-invoice">Bill / Invoice No.</Label>
                <Input
                  id="exp-invoice"
                  value={formState.invoiceNumber}
                  onChange={(e) => setFormState({ ...formState, invoiceNumber: e.target.value })}
                  placeholder="INV-2026-01"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="exp-room">Room / Campus Location (Optional)</Label>
              <Select
                value={formState.roomId}
                onValueChange={(v) => setFormState({ ...formState, roomId: v })}
              >
                <SelectTrigger id="exp-room">
                  <SelectValue placeholder="Branch-wide / General" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Branch-wide / No specific room</SelectItem>
                  {rooms.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                      {r.floor ? ` · ${r.floor}` : ''}
                      {r.building ? `, ${r.building}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="exp-notes">Scope &amp; Remarks</Label>
              <Textarea
                id="exp-notes"
                rows={2}
                value={formState.explanation}
                onChange={(e) => setFormState({ ...formState, explanation: e.target.value })}
                placeholder="Work details, warranty remarks, or bill notes..."
              />
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormDialogOpen(false)}
                disabled={saveExpenseMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveExpenseMutation.isPending}>
                {editingId ? 'Save Changes' : 'Log Expense'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Payment Modal */}
      <Dialog
        open={!!payingExpense}
        onOpenChange={(open) => {
          if (!open && !recordPaymentMutation.isPending) setPayingExpense(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="h-4 w-4 text-primary" />
              Record Expense Payment
            </DialogTitle>
            <DialogDescription>
              {payingExpense?.title} · Total Bill:{' '}
              {payingExpense ? formatCurrencyFromPaise(payingExpense.amount) : '₹0'}
            </DialogDescription>
          </DialogHeader>

          {payingExpense ? (
            <form onSubmit={handlePaymentSubmit} className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <Label htmlFor="modal-pay-status">Settlement Type</Label>
                <Select
                  value={payStatusInput}
                  onValueChange={(v) => setPayStatusInput(v as ExpensePaymentStatus)}
                >
                  <SelectTrigger id="modal-pay-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PAID">Mark Fully Paid</SelectItem>
                    <SelectItem value="PARTIAL">Record Partial Payment</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {payStatusInput === 'PARTIAL' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="modal-pay-amt">Cumulative Paid Amount (₹) *</Label>
                  <NumericInput
                    id="modal-pay-amt"
                    allowDecimal
                    maxDecimals={2}
                    value={payAmountInput}
                    onValueChange={setPayAmountInput}
                  />
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="modal-pay-mode">Payment Mode *</Label>
                  <Select
                    value={payModeInput}
                    onValueChange={(v) => setPayModeInput(v as ExpensePaymentMode)}
                  >
                    <SelectTrigger id="modal-pay-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EXPENSE_PAYMENT_MODES.map((m) => (
                        <SelectItem key={m} value={m}>
                          {MODE_LABELS.get(m) ?? m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="modal-pay-date">Payment Date</Label>
                  <Input
                    id="modal-pay-date"
                    type="date"
                    value={payDateInput}
                    onChange={(e) => setPayDateInput(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="modal-pay-ref">UTR / Transaction Reference</Label>
                <Input
                  id="modal-pay-ref"
                  value={payRefInput}
                  onChange={(e) => setPayRefInput(e.target.value)}
                  placeholder="Optional reference number"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="modal-pay-notes">Payment Notes</Label>
                <Input
                  id="modal-pay-notes"
                  value={payNotesInput}
                  onChange={(e) => setPayNotesInput(e.target.value)}
                  placeholder="Optional payment note"
                />
              </div>

              <DialogFooter className="border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPayingExpense(null)}
                  disabled={recordPaymentMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={recordPaymentMutation.isPending}>
                  Confirm Payment
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
