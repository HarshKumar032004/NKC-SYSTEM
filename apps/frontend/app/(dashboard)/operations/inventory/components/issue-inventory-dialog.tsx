'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Send, ShieldCheck } from 'lucide-react';
import {
  APPAREL_SIZES,
  type InventoryCategory,
  type StudentKitEligibilityItem,
  type StudentKitEligibilityResponse,
} from '@nkc/shared-types';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface InventoryCatalogItem {
  id: string;
  name: string;
  category: InventoryCategory | string;
  customCategory?: string | null;
  customLabel?: string | null;
  sku: string;
  stockQuantity: number;
  minStockThreshold: number;
  price: number;
  unitPurchaseCost?: number;
  isStudentIssuable: boolean;
  isPaidForStudent: boolean;
  unit: string;
  lastInvoiceNumber?: string | null;
  lastBuyerName?: string | null;
  lastSupplierName?: string | null;
  lastSupplierContact?: string | null;
  lastPurchaseDate?: string | null;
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

function flattenEligibilityItems(
  nodes: StudentKitEligibilityItem[],
): StudentKitEligibilityItem[] {
  const out: StudentKitEligibilityItem[] = [];
  for (const node of nodes) {
    out.push(node);
    if (node.children?.length) {
      out.push(...flattenEligibilityItems(node.children));
    }
  }
  return out;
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
  const userRole = useAuthStore((s) => s.user?.role);
  const isSuperAdmin = userRole === 'SUPER_ADMIN';

  const [issueMode, setIssueMode] = useState<'STUDENT_ISSUE' | 'INTERNAL_USE'>('STUDENT_ISSUE');
  const [studentId, setStudentId] = useState('');
  const [issueQuantity, setIssueQuantity] = useState('1');
  const [issuePaidOverride, setIssuePaidOverride] = useState(false);
  const [issueDueDate, setIssueDueDate] = useState(() => getDefaultDueDatePlusDays(7));
  const [variantSize, setVariantSize] = useState('');
  const [variantColor, setVariantColor] = useState('');
  const [issueRemarks, setIssueRemarks] = useState('');

  // SUPER_ADMIN-only custom discounted price override state
  const [useSuperAdminDiscount, setUseSuperAdminDiscount] = useState(false);
  const [customPriceRupees, setCustomPriceRupees] = useState('');
  const [discountRemark, setDiscountRemark] = useState('');

  const [issueErrors, setIssueErrors] = useState<{
    studentId?: string;
    quantity?: string;
    customPrice?: string;
    form?: string;
  }>({});

  useEffect(() => {
    if (!isOpen || !item) return;
    setIssueMode(item.isStudentIssuable ? 'STUDENT_ISSUE' : 'INTERNAL_USE');
    setStudentId('');
    setIssueQuantity('1');
    setIssuePaidOverride(Boolean(item.isPaidForStudent));
    setIssueDueDate(getDefaultDueDatePlusDays(7));
    setVariantSize('');
    setVariantColor('');
    setIssueRemarks('');
    setUseSuperAdminDiscount(false);
    setCustomPriceRupees(
      item.price > 0 ? (item.price / 100).toFixed(item.price % 100 === 0 ? 0 : 2) : '0',
    );
    setDiscountRemark('');
    setIssueErrors({});
  }, [isOpen, item]);

  // Fetch live student admission kit eligibility + prior issuance history when selecting a student
  const { data: eligibility, isLoading: loadingEligibility } =
    useQuery<StudentKitEligibilityResponse>({
      queryKey: ['student-kit-eligibility', studentId, activeBranchId],
      queryFn: async () => {
        const { data } = await apiClient.get<StudentKitEligibilityResponse>(
          `/students/${studentId}/admission-kit-eligibility`,
        );
        return data;
      },
      enabled: isOpen && issueMode === 'STUDENT_ISSUE' && !!studentId,
      staleTime: 15_000,
    });

  const matchedKitItem = useMemo(() => {
    if (!item || !eligibility) return null;
    const flat = flattenEligibilityItems(eligibility.items);
    return flat.find((entry) => entry.inventoryItemId === item.id) ?? null;
  }, [eligibility, item]);

  // Auto-sync paid toggle cleanly whenever matched kit eligibility resolves
  useEffect(() => {
    if (!item || issueMode !== 'STUDENT_ISSUE' || !studentId || !eligibility) return;
    if (matchedKitItem) {
      if (matchedKitItem.eligibleForFreeIssue) {
        setIssuePaidOverride(false);
      } else if (matchedKitItem.alreadyIssuedCount > 0) {
        setIssuePaidOverride(true);
      }
      if (!variantSize && matchedKitItem.size) setVariantSize(matchedKitItem.size);
      if (!variantColor && matchedKitItem.color) setVariantColor(matchedKitItem.color);
    }
  }, [eligibility, issueMode, item, matchedKitItem, studentId, variantColor, variantSize]);

  const issueMutation = useMutation({
    mutationFn: async (payload: {
      itemId: string;
      issueType: 'STUDENT_ISSUE' | 'INTERNAL_USE';
      studentId?: string;
      kitItemId?: string;
      quantity: number;
      isPaidOverride?: boolean;
      dueDate?: string;
      variantSize?: string;
      variantColor?: string;
      customUnitPrice?: number;
      discountRemark?: string;
      recipientNote?: string;
    }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/issue`, body);
      return data;
    },
    onSuccess: (res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-kpis', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['admission-kits', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      if (vars.studentId) {
        queryClient.invalidateQueries({ queryKey: ['student-ledger', vars.studentId] });
        queryClient.invalidateQueries({ queryKey: ['student', vars.studentId] });
        queryClient.invalidateQueries({
          queryKey: ['student-kit-eligibility', vars.studentId, activeBranchId],
        });
      }
      const status = res?.issuance?.settlementStatus;
      toast.success(
        vars.issueType === 'INTERNAL_USE'
          ? 'Internal stock consumption recorded.'
          : status === 'SUPER_ADMIN_SETTLED'
            ? 'Issued with Super Admin custom price (settled immediately, ₹0 ledger debt).'
            : status === 'FREE_ADMISSION_KIT'
              ? 'Free admission kit item issued to student.'
              : 'Item issued to student and charged to fee ledger.',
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
    const errors: {
      studentId?: string;
      quantity?: string;
      customPrice?: string;
      form?: string;
    } = {};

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

    let customUnitPricePaise: number | undefined;
    if (issueMode === 'STUDENT_ISSUE' && isSuperAdmin && useSuperAdminDiscount) {
      const parsedCustomRupees = Number.parseFloat(customPriceRupees.trim() || '');
      if (!Number.isFinite(parsedCustomRupees) || parsedCustomRupees < 0) {
        errors.customPrice = 'Enter a valid custom unit price (₹0 or greater).';
      } else {
        customUnitPricePaise = Math.round(parsedCustomRupees * 100);
      }
    }

    if (Object.keys(errors).length > 0) {
      setIssueErrors(errors);
      toast.error(
        errors.form ??
          errors.studentId ??
          errors.quantity ??
          errors.customPrice ??
          'Check issuance details.',
      );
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
            ...(matchedKitItem ? { kitItemId: matchedKitItem.kitItemId } : {}),
            ...(variantSize.trim() ? { variantSize: variantSize.trim() } : {}),
            ...(variantColor.trim() ? { variantColor: variantColor.trim() } : {}),
            ...(customUnitPricePaise !== undefined
              ? {
                  customUnitPrice: customUnitPricePaise,
                  ...(discountRemark.trim() ? { discountRemark: discountRemark.trim() } : {}),
                }
              : {
                  isPaidOverride: issuePaidOverride,
                  ...(issuePaidOverride && trimmedDueDate ? { dueDate: trimmedDueDate } : {}),
                }),
          }
        : {}),
      ...(trimmedNote ? { recipientNote: trimmedNote } : {}),
    });
  };

  const standardUnitPrice = matchedKitItem?.unitPrice || item?.price || 0;
  const qtyNum = Math.max(1, Number(issueQuantity) || 0);
  const estimatedIssueTotalPaise =
    item && issueMode === 'STUDENT_ISSUE' && !useSuperAdminDiscount && issuePaidOverride
      ? standardUnitPrice * qtyNum
      : 0;
  const showVariantInputs =
    issueMode === 'STUDENT_ISSUE' &&
    Boolean(
      item?.category === 'UNIFORM' ||
        item?.category === 'MERCH' ||
        matchedKitItem?.category === 'APPAREL',
    );

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !issueMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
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

              {/* Live Admission Kit Eligibility & Repeat-Issue Detection Banner */}
              {studentId && !loadingEligibility && eligibility && (
                <div className="space-y-1.5 pt-1">
                  {matchedKitItem && matchedKitItem.alreadyIssuedCount > 0 ? (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <div className="space-y-0.5">
                          <p className="font-semibold">
                            Repeat Issue Detected — Already issued {matchedKitItem.alreadyIssuedCount} time(s)
                          </p>
                          <p className="opacity-90">
                            Last issued{' '}
                            {matchedKitItem.lastIssuedAt
                              ? new Date(matchedKitItem.lastIssuedAt).toLocaleDateString('en-IN')
                              : 'previously'}
                            {matchedKitItem.lastIssuedByName
                              ? ` by ${matchedKitItem.lastIssuedByName}`
                              : ''}
                            . Automatically billed at{' '}
                            <strong className="numeric">
                              {formatCurrencyFromPaise(matchedKitItem.applicableUnitPrice)}
                            </strong>{' '}
                            to student fee ledger.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : matchedKitItem && matchedKitItem.eligibleForFreeIssue ? (
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <div className="space-y-0.5">
                          <p className="font-semibold">
                            First-Time Admission Kit Entitlement — FREE (₹0)
                          </p>
                          <p className="opacity-90">
                            Student has not received this kit item yet. Will be logged as a Free Admission Kit issue.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {eligibility.admissionTakenByName && (
                    <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                      <span>Admission Taken By</span>
                      <Badge variant="outline" className="font-medium text-foreground">
                        {eligibility.admissionTakenByName}
                      </Badge>
                    </div>
                  )}
                </div>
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

            {issueMode === 'STUDENT_ISSUE' && issuePaidOverride && !useSuperAdminDiscount && (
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

          {showVariantInputs && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="variant-size">Apparel / Kit Size (Optional)</Label>
                <Select
                  value={variantSize || 'NONE'}
                  onValueChange={(val) => setVariantSize(val === 'NONE' ? '' : val)}
                >
                  <SelectTrigger id="variant-size">
                    <SelectValue placeholder="Standard / Select Size" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Not Specified</SelectItem>
                    {APPAREL_SIZES.map((sz) => (
                      <SelectItem key={sz} value={sz}>
                        Size {sz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="variant-color">Color / Variant (Optional)</Label>
                <Input
                  id="variant-color"
                  value={variantColor}
                  onChange={(e) => setVariantColor(e.target.value)}
                  placeholder="e.g. Emerald / White"
                />
              </div>
            </div>
          )}

          {/* Standard Fee Ledger Billing Toggle (hidden when SuperAdmin custom settlement is active) */}
          {issueMode === 'STUDENT_ISSUE' && item && !useSuperAdminDiscount && (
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
                    Bill Student Fee Ledger ({formatCurrencyFromPaise(standardUnitPrice)}/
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

          {/* SUPER_ADMIN-ONLY Custom Discounted Price Override */}
          {issueMode === 'STUDENT_ISSUE' && item && isSuperAdmin && (
            <div className="space-y-3 rounded-xl border border-primary/35 bg-primary-subtle/35 p-3.5">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="superadmin-discount-toggle"
                  checked={useSuperAdminDiscount}
                  onChange={(e) => {
                    setUseSuperAdminDiscount(e.target.checked);
                    setIssueErrors((prev) => ({ ...prev, customPrice: undefined }));
                  }}
                  className="mt-0.5"
                />
                <div className="space-y-0.5 text-xs">
                  <Label
                    htmlFor="superadmin-discount-toggle"
                    className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-foreground"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Super Admin Custom Discounted Price
                  </Label>
                  <p className="text-muted-foreground">
                    Issue at an override rate and mark immediately settled — adds ₹0 unpaid debt to Fee Ledger.
                  </p>
                </div>
              </div>

              {useSuperAdminDiscount && (
                <div className="grid grid-cols-1 gap-3 border-t border-border/60 pt-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="custom-unit-price">
                      Custom Unit Price (₹) <span className="text-destructive">*</span>
                    </Label>
                    <NumericInput
                      id="custom-unit-price"
                      allowDecimal
                      maxDecimals={2}
                      placeholder="300"
                      aria-invalid={!!issueErrors.customPrice}
                      value={customPriceRupees}
                      onValueChange={(val) => {
                        setIssueErrors((prev) => ({ ...prev, customPrice: undefined }));
                        setCustomPriceRupees(val);
                      }}
                    />
                    {issueErrors.customPrice && (
                      <p className="text-xs font-medium text-destructive">
                        {issueErrors.customPrice}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="discount-remark">Concession Reason (Optional)</Label>
                    <Input
                      id="discount-remark"
                      value={discountRemark}
                      onChange={(e) => setDiscountRemark(e.target.value)}
                      placeholder="e.g. Scholarship / hardship aid"
                    />
                  </div>
                </div>
              )}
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
