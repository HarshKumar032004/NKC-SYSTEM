'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote } from 'lucide-react';
import { toast } from 'sonner';
import {
  EXPENSE_PAYMENT_MODES,
  EXPENSE_PAYMENT_MODE_LABELS,
  type ExpensePaymentMode,
  type ExpensePaymentStatus,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useBankAccounts } from '@/lib/hooks/use-bank-accounts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import type { MaintenanceExpenseRecord } from './maintenance-expense-dialog';

const MODE_LABELS = new Map<string, string>(Object.entries(EXPENSE_PAYMENT_MODE_LABELS));

interface MaintenancePaymentDialogProps {
  expense: MaintenanceExpenseRecord | null;
  onClose: () => void;
  onSuccessInvalidate: () => void;
}

export function MaintenancePaymentDialog({
  expense,
  onClose,
  onSuccessInvalidate,
}: MaintenancePaymentDialogProps) {
  const queryClient = useQueryClient();
  const { accounts: bankAccounts } = useBankAccounts({ enabled: Boolean(expense) });
  const [payStatusInput, setPayStatusInput] = useState<ExpensePaymentStatus>('PAID');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payModeInput, setPayModeInput] = useState<ExpensePaymentMode>('UPI');
  const [payBankAccountId, setPayBankAccountId] = useState<string>('NONE');
  const [payRefInput, setPayRefInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotesInput, setPayNotesInput] = useState('');
  const [utrInlineError, setUtrInlineError] = useState<string | null>(null);

  useEffect(() => {
    if (!expense) return;
    setPayStatusInput('PAID');
    setPayAmountInput((Math.max(0, expense.amount - expense.paidAmount) / 100).toString());
    setPayModeInput(expense.paymentMode ?? 'UPI');
    setPayBankAccountId(expense.bankAccountId ?? 'NONE');
    setPayRefInput(expense.paymentReference ?? '');
    setPayDateInput(new Date().toISOString().slice(0, 10));
    setPayNotesInput(expense.notes ?? '');
    setUtrInlineError(null);
  }, [expense]);

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!expense) return;
      const paidPaise =
        payStatusInput === 'PARTIAL'
          ? Math.round((Number.parseFloat(payAmountInput) || 0) * 100)
          : expense.amount;

      await apiClient.post(`/maintenance/${expense.id}/mark-paid`, {
        paymentStatus: payStatusInput,
        paidAmount: paidPaise,
        paymentMode: payModeInput,
        bankAccountId: payBankAccountId !== 'NONE' ? payBankAccountId : undefined,
        paymentReference: payRefInput.trim() || undefined,
        paidDate: payDateInput || undefined,
        notes: payNotesInput.trim() || undefined,
      });
    },
    onSuccess: () => {
      onSuccessInvalidate();
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      toast.success('Expense payment recorded and dashboard cashflow updated.');
      onClose();
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to record payment.');
      if (msg.toLowerCase().includes('utr') || msg.toLowerCase().includes('already exists')) {
        setUtrInlineError(msg);
      }
      toast.error(msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense) return;
    if (payStatusInput === 'PARTIAL') {
      const paidPaise = Math.round((Number.parseFloat(payAmountInput) || 0) * 100);
      if (paidPaise <= 0 || paidPaise >= expense.amount) {
        toast.error('Partial amount paid must be greater than ₹0 and less than total bill.');
        return;
      }
    }
    recordPaymentMutation.mutate();
  };

  return (
    <Dialog
      open={Boolean(expense)}
      onOpenChange={(open) => {
        if (!open && !recordPaymentMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-primary" />
            Record Expense Payment
          </DialogTitle>
          <DialogDescription>
            {expense?.title} · Total Bill:{' '}
            {expense ? formatCurrencyFromPaise(expense.amount) : '₹0'}
          </DialogDescription>
        </DialogHeader>

        {expense ? (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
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
              <Label htmlFor="modal-pay-bank">Deduct From Bank Account (Optional)</Label>
              <Select value={payBankAccountId} onValueChange={setPayBankAccountId}>
                <SelectTrigger id="modal-pay-bank">
                  <SelectValue placeholder="Cash Drawer / Unlinked" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Cash Drawer / Unlinked</SelectItem>
                  {bankAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.accountLabel} ({acc.accountNumber.slice(-4)}) ·{' '}
                      {formatCurrencyFromPaise(acc.currentBalance)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="modal-pay-ref">UTR / Transaction Reference</Label>
              <Input
                id="modal-pay-ref"
                aria-invalid={Boolean(utrInlineError)}
                value={payRefInput}
                onChange={(e) => {
                  setPayRefInput(e.target.value);
                  if (utrInlineError) setUtrInlineError(null);
                }}
                placeholder="Optional reference number"
              />
              {utrInlineError && (
                <p className="text-xs font-medium text-destructive">{utrInlineError}</p>
              )}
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
                onClick={onClose}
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
  );
}
