'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  IndianRupee,
  Loader2,
  Plus,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  category: string;
  amount: number;
  paymentMode: string;
  explanation?: string | null;
  roomId?: string | null;
  room?: MaintenanceRoomSummary | null;
  status: 'PENDING' | 'RESOLVED' | string;
  createdAt: string;
  resolvedAt?: string | null;
}

const CATEGORY_LABELS = new Map<string, string>([
  ['ELECTRONICS', 'Electronics'],
  ['FURNITURE', 'Furniture'],
  ['MAINTENANCE', 'General Maintenance'],
  ['STATIONERY', 'Stationery'],
  ['UTILITIES', 'Utilities'],
  ['OTHER', 'Other'],
]);

export default function MaintenanceExpensesPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<Record<string, string>>({});
  const [isNewExpenseOpen, setIsNewExpenseOpen] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const [newExpense, setNewExpense] = useState({
    title: '',
    category: 'MAINTENANCE',
    amount: '',
    paymentMode: 'CASH',
    explanation: '',
    roomId: 'NONE',
  });
  const [expenseErrors, setExpenseErrors] = useState<{
    title?: string;
    amount?: string;
    explanation?: string;
  }>({});

  const {
    data: expenses = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<MaintenanceExpense[]>({
    queryKey: ['maintenance-expenses', activeBranchId, filters],
    queryFn: async () => {
      const res = await apiClient.get<MaintenanceExpense[]>('/maintenance', {
        params: {
          branchId: activeBranchId,
          search: filters.search || undefined,
          status: filters.status || undefined,
        },
      });
      return res.data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  const { data: rooms = [] } = useQuery<MaintenanceRoomSummary[]>({
    queryKey: ['rooms', activeBranchId],
    queryFn: async () => (await apiClient.get<MaintenanceRoomSummary[]>('/operations/rooms')).data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const createExpenseMutation = useMutation({
    mutationFn: async (data: {
      title: string;
      category: string;
      amount: number;
      paymentMode: string;
      explanation: string;
      roomId?: string;
      branchId: string | null;
    }) => {
      await apiClient.post('/maintenance', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-expenses', activeBranchId] });
      setIsNewExpenseOpen(false);
      setNewExpense({
        title: '',
        category: 'MAINTENANCE',
        amount: '',
        paymentMode: 'CASH',
        explanation: '',
        roomId: 'NONE',
      });
      setExpenseErrors({});
      toast.success('Maintenance expense logged.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to log expense.'));
    },
  });

  const resolveExpenseMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.patch(
        `/maintenance/${id}/resolve`,
        {},
        { params: { branchId: activeBranchId } },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-expenses', activeBranchId] });
      toast.success('Ticket marked as resolved.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to resolve ticket.'));
    },
    onSettled: () => {
      setResolvingId(null);
    },
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { title?: string; amount?: string; explanation?: string } = {};
    const trimmedTitle = newExpense.title.trim();
    const numericRupees = Number.parseFloat(newExpense.amount);

    if (trimmedTitle.length < 2) {
      errors.title = 'Title must be at least 2 characters.';
    }
    if (!Number.isFinite(numericRupees) || numericRupees <= 0) {
      errors.amount = 'Enter a valid amount greater than ₹0.';
    }

    if (Object.keys(errors).length > 0) {
      setExpenseErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please check the expense fields.');
      return;
    }

    setExpenseErrors({});
    createExpenseMutation.mutate({
      title: trimmedTitle,
      category: newExpense.category,
      amount: Math.round(numericRupees * 100),
      paymentMode: newExpense.paymentMode,
      explanation: newExpense.explanation.trim(),
      roomId: newExpense.roomId && newExpense.roomId !== 'NONE' ? newExpense.roomId : undefined,
      branchId: activeBranchId,
    });
  };

  const metrics = useMemo(() => {
    let pendingCount = 0;
    let resolvedCount = 0;
    let totalSpendPaise = 0;

    for (const exp of expenses) {
      totalSpendPaise += exp.amount || 0;
      if (exp.status === 'RESOLVED') resolvedCount += 1;
      else pendingCount += 1;
    }

    return {
      totalTickets: expenses.length,
      pendingCount,
      resolvedCount,
      totalSpendPaise,
    };
  }, [expenses]);

  const filterOptions = [
    {
      id: 'status',
      label: 'Status',
      options: [
        { label: 'Pending', value: 'PENDING' },
        { label: 'Resolved', value: 'RESOLVED' },
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Facility Maintenance & Expenses"
        description="Track campus repairs, facility expenses, and operational ticket resolutions."
      >
        {isFetching && !isLoading && (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Syncing
          </Badge>
        )}

        <Dialog open={isNewExpenseOpen} onOpenChange={setIsNewExpenseOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Log Maintenance Expense
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-primary" aria-hidden="true" />
                Log Maintenance / Expense
              </DialogTitle>
              <DialogDescription>
                Record a facility issue or branch disbursement in integer paise.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 pt-1">
              <div className="space-y-2">
                <Label htmlFor="expense-title">
                  Title / Issue <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="expense-title"
                  required
                  aria-invalid={!!expenseErrors.title}
                  placeholder="e.g. AC Compressor Repair, Whiteboards"
                  value={newExpense.title}
                  onChange={(e) => {
                    setExpenseErrors((prev) => ({ ...prev, title: undefined }));
                    setNewExpense({ ...newExpense, title: e.target.value });
                  }}
                />
                {expenseErrors.title && (
                  <p className="text-xs font-medium text-destructive">{expenseErrors.title}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="expense-category">
                    Category <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={newExpense.category}
                    onValueChange={(val) => setNewExpense({ ...newExpense, category: val })}
                  >
                    <SelectTrigger id="expense-category" aria-label="Expense category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ELECTRONICS">Electronics</SelectItem>
                      <SelectItem value="FURNITURE">Furniture</SelectItem>
                      <SelectItem value="MAINTENANCE">General Maintenance</SelectItem>
                      <SelectItem value="STATIONERY">Stationery</SelectItem>
                      <SelectItem value="UTILITIES">Utilities</SelectItem>
                      <SelectItem value="OTHER">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expense-payment-mode">
                    Payment Mode <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={newExpense.paymentMode}
                    onValueChange={(val) => setNewExpense({ ...newExpense, paymentMode: val })}
                  >
                    <SelectTrigger id="expense-payment-mode" aria-label="Payment mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASH">Cash</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="CHEQUE">Cheque</SelectItem>
                      <SelectItem value="ONLINE">Online Transfer</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="expense-amount">
                  Amount (₹) <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                    ₹
                  </span>
                  <NumericInput
                    id="expense-amount"
                    allowDecimal
                    maxDecimals={2}
                    required
                    aria-invalid={!!expenseErrors.amount}
                    placeholder="5000"
                    className="pl-7"
                    value={newExpense.amount}
                    onValueChange={(value) => {
                      setExpenseErrors((prev) => ({ ...prev, amount: undefined }));
                      setNewExpense({ ...newExpense, amount: value });
                    }}
                  />
                </div>
                {expenseErrors.amount && (
                  <p className="text-xs font-medium text-destructive">{expenseErrors.amount}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="expense-room">Room / Facility Space (Optional)</Label>
                <Select
                  value={newExpense.roomId}
                  onValueChange={(val) => setNewExpense({ ...newExpense, roomId: val })}
                >
                  <SelectTrigger id="expense-room" aria-label="Select impacted room">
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

              <div className="space-y-2">
                <Label htmlFor="expense-explanation">Explanation / Notes</Label>
                <Textarea
                  id="expense-explanation"
                  placeholder="Describe the repair scope, vendor invoice, or room impacted..."
                  rows={3}
                  value={newExpense.explanation}
                  onChange={(e) => setNewExpense({ ...newExpense, explanation: e.target.value })}
                />
              </div>

              <DialogFooter className="border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsNewExpenseOpen(false)}
                  disabled={createExpenseMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={createExpenseMutation.isPending}>
                  {createExpenseMutation.isPending ? 'Logging…' : 'Log Expense'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </PageHeader>

      {isLoading ? (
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
          {/* Expense & Ticket KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Tickets
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalTickets}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Matching log entries</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Open / Pending
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-amber-700 dark:text-amber-300">
                  {metrics.pendingCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Awaiting resolution</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Resolved
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {metrics.resolvedCount}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Completed facility tasks</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Spend
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-rose-700 dark:text-rose-400">
                  {formatCurrencyFromPaise(metrics.totalSpendPaise)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Branch maintenance outflow</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Status Toolbar */}
          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs [&>div]:mb-0">
            <DataTableFilter
              searchPlaceholder="Search maintenance titles or notes..."
              filters={filterOptions}
              onFilterChange={setFilters}
            />
          </div>

          {/* Expenses Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {expenses.length === 0 ? (
              <EmptyState
                type={filters.search || filters.status ? 'search' : 'generic'}
                title={
                  filters.search || filters.status
                    ? 'No matching maintenance logs'
                    : 'No maintenance expenses logged'
                }
                description={
                  filters.search || filters.status
                    ? 'Try clearing your search or status filter.'
                    : 'Log your first repair or facility expenditure to monitor campus upkeep.'
                }
                action={
                  filters.search || filters.status
                    ? { label: 'Clear filters', onClick: () => setFilters({}) }
                    : {
                        label: 'Log Maintenance Expense',
                        onClick: () => setIsNewExpenseOpen(true),
                      }
                }
              />
            ) : (
              <Table aria-label="Facility maintenance and expense ledger">
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Title &amp; Details</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {expenses.map((exp) => {
                    const catLabel = CATEGORY_LABELS.get(exp.category) ?? exp.category;
                    const isResolved = exp.status === 'RESOLVED';

                    return (
                      <TableRow key={exp.id}>
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {new Date(exp.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">{exp.title}</div>
                          {exp.room?.name && (
                            <p className="mt-0.5 text-xs font-medium text-primary">
                              Room: {exp.room.name}
                              {exp.room.floor ? ` (${exp.room.floor})` : ''}
                            </p>
                          )}
                          {exp.explanation && (
                            <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-muted-foreground">
                              {exp.explanation}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{catLabel}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{exp.paymentMode}</Badge>
                        </TableCell>
                        <TableCell className="numeric text-right font-semibold text-rose-700 dark:text-rose-400">
                          {formatCurrencyFromPaise(exp.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={isResolved ? 'success' : 'pending'} showDot>
                            {isResolved ? 'Resolved' : 'Pending'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {isResolved ? (
                            <span className="numeric text-xs text-muted-foreground">
                              {exp.resolvedAt
                                ? `Closed ${new Date(exp.resolvedAt).toLocaleDateString('en-IN', {
                                    day: 'numeric',
                                    month: 'short',
                                  })}`
                                : 'Closed'}
                            </span>
                          ) : (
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
                                <CheckCircle2
                                  className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                                  aria-hidden="true"
                                />
                              )}
                              Mark Resolved
                            </Button>
                          )}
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
    </div>
  );
}
