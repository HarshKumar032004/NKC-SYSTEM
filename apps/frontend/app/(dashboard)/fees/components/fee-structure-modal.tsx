'use client';

import { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { formatRupeeInputFromPaise, previewFeePlanClient } from '@/lib/formatters/fee-calculator';
import type { AcademicSessionRecord } from '@/lib/hooks/use-academic-sessions';
import type { BatchOptionRecord } from '@/lib/hooks/use-batches';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface FeeStructureModalItem {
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
  batchId?: string | null;
  isArchived: boolean;
  sessionId?: string | null;
}

const parseOptionalRupeesToPaise = (value?: string): number => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return 0;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
};

const feeStructureSchema = z
  .object({
    batchId: z.string().optional(),
    sessionId: z.string().uuid('Academic session is required'),
    name: z.string().trim().min(2, 'Template name must be at least 2 characters'),
    tuitionAmount: z.string().trim().optional(),
    hostelAmount: z.string().trim().optional(),
    hostelAcFee: z.string().trim().optional(),
    hostelNonAcFee: z.string().trim().optional(),
    messAmount: z.string().trim().optional(),
    laundryFee: z.string().trim().optional(),
    otherAmount: z.string().trim().optional(),
    admissionTuitionAmount: z.string().trim().optional(),
    admissionHostelAmount: z.string().trim().optional(),
    admissionMessAmount: z.string().trim().optional(),
    admissionOtherAmount: z.string().trim().optional(),
    defaultInstallments: z
      .string()
      .trim()
      .refine((v) => {
        const n = Number.parseInt(v || '1', 10);
        return Number.isFinite(n) && n >= 1 && n <= 12;
      }, 'Installments must be between 1 and 12'),
    installmentIntervalDays: z
      .string()
      .trim()
      .refine((v) => {
        const n = Number.parseInt(v || '30', 10);
        return Number.isFinite(n) && n >= 1 && n <= 365;
      }, 'Interval must be between 1 and 365 days'),
  })
  .refine(
    (vals) =>
      parseOptionalRupeesToPaise(vals.tuitionAmount) +
        parseOptionalRupeesToPaise(vals.hostelAmount) +
        parseOptionalRupeesToPaise(vals.hostelAcFee) +
        parseOptionalRupeesToPaise(vals.hostelNonAcFee) +
        parseOptionalRupeesToPaise(vals.messAmount) +
        parseOptionalRupeesToPaise(vals.laundryFee) +
        parseOptionalRupeesToPaise(vals.otherAmount) +
        parseOptionalRupeesToPaise(vals.admissionTuitionAmount) +
        parseOptionalRupeesToPaise(vals.admissionHostelAmount) +
        parseOptionalRupeesToPaise(vals.admissionMessAmount) +
        parseOptionalRupeesToPaise(vals.admissionOtherAmount) >
      0,
    {
      message: 'Regular or admission-time total fee must be greater than ₹0',
      path: ['tuitionAmount'],
    },
  );

type FeeStructureFormValues = z.infer<typeof feeStructureSchema>;

interface FeeStructureModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingStructure: FeeStructureModalItem | null;
  sessions: AcademicSessionRecord[];
  currentSessionId?: string;
  sessionFilter: string;
  batches: BatchOptionRecord[];
}

export function FeeStructureModal({
  isOpen,
  onClose,
  editingStructure,
  sessions,
  currentSessionId,
  sessionFilter,
  batches,
}: FeeStructureModalProps) {
  const queryClient = useQueryClient();
  const [nameAutoSuggested, setNameAutoSuggested] = useState(true);

  const form = useForm<FeeStructureFormValues>({
    resolver: zodResolver(feeStructureSchema),
    defaultValues: {
      batchId: '',
      sessionId: '',
      name: '',
      tuitionAmount: '',
      hostelAmount: '0',
      hostelAcFee: '0',
      hostelNonAcFee: '0',
      messAmount: '0',
      laundryFee: '0',
      otherAmount: '0',
      admissionTuitionAmount: '0',
      admissionHostelAmount: '0',
      admissionMessAmount: '0',
      admissionOtherAmount: '0',
      defaultInstallments: '1',
      installmentIntervalDays: '30',
    },
  });

  const watchedSessionId = useWatch({ control: form.control, name: 'sessionId' });
  const watchedTuition = useWatch({ control: form.control, name: 'tuitionAmount' });
  const watchedHostel = useWatch({ control: form.control, name: 'hostelAmount' });
  const watchedHostelAc = useWatch({ control: form.control, name: 'hostelAcFee' });
  const watchedHostelNonAc = useWatch({ control: form.control, name: 'hostelNonAcFee' });
  const watchedMess = useWatch({ control: form.control, name: 'messAmount' });
  const watchedLaundry = useWatch({ control: form.control, name: 'laundryFee' });
  const watchedOther = useWatch({ control: form.control, name: 'otherAmount' });
  const watchedAdmTuition = useWatch({ control: form.control, name: 'admissionTuitionAmount' });
  const watchedAdmHostel = useWatch({ control: form.control, name: 'admissionHostelAmount' });
  const watchedAdmMess = useWatch({ control: form.control, name: 'admissionMessAmount' });
  const watchedAdmOther = useWatch({ control: form.control, name: 'admissionOtherAmount' });
  const watchedInstallments = useWatch({ control: form.control, name: 'defaultInstallments' });

  useEffect(() => {
    if (!isOpen) return;
    if (editingStructure) {
      setNameAutoSuggested(false);
      const tuitionVal =
        (editingStructure.tuitionAmount ?? 0) > 0 ||
        (editingStructure.hostelAmount ?? 0) > 0 ||
        (editingStructure.messAmount ?? 0) > 0 ||
        (editingStructure.otherAmount ?? 0) > 0
          ? editingStructure.tuitionAmount ?? 0
          : editingStructure.totalAmount;
      form.reset({
        batchId: editingStructure.batchId || '',
        sessionId: editingStructure.sessionId || currentSessionId || sessions[0]?.id || '',
        name: editingStructure.name,
        tuitionAmount: formatRupeeInputFromPaise(tuitionVal),
        hostelAmount: formatRupeeInputFromPaise(editingStructure.hostelAmount ?? 0),
        hostelAcFee: formatRupeeInputFromPaise(editingStructure.hostelAcFee ?? 0),
        hostelNonAcFee: formatRupeeInputFromPaise(editingStructure.hostelNonAcFee ?? 0),
        messAmount: formatRupeeInputFromPaise(editingStructure.messAmount ?? 0),
        laundryFee: formatRupeeInputFromPaise(editingStructure.laundryFee ?? 0),
        otherAmount: formatRupeeInputFromPaise(editingStructure.otherAmount ?? 0),
        admissionTuitionAmount: formatRupeeInputFromPaise(
          editingStructure.admissionTuitionAmount ?? 0,
        ),
        admissionHostelAmount: formatRupeeInputFromPaise(
          editingStructure.admissionHostelAmount ?? 0,
        ),
        admissionMessAmount: formatRupeeInputFromPaise(
          editingStructure.admissionMessAmount ?? 0,
        ),
        admissionOtherAmount: formatRupeeInputFromPaise(
          editingStructure.admissionOtherAmount ?? 0,
        ),
        defaultInstallments: String(editingStructure.defaultInstallments ?? 1),
        installmentIntervalDays: String(editingStructure.installmentIntervalDays ?? 30),
      });
    } else {
      setNameAutoSuggested(true);
      form.reset({
        batchId: '',
        sessionId:
          sessionFilter !== 'ALL' ? sessionFilter : currentSessionId ?? sessions[0]?.id ?? '',
        name: '',
        tuitionAmount: '',
        hostelAmount: '0',
        hostelAcFee: '0',
        hostelNonAcFee: '0',
        messAmount: '0',
        laundryFee: '0',
        otherAmount: '0',
        admissionTuitionAmount: '0',
        admissionHostelAmount: '0',
        admissionMessAmount: '0',
        admissionOtherAmount: '0',
        defaultInstallments: '1',
        installmentIntervalDays: '30',
      });
    }
  }, [isOpen, editingStructure, currentSessionId, sessions, sessionFilter, form]);

  const filteredBatchesForModal = useMemo(
    () =>
      batches.filter(
        (b) => !watchedSessionId || !b.sessionId || b.sessionId === watchedSessionId,
      ),
    [batches, watchedSessionId],
  );

  const structurePlanPreview = useMemo(() => {
    const tuitionPaise = parseOptionalRupeesToPaise(watchedTuition);
    const hostelPaise = parseOptionalRupeesToPaise(watchedHostel);
    const hostelAcPaise = parseOptionalRupeesToPaise(watchedHostelAc);
    const hostelNonAcPaise = parseOptionalRupeesToPaise(watchedHostelNonAc);
    const messPaise = parseOptionalRupeesToPaise(watchedMess);
    const laundryPaise = parseOptionalRupeesToPaise(watchedLaundry);
    const otherPaise = parseOptionalRupeesToPaise(watchedOther);
    const count = Math.min(12, Math.max(1, Number.parseInt(watchedInstallments || '1', 10) || 1));

    const dayScholar = previewFeePlanClient({
      tuitionAmount: tuitionPaise,
      hostelAmount: hostelPaise,
      messAmount: messPaise,
      otherAmount: otherPaise,
      isHosteler: false,
      installmentsCount: count,
    });
    const hosteler = previewFeePlanClient({
      tuitionAmount: tuitionPaise,
      hostelAmount: hostelPaise,
      hostelAcFee: hostelAcPaise,
      hostelNonAcFee: hostelNonAcPaise,
      hostelRoomType: hostelAcPaise > 0 ? 'AC' : 'NON_AC',
      messAmount: messPaise,
      laundryFee: laundryPaise,
      hasLaundry: laundryPaise > 0,
      otherAmount: otherPaise,
      isHosteler: true,
      installmentsCount: count,
    });
    const admT = parseOptionalRupeesToPaise(watchedAdmTuition);
    const admH = parseOptionalRupeesToPaise(watchedAdmHostel);
    const admM = parseOptionalRupeesToPaise(watchedAdmMess);
    const admO = parseOptionalRupeesToPaise(watchedAdmOther);
    const admissionDayScholarTotal = admT + admO;
    const admissionHostelerTotal = admT + admH + admM + admO;
    return { dayScholar, hosteler, admissionDayScholarTotal, admissionHostelerTotal };
  }, [
    watchedTuition,
    watchedHostel,
    watchedHostelAc,
    watchedHostelNonAc,
    watchedMess,
    watchedLaundry,
    watchedOther,
    watchedAdmTuition,
    watchedAdmHostel,
    watchedAdmMess,
    watchedAdmOther,
    watchedInstallments,
  ]);

  const saveStructureMutation = useMutation({
    mutationFn: async (payload: {
      id?: string;
      name: string;
      tuitionAmount: number;
      hostelAmount: number;
      hostelAcFee: number;
      hostelNonAcFee: number;
      messAmount: number;
      laundryFee: number;
      otherAmount: number;
      admissionTuitionAmount: number;
      admissionHostelAmount: number;
      admissionMessAmount: number;
      admissionOtherAmount: number;
      defaultInstallments: number;
      installmentIntervalDays: number;
      batchId?: string | null;
      sessionId: string;
    }) => {
      const { id, ...body } = payload;
      if (id) {
        await apiClient.patch(`/fees/structures/${id}`, body);
      } else {
        await apiClient.post('/fees/structures', body);
      }
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['fees-structures'] });
      toast.success(vars.id ? 'Fee structure updated.' : 'Fee structure created.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save fee structure.'));
    },
  });

  const handleSubmit = (values: FeeStructureFormValues) => {
    const cleanBatchId =
      values.batchId && values.batchId !== '__NONE__' ? values.batchId : null;

    saveStructureMutation.mutate({
      ...(editingStructure ? { id: editingStructure.id } : {}),
      name: values.name.trim(),
      tuitionAmount: parseOptionalRupeesToPaise(values.tuitionAmount),
      hostelAmount: parseOptionalRupeesToPaise(values.hostelAmount),
      hostelAcFee: parseOptionalRupeesToPaise(values.hostelAcFee),
      hostelNonAcFee: parseOptionalRupeesToPaise(values.hostelNonAcFee),
      messAmount: parseOptionalRupeesToPaise(values.messAmount),
      laundryFee: parseOptionalRupeesToPaise(values.laundryFee),
      otherAmount: parseOptionalRupeesToPaise(values.otherAmount),
      admissionTuitionAmount: parseOptionalRupeesToPaise(values.admissionTuitionAmount),
      admissionHostelAmount: parseOptionalRupeesToPaise(values.admissionHostelAmount),
      admissionMessAmount: parseOptionalRupeesToPaise(values.admissionMessAmount),
      admissionOtherAmount: parseOptionalRupeesToPaise(values.admissionOtherAmount),
      defaultInstallments: Number.parseInt(values.defaultInstallments || '1', 10) || 1,
      installmentIntervalDays:
        Number.parseInt(values.installmentIntervalDays || '30', 10) || 30,
      batchId: cleanBatchId,
      sessionId: values.sessionId,
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] w-[95vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {editingStructure ? 'Edit Fee Structure' : 'Create Fee Structure'}
          </DialogTitle>
          <DialogDescription>
            Configure tuition, Hostel AC/Non-AC tiers, mess, laundry, and installment cadence scoped to a session &amp; batch.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 pt-2">

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="sessionId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Academic Session <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(value) => {
                        field.onChange(value);
                        form.setValue('batchId', '');
                      }}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select session" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {sessions.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            <span className="numeric">{s.name}</span>
                            {s.isCurrent ? ' (Current)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="batchId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Batch (Optional)</FormLabel>
                    <Select
                      value={field.value || '__NONE__'}
                      onValueChange={(value) => {
                        const normalized = value === '__NONE__' ? '' : value;
                        field.onChange(normalized);
                        const selectedBatch = batches.find((b) => b.id === normalized);
                        if (selectedBatch && nameAutoSuggested) {
                          form.setValue('name', `${selectedBatch.name} Fee Plan`, {
                            shouldValidate: true,
                          });
                        }
                      }}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="All Batches" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__NONE__">All / General Batches</SelectItem>
                        {filteredBatchesForModal.map((batch) => (
                          <SelectItem key={batch.id} value={batch.id}>
                            {batch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Template Name <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. Class 12 JEE Annual Plan"
                      {...field}
                      onChange={(e) => {
                        setNameAutoSuggested(e.target.value.trim() === '');
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <FormField
                control={form.control}
                name="tuitionAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tuition Fee (₹)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="45000"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="hostelAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Hostel Fee (₹)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="0"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="messAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mess Fee (₹)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="0"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="otherAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Other / Lab (₹)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="0"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3.5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Hostel Room Tiers &amp; Optional Laundry Add-on (#5)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Applied automatically based on student Hostel Room Type (AC / Non-AC) &amp; Laundry preference (no tuition rebate deducted).
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FormField
                  control={form.control}
                  name="hostelAcFee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Hostel AC Fee (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="hostelNonAcFee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Hostel Non-AC Fee (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="laundryFee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Laundry Fee — Amenities (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Admission-Time Fee Breakdown (Upfront on Admission)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Optional admission/enrollment charges generated immediately on admission. Leave 0 if not applicable.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <FormField
                  control={form.control}
                  name="admissionTuitionAmount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Adm. Tuition (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="admissionHostelAmount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Adm. Hostel (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="admissionMessAmount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Adm. Mess (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="admissionOtherAmount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Adm. Other (₹)</FormLabel>
                      <FormControl>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          placeholder="0"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="defaultInstallments"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default Installments (1–12)</FormLabel>
                    <FormControl>
                      <NumericInput
                        placeholder="1"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="installmentIntervalDays"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Interval Between Dues (Days)</FormLabel>
                    <FormControl>
                      <NumericInput
                        placeholder="30"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {(structurePlanPreview.hosteler.grossTotal > 0 ||
              structurePlanPreview.admissionHostelerTotal > 0) && (
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="font-semibold text-foreground">
                    Day Scholar Total (Excludes Hostel &amp; Mess)
                  </div>
                  <div className="numeric text-base font-bold text-foreground">
                    {formatCurrencyFromPaise(
                      structurePlanPreview.dayScholar.netTotal +
                        structurePlanPreview.admissionDayScholarTotal,
                    )}
                  </div>
                  <div className="text-muted-foreground">
                    {structurePlanPreview.dayScholar.installments.length}× regular
                    {structurePlanPreview.admissionDayScholarTotal > 0
                      ? ` + ${formatCurrencyFromPaise(structurePlanPreview.admissionDayScholarTotal)} admission fee`
                      : ''}
                  </div>
                </div>
                <div className="space-y-1 sm:border-l sm:border-border sm:pl-3">
                  <div className="font-semibold text-primary">
                    Hosteler Total (Tuition + Hostel + Mess)
                  </div>
                  <div className="numeric text-base font-bold text-primary">
                    {formatCurrencyFromPaise(
                      structurePlanPreview.hosteler.netTotal +
                        structurePlanPreview.admissionHostelerTotal,
                    )}
                  </div>
                  <div className="text-muted-foreground">
                    {structurePlanPreview.hosteler.installments.length}× regular
                    {structurePlanPreview.admissionHostelerTotal > 0
                      ? ` + ${formatCurrencyFromPaise(structurePlanPreview.admissionHostelerTotal)} admission fee`
                      : ''}
                  </div>
                </div>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={saveStructureMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveStructureMutation.isPending}>
                {saveStructureMutation.isPending
                  ? 'Saving…'
                  : editingStructure
                    ? 'Save Changes'
                    : 'Create Structure'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
