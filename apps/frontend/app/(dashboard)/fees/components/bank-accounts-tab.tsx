'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  ListOrdered,
  Pencil,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BANK_ACCOUNT_CATEGORIES,
  BANK_ACCOUNT_CATEGORY_LABELS,
  type BankAccountCategory,
  type BankAccountSummary,
  type BankAccountTransactionItem,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useBankAccounts } from '@/lib/hooks/use-bank-accounts';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

const CATEGORY_LABELS = new Map<string, string>(
  Object.entries(BANK_ACCOUNT_CATEGORY_LABELS),
);

function UpdateBalanceDialog({
  account,
  onClose,
}: {
  account: BankAccountSummary | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [balanceRupees, setBalanceRupees] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (!account) return;
    setBalanceRupees(
      account.currentBalance % 100 === 0
        ? String(account.currentBalance / 100)
        : (account.currentBalance / 100).toFixed(2),
    );
    setReferenceNo('');
    setRemarks('');
  }, [account]);

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (!account) return;
      const parsed = Number.parseFloat(balanceRupees || '0');
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error('Enter a valid non-negative balance in ₹');
      }
      const newBalancePaise = Math.round(parsed * 100);
      await apiClient.patch(`/bank-accounts/${account.id}/balance`, {
        newBalance: newBalancePaise,
        referenceNo: referenceNo.trim() || undefined,
        remarks: remarks.trim() || 'Manual passbook balance reconciliation',
      });
    },
    onSuccess: () => {
      toast.success('Bank account balance updated cleanly.');
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['bank-account-transactions'] });
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update bank balance.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remarks.trim() || remarks.trim().length < 2) {
      toast.error('Please enter a brief remark explaining this reconciliation.');
      return;
    }
    adjustMutation.mutate();
  };

  return (
    <Dialog open={Boolean(account)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" aria-hidden="true" />
            Update Reference Bank Balance
          </DialogTitle>
          <DialogDescription>
            {account
              ? `${account.accountLabel} (${account.accountNumber}) — current recorded balance: ${formatCurrencyFromPaise(account.currentBalance)}`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="bank-new-bal">New Reconciled Balance (₹) *</Label>
            <NumericInput
              id="bank-new-bal"
              allowDecimal
              maxDecimals={2}
              value={balanceRupees}
              onValueChange={setBalanceRupees}
              placeholder="e.g. 250000"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bank-bal-ref">Statement / Cheque Ref (Optional)</Label>
            <Input
              id="bank-bal-ref"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="e.g. STMT-DEC-2026"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bank-bal-remarks">Reconciliation Reason *</Label>
            <Input
              id="bank-bal-remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Opening passbook sync / Bank interest"
              required
            />
          </div>

          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={adjustMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={adjustMutation.isPending}>
              Update Balance
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddBankAccountDialog({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [accountNumber, setAccountNumber] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [bankName, setBankName] = useState('');
  const [defaultFeeCategory, setDefaultFeeCategory] =
    useState<BankAccountCategory>('GENERAL');
  const [initialRupees, setInitialRupees] = useState('0');

  useEffect(() => {
    if (!isOpen) return;
    setAccountNumber('');
    setAccountLabel('');
    setBankName('');
    setDefaultFeeCategory('GENERAL');
    setInitialRupees('0');
  }, [isOpen]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const parsed = Number.parseFloat(initialRupees || '0');
      const initialBalance =
        Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
      await apiClient.post('/bank-accounts', {
        accountNumber: accountNumber.trim(),
        accountLabel: accountLabel.trim(),
        bankName: bankName.trim() || undefined,
        defaultFeeCategory,
        initialBalance,
        isGlobal: true,
      });
    },
    onSuccess: () => {
      toast.success('Reference bank account added.');
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to add bank account.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (accountNumber.trim().length < 4 || accountLabel.trim().length < 2) {
      toast.error('Provide a valid account number and account label.');
      return;
    }
    createMutation.mutate();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add Reference Bank Account</DialogTitle>
          <DialogDescription>
            Register an additional institute bank account for fee splits and expense payouts.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="add-bank-no">Account Number *</Label>
            <Input
              id="add-bank-no"
              className="numeric"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="e.g. 327102000000099"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="add-bank-label">Account Label *</Label>
            <Input
              id="add-bank-label"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder="e.g. Reserve Operating Account"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="add-bank-cat">Default Head</Label>
              <Select
                value={defaultFeeCategory}
                onValueChange={(v) => setDefaultFeeCategory(v as BankAccountCategory)}
              >
                <SelectTrigger id="add-bank-cat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BANK_ACCOUNT_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS.get(c) ?? c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-bank-init">Opening Balance (₹)</Label>
              <NumericInput
                id="add-bank-init"
                allowDecimal
                maxDecimals={2}
                value={initialRupees}
                onValueChange={setInitialRupees}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="add-bank-name">Bank Name (Optional)</Label>
            <Input
              id="add-bank-name"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="e.g. State Bank of India"
            />
          </div>
          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Add Account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BankAccountLedgerDialog({
  account,
  onClose,
}: {
  account: BankAccountSummary | null;
  onClose: () => void;
}) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [directionFilter, setDirectionFilter] = useState<string>('ALL');

  const { data, isLoading } = useQuery<{
    items: BankAccountTransactionItem[];
    meta: { total: number };
  }>({
    queryKey: ['bank-account-transactions', account?.id, activeBranchId, directionFilter],
    queryFn: async () => {
      const res = await apiClient.get(`/bank-accounts/${account!.id}/transactions`, {
        params: {
          limit: 50,
          ...(directionFilter !== 'ALL' ? { direction: directionFilter } : {}),
        },
      });
      return res.data;
    },
    enabled: Boolean(account?.id),
    staleTime: 15_000,
  });

  return (
    <Dialog open={Boolean(account)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListOrdered className="h-4 w-4 text-primary" aria-hidden="true" />
            Bank Account Passbook Ledger
          </DialogTitle>
          <DialogDescription>
            {account
              ? `${account.accountLabel} • A/C ${account.accountNumber} • Live Balance: ${formatCurrencyFromPaise(account.currentBalance)}`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2 pb-2">
          <Select value={directionFilter} onValueChange={setDirectionFilter}>
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Entries</SelectItem>
              <SelectItem value="CREDIT">Credits Only (+Fees)</SelectItem>
              <SelectItem value="DEBIT">Debits Only (-Expenses/Payroll)</SelectItem>
              <SelectItem value="MANUAL_ADJUSTMENT">Manual Adjustments</SelectItem>
            </SelectContent>
          </Select>
          <Badge variant="outline" className="numeric">
            {data?.meta?.total ?? 0} transactions
          </Badge>
        </div>

        {isLoading ? (
          <TableSkeleton rows={5} />
        ) : !data?.items?.length ? (
          <EmptyState
            type="fees"
            title="No transactions recorded yet"
            description="Fee credits, maintenance debits, and manual balance reconciliations appear here automatically."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <Table aria-label="Bank account transactions ledger">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Remarks / Reference</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Balance After</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((tx) => {
                  const isCredit = tx.direction === 'CREDIT';
                  const isDebit = tx.direction === 'DEBIT';
                  return (
                    <TableRow key={tx.id}>
                      <TableCell className="numeric text-xs text-muted-foreground">
                        {new Date(tx.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={isCredit ? 'success' : isDebit ? 'error' : 'info'}
                          className="gap-1 text-[10px]"
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
                          ) : isDebit ? (
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          )}
                          {tx.sourceType.replace(/_/g, ' ')}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-xs text-xs">
                        <div className="font-medium text-foreground">
                          {tx.remarks || '—'}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {tx.referenceNo ? `Ref: ${tx.referenceNo} · ` : ''}
                          By {tx.recordedByName || 'Staff'}
                        </div>
                      </TableCell>
                      <TableCell
                        className={`numeric text-right font-semibold ${
                          isCredit
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isDebit
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-foreground'
                        }`}
                      >
                        {isCredit ? '+' : isDebit ? '-' : ''}
                        {formatCurrencyFromPaise(tx.amount)}
                      </TableCell>
                      <TableCell className="numeric text-right font-semibold text-foreground">
                        {formatCurrencyFromPaise(tx.balanceAfter)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter className="border-t border-border pt-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BankAccountsTab({ enabled }: { enabled: boolean }) {
  const userRole = useAuthStore((s) => s.user?.role);
  const canManage =
    userRole === 'SUPER_ADMIN' ||
    userRole === 'BRANCH_ADMIN' ||
    userRole === 'ACCOUNTANT';

  const { accounts, isLoading, isError, refetch } = useBankAccounts({ enabled });
  const [balanceAccount, setBalanceAccount] = useState<BankAccountSummary | null>(null);
  const [ledgerAccount, setLedgerAccount] = useState<BankAccountSummary | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);

  const totalCombinedBalance = accounts.reduce(
    (sum, a) => sum + (a.currentBalance || 0),
    0,
  );

  if (isLoading) {
    return <KpiCardSkeleton count={3} />;
  }

  if (isError) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState type="error" retry={refetch} />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Reference Bank Accounts &amp; Auto-Updated Balances
          </h3>
          <p className="text-xs text-muted-foreground">
            Fee collections credit the selected account, maintenance/payroll payouts debit it, and admins can reconcile balances manually.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Combined Bank Balance
            </div>
            <div className="numeric text-lg font-bold text-primary">
              {formatCurrencyFromPaise(totalCombinedBalance)}
            </div>
          </div>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setIsAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Account
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {accounts.map((acc) => (
          <Card key={acc.id} className="flex flex-col justify-between overflow-hidden">
            <CardHeader className="space-y-2 pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Landmark className="h-4 w-4" aria-hidden="true" />
                </div>
                <Badge variant="outline" className="text-[10px]">
                  {CATEGORY_LABELS.get(acc.defaultFeeCategory) ?? acc.defaultFeeCategory}
                </Badge>
              </div>
              <div>
                <CardTitle className="text-base font-semibold text-foreground">
                  {acc.accountLabel}
                </CardTitle>
                <CardDescription className="numeric mt-0.5 text-xs">
                  A/C {acc.accountNumber}
                  {acc.bankName ? ` · ${acc.bankName}` : ''}
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/35 p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Current Balance
                </div>
                <div className="numeric mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrencyFromPaise(acc.currentBalance)}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setLedgerAccount(acc)}
                >
                  <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
                  View Ledger
                </Button>
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setBalanceAccount(acc)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Update Balance
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <UpdateBalanceDialog account={balanceAccount} onClose={() => setBalanceAccount(null)} />
      <BankAccountLedgerDialog account={ledgerAccount} onClose={() => setLedgerAccount(null)} />
      <AddBankAccountDialog isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} />
    </div>
  );
}
