'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { type InventoryCategory } from '@nkc/shared-types';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { cn } from '@/lib/utils';

export interface InventoryCatalogItem {
  id: string;
  name: string;
  category: InventoryCategory | string;
  sku: string;
  stockQuantity: number;
  minStockThreshold: number;
  price: number;
  isStudentIssuable: boolean;
  isPaidForStudent: boolean;
  unit: string;
  _count?: { issuances: number };
}

function getDefaultDueDatePlusDays(days = 7): string {
  const target = new Date();
  target.setDate(target.getDate() + days);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

interface IssueInventoryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  item: InventoryCatalogItem | null;
  activeBranchId: string | null;
}

export function IssueInventoryDialog({
  isOpen,
  onClose,
  item,
  activeBranchId,
}: IssueInventoryDialogProps) {
  const queryClient = useQueryClient();

  const [issueMode, setIssueMode] = useState<'STUDENT_ISSUE' | 'INTERNAL_USE'>('STUDENT_ISSUE');
  const [studentId, setStudentId] = useState('');
  const [issueQuantity, setIssueQuantity] = useState('1');
  const [issuePaidOverride, setIssuePaidOverride] = useState(false);
  const [issueDueDate, setIssueDueDate] = useState(() => getDefaultDueDatePlusDays(7));
  const [issueRemarks, setIssueRemarks] = useState('');
  const [issueErrors, setIssueErrors] = useState<{
    studentId?: string;
    quantity?: string;
    form?: string;
  }>({});

  useEffect(() => {
    if (!isOpen || !item) return;
    setIssueMode(item.isStudentIssuable ? 'STUDENT_ISSUE' : 'INTERNAL_USE');
    setStudentId('');
    setIssueQuantity('1');
    setIssuePaidOverride(Boolean(item.isPaidForStudent));
    setIssueDueDate(getDefaultDueDatePlusDays(7));
    setIssueRemarks('');
    setIssueErrors({});
  }, [isOpen, item]);

  const issueMutation = useMutation({
    mutationFn: async (payload: {
      itemId: string;
      issueType: 'STUDENT_ISSUE' | 'INTERNAL_USE';
      studentId?: string;
      quantity: number;
      isPaidOverride?: boolean;
      dueDate?: string;
      recipientNote?: string;
    }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/issue`, body);
      return data;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      if (vars.studentId) {
        queryClient.invalidateQueries({ queryKey: ['student-ledger', vars.studentId] });
        queryClient.invalidateQueries({ queryKey: ['student', vars.studentId] });
      }
      toast.success(
        vars.issueType === 'STUDENT_ISSUE'
          ? vars.isPaidOverride
            ? 'Item issued to student and charge posted to fee ledger.'
            : 'Free study material issued to student.'
          : 'Internal stock consumption recorded.',
      );
      onClose();
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to issue inventory item.');
      setIssueErrors((prev) => ({ ...prev, form: msg }));
      toast.error(msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { studentId?: string; quantity?: string; form?: string } = {};
    const parsedQuantity = Number.parseInt(issueQuantity.trim(), 10);
    const trimmedStudentId = studentId.trim();
    if (issueMode === 'STUDENT_ISSUE') {
      if (!item?.isStudentIssuable) {
        errors.form =
          "Mark this item as 'Issuable to Students' in Edit Item before issuing it to a student.";
      }
      if (!trimmedStudentId) {
        errors.studentId = 'Please select a student before issuing to a student.';
      }
    }
    if (issueQuantity.trim() === '' || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      errors.quantity = 'Enter a whole quantity of at least 1.';
    } else if (item && parsedQuantity > item.stockQuantity) {
      errors.quantity = `Cannot exceed available stock (${item.stockQuantity} ${item.unit}).`;
    }
    if (Object.keys(errors).length > 0) {
      setIssueErrors(errors);
      toast.error(errors.form ?? errors.studentId ?? errors.quantity ?? 'Check issuance details.');
      return;
    }
    const trimmedNote = issueRemarks.trim();
    const trimmedDueDate = issueDueDate.trim();
    setIssueErrors({});
    issueMutation.mutate({
      itemId: item!.id,
      issueType: issueMode,
      quantity: parsedQuantity,
      ...(issueMode === 'STUDENT_ISSUE'
        ? {
            studentId: trimmedStudentId,
            isPaidOverride: issuePaidOverride,
            ...(issuePaidOverride && trimmedDueDate ? { dueDate: trimmedDueDate } : {}),
          }
        : {}),
      ...(trimmedNote ? { recipientNote: trimmedNote } : {}),
    });
  };

  const estimatedIssueTotalPaise =
    item && issueMode === 'STUDENT_ISSUE' && issuePaidOverride
      ? (item.price || 0) * Math.max(1, Number(issueQuantity) || 0)
      : 0;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !issueMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Issue Stock Item</DialogTitle>
          <DialogDescription>
            {item
              ? `${item.name} · ${item.stockQuantity} ${item.unit || 'pcs'} in stock`
              : 'Select distribution recipient and quantity.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {issueErrors.form && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {issueErrors.form}
            </div>
          )}
          {item && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/35 p-1">
                <button
                  type="button"
                  disabled={!item.isStudentIssuable}
                  title={
                    !item.isStudentIssuable
                      ? "Mark this item as 'Issuable to Students' in Edit Item before issuing it to a student."
                      : undefined
                  }
                  onClick={() => {
                    setIssueErrors((prev) => ({ ...prev, form: undefined }));
                    setIssueMode('STUDENT_ISSUE');
                  }}
                  className={cn(
                    'rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                    issueMode === 'STUDENT_ISSUE'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                    !item.isStudentIssuable && 'cursor-not-allowed opacity-50',
                  )}
                >
                  Issue to Student
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIssueErrors((prev) => ({ ...prev, form: undefined }));
                    setIssueMode('INTERNAL_USE');
                  }}
                  className={cn(
                    'rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                    issueMode === 'INTERNAL_USE'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Internal Branch Use
                </button>
              </div>
              {!item.isStudentIssuable && (
                <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                  Mark this item as &apos;Issuable to Students&apos; in Edit Item before issuing it to a student.
                </p>
              )}
            </div>
          )}

          {issueMode === 'STUDENT_ISSUE' && (
            <div className="space-y-2">
              <Label htmlFor="issue-student-select">
                Student <span className="text-destructive">*</span>
              </Label>
              <StudentSearchCombobox
                id="issue-student-select"
                value={studentId}
                onChange={(val) => {
                  setIssueErrors((prev) => ({ ...prev, studentId: undefined }));
                  setStudentId(val);
                }}
                disabled={issueMutation.isPending}
              />
              {issueErrors.studentId && (
                <p className="text-xs font-medium text-destructive">{issueErrors.studentId}</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="quantity">
                Quantity ({item?.unit || 'pcs'}) <span className="text-destructive">*</span>
              </Label>
              <NumericInput
                id="quantity"
                allowDecimal={false}
                placeholder="1"
                required
                aria-invalid={!!issueErrors.quantity}
                disabled={issueMutation.isPending}
                value={issueQuantity}
                onValueChange={(value) => {
                  setIssueErrors((prev) => ({ ...prev, quantity: undefined }));
                  setIssueQuantity(value);
                }}
              />
              {issueErrors.quantity && (
                <p className="text-xs font-medium text-destructive">{issueErrors.quantity}</p>
              )}
            </div>

            {issueMode === 'STUDENT_ISSUE' && issuePaidOverride && (
              <div className="space-y-2">
                <Label htmlFor="issue-due-date">Fee Due Date</Label>
                <Input
                  id="issue-due-date"
                  type="date"
                  value={issueDueDate}
                  onChange={(e) => setIssueDueDate(e.target.value)}
                  className="numeric"
                />
              </div>
            )}
          </div>

          {issueMode === 'STUDENT_ISSUE' && item && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/35 p-3.5">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="issue-paid-toggle"
                  checked={issuePaidOverride}
                  onChange={(e) => setIssuePaidOverride(e.target.checked)}
                  className="mt-0.5"
                />
                <div className="space-y-0.5 text-xs">
                  <Label htmlFor="issue-paid-toggle" className="cursor-pointer font-semibold">
                    Bill Student Fee Ledger ({formatCurrencyFromPaise(item.price)}/
                    {item.unit || 'pcs'})
                  </Label>
                  <p className="text-muted-foreground">
                    {issuePaidOverride && estimatedIssueTotalPaise > 0
                      ? `Automatically posts a ${formatCurrencyFromPaise(estimatedIssueTotalPaise)} Inventory Charge installment to this student's fees.`
                      : 'Recorded as a free student issuance with ₹0 fee charge.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="remarks">Note / Remarks (Optional)</Label>
            <Input
              id="remarks"
              disabled={issueMutation.isPending}
              value={issueRemarks}
              onChange={(e) => setIssueRemarks(e.target.value)}
              placeholder={
                issueMode === 'STUDENT_ISSUE'
                  ? 'e.g. Semester 1 printed module kit'
                  : 'e.g. Classroom A3 lab setup'
              }
            />
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={issueMutation.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                (issueMode === 'STUDENT_ISSUE' && (!item?.isStudentIssuable || !studentId)) ||
                issueMutation.isPending
              }
              isLoading={issueMutation.isPending}
            >
              {!issueMutation.isPending && <Send className="h-3.5 w-3.5" aria-hidden="true" />}
              {issueMutation.isPending ? 'Issuing…' : 'Confirm Issue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
