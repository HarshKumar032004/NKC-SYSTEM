'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
  const [restockRemarks, setRestockRemarks] = useState('');
  const [restockErrors, setRestockErrors] = useState<{ itemId?: string; quantity?: string }>({});

  useEffect(() => {
    if (!isOpen) return;
    setRestockItemId(initialItem?.id ?? inventory.at(0)?.id ?? '');
    setRestockQty('10');
    setRestockRemarks('');
    setRestockErrors({});
  }, [isOpen, initialItem, inventory]);

  const restockMutation = useMutation({
    mutationFn: async (payload: { itemId: string; quantity: number; remarks?: string }) => {
      const { itemId, ...body } = payload;
      const { data } = await apiClient.post(`/operations/inventory/${itemId}/restock`, body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory', activeBranchId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances', activeBranchId] });
      toast.success('Stock replenished and logged.');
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
    setRestockErrors({});
    restockMutation.mutate({
      itemId: restockItemId,
      quantity: parsedQuantity,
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Replenish Stock</DialogTitle>
          <DialogDescription>
            Add newly received units to existing catalog stock levels.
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
              }}
            />
            {restockErrors.quantity && (
              <p className="text-xs font-medium text-destructive">{restockErrors.quantity}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="restock-remarks">Supplier / PO Note (Optional)</Label>
            <Input
              id="restock-remarks"
              value={restockRemarks}
              onChange={(e) => setRestockRemarks(e.target.value)}
              placeholder="e.g. Vendor invoice #PO-402"
            />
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
              {restockMutation.isPending ? 'Adding Stock…' : 'Add Stock'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
