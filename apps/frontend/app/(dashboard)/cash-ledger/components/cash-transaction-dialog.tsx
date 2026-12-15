'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  CASH_LEDGER_CATEGORIES,
  CASH_LEDGER_CATEGORY_LABELS,
  CASH_TRANSACTION_ENTRY_TYPES,
  type CashTransactionCategory,
  type CashTransactionDirection,
  type CashTransactionEntryType,
  type CashTransactionItem,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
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
import { Textarea } from '@/components/ui/textarea';

const CATEGORY_LABELS = new Map<string, string>(
  Object.entries(CASH_LEDGER_CATEGORY_LABELS),
);

const ENTRY_TYPE_LABELS = new Map<CashTransactionEntryType, string>([
  ['RECEIVED', 'Cash Received (Inflow)'],
  ['DEPOSIT', 'Deposited to Bank (Outflow)'],
  ['PAID', 'Cash Paid / Expense (Outflow)'],
]);

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

interface CashTransactionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingEntry: CashTransactionItem | null;
}

export function CashTransactionDialog({
  isOpen,
  onClose,
  editingEntry,
}: CashTransactionDialogProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(editingEntry);

  const [transactionDate, setTransactionDate] = useState(todayYmd);
  const [entryType, setEntryType] = useState<CashTransactionEntryType>('RECEIVED');
  const [direction, setDirection] = useState<CashTransactionDirection>('INFLOW');
  const [category, setCategory] = useState<CashTransactionCategory>('FEE_COLLECTION');
  const [customCategory, setCustomCategory] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [partyName, setPartyName] = useState('');
  const [description, setDescription] = useState('');
  const [lastEditReason, setLastEditReason] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingEntry) {
      setTransactionDate(
        editingEntry.transactionDate
          ? new Date(editingEntry.transactionDate).toISOString().slice(0, 10)
          : todayYmd(),
      );
      setEntryType(editingEntry.entryType ?? (editingEntry.direction === 'INFLOW' ? 'RECEIVED' : 'PAID'));
      setDirection(editingEntry.direction);
      setCategory(editingEntry.category);
      setCustomCategory(editingEntry.customCategory ?? '');
      setAmountRupees(
        editingEntry.amount % 100 === 0
          ? String(editingEntry.amount / 100)
          : (editingEntry.amount / 100).toFixed(2),
      );
      setPartyName(editingEntry.partyName ?? '');
      setDescription(editingEntry.description ?? '');
      setLastEditReason('');
    } else {
      setTransactionDate(todayYmd());
      setEntryType('RECEIVED');
      setDirection('INFLOW');
      setCategory('FEE_COLLECTION');
      setCustomCategory('');
      setAmountRupees('');
      setPartyName('');
      setDescription('');
      setLastEditReason('');
    }
  }, [isOpen, editingEntry]);

  const handleEntryTypeChange = (nextType: CashTransactionEntryType) => {
    setEntryType(nextType);
    if (nextType === 'RECEIVED') {
      setDirection('INFLOW');
      if (category === 'CASH_DEPOSIT' || category === 'EXPENSE') {
        setCategory('FEE_COLLECTION');
      }
    } else if (nextType === 'DEPOSIT') {
      setDirection('OUTFLOW');
      setCategory('CASH_DEPOSIT');
    } else {
      setDirection('OUTFLOW');
      if (category === 'FEE_COLLECTION' || category === 'CASH_DEPOSIT') {
        setCategory('EXPENSE');
      }
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const rupees = Number.parseFloat(amountRupees || '0');
      const amountPaise = Math.round(rupees * 100);
      const basePayload = {
        transactionDate: transactionDate ? `${transactionDate}T00:00:00.000Z` : undefined,
        direction,
        entryType,
        category,
        customCategory:
          category === 'OTHER' && customCategory.trim() ? customCategory.trim() : undefined,
        amount: amountPaise,
        description: description.trim(),
        partyName: partyName.trim() || undefined,
      };

      if (editingEntry) {
        await apiClient.patch(`/cash-ledger/${editingEntry.id}`, {
          ...basePayload,
          customCategory:
            category === 'OTHER' ? customCategory.trim() || null : null,
          partyName: partyName.trim() || null,
          lastEditReason: lastEditReason.trim(),
        });
      } else {
        await apiClient.post('/cash-ledger', basePayload);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success(
        isEdit
          ? 'Cash ledger entry updated and change logged in audit history.'
          : 'Cash ledger entry recorded.',
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(
        getApiErrorMessage(
          err,
          isEdit ? 'Failed to update cash entry.' : 'Failed to record cash entry.',
        ),
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rupees = Number.parseFloat(amountRupees || '0');
    if (!Number.isFinite(rupees) || rupees <= 0) {
      toast.error('Amount must be greater than ₹0.');
      return;
    }
    if (category === 'OTHER' && customCategory.trim().length < 2) {
      toast.error('Please specify the custom category name.');
      return;
    }
    if (description.trim().length < 2) {
      toast.error('Please enter a brief description for this cash entry.');
      return;
    }
    if (isEdit && lastEditReason.trim().length < 3) {
      toast.error('An audit edit reason (at least 3 characters) is required when modifying entries.');
      return;
    }
    saveMutation.mutate();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !saveMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] w-[95vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
            {isEdit ? 'Edit Cash Ledger Entry' : 'Record Cash Transaction'}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'All edits update Cash in Hand metrics immediately and write an immutable diff to Audit Logs.'
              : 'Record manual cash receipts, bank cash deposits, or petty cash payouts for this branch.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="cash-date">Transaction Date *</Label>
              <Input
                id="cash-date"
                type="date"
                className="numeric"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cash-entry-type">Entry Type *</Label>
              <Select
                value={entryType}
                onValueChange={(v) => handleEntryTypeChange(v as CashTransactionEntryType)}
              >
                <SelectTrigger id="cash-entry-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASH_TRANSACTION_ENTRY_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {ENTRY_TYPE_LABELS.get(t) ?? t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cash-amount">Amount (₹) *</Label>
              <NumericInput
                id="cash-amount"
                allowDecimal
                maxDecimals={2}
                value={amountRupees}
                onValueChange={setAmountRupees}
                placeholder="e.g. 5000"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cash-category">Category *</Label>
              <Select
                value={category}
                onValueChange={(v) => setCategory(v as CashTransactionCategory)}
              >
                <SelectTrigger id="cash-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CASH_LEDGER_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABELS.get(c) ?? c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cash-party">Student / Vendor / Party Name (Optional)</Label>
              <Input
                id="cash-party"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder="e.g. Bank Counter Deposit / Ramesh Kumar"
              />
            </div>
          </div>

          {category === 'OTHER' && (
            <div className="space-y-1.5 rounded-xl border border-primary/25 bg-primary-subtle/30 p-3">
              <Label htmlFor="cash-custom-category">
                Specify Category <span className="text-destructive">*</span>
              </Label>
              <Input
                id="cash-custom-category"
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Please specify custom cash category..."
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cash-description">Description / Particulars *</Label>
            <Textarea
              id="cash-description"
              rows={2}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Cash deposited into SBI Tuition Account (slip #204)"
            />
          </div>

          {isEdit && (
            <div className="space-y-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
              <Label htmlFor="cash-edit-reason" className="flex items-center gap-1.5 text-amber-900 dark:text-amber-200">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Mandatory Reason for Edit <span className="text-destructive">*</span>
              </Label>
              <Input
                id="cash-edit-reason"
                required
                value={lastEditReason}
                onChange={(e) => setLastEditReason(e.target.value)}
                placeholder="e.g. Corrected bank deposit slip amount from ₹10,000 to ₹12,000"
              />
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Before &amp; after values are recorded permanently in Audit Logs.
              </p>
            </div>
          )}

          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {isEdit ? 'Save Audited Update' : 'Record Cash Entry'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
