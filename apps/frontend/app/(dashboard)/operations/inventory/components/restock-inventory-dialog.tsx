'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  EXPENSE_PAYMENT_MODES,
  EXPENSE_PAYMENT_MODE_LABELS,
  type ExpensePaymentMode,
} from '@nkc/shared-types';
import { toast } from 'sonner';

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
import type { InventoryCatalogItem } from './issue-inventory-dialog';

const PAYMENT_MODE_LABELS = new Map<string, string>(
  Object.entries(EXPENSE_PAYMENT_MODE_LABELS),
);

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

interface RestockInventoryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryCatalogItem[];
  initialItem?: InventoryCatalogItem | null;
  activeBranchId: string | null;
}

export function RestockInventoryDialog({
  isOpen,
  onClose,
  inventory,
  initialItem,
  activeBranchId,
}: RestockInventoryDialogProps) {
  const queryClient = useQueryClient();

  const [restockItemId, setRestockItemId] = useState('');
  const [restockQty, setRestockQty] = useState('10');
  const [unitCost, setUnitCost] = useState('0');
  const [totalAmount, setTotalAmount] = useState('0');
  const [totalManuallyEdited, setTotalManuallyEdited] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayYmd);
  const [paymentMode, setPaymentMode] = useState<ExpensePaymentMode>('CASH');
  const [utrNumber, setUtrNumber] = useState('');
  const [restockRemarks, setRestockRemarks] = useState('');
  const [restockErrors, setRestockErrors] = useState<{ itemId?: string; quantity?: string }>({});

  useEffect(() => {
    if (!isOpen) return;
    const selected = initialItem ?? inventory.at(0) ?? null;
    const initialCostPaise = selected?.unitPurchaseCost ?? 0;
    const costStr = (initialCostPaise / 100).toFixed(initialCostPaise % 100 === 0 ? 0 : 2);
    const defaultTotal = 10 * (initialCostPaise / 100);
    setRestockItemId(selected?.id ?? '');
    setRestockQty('10');
    setUnitCost(costStr);
    setTotalAmount(Number.isInteger(defaultTotal) ? String(defaultTotal) : defaultTotal.toFixed(2));
    setTotalManuallyEdited(false);
    setInvoiceNumber('');
    setBuyerName(selected?.lastBuyerName ?? '');
    setSupplierName(selected?.lastSupplierName ?? '');
    setSupplierContact(selected?.lastSupplierContact ?? '');
    setPurchaseDate(todayYmd());
    setPaymentMode('CASH');
    setUtrNumber('');
    setRestockRemarks('');
    setRestockErrors({});
  }, [isOpen, initialItem, inventory]);

  const recalcTotal = (qtyStr: string, costStr: string) => {
    if (totalManuallyEdited) return;
    const qty = Number(qtyStr || '0');
    const cost = Number.parseFloat(costStr || '0');
    if (Number.isFinite(qty) && Number.isFinite(cost) && qty >= 0 && cost >= 0) {
      const total = qty * cost;
      setTotalAmount(Number.isInteger(total) ? String(total) : total.toFixed(2));
    }
  };

  const restockMutation = useMutation({
    mutationFn: async (payload: {
      itemId: string;
      quantity: number;
      unitCost?: number;
      totalAmount?: number;
      invoiceNumber?: string;
      buyerName?: string;
      supplierName?: string;
      supplierContact?: string;
      purchaseDate?: string;
      paymentMode?: ExpensePaymentMode;
      utrNumber?: string;
      remarks?: string;
    }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/restock`, body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-kpis', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-purchases', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['admission-kits', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      toast.success('Stock replenished and purchase entry recorded.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to replenish stock.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { itemId?: string; quantity?: string } = {};
    const parsedQuantity = Number(restockQty);
    if (!restockItemId) {
      errors.itemId = 'Please select an inventory item.';
    }
    if (restockQty.trim() === '' || !Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
      errors.quantity = 'Enter a positive whole quantity.';
    }
    if (Object.keys(errors).length > 0) {
      setRestockErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check replenishment details.');
      return;
    }

    const parsedUnitCost = Number.parseFloat(unitCost || '0');
    const parsedTotalAmount = Number.parseFloat(totalAmount || '0');

    setRestockErrors({});
    restockMutation.mutate({
      itemId: restockItemId,
      quantity: parsedQuantity,
      ...(Number.isFinite(parsedUnitCost) && parsedUnitCost >= 0
        ? { unitCost: Math.round(parsedUnitCost * 100) }
        : {}),
      ...(Number.isFinite(parsedTotalAmount) && parsedTotalAmount >= 0
        ? { totalAmount: Math.round(parsedTotalAmount * 100) }
        : {}),
      ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
      ...(buyerName.trim() ? { buyerName: buyerName.trim() } : {}),
      ...(supplierName.trim() ? { supplierName: supplierName.trim() } : {}),
      ...(supplierContact.trim() ? { supplierContact: supplierContact.trim() } : {}),
      ...(purchaseDate ? { purchaseDate } : {}),
      paymentMode,
      ...(utrNumber.trim() ? { utrNumber: utrNumber.trim() } : {}),
      remarks: restockRemarks.trim() || undefined,
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !restockMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Replenish Stock &amp; Log Purchase</DialogTitle>
          <DialogDescription>
            Record incoming stock quantity alongside vendor invoice, buyer, and purchase expense.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-2">
            <Label htmlFor="restock-item">
              Inventory Item <span className="text-destructive">*</span>
            </Label>
            <Select
              value={restockItemId}
              onValueChange={(value) => {
                setRestockErrors((prev) => ({ ...prev, itemId: undefined }));
                setRestockItemId(value);
                const match = inventory.find((inv) => inv.id === value);
                if (match?.lastSupplierName && !supplierName) {
                  setSupplierName(match.lastSupplierName);
                }
              }}
            >
              <SelectTrigger id="restock-item" aria-label="Select item to restock">
                <SelectValue placeholder="Choose item..." />
              </SelectTrigger>
              <SelectContent>
                {inventory.map((inv) => (
                  <SelectItem key={inv.id} value={inv.id}>
                    {inv.name} ({inv.stockQuantity} {inv.unit || 'pcs'} left)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {restockErrors.itemId && (
              <p className="text-xs font-medium text-destructive">{restockErrors.itemId}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="restock-qty">
                Units Received <span className="text-destructive">*</span>
              </Label>
              <NumericInput
                id="restock-qty"
                allowDecimal={false}
                placeholder="10"
                required
                aria-invalid={!!restockErrors.quantity}
                value={restockQty}
                onValueChange={(value) => {
                  setRestockErrors((prev) => ({ ...prev, quantity: undefined }));
                  setRestockQty(value);
                  recalcTotal(value, unitCost);
                }}
              />
              {restockErrors.quantity && (
                <p className="text-xs font-medium text-destructive">{restockErrors.quantity}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="restock-unit-cost">Unit Cost (₹)</Label>
              <NumericInput
                id="restock-unit-cost"
                allowDecimal
                maxDecimals={2}
                placeholder="250"
                value={unitCost}
                onValueChange={(value) => {
                  setUnitCost(value);
                  recalcTotal(restockQty, value);
                }}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="restock-total-amt">Total Bill (₹)</Label>
              <NumericInput
                id="restock-total-amt"
                allowDecimal
                maxDecimals={2}
                placeholder="2500"
                value={totalAmount}
                onValueChange={(value) => {
                  setTotalManuallyEdited(true);
                  setTotalAmount(value);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="restock-invoice">Invoice Number</Label>
              <Input
                id="restock-invoice"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-890"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="restock-date">Purchase Date</Label>
              <Input
                id="restock-date"
                type="date"
                className="numeric"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="restock-supplier">Supplier Name</Label>
              <Input
                id="restock-supplier"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g. Kota Print House"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="restock-contact">Supplier Contact</Label>
              <Input
                id="restock-contact"
                value={supplierContact}
                onChange={(e) => setSupplierContact(e.target.value)}
                placeholder="e.g. +91 9876543210"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="restock-pay-mode">Payment Mode</Label>
              <Select
                value={paymentMode}
                onValueChange={(v) => setPaymentMode(v as ExpensePaymentMode)}
              >
                <SelectTrigger id="restock-pay-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_PAYMENT_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_MODE_LABELS.get(m) ?? m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="restock-utr">UTR / Ref No. (Optional)</Label>
              <Input
                id="restock-utr"
                value={utrNumber}
                onChange={(e) => setUtrNumber(e.target.value)}
                placeholder="Unique UTR / Cheque ref"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="restock-buyer">Purchased By (Staff)</Label>
              <Input
                id="restock-buyer"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Staff buyer name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="restock-remarks">Purchase Note (Optional)</Label>
              <Input
                id="restock-remarks"
                value={restockRemarks}
                onChange={(e) => setRestockRemarks(e.target.value)}
                placeholder="e.g. Lot #4 delivered"
              />
            </div>
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={restockMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={restockMutation.isPending}>
              {restockMutation.isPending ? 'Recording Stock…' : 'Add Stock & Log Purchase'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
