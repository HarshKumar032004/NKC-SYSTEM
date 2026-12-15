'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import {
  CASH_LEDGER_CATEGORIES,
  CASH_LEDGER_CATEGORY_LABELS,
  CASH_TRANSACTION_ENTRY_TYPES,
  type CashLedgerListResponse,
  type CashTransactionItem,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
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
import { CashTransactionDialog } from './cash-transaction-dialog';

const CATEGORY_LABELS = new Map<string, string>(
  Object.entries(CASH_LEDGER_CATEGORY_LABELS),
);

const ENTRY_TYPE_BADGE = new Map<string, { label: string; variant: 'success' | 'info' | 'warning' }>([
  ['RECEIVED', { label: 'Received', variant: 'success' }],
  ['DEPOSIT', { label: 'Deposited', variant: 'info' }],
  ['PAID', { label: 'Paid', variant: 'warning' }],
]);

export function CashLedgerView({
  enabled = true,
  hideHeaderActions = false,
}: {
  enabled?: boolean;
  hideHeaderActions?: boolean;
}) {
  const userRole = useAuthStore((s) => s.user?.role);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const canEdit =
    userRole === 'SUPER_ADMIN' ||
    userRole === 'BRANCH_ADMIN' ||
    userRole === 'ACCOUNTANT' ||
    userRole === 'STAFF';

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [entryTypeFilter, setEntryTypeFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CashTransactionItem | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, isFetching, isError, error, refetch } =
    useQuery<CashLedgerListResponse>({
      queryKey: [
        'cash-ledger',
        activeBranchId,
        debouncedSearch,
        entryTypeFilter,
        categoryFilter,
        startDate,
        endDate,
        page,
      ],
      queryFn: async ({ signal }) => {
        const res = await apiClient.get<CashLedgerListResponse>('/cash-ledger', {
          params: {
            page,
            limit: 25,
            ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
            ...(entryTypeFilter !== 'ALL' ? { entryType: entryTypeFilter } : {}),
            ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
            ...(startDate ? { startDate } : {}),
            ...(endDate ? { endDate } : {}),
          },
          signal,
        });
        return res.data;
      },
      enabled: Boolean(enabled && activeBranchId),
      placeholderData: keepPreviousData,
    });

  const summary = data?.summary ?? {
    totalCashReceived: 0,
    totalCashDeposited: 0,
    totalCashPaid: 0,
    totalOutflow: 0,
    netCashInHand: 0,
    transactionCount: 0,
  };
  const items = data?.items ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 25, totalPages: 1 };

  const hasFilters =
    Boolean(searchInput.trim()) ||
    entryTypeFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setEntryTypeFilter('ALL');
    setCategoryFilter('ALL');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      {isLoading && !data ? (
        <KpiCardSkeleton count={4} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-t-2 border-t-emerald-500">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Cash Received
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                {formatCurrencyFromPaise(summary.totalCashReceived)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Cash fee collections &amp; inflows
              </p>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-sky-500">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Cash Deposited
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-sky-700 dark:text-sky-300">
                {formatCurrencyFromPaise(summary.totalCashDeposited)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Deposited into institute bank accounts
              </p>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-rose-500">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Cash Paid
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-300">
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-rose-700 dark:text-rose-400">
                {formatCurrencyFromPaise(summary.totalCashPaid)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Expenses, purchases &amp; payroll cash
              </p>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Net Cash in Hand
              </CardTitle>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-foreground">
                {formatCurrencyFromPaise(summary.netCashInHand)}
              </div>
              <p className="numeric mt-1 text-xs text-muted-foreground">
                {summary.transactionCount} matching entries
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search particulars, student/vendor, or reason..."
            className="bg-background pl-9 pr-8"
            aria-label="Search cash ledger"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <Select
          value={entryTypeFilter}
          onValueChange={(v) => {
            setEntryTypeFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-40 bg-background" aria-label="Filter entry type">
            <SelectValue placeholder="All Entry Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Types</SelectItem>
            {CASH_TRANSACTION_ENTRY_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {ENTRY_TYPE_BADGE.get(t)?.label ?? t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={categoryFilter}
          onValueChange={(v) => {
            setCategoryFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-44 bg-background" aria-label="Filter category">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Categories</SelectItem>
            {CASH_LEDGER_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {CATEGORY_LABELS.get(c) ?? c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          type="date"
          className="numeric w-36 bg-background text-xs"
          value={startDate}
          onChange={(e) => {
            setStartDate(e.target.value);
            setPage(1);
          }}
          aria-label="From date"
        />
        <Input
          type="date"
          className="numeric w-36 bg-background text-xs"
          value={endDate}
          onChange={(e) => {
            setEndDate(e.target.value);
            setPage(1);
          }}
          aria-label="To date"
        />

        {hasFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </Button>
        )}

        {isFetching && !isLoading && (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
        )}

        {!hideHeaderActions && canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingEntry(null);
              setDialogOpen(true);
            }}
            className="ml-auto"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Record Cash Entry
          </Button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        {isError ? (
          <EmptyState
            type="error"
            title="Could not load cash ledger"
            description={getApiErrorMessage(error, 'Unable to fetch cash book entries.')}
            retry={refetch}
          />
        ) : isLoading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : items.length === 0 ? (
          <EmptyState
            type={hasFilters ? 'search' : 'fees'}
            title={hasFilters ? 'No matching cash transactions' : 'No cash entries recorded yet'}
            description={
              hasFilters
                ? 'Try clearing your date or category filters.'
                : 'Cash fee collections, cash expenses, cash inventory purchases, and manual cash deposits appear here automatically.'
            }
            action={
              hasFilters
                ? { label: 'Clear filters', onClick: resetFilters }
                : canEdit
                  ? {
                      label: 'Record Cash Entry',
                      onClick: () => {
                        setEditingEntry(null);
                        setDialogOpen(true);
                      },
                    }
                  : undefined
            }
          />
        ) : (
          <>
            <Table aria-label="Centralized cash ledger">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type &amp; Category</TableHead>
                  <TableHead>Description &amp; Party</TableHead>
                  <TableHead>Audit Trail</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {canEdit && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const typeMeta = ENTRY_TYPE_BADGE.get(item.entryType) ?? {
                    label: item.direction === 'INFLOW' ? 'Received' : 'Paid',
                    variant: item.direction === 'INFLOW' ? ('success' as const) : ('warning' as const),
                  };
                  const categoryLabel =
                    item.category === 'OTHER' && item.customCategory
                      ? `Other: ${item.customCategory}`
                      : CATEGORY_LABELS.get(item.category) ?? item.category;
                  const isInflow = item.direction === 'INFLOW';

                  return (
                    <TableRow key={item.id}>
                      <TableCell className="numeric whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(item.transactionDate).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge variant={typeMeta.variant} className="w-fit text-[10px]">
                            {typeMeta.label}
                          </Badge>
                          <span className="text-xs font-medium text-foreground">
                            {categoryLabel}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-md">
                        <div className="text-xs font-medium text-foreground">
                          {item.description}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          {item.partyName && <span>Party: {item.partyName}</span>}
                          {item.referenceType && (
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {item.referenceType.replace(/_/g, ' ')}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-xs text-[11px] text-muted-foreground">
                        <div>By {item.createdByName || 'Staff'}</div>
                        {item.lastEditReason && (
                          <div className="mt-0.5 text-amber-700 dark:text-amber-300">
                            Edited ({item.updatedByName || 'Staff'}): {item.lastEditReason}
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={`numeric whitespace-nowrap text-right font-semibold ${
                          isInflow
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {isInflow ? '+' : '-'}
                        {formatCurrencyFromPaise(item.amount)}
                      </TableCell>
                      {canEdit && (
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingEntry(item);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span className="numeric">
                  Page {meta.page} of {meta.totalPages} ({meta.total} entries)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page >= meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <CashTransactionDialog
        isOpen={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditingEntry(null);
        }}
        editingEntry={editingEntry}
      />
    </div>
  );
}
