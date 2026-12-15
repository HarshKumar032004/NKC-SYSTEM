'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Wrench } from 'lucide-react';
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
import { useBankAccounts } from '@/lib/hooks/use-bank-accounts';
import { useRooms } from '@/lib/hooks/use-rooms';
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

export interface MaintenanceRoomSummary {
  id: string;
  name: string;
  roomType?: string;
  floor?: string | null;
  building?: string | null;
  capacity?: number;
}

export interface MaintenanceExpenseRecord {
  id: string;
  title: string;
  category: ExpenseCategory;
  customCategory?: string | null;
  customLabel?: string | null;
  priority: MaintenancePriority;
  workStatus: MaintenanceWorkStatus;
  paymentStatus: ExpensePaymentStatus;
  amount: number;
  paidAmount: number;
  paymentMode: ExpensePaymentMode | null;
  paymentReference?: string | null;
  bankAccountId?: string | null;
  bankAccount?: {
    id: string;
    accountNumber: string;
    accountLabel: string;
  } | null;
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

interface ExpenseFormState {
  title: string;
  category: ExpenseCategory;
  customCategory: string;
  customLabel: string;
  priority: MaintenancePriority;
  workStatus: MaintenanceWorkStatus;
  paymentStatus: ExpensePaymentStatus;
  amountRupees: string;
  paidAmountRupees: string;
  paymentMode: ExpensePaymentMode;
  paymentReference: string;
  bankAccountId: string;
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
    customCategory: '',
    customLabel: '',
    priority: 'MEDIUM',
    workStatus: 'COMPLETED',
    paymentStatus: 'PAID',
    amountRupees: '',
    paidAmountRupees: '',
    paymentMode: 'CASH',
    paymentReference: '',
    bankAccountId: 'NONE',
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

function expenseToForm(exp: MaintenanceExpenseRecord): ExpenseFormState {
  return {
    title: exp.title,
    category: exp.category,
    customCategory: exp.customCategory ?? '',
    customLabel: exp.customLabel ?? '',
    priority: exp.priority ?? 'MEDIUM',
    workStatus: exp.workStatus ?? 'COMPLETED',
    paymentStatus: exp.paymentStatus ?? 'PAID',
    amountRupees: (exp.amount / 100).toString(),
    paidAmountRupees: exp.paidAmount > 0 ? (exp.paidAmount / 100).toString() : '',
    paymentMode: exp.paymentMode ?? 'CASH',
    paymentReference: exp.paymentReference ?? '',
    bankAccountId: exp.bankAccountId ?? 'NONE',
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

interface MaintenanceExpenseDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingExpense: MaintenanceExpenseRecord | null;
  onSuccessInvalidate: () => void;
}

export function MaintenanceExpenseDialog({
  isOpen,
  onClose,
  editingExpense,
  onSuccessInvalidate,
}: MaintenanceExpenseDialogProps) {
  const queryClient = useQueryClient();
  const { rooms } = useRooms<MaintenanceRoomSummary>({ enabled: isOpen });
  const { accounts: bankAccounts } = useBankAccounts({ enabled: isOpen });
  const [formState, setFormState] = useState<ExpenseFormState>(() => makeDefaultExpenseForm());

  useEffect(() => {
    if (!isOpen) return;
    if (editingExpense) {
      setFormState(expenseToForm(editingExpense));
    } else {
      setFormState(makeDefaultExpenseForm());
    }
  }, [isOpen, editingExpense]);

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
        ...(formState.category === 'OTHER' && formState.customCategory.trim()
          ? { customCategory: formState.customCategory.trim() }
          : {}),
        ...(formState.customLabel.trim() ? { customLabel: formState.customLabel.trim() } : {}),
        priority: formState.priority,
        workStatus: formState.workStatus,
        paymentStatus: formState.paymentStatus,
        amount: totalPaise,
        ...(formState.paymentStatus === 'PARTIAL' ? { paidAmount: paidPaise } : {}),
        ...(formState.paymentStatus !== 'UNPAID' ? { paymentMode: formState.paymentMode } : {}),
        paymentReference: formState.paymentReference.trim() || undefined,
        bankAccountId:
          formState.paymentStatus !== 'UNPAID' && formState.bankAccountId !== 'NONE'
            ? formState.bankAccountId
            : undefined,
        expenseDate: formState.expenseDate || undefined,
        paidDate:
          formState.paymentStatus !== 'UNPAID' && formState.paidDate
            ? formState.paidDate
            : undefined,
        vendorName: formState.vendorName.trim() || undefined,
        vendorPhone: formState.vendorPhone.trim() || undefined,
        invoiceNumber: formState.invoiceNumber.trim() || undefined,
        roomId: formState.roomId !== 'NONE' ? formState.roomId : undefined,
        explanation: formState.explanation.trim() || undefined,
        notes: formState.notes.trim() || undefined,
      };

      if (editingExpense) {
        await apiClient.patch(`/maintenance/${editingExpense.id}`, payload);
      } else {
        await apiClient.post('/maintenance', payload);
      }
    },
    onSuccess: () => {
      onSuccessInvalidate();
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      toast.success(
        editingExpense
          ? 'Maintenance expense updated & synced to dashboard.'
          : 'Maintenance expense logged & synced to dashboard.',
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save maintenance expense.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formState.title.trim().length < 2) {
      toast.error('Please enter a descriptive expense or repair title.');
      return;
    }
    if (formState.category === 'OTHER' && formState.customCategory.trim().length < 2) {
      toast.error('Please specify the custom category name.');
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

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !saveExpenseMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-primary" aria-hidden="true" />
            {editingExpense ? 'Edit Maintenance Expense' : 'Log Maintenance / Operating Expense'}
          </DialogTitle>
          <DialogDescription>
            Track vendor invoices, repair tickets, room location, and paid vs pending settlement status.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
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
                onValueChange={(v) =>
                  setFormState({ ...formState, category: v as ExpenseCategory })
                }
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

            {formState.category === 'OTHER' && (
              <div className="space-y-1.5 sm:col-span-2 rounded-xl border border-primary/25 bg-primary-subtle/30 p-3">
                <Label htmlFor="exp-custom-category">
                  Please Specify Expense Category <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="exp-custom-category"
                  required
                  value={formState.customCategory}
                  onChange={(e) =>
                    setFormState({ ...formState, customCategory: e.target.value })
                  }
                  placeholder="e.g. Pest Control, Campus Security Gear, Generator Diesel..."
                />
              </div>
            )}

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

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="exp-bank-acc">Deduct From Bank Account (Optional)</Label>
                  <Select
                    value={formState.bankAccountId}
                    onValueChange={(v) => setFormState({ ...formState, bankAccountId: v })}
                  >
                    <SelectTrigger id="exp-bank-acc">
                      <SelectValue placeholder="Cash Drawer / No Bank Deduction" />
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
              onClick={onClose}
              disabled={saveExpenseMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saveExpenseMutation.isPending}>
              {editingExpense ? 'Save Changes' : 'Log Expense'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
