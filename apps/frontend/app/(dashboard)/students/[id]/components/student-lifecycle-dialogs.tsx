'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useBatches } from '@/lib/hooks/use-batches';
import { StatusBadge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface StudentTransferDialogProps {
  studentId: string;
  isOpen: boolean;
  onClose: () => void;
  activeBatchId?: string | null;
  activeBatchName?: string | null;
}

export function StudentTransferDialog({
  studentId,
  isOpen,
  onClose,
  activeBatchId,
  activeBatchName,
}: StudentTransferDialogProps) {
  const queryClient = useQueryClient();
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [transferRemarks, setTransferRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { batches } = useBatches({ enabled: isOpen });

  useEffect(() => {
    if (!isOpen) return;
    setSelectedBatchId('');
    setTransferRemarks('');
  }, [isOpen]);

  const handleSubmit = async () => {
    if (!selectedBatchId) {
      toast.error('Please select a target batch');
      return;
    }
    try {
      setIsSubmitting(true);
      await apiClient.post(`/students/${studentId}/transfer-batch`, {
        targetBatchId: selectedBatchId,
        remarks: transferRemarks.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['student', studentId] });
      toast.success('Student transferred to batch.');
      onClose();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to transfer batch.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
    >
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5 text-primary" aria-hidden="true" />
            Transfer Batch
          </DialogTitle>
          <DialogDescription>
            Transfer student to an active batch in the current branch. Previous active enrollment
            will be marked as Transferred.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-3">
            <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Current Active Batch
            </Label>
            <p className="text-sm font-semibold text-foreground">
              {activeBatchName || 'No active batch'}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="target-batch">Select Target Batch</Label>
            <Select value={selectedBatchId} onValueChange={setSelectedBatchId}>
              <SelectTrigger id="target-batch" className="w-full">
                <SelectValue placeholder="Choose a batch..." />
              </SelectTrigger>
              <SelectContent>
                {batches
                  .filter((b) => b.id !== activeBatchId)
                  .map((batch) => (
                    <SelectItem key={batch.id} value={batch.id}>
                      {batch.name} {batch.session?.name ? `(${batch.session.name})` : ''}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="transfer-remarks">Remarks (Optional)</Label>
            <Input
              id="transfer-remarks"
              placeholder="Reason for transfer..."
              value={transferRemarks}
              onChange={(e) => setTransferRemarks(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!selectedBatchId || isSubmitting}
            isLoading={isSubmitting}
          >
            {isSubmitting ? 'Transferring…' : 'Confirm Transfer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface StudentStatusDialogProps {
  studentId: string;
  currentStatus: string;
  isOpen: boolean;
  onClose: () => void;
}

export function StudentStatusDialog({
  studentId,
  currentStatus,
  isOpen,
  onClose,
}: StudentStatusDialogProps) {
  const queryClient = useQueryClient();
  const [selectedStatus, setSelectedStatus] = useState(currentStatus);
  const [statusRemarks, setStatusRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedStatus(currentStatus);
    setStatusRemarks('');
  }, [isOpen, currentStatus]);

  const handleSubmit = async () => {
    if (!selectedStatus) {
      toast.error('Please select a status.');
      return;
    }
    try {
      setIsSubmitting(true);
      await apiClient.patch(`/students/${studentId}/status`, {
        status: selectedStatus,
        remarks: statusRemarks.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['student', studentId] });
      toast.success('Student status updated.');
      onClose();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to update student status.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
    >
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-warning" aria-hidden="true" />
            Change Student Status
          </DialogTitle>
          <DialogDescription>
            Update the student lifecycle status. Invoices, installments, and payment records remain
            permanently preserved.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Current Status
            </Label>
            <div>
              <StatusBadge status={currentStatus} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-status">New Status</Label>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger id="new-status" className="w-full">
                <SelectValue placeholder="Select new status..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ENROLLED">Enrolled (Active)</SelectItem>
                <SelectItem value="SUSPENDED">Suspended (Temporary halt)</SelectItem>
                <SelectItem value="ALUMNI">Alumni (Graduated)</SelectItem>
                <SelectItem value="WITHDRAWN">Withdrawn (Left institute)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Lifecycle effects:</p>
            {selectedStatus === 'SUSPENDED' && (
              <p>• Halts automated fee reminders. Active enrollments and invoices remain preserved.</p>
            )}
            {selectedStatus === 'WITHDRAWN' && (
              <p>• Cascades active enrollments to Dropped. Halts automated fee reminders. Financial ledger remains intact.</p>
            )}
            {selectedStatus === 'ALUMNI' && (
              <p>• Cascades active enrollments to Completed. Preserves all academic and financial history.</p>
            )}
            {selectedStatus === 'ENROLLED' && (
              <p>• Restores active student status. Historical dropped/completed enrollments remain intact; use Transfer Batch to assign a class.</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="status-remarks">Remarks (Optional)</Label>
            <Input
              id="status-remarks"
              placeholder="Reason for status change..."
              value={statusRemarks}
              onChange={(e) => setStatusRemarks(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!selectedStatus || selectedStatus === currentStatus || isSubmitting}
            isLoading={isSubmitting}
          >
            {isSubmitting ? 'Updating…' : 'Update Status'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
