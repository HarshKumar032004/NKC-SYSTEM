'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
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

export interface ReceiptToEdit {
  id: string;
  receiptNumber: string;
}

export function EditReceiptNumberDialog({
  receipt,
  studentId,
  onClose,
}: {
  receipt: ReceiptToEdit | null;
  studentId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [receiptNoInput, setReceiptNoInput] = useState('');

  useEffect(() => {
    if (!receipt) return;
    setReceiptNoInput(receipt.receiptNumber);
  }, [receipt]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!receipt) return;
      await apiClient.patch(`/fees/receipts/${receipt.id}/number`, {
        receiptNumber: receiptNoInput.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Receipt number updated.');
      queryClient.invalidateQueries({ queryKey: ['student-ledger', studentId] });
      queryClient.invalidateQueries({ queryKey: ['next-receipt-number'] });
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update receipt number.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptNoInput.trim()) {
      toast.error('Receipt number cannot be empty.');
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={Boolean(receipt)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" aria-hidden="true" />
            Edit Receipt Number
          </DialogTitle>
          <DialogDescription>
            Update the Money Receipt serial number. Sequence and permanent audit history stay synced.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="edit-rcpt-num">New Receipt Number *</Label>
            <Input
              id="edit-rcpt-num"
              className="numeric font-semibold"
              value={receiptNoInput}
              onChange={(e) => setReceiptNoInput(e.target.value)}
              required
            />
          </div>

          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={mutation.isPending}>
              Save Receipt No.
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
