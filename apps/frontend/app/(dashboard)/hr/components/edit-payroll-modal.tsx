'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calculator } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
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
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export type PayrollEntryStatus = 'PENDING' | 'PROCESSED' | 'PAID';

export interface UnifiedPayrollModalEntry {
  id: string;
  amountPaid: number;
  bonus: number;
  deductions: number;
  status: PayrollEntryStatus;
  employeeName: string;
}

interface EditPayrollModalProps {
  entry: UnifiedPayrollModalEntry | null;
  periodLabel: string;
  onClose: () => void;
}

export function EditPayrollModal({ entry, periodLabel, onClose }: EditPayrollModalProps) {
  const queryClient = useQueryClient();
  const [bonusInput, setBonusInput] = useState('0');
  const [deductionsInput, setDeductionsInput] = useState('0');
  const [statusInput, setStatusInput] = useState<PayrollEntryStatus>('PENDING');

  useEffect(() => {
    if (!entry) return;
    setBonusInput((entry.bonus / 100).toFixed(2));
    setDeductionsInput((entry.deductions / 100).toFixed(2));
    setStatusInput(entry.status);
  }, [entry]);

  const previewNetPaise = useMemo(() => {
    if (!entry) return 0;
    const parsedBonus = Math.max(0, Math.round((Number.parseFloat(bonusInput) || 0) * 100));
    const parsedDeductions = Math.max(
      0,
      Math.round((Number.parseFloat(deductionsInput) || 0) * 100),
    );
    return entry.amountPaid + parsedBonus - parsedDeductions;
  }, [bonusInput, deductionsInput, entry]);

  const updatePayrollMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      data: { bonus: number; deductions: number; status: PayrollEntryStatus };
    }) => {
      const response = await apiClient.put(`/hr/payroll/${payload.id}`, payload.data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['teacher'] });
      queryClient.invalidateQueries({ queryKey: ['employee'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success('Payroll record updated and synced with Dashboard cashflow.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update payroll record.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry || entry.status === 'PAID') return;

    const bonusPaise = Math.round((Number.parseFloat(bonusInput) || 0) * 100);
    const deductionsPaise = Math.round((Number.parseFloat(deductionsInput) || 0) * 100);

    if (bonusPaise < 0 || deductionsPaise < 0) {
      toast.error('Bonus and deductions must be zero or positive.');
      return;
    }

    updatePayrollMutation.mutate({
      id: entry.id,
      data: {
        bonus: bonusPaise,
        deductions: deductionsPaise,
        status: statusInput,
      },
    });
  };

  return (
    <Dialog
      open={Boolean(entry)}
      onOpenChange={(open) => {
        if (!open && !updatePayrollMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
            Update Payroll Entry
          </DialogTitle>
          <DialogDescription>
            {entry?.employeeName} · {periodLabel}
          </DialogDescription>
        </DialogHeader>

        {entry && (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
              <span className="text-muted-foreground">Calculated Base Pay</span>
              <span className="numeric font-semibold text-foreground">
                {formatCurrencyFromPaise(entry.amountPaid)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="payroll-bonus">Bonus (₹)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-primary">
                    +₹
                  </span>
                  <NumericInput
                    id="payroll-bonus"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0.00"
                    className="pl-9"
                    value={bonusInput}
                    onValueChange={setBonusInput}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="payroll-deductions">Deductions (₹)</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-destructive">
                    −₹
                  </span>
                  <NumericInput
                    id="payroll-deductions"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0.00"
                    className="pl-9"
                    value={deductionsInput}
                    onValueChange={setDeductionsInput}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="payroll-status">Status</Label>
              <Select
                value={statusInput}
                onValueChange={(v) => setStatusInput(v as PayrollEntryStatus)}
              >
                <SelectTrigger id="payroll-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="PROCESSED">Processed</SelectItem>
                  <SelectItem value="PAID">Paid (Lock &amp; Settle)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary-subtle px-3.5 py-2.5 text-sm">
              <span className="font-medium text-foreground">Net Payable Preview</span>
              <span className="numeric text-base font-bold text-primary">
                {formatCurrencyFromPaise(Math.max(0, previewNetPaise))}
              </span>
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={updatePayrollMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={updatePayrollMutation.isPending}>
                Save Payroll Entry
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
