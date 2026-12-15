'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  EXPENSE_PAYMENT_MODES,
  EXPENSE_PAYMENT_MODE_LABELS,
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
  type ExpensePaymentMode,
  type InventoryCategory,
} from '@nkc/shared-types';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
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
import type { InventoryCatalogItem } from './issue-inventory-dialog';

const CATEGORY_LABEL_MAP = new Map<string, string>(
  Object.entries(INVENTORY_CATEGORY_LABELS),
);
const PAYMENT_MODE_LABEL_MAP = new Map<string, string>(
  Object.entries(EXPENSE_PAYMENT_MODE_LABELS),
);

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface InventoryItemDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: InventoryCatalogItem | null;
  activeBranchId: string | null;
}

export function InventoryItemDialog({
  isOpen,
  onClose,
  editingItem,
  activeBranchId,
}: InventoryItemDialogProps) {
  const queryClient = useQueryClient();

  const [itemForm, setItemForm] = useState<{
    name: string;
    category: InventoryCategory;
    customCategory: string;
    sku: string;
    unit: string;
    price: string;
    minStockThreshold: string;
    initialStock: string;
    isStudentIssuable: boolean;
    isPaidForStudent: boolean;
    unitPurchaseCost: string;
    totalPurchaseAmount: string;
    invoiceNumber: string;
    buyerName: string;
    supplierName: string;
    supplierContact: string;
    purchaseDate: string;
    paymentMode: ExpensePaymentMode;
    utrNumber: string;
  }>({
    name: '',
    category: 'STUDY_MATERIAL',
    customCategory: '',
    sku: '',
    unit: 'pcs',
    price: '0',
    minStockThreshold: '10',
    initialStock: '0',
    isStudentIssuable: true,
    isPaidForStudent: false,
    unitPurchaseCost: '0',
    totalPurchaseAmount: '0',
    invoiceNumber: '',
    buyerName: '',
    supplierName: '',
    supplierContact: '',
    purchaseDate: todayYmd(),
    paymentMode: 'CASH',
    utrNumber: '',
  });
  const [totalManuallyEdited, setTotalManuallyEdited] = useState(false);
  const [itemErrors, setItemErrors] = useState<{
    name?: string;
    customCategory?: string;
    sku?: string;
    price?: string;
    initialStock?: string;
    minStockThreshold?: string;
  }>({});

  useEffect(() => {
    if (!isOpen) return;
    setTotalManuallyEdited(false);
    if (editingItem) {
      const pricePaise = editingItem.price || 0;
      const costPaise = editingItem.unitPurchaseCost || 0;
      setItemForm({
        name: editingItem.name,
        category: (INVENTORY_CATEGORIES.includes(editingItem.category as InventoryCategory)
          ? editingItem.category
          : 'OTHER') as InventoryCategory,
        customCategory: editingItem.customCategory ?? '',
        sku: editingItem.sku,
        unit: editingItem.unit || 'pcs',
        price: (pricePaise / 100).toFixed(pricePaise % 100 === 0 ? 0 : 2),
        minStockThreshold: String(editingItem.minStockThreshold),
        initialStock: String(editingItem.stockQuantity),
        isStudentIssuable: Boolean(editingItem.isStudentIssuable),
        isPaidForStudent: Boolean(editingItem.isPaidForStudent),
        unitPurchaseCost: (costPaise / 100).toFixed(costPaise % 100 === 0 ? 0 : 2),
        totalPurchaseAmount: '0',
        invoiceNumber: editingItem.lastInvoiceNumber ?? '',
        buyerName: editingItem.lastBuyerName ?? '',
        supplierName: editingItem.lastSupplierName ?? '',
        supplierContact: editingItem.lastSupplierContact ?? '',
        purchaseDate: editingItem.lastPurchaseDate
          ? new Date(editingItem.lastPurchaseDate).toISOString().slice(0, 10)
          : todayYmd(),
        paymentMode: 'CASH',
        utrNumber: '',
      });
    } else {
      setItemForm({
        name: '',
        category: 'STUDY_MATERIAL',
        customCategory: '',
        sku: '',
        unit: 'pcs',
        price: '0',
        minStockThreshold: '10',
        initialStock: '0',
        isStudentIssuable: true,
        isPaidForStudent: false,
        unitPurchaseCost: '0',
        totalPurchaseAmount: '0',
        invoiceNumber: '',
        buyerName: '',
        supplierName: '',
        supplierContact: '',
        purchaseDate: todayYmd(),
        paymentMode: 'CASH',
        utrNumber: '',
      });
    }
    setItemErrors({});
  }, [isOpen, editingItem]);

  const recalcPurchaseTotal = (stockStr: string, costStr: string) => {
    if (editingItem || totalManuallyEdited) return undefined;
    const qty = Number(stockStr || '0');
    const cost = Number.parseFloat(costStr || '0');
    if (Number.isFinite(qty) && Number.isFinite(cost) && qty >= 0 && cost >= 0) {
      const sum = qty * cost;
      return Number.isInteger(sum) ? String(sum) : sum.toFixed(2);
    }
    return undefined;
  };

  const saveItemMutation = useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      category: InventoryCategory;
      customCategory?: string;
      sku: string;
      unit: string;
      price: number;
      minStockThreshold: number;
      initialStock?: number;
      isStudentIssuable: boolean;
      isPaidForStudent: boolean;
      unitPurchaseCost?: number;
      totalPurchaseAmount?: number;
      invoiceNumber?: string;
      buyerName?: string;
      supplierName?: string;
      supplierContact?: string;
      purchaseDate?: string;
      paymentMode?: ExpensePaymentMode;
      utrNumber?: string;
    }) => {
      const { id, ...body } = payload;
      if (id) {
        const { data } = await apiClient.patch(`/operations/inventory/${id}`, body);
        return data;
      }
      const { data } = await apiClient.post('/operations/inventory', body);
      return data;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-kpis', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-purchases', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      toast.success(vars.id ? 'Inventory item updated.' : 'Inventory item created.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save inventory item.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: {
      name?: string;
      customCategory?: string;
      sku?: string;
      price?: string;
      initialStock?: string;
      minStockThreshold?: string;
    } = {};

    const trimmedName = itemForm.name.trim();
    const trimmedCustomCat = itemForm.customCategory.trim();
    const trimmedSku = itemForm.sku.trim().toUpperCase();
    const parsedPriceRupees = Number.parseFloat(itemForm.price || '0');
    const parsedUnitCostRupees = Number.parseFloat(itemForm.unitPurchaseCost || '0');
    const parsedTotalPurchaseRupees = Number.parseFloat(itemForm.totalPurchaseAmount || '0');
    const parsedInitialStock = Number(itemForm.initialStock || '0');
    const parsedMinThreshold = Number(itemForm.minStockThreshold || '0');

    if (trimmedName.length < 2) {
      errors.name = 'Item name must be at least 2 characters.';
    }
    if (itemForm.category === 'OTHER' && trimmedCustomCat.length < 2) {
      errors.customCategory = 'Please specify the custom category name.';
    }
    if (trimmedSku.length < 2) {
      errors.sku = 'SKU / code must be at least 2 characters.';
    }
    if (!Number.isFinite(parsedPriceRupees) || parsedPriceRupees < 0) {
      errors.price = 'Unit price must be zero or positive.';
    }
    if (!editingItem && (!Number.isInteger(parsedInitialStock) || parsedInitialStock < 0)) {
      errors.initialStock = 'Initial stock must be a non-negative whole number.';
    }
    if (!Number.isInteger(parsedMinThreshold) || parsedMinThreshold < 0) {
      errors.minStockThreshold = 'Threshold must be a non-negative whole number.';
    }

    if (Object.keys(errors).length > 0) {
      setItemErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Check inventory item fields.');
      return;
    }

    setItemErrors({});
    saveItemMutation.mutate({
      ...(editingItem ? { id: editingItem.id } : {}),
      name: trimmedName,
      category: itemForm.category,
      ...(itemForm.category === 'OTHER' && trimmedCustomCat ? { customCategory: trimmedCustomCat } : {}),
      sku: trimmedSku,
      unit: itemForm.unit.trim() || 'pcs',
      price: Math.round(parsedPriceRupees * 100),
      ...(!editingItem ? { initialStock: parsedInitialStock } : {}),
      minStockThreshold: parsedMinThreshold,
      isStudentIssuable: itemForm.isStudentIssuable,
      isPaidForStudent: itemForm.isStudentIssuable ? itemForm.isPaidForStudent : false,
      ...(Number.isFinite(parsedUnitCostRupees) && parsedUnitCostRupees >= 0
        ? { unitPurchaseCost: Math.round(parsedUnitCostRupees * 100) }
        : {}),
      ...(!editingItem && Number.isFinite(parsedTotalPurchaseRupees) && parsedTotalPurchaseRupees >= 0
        ? { totalPurchaseAmount: Math.round(parsedTotalPurchaseRupees * 100) }
        : {}),
      ...(itemForm.invoiceNumber.trim() ? { invoiceNumber: itemForm.invoiceNumber.trim() } : {}),
      ...(itemForm.buyerName.trim() ? { buyerName: itemForm.buyerName.trim() } : {}),
      ...(itemForm.supplierName.trim() ? { supplierName: itemForm.supplierName.trim() } : {}),
      ...(itemForm.supplierContact.trim()
        ? { supplierContact: itemForm.supplierContact.trim() }
        : {}),
      ...(itemForm.purchaseDate ? { purchaseDate: itemForm.purchaseDate } : {}),
      ...(!editingItem ? { paymentMode: itemForm.paymentMode } : {}),
      ...(!editingItem && itemForm.utrNumber.trim() ? { utrNumber: itemForm.utrNumber.trim() } : {}),
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !saveItemMutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}</DialogTitle>
          <DialogDescription>
            Configure SKU pricing, stock thresholds, supplier invoice provenance, and student issuance rules.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="item-name">
                Item Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="item-name"
                required
                aria-invalid={!!itemErrors.name}
                value={itemForm.name}
                onChange={(e) => {
                  setItemErrors((prev) => ({ ...prev, name: undefined }));
                  setItemForm({ ...itemForm, name: e.target.value });
                }}
                placeholder="e.g. JEE Physics Module Set"
              />
              {itemErrors.name && (
                <p className="text-xs font-medium text-destructive">{itemErrors.name}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="item-category">
                Category <span className="text-destructive">*</span>
              </Label>
              <Select
                value={itemForm.category}
                onValueChange={(value) => {
                  setItemErrors((prev) => ({ ...prev, customCategory: undefined }));
                  setItemForm({ ...itemForm, category: value as InventoryCategory });
                }}
              >
                <SelectTrigger id="item-category">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {CATEGORY_LABEL_MAP.get(cat) ?? cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {itemForm.category === 'OTHER' && (
            <div className="space-y-2 rounded-xl border border-primary/25 bg-primary-subtle/30 p-3.5">
              <Label htmlFor="item-custom-category">
                Specify Category <span className="text-destructive">*</span>
              </Label>
              <Input
                id="item-custom-category"
                required
                aria-invalid={!!itemErrors.customCategory}
                value={itemForm.customCategory}
                onChange={(e) => {
                  setItemErrors((prev) => ({ ...prev, customCategory: undefined }));
                  setItemForm({ ...itemForm, customCategory: e.target.value });
                }}
                placeholder="Please specify custom category (e.g. Housekeeping Tools)..."
              />
              {itemErrors.customCategory && (
                <p className="text-xs font-medium text-destructive">{itemErrors.customCategory}</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="item-sku">
                SKU / Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="item-sku"
                required
                aria-invalid={!!itemErrors.sku}
                value={itemForm.sku}
                onChange={(e) => {
                  setItemErrors((prev) => ({ ...prev, sku: undefined }));
                  setItemForm({ ...itemForm, sku: e.target.value });
                }}
                placeholder="PHY-MOD-01"
                className="numeric uppercase"
              />
              {itemErrors.sku && (
                <p className="text-xs font-medium text-destructive">{itemErrors.sku}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="item-unit">Unit</Label>
              <Input
                id="item-unit"
                value={itemForm.unit}
                onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                placeholder="pcs / set / kit"
              />
            </div>

            <div className="col-span-2 space-y-2 sm:col-span-1">
              <Label htmlFor="item-price">
                Student Issue Price (₹) <span className="text-destructive">*</span>
              </Label>
              <NumericInput
                id="item-price"
                allowDecimal
                maxDecimals={2}
                placeholder="500"
                aria-invalid={!!itemErrors.price}
                value={itemForm.price}
                onValueChange={(value) => {
                  setItemErrors((prev) => ({ ...prev, price: undefined }));
                  setItemForm({ ...itemForm, price: value });
                }}
              />
              {itemErrors.price && (
                <p className="text-xs font-medium text-destructive">{itemErrors.price}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!editingItem && (
              <div className="space-y-2">
                <Label htmlFor="item-stock">Opening Stock</Label>
                <NumericInput
                  id="item-stock"
                  allowDecimal={false}
                  placeholder="50"
                  aria-invalid={!!itemErrors.initialStock}
                  value={itemForm.initialStock}
                  onValueChange={(value) => {
                    setItemErrors((prev) => ({ ...prev, initialStock: undefined }));
                    const nextTotal = recalcPurchaseTotal(value, itemForm.unitPurchaseCost);
                    setItemForm((prev) => ({
                      ...prev,
                      initialStock: value,
                      ...(nextTotal !== undefined ? { totalPurchaseAmount: nextTotal } : {}),
                    }));
                  }}
                />
                {itemErrors.initialStock && (
                  <p className="text-xs font-medium text-destructive">
                    {itemErrors.initialStock}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="item-threshold">Low Stock Threshold</Label>
              <NumericInput
                id="item-threshold"
                allowDecimal={false}
                placeholder="10"
                aria-invalid={!!itemErrors.minStockThreshold}
                value={itemForm.minStockThreshold}
                onValueChange={(value) => {
                  setItemErrors((prev) => ({ ...prev, minStockThreshold: undefined }));
                  setItemForm({ ...itemForm, minStockThreshold: value });
                }}
              />
              {itemErrors.minStockThreshold && (
                <p className="text-xs font-medium text-destructive">
                  {itemErrors.minStockThreshold}
                </p>
              )}
            </div>
          </div>

          {/* Purchase & Supplier Provenance Section */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Purchase, Supplier &amp; Invoice Details (Optional)
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="item-invoice">Invoice / Bill No.</Label>
                <Input
                  id="item-invoice"
                  value={itemForm.invoiceNumber}
                  onChange={(e) => setItemForm({ ...itemForm, invoiceNumber: e.target.value })}
                  placeholder="e.g. INV-2026-412"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-purchase-date">Purchase Date</Label>
                <Input
                  id="item-purchase-date"
                  type="date"
                  className="numeric"
                  value={itemForm.purchaseDate}
                  onChange={(e) => setItemForm({ ...itemForm, purchaseDate: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-supplier">Supplier / Vendor Name</Label>
                <Input
                  id="item-supplier"
                  value={itemForm.supplierName}
                  onChange={(e) => setItemForm({ ...itemForm, supplierName: e.target.value })}
                  placeholder="e.g. Kota Print House"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-supplier-contact">Supplier Phone / Contact</Label>
                <Input
                  id="item-supplier-contact"
                  value={itemForm.supplierContact}
                  onChange={(e) => setItemForm({ ...itemForm, supplierContact: e.target.value })}
                  placeholder="e.g. +91 9876543210"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-buyer">Purchased By (Staff)</Label>
                <Input
                  id="item-buyer"
                  value={itemForm.buyerName}
                  onChange={(e) => setItemForm({ ...itemForm, buyerName: e.target.value })}
                  placeholder="e.g. Ramesh Sharma"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-purchase-cost">Purchase Cost / Unit (₹)</Label>
                <NumericInput
                  id="item-purchase-cost"
                  allowDecimal
                  maxDecimals={2}
                  placeholder="250"
                  value={itemForm.unitPurchaseCost}
                  onValueChange={(value) => {
                    const nextTotal = recalcPurchaseTotal(itemForm.initialStock, value);
                    setItemForm((prev) => ({
                      ...prev,
                      unitPurchaseCost: value,
                      ...(nextTotal !== undefined ? { totalPurchaseAmount: nextTotal } : {}),
                    }));
                  }}
                />
              </div>
            </div>
            {!editingItem && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="item-purchase-total">Total Opening Purchase Amount (₹)</Label>
                  <NumericInput
                    id="item-purchase-total"
                    allowDecimal
                    maxDecimals={2}
                    placeholder="0"
                    value={itemForm.totalPurchaseAmount}
                    onValueChange={(value) => {
                      setTotalManuallyEdited(true);
                      setItemForm((prev) => ({ ...prev, totalPurchaseAmount: value }));
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-payment-mode">Purchase Payment Mode</Label>
                  <Select
                    value={itemForm.paymentMode}
                    onValueChange={(val) =>
                      setItemForm((prev) => ({ ...prev, paymentMode: val as ExpensePaymentMode }))
                    }
                  >
                    <SelectTrigger id="item-payment-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EXPENSE_PAYMENT_MODES.map((m) => (
                        <SelectItem key={m} value={m}>
                          {PAYMENT_MODE_LABEL_MAP.get(m) ?? m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-utr-no">UTR / Ref No. (Unique Check)</Label>
                  <Input
                    id="item-utr-no"
                    value={itemForm.utrNumber}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, utrNumber: e.target.value }))
                    }
                    placeholder="Optional UTR / Cheque No."
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
            <div className="flex items-start gap-2.5">
              <Checkbox
                id="item-issuable-toggle"
                checked={itemForm.isStudentIssuable}
                onChange={(e) =>
                  setItemForm({
                    ...itemForm,
                    isStudentIssuable: e.target.checked,
                    isPaidForStudent: e.target.checked ? itemForm.isPaidForStudent : false,
                  })
                }
                className="mt-0.5"
              />
              <div className="space-y-0.5 text-xs">
                <Label htmlFor="item-issuable-toggle" className="cursor-pointer font-semibold">
                  Issuable to Students
                </Label>
                <p className="text-muted-foreground">
                  Enable for study books, uniforms, bags, modules, or accessories distributed to learners.
                </p>
              </div>
            </div>

            {itemForm.isStudentIssuable && (
              <div className="flex items-start gap-2.5 border-t border-border/70 pt-3">
                <Checkbox
                  id="item-paid-toggle"
                  checked={itemForm.isPaidForStudent}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, isPaidForStudent: e.target.checked })
                  }
                  className="mt-0.5"
                />
                <div className="space-y-0.5 text-xs">
                  <Label htmlFor="item-paid-toggle" className="cursor-pointer font-semibold">
                    Paid Item by Default (Auto-bill student Fee Ledger on issue)
                  </Label>
                  <p className="text-muted-foreground">
                    First-time Admission Kit entitlements remain free automatically; repeat issues bill standard unit price.
                  </p>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saveItemMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saveItemMutation.isPending}>
              {saveItemMutation.isPending
                ? 'Saving…'
                : editingItem
                  ? 'Save Changes'
                  : 'Create Item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
