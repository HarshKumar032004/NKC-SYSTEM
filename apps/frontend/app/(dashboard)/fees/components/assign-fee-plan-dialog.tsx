'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calendar, Percent, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { previewFeePlanClient } from '@/lib/formatters/fee-calculator';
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

export interface FeeStructureOption {
  id: string;
  name: string;
  totalAmount: number;
  tuitionAmount?: number;
  hostelAmount?: number;
  hostelAcFee?: number;
  hostelNonAcFee?: number;
  messAmount?: number;
  laundryFee?: number;
  otherAmount?: number;
  admissionTuitionAmount?: number;
  admissionHostelAmount?: number;
  admissionMessAmount?: number;
  admissionOtherAmount?: number;
  defaultInstallments?: number;
  installmentIntervalDays?: number;
  sessionId?: string | null;
  batchId?: string | null;
  session?: { id: string; name: string } | null;
}

export interface StudentOptionForPlan {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  isHosteler?: boolean;
  hostelRoomType?: 'AC' | 'NON_AC' | null;
  hasLaundry?: boolean;
  discountPercent?: number | string | null;
  sessionId?: string | null;
  enrollments?: Array<{
    batchId?: string | null;
    batch?: { id: string; name: string } | null;
  }>;
}

interface AssignFeePlanDialogProps {
  isOpen: boolean;
  onClose: () => void;
  student?: StudentOptionForPlan | null;
  studentsList?: StudentOptionForPlan[];
  feeStructures: FeeStructureOption[];
}

export function AssignFeePlanDialog({
  isOpen,
  onClose,
  student,
  studentsList = [],
  feeStructures,
}: AssignFeePlanDialogProps) {
  const queryClient = useQueryClient();

  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedStructureId, setSelectedStructureId] = useState('');
  const [isHosteler, setIsHosteler] = useState(false);
  const [hostelRoomType, setHostelRoomType] = useState<'AC' | 'NON_AC'>('NON_AC');
  const [hasLaundry, setHasLaundry] = useState(false);
  const [discountStr, setDiscountStr] = useState('0');
  const [installmentsStr, setInstallmentsStr] = useState('1');
  const [intervalDaysStr, setIntervalDaysStr] = useState('30');
  const [firstDueDate, setFirstDueDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [replaceUnpaid, setReplaceUnpaid] = useState(false);

  const activeStudent = useMemo(
    () => student ?? studentsList.find((s) => s.id === selectedStudentId) ?? null,
    [student, studentsList, selectedStudentId],
  );

  const selectableStructures = useMemo(
    () =>
      feeStructures.filter(
        (fs) => fs.name !== 'Inventory & Materials',
      ),
    [feeStructures],
  );

  const selectedStructure = useMemo(
    () => selectableStructures.find((fs) => fs.id === selectedStructureId) ?? null,
    [selectableStructures, selectedStructureId],
  );

  useEffect(() => {
    if (!isOpen) return;
    const targetStudent = student ?? studentsList[0] ?? null;
    setSelectedStudentId(targetStudent?.id ?? '');
    setIsHosteler(Boolean(targetStudent?.isHosteler));
    setHostelRoomType(targetStudent?.hostelRoomType === 'AC' ? 'AC' : 'NON_AC');
    setHasLaundry(Boolean(targetStudent?.hasLaundry));
    const discNum = Number(targetStudent?.discountPercent ?? 0);
    setDiscountStr(Number.isFinite(discNum) ? String(discNum) : '0');

    const targetBatchId =
      targetStudent?.enrollments?.[0]?.batchId ??
      targetStudent?.enrollments?.[0]?.batch?.id ??
      null;
    const firstStruct =
      selectableStructures.find(
        (fs) =>
          (!targetStudent?.sessionId || !fs.sessionId || fs.sessionId === targetStudent.sessionId) &&
          (!targetBatchId || !fs.batchId || fs.batchId === targetBatchId),
      ) ??
      selectableStructures.find(
        (fs) => !targetStudent?.sessionId || !fs.sessionId || fs.sessionId === targetStudent.sessionId,
      ) ??
      selectableStructures[0] ??
      null;
    setSelectedStructureId(firstStruct?.id ?? '');
    setInstallmentsStr(String(firstStruct?.defaultInstallments ?? 1));
    setIntervalDaysStr(String(firstStruct?.installmentIntervalDays ?? 30));
    setFirstDueDate(new Date().toISOString().slice(0, 10));
    setReplaceUnpaid(false);
  }, [isOpen, student, studentsList, selectableStructures]);

  const handleSelectStructure = (structureId: string) => {
    setSelectedStructureId(structureId);
    const match = selectableStructures.find((fs) => fs.id === structureId);
    if (match) {
      setInstallmentsStr(String(match.defaultInstallments ?? 1));
      setIntervalDaysStr(String(match.installmentIntervalDays ?? 30));
    }
  };

  const handleSelectStudent = (stuId: string) => {
    setSelectedStudentId(stuId);
    const match = studentsList.find((s) => s.id === stuId);
    if (match) {
      setIsHosteler(Boolean(match.isHosteler));
      setHostelRoomType(match.hostelRoomType === 'AC' ? 'AC' : 'NON_AC');
      setHasLaundry(Boolean(match.hasLaundry));
      const discNum = Number(match.discountPercent ?? 0);
      setDiscountStr(Number.isFinite(discNum) ? String(discNum) : '0');
    }
  };

  const previewPlan = useMemo(() => {
    if (!selectedStructure) return null;
    const tuitionBase =
      (selectedStructure.tuitionAmount ?? 0) > 0 ||
      (selectedStructure.hostelAmount ?? 0) > 0 ||
      (selectedStructure.messAmount ?? 0) > 0 ||
      (selectedStructure.otherAmount ?? 0) > 0
        ? selectedStructure.tuitionAmount ?? 0
        : selectedStructure.totalAmount;
    const parsedDisc = Number.parseFloat(discountStr || '0');
    const parsedCount = Number.parseInt(installmentsStr || '1', 10);
    const parsedInterval = Number.parseInt(intervalDaysStr || '30', 10);
    return previewFeePlanClient({
      tuitionAmount: tuitionBase,
      hostelAmount: selectedStructure.hostelAmount ?? 0,
      hostelAcFee: selectedStructure.hostelAcFee ?? 0,
      hostelNonAcFee: selectedStructure.hostelNonAcFee ?? 0,
      hostelRoomType: isHosteler ? hostelRoomType : null,
      messAmount: selectedStructure.messAmount ?? 0,
      laundryFee: selectedStructure.laundryFee ?? 0,
      hasLaundry: isHosteler ? hasLaundry : false,
      otherAmount: selectedStructure.otherAmount ?? 0,
      isHosteler,
      discountPercent: Number.isFinite(parsedDisc) ? parsedDisc : 0,
      installmentsCount: Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 1,
      intervalDays: Number.isFinite(parsedInterval) && parsedInterval > 0 ? parsedInterval : 30,
      firstDueDate: firstDueDate ? new Date(`${firstDueDate}T00:00:00.000Z`) : new Date(),
    });
  }, [
    selectedStructure,
    isHosteler,
    hostelRoomType,
    hasLaundry,
    discountStr,
    installmentsStr,
    intervalDaysStr,
    firstDueDate,
  ]);

  const assignMutation = useMutation({
    mutationFn: async () => {
      const targetId = activeStudent?.id;
      if (!targetId) throw new Error('Select a student');
      if (!selectedStructureId) throw new Error('Select a fee structure');
      const discount = Number.parseFloat(discountStr || '0');
      const installmentsCount = Number.parseInt(installmentsStr || '1', 10);
      const intervalDays = Number.parseInt(intervalDaysStr || '30', 10);

      const res = await apiClient.post('/fees/assign-plan', {
        studentId: targetId,
        feeStructureId: selectedStructureId,
        isHosteler,
        ...(isHosteler ? { hostelRoomType, hasLaundry } : { hostelRoomType: null, hasLaundry: false }),
        discountPercent: Number.isFinite(discount) ? Math.min(100, Math.max(0, discount)) : 0,
        installmentsCount: Math.min(12, Math.max(1, Number.isFinite(installmentsCount) ? installmentsCount : 1)),
        intervalDays: Math.min(365, Math.max(1, Number.isFinite(intervalDays) ? intervalDays : 30)),
        firstDueDate: firstDueDate || undefined,
        replaceUnpaid,
      });
      return res.data as { installmentsCreated: number };
    },
    onSuccess: (data) => {
      toast.success(
        `Fee plan assigned (${data.installmentsCreated} installment${data.installmentsCreated === 1 ? '' : 's'} generated).`,
      );
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      if (activeStudent?.id) {
        queryClient.invalidateQueries({ queryKey: ['student-ledger', activeStudent.id] });
        queryClient.invalidateQueries({ queryKey: ['student', activeStudent.id] });
      }
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to assign fee plan.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const disc = Number.parseFloat(discountStr || '0');
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) {
      toast.error('Discount percentage must be between 0% and 100%.');
      return;
    }
    const cnt = Number.parseInt(installmentsStr || '1', 10);
    if (!Number.isFinite(cnt) || cnt < 1 || cnt > 12) {
      toast.error('Installment count must be between 1 and 12.');
      return;
    }
    assignMutation.mutate();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !assignMutation.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            Assign Smart Fee Plan
          </DialogTitle>
          <DialogDescription>
            Configure tuition, boarding accommodation, percentage discount, and due-dated installments.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {!student && (
            <div className="space-y-2">
              <Label htmlFor="plan-student">
                Student <span className="text-destructive">*</span>
              </Label>
              <Select value={selectedStudentId} onValueChange={handleSelectStudent}>
                <SelectTrigger id="plan-student">
                  <SelectValue placeholder="Select student" />
                </SelectTrigger>
                <SelectContent>
                  {studentsList.map((stu) => (
                    <SelectItem key={stu.id} value={stu.id}>
                      {stu.firstName} {stu.lastName}
                      {stu.enrollmentNumber ? ` (${stu.enrollmentNumber})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {student && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm">
              <div>
                <span className="font-semibold text-foreground">
                  {student.firstName} {student.lastName}
                </span>
                {student.enrollmentNumber && (
                  <span className="numeric ml-2 text-xs text-muted-foreground">
                    {student.enrollmentNumber}
                  </span>
                )}
              </div>
              <Badge variant={isHosteler ? 'info' : 'secondary'}>
                {isHosteler ? 'Hosteler Plan' : 'Day Scholar Plan'}
              </Badge>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="plan-structure">
              Fee Structure Template <span className="text-destructive">*</span>
            </Label>
            <Select value={selectedStructureId} onValueChange={handleSelectStructure}>
              <SelectTrigger id="plan-structure">
                <SelectValue placeholder="Choose fee template" />
              </SelectTrigger>
              <SelectContent>
                {selectableStructures.map((fs) => (
                  <SelectItem key={fs.id} value={fs.id}>
                    {fs.name}
                    {fs.session?.name ? ` · ${fs.session.name}` : ''} (
                    {formatCurrencyFromPaise(fs.totalAmount)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
              <Checkbox
                id="plan-hosteler"
                checked={isHosteler}
                onChange={(e) => setIsHosteler(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <Label htmlFor="plan-hosteler" className="cursor-pointer font-medium">
                  Include Hostel &amp; Mess Fees
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Turn off for day scholars so hostel and mess charges are excluded.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
              <Checkbox
                id="plan-replace"
                checked={replaceUnpaid}
                onChange={(e) => setReplaceUnpaid(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <Label htmlFor="plan-replace" className="cursor-pointer font-medium">
                  Replace Unpaid Tuition Plan
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Replaces existing unpaid plan installments (preserves inventory bills).
                </p>
              </div>
            </div>
          </div>

          {isHosteler && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-primary/25 bg-primary-subtle/25 p-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="plan-room-type">Hostel Room Type (#5)</Label>
                <Select
                  value={hostelRoomType}
                  onValueChange={(v) => setHostelRoomType(v as 'AC' | 'NON_AC')}
                >
                  <SelectTrigger id="plan-room-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AC">AC Room</SelectItem>
                    <SelectItem value="NON_AC">Non-AC Room</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
                <Checkbox
                  id="plan-laundry"
                  checked={hasLaundry}
                  onChange={(e) => setHasLaundry(e.target.checked)}
                />
                <div>
                  <Label htmlFor="plan-laundry" className="cursor-pointer font-medium">
                    Include Laundry Service (Amenities)
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Adds configured laundry fee without tuition discount.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="plan-discount" title="Applies strictly to Tuition Fee only">
                Tuition Rebate (%)
              </Label>
              <div className="relative">
                <NumericInput
                  id="plan-discount"
                  allowDecimal
                  maxDecimals={2}
                  value={discountStr}
                  onValueChange={setDiscountStr}
                  placeholder="0"
                />
                <Percent
                  className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              <p className="text-[10px] leading-tight text-muted-foreground">
                Tuition fee only
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-installments">Installments</Label>
              <NumericInput
                id="plan-installments"
                value={installmentsStr}
                onValueChange={setInstallmentsStr}
                placeholder="1"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-interval">Interval (days)</Label>
              <NumericInput
                id="plan-interval"
                value={intervalDaysStr}
                onValueChange={setIntervalDaysStr}
                placeholder="30"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-first-due">First Due Date</Label>
              <Input
                id="plan-first-due"
                type="date"
                value={firstDueDate}
                onChange={(e) => setFirstDueDate(e.target.value)}
                className="numeric"
              />
            </div>
          </div>

          {previewPlan && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5 text-xs">
                <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                  Live Schedule Preview
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    Gross:{' '}
                    <strong className="numeric text-foreground">
                      {formatCurrencyFromPaise(previewPlan.grossTotal)}
                    </strong>
                  </span>
                  {previewPlan.discountAmount > 0 && (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Tuition Rebate ({previewPlan.discountPercent}% off Tuition):{' '}
                      <strong className="numeric">
                        -{formatCurrencyFromPaise(previewPlan.discountAmount)}
                      </strong>
                    </span>
                  )}
                  <span>
                    Net Payable:{' '}
                    <strong className="numeric text-primary">
                      {formatCurrencyFromPaise(previewPlan.netTotal)}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">Tuition</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(previewPlan.tuitionTotal)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">Hostel</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(previewPlan.hostelTotal)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">Mess</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(previewPlan.messTotal)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">Other</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(previewPlan.otherTotal)}
                  </div>
                </div>
              </div>

              {previewPlan.installments.length > 0 && (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {previewPlan.installments.map((inst) => (
                    <div
                      key={inst.installmentNumber}
                      className="flex items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-1.5 text-xs"
                    >
                      <span className="font-medium text-foreground">
                        Installment {inst.installmentNumber} of {inst.totalInstallments}
                      </span>
                      <span className="numeric flex items-center gap-1 text-muted-foreground">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        {inst.dueDate.toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })}
                      </span>
                      <span className="numeric font-semibold text-foreground">
                        {formatCurrencyFromPaise(inst.amountDue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={assignMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={assignMutation.isPending}
              disabled={!activeStudent || !selectedStructureId}
            >
              {assignMutation.isPending ? 'Assigning Plan…' : 'Assign Fee Plan'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
