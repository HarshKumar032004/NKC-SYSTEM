'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Landmark } from 'lucide-react';
import { toast } from 'sonner';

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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface PayrollSettleTarget {
  id: string;
  employeeName: string;
  netPayablePaise: number;
}

export function SettlePayrollDialog({
  entry,
  periodLabel,
  onClose,
}: {
  entry: PayrollSettleTarget | null;
  periodLabel: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { accounts: bankAccounts } = useBankAccounts({ enabled: Boolean(entry) });
  const [bankAccountId, setBankAccountId] = useState('NONE');

  useEffect(() => {
    if (!entry) return;
    setBankAccountId('NONE');
  }, [entry]);

  const settleMutation = useMutation({
    mutationFn: async () => {
      if (!entry) return;
      await apiClient.put(`/hr/payroll/${entry.id}`, {
        status: 'PAID',
        bankAccountId: bankAccountId !== 'NONE' ? bankAccountId : undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['teacher'] });
      queryClient.invalidateQueries({ queryKey: ['employee'] });
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success('Payroll marked PAID and synced with cashflow & bank ledger.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to mark payroll paid.'));
    },
  });

  return (
    <Dialog open={Boolean(entry)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
            Settle Salary Payout
          </DialogTitle>
          <DialogDescription>
            {entry
              ? `Disburse ${formatCurrencyFromPaise(entry.netPayablePaise)} to ${entry.employeeName} for ${periodLabel}.`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="rounded-xl border border-border bg-muted/35 p-3.5 text-xs">
            <div className="text-muted-foreground">Net Salary Payable</div>
            <div className="numeric mt-1 text-xl font-bold text-foreground">
              {formatCurrencyFromPaise(entry?.netPayablePaise ?? 0)}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="settle-bank-acc">Deduct From Bank Account (Optional)</Label>
            <Select value={bankAccountId} onValueChange={setBankAccountId}>
              <SelectTrigger id="settle-bank-acc">
                <Landmark className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
                <SelectValue placeholder="Cash / Unlinked" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">Cash Drawer / No Bank Deduction</SelectItem>
                {bankAccounts.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id}>
                    {acc.accountLabel} ({acc.accountNumber.slice(-4)}) ·{' '}
                    {formatCurrencyFromPaise(acc.currentBalance)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter className="border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={settleMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            isLoading={settleMutation.isPending}
            onClick={() => settleMutation.mutate()}
          >
            Confirm Salary Paid
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
