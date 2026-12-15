'use client';

import { useEffect, useMemo, useState } from 'react';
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
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYMENT_MODE_LABELS,
  EXPENSE_PAYMENT_STATUSES,
  MAINTENANCE_WORK_STATUSES,
  type ExpensePaymentStatus,
  type MaintenancePriority,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import {
  MaintenanceExpenseDialog,
  type MaintenanceExpenseRecord,
} from './components/maintenance-expense-dialog';
import { MaintenancePaymentDialog } from './components/maintenance-payment-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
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

type MaintenanceExpense = MaintenanceExpenseRecord;

interface MaintenanceSummaryResponse {
  totalThisMonth: number;
  paidThisMonth: number;
  pendingPayables: number;
  pendingBillsCount: number;
  openRepairsCount: number;
  totalCount: number;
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
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [workFilter, setWorkFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<MaintenanceExpense | null>(null);
  const [payingExpense, setPayingExpense] = useState<MaintenanceExpense | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const {
    data: expenses = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<MaintenanceExpense[]>({
    queryKey: [
      'maintenance-expenses',
      activeBranchId,
      debouncedSearch,
      paymentFilter,
      workFilter,
      categoryFilter,
    ],
    queryFn: async () => {
      const res = await apiClient.get<MaintenanceExpense[]>('/maintenance', {
        params: {
          ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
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

  const invalidateAllMaintenanceAndDashboard = () => {
    queryClient.invalidateQueries({ queryKey: ['maintenance-expenses'] });
    queryClient.invalidateQueries({ queryKey: ['maintenance-summary'] });
    queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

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
    setEditingExpense(null);
    setFormDialogOpen(true);
  };

  const openEditModal = (exp: MaintenanceExpense) => {
    setEditingExpense(exp);
    setFormDialogOpen(true);
  };

  const openPaymentModal = (exp: MaintenanceExpense) => {
    setPayingExpense(exp);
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
                    const baseCatLabel = CATEGORY_LABELS.get(exp.category) ?? exp.category;
                    const catLabel =
                      exp.category === 'OTHER' && exp.customCategory
                        ? `${baseCatLabel}: ${exp.customCategory}`
                        : baseCatLabel;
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

      <MaintenanceExpenseDialog
        isOpen={formDialogOpen}
        onClose={() => {
          setFormDialogOpen(false);
          setEditingExpense(null);
        }}
        editingExpense={editingExpense}
        onSuccessInvalidate={invalidateAllMaintenanceAndDashboard}
      />

      <MaintenancePaymentDialog
        expense={payingExpense}
        onClose={() => setPayingExpense(null)}
        onSuccessInvalidate={invalidateAllMaintenanceAndDashboard}
      />
    </div>
  );
}
