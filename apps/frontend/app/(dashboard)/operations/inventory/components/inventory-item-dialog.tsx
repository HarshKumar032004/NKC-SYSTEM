'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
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
    sku: string;
    unit: string;
    price: string;
    minStockThreshold: string;
    initialStock: string;
    isStudentIssuable: boolean;
    isPaidForStudent: boolean;
  }>({
    name: '',
    category: 'STUDY_MATERIAL',
    sku: '',
    unit: 'pcs',
    price: '0',
    minStockThreshold: '10',
    initialStock: '0',
    isStudentIssuable: true,
    isPaidForStudent: false,
  });
  const [itemErrors, setItemErrors] = useState<{
    name?: string;
    sku?: string;
    price?: string;
    initialStock?: string;
    minStockThreshold?: string;
  }>({});

  useEffect(() => {
    if (!isOpen) return;
    if (editingItem) {
      const pricePaise = editingItem.price || 0;
      setItemForm({
        name: editingItem.name,
        category: (INVENTORY_CATEGORIES.includes(editingItem.category as InventoryCategory)
          ? editingItem.category
          : 'OTHER') as InventoryCategory,
        sku: editingItem.sku,
        unit: editingItem.unit || 'pcs',
        price: (pricePaise / 100).toFixed(pricePaise % 100 === 0 ? 0 : 2),
        minStockThreshold: String(editingItem.minStockThreshold),
        initialStock: String(editingItem.stockQuantity),
        isStudentIssuable: Boolean(editingItem.isStudentIssuable),
        isPaidForStudent: Boolean(editingItem.isPaidForStudent),
      });
    } else {
      setItemForm({
        name: '',
        category: 'STUDY_MATERIAL',
        sku: '',
        unit: 'pcs',
        price: '0',
        minStockThreshold: '10',
        initialStock: '0',
        isStudentIssuable: true,
        isPaidForStudent: false,
      });
    }
    setItemErrors({});
  }, [isOpen, editingItem]);

  const saveItemMutation = useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      category: InventoryCategory;
      sku: string;
      unit: string;
      price: number;
      minStockThreshold: number;
      initialStock?: number;
      isStudentIssuable: boolean;
      isPaidForStudent: boolean;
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
      sku?: string;
      price?: string;
      initialStock?: string;
      minStockThreshold?: string;
    } = {};

    const trimmedName = itemForm.name.trim();
    const trimmedSku = itemForm.sku.trim().toUpperCase();
    const parsedPriceRupees = Number.parseFloat(itemForm.price || '0');
    const parsedInitialStock = Number(itemForm.initialStock || '0');
    const parsedMinThreshold = Number(itemForm.minStockThreshold || '0');

    if (trimmedName.length < 2) {
      errors.name = 'Item name must be at least 2 characters.';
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
      sku: trimmedSku,
      unit: itemForm.unit.trim() || 'pcs',
      price: Math.round(parsedPriceRupees * 100),
      ...(!editingItem ? { initialStock: parsedInitialStock } : {}),
      minStockThreshold: parsedMinThreshold,
      isStudentIssuable: itemForm.isStudentIssuable,
      isPaidForStudent: itemForm.isStudentIssuable ? itemForm.isPaidForStudent : false,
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
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}</DialogTitle>
          <DialogDescription>
            Configure SKU pricing, unit of measure, and student fee auto-billing policy.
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
                onValueChange={(value) =>
                  setItemForm({ ...itemForm, category: value as InventoryCategory })
                }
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
                Unit Price (₹) <span className="text-destructive">*</span>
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
                    setItemForm({ ...itemForm, initialStock: value });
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
                  Enable for study books, uniforms, lab kits, or ID accessories distributed to learners.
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
                    Paid Item (Auto-bill student Fee Ledger on issue)
                  </Label>
                  <p className="text-muted-foreground">
                    When enabled, issuing this item to a student automatically posts an Inventory Charge fee installment.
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
