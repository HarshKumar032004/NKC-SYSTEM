'use client';

import { useEffect, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import type { AcademicSessionRecord } from '@/lib/hooks/use-academic-sessions';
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

export interface BatchModalRecord {
  id: string;
  name: string;
  capacity: number;
  branchId: string;
  sessionId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  session?: {
    id: string;
    name: string;
    startDate?: string | null;
    endDate?: string | null;
    isCurrent?: boolean;
  } | null;
}

const batchSchema = z
  .object({
    name: z.string().trim().min(2, 'Batch name must be at least 2 characters'),
    capacity: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : v),
      z.coerce
        .number({ message: 'Capacity is required' })
        .int('Capacity must be a whole number')
        .min(1, 'Capacity must be at least 1'),
    ),
    sessionId: z.string().uuid('Academic session is required'),
    startDate: z.string().min(1, 'Start date is required'),
    endDate: z.string().min(1, 'End date is required'),
  })
  .refine(
    (data) => {
      if (!data.startDate || !data.endDate) return true;
      return new Date(data.startDate) < new Date(data.endDate);
    },
    {
      message: 'End date must be after start date',
      path: ['endDate'],
    },
  );

type BatchFormInput = z.input<typeof batchSchema>;
type BatchFormValues = z.infer<typeof batchSchema>;

function toDateInputValue(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

function formatDateBadge(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface BatchFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingBatch: BatchModalRecord | null;
  sessions: AcademicSessionRecord[];
  currentSession?: AcademicSessionRecord | null;
}

export function BatchFormDialog({
  isOpen,
  onClose,
  editingBatch,
  sessions,
  currentSession,
}: BatchFormDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(editingBatch);

  const form = useForm<BatchFormInput, unknown, BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      name: '',
      capacity: 60,
      sessionId: '',
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1))
        .toISOString()
        .split('T')[0],
    },
  });

  const sessionLookup = useMemo(() => {
    const map = new Map<string, AcademicSessionRecord>();
    for (const s of sessions) {
      map.set(s.id, s);
    }
    return map;
  }, [sessions]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingBatch) {
      form.reset({
        name: editingBatch.name,
        capacity: editingBatch.capacity,
        sessionId:
          editingBatch.sessionId ??
          editingBatch.session?.id ??
          currentSession?.id ??
          sessions[0]?.id ??
          '',
        startDate: editingBatch.startDate
          ? new Date(editingBatch.startDate).toISOString().split('T')[0]
          : '',
        endDate: editingBatch.endDate
          ? new Date(editingBatch.endDate).toISOString().split('T')[0]
          : '',
      });
    } else {
      const defSession = currentSession ?? sessions[0] ?? null;
      form.reset({
        name: '',
        capacity: 60,
        sessionId: defSession?.id ?? '',
        startDate: defSession?.startDate
          ? new Date(defSession.startDate).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0],
        endDate: defSession?.endDate
          ? new Date(defSession.endDate).toISOString().split('T')[0]
          : new Date(new Date().setFullYear(new Date().getFullYear() + 1))
              .toISOString()
              .split('T')[0],
      });
    }
  }, [isOpen, editingBatch, currentSession, sessions, form]);

  const watchedSessionId = useWatch({ control: form.control, name: 'sessionId' });
  const selectedSession = watchedSessionId ? sessionLookup.get(watchedSessionId) : undefined;

  const applySessionDates = (sessionId: string) => {
    const selected = sessionLookup.get(sessionId);
    if (!selected) return;
    const sStart = toDateInputValue(selected.startDate);
    const sEnd = toDateInputValue(selected.endDate);
    if (sStart) form.setValue('startDate', sStart, { shouldValidate: true });
    if (sEnd) form.setValue('endDate', sEnd, { shouldValidate: true });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: BatchFormValues) =>
      editingBatch
        ? apiClient.put(`/operations/batches/${editingBatch.id}`, payload)
        : apiClient.post('/operations/batches', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      toast.success(editingBatch ? 'Batch updated.' : 'Batch created.');
      onClose();
    },
    onError: (error: unknown) => {
      toast.error(
        getApiErrorMessage(error, editingBatch ? 'Failed to update batch.' : 'Failed to create batch.'),
      );
    },
  });

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !saveMutation.isPending) onClose();
      }}
    >
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Batch' : 'Add New Batch'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Modify cohort details and seat allocation.'
              : 'Configure cohort capacity, track, and schedule window.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((data) => saveMutation.mutate(data))}
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {isEditing ? 'Name' : 'Name (e.g., Class 10, NEET, JEE, Class 7)'}{' '}
                    <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., Class 10, NEET, JEE, Class 7" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="capacity"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Capacity <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <NumericInput
                      allowDecimal={false}
                      placeholder="60"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value === undefined || field.value === null
                          ? ''
                          : (field.value as string | number)
                      }
                      onValueChange={(value) => field.onChange(value)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="sessionId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Academic Session <span className="text-destructive">*</span>
                  </FormLabel>
                  <Select
                    onValueChange={(val) => {
                      field.onChange(val);
                      applySessionDates(val);
                    }}
                    value={field.value}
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
            {selectedSession && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary-subtle/50 px-3 py-2 text-xs text-foreground">
                <span className="numeric">
                  {isEditing ? 'Allowed window for' : 'Synced with session'}{' '}
                  <strong>{selectedSession.name}</strong> ({formatDateBadge(selectedSession.startDate)} →{' '}
                  {formatDateBadge(selectedSession.endDate)})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => applySessionDates(selectedSession.id)}
                >
                  {isEditing ? 'Sync to session dates' : 'Reset to session dates'}
                </Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Start Date <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="date" className="numeric" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      End Date <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="date" className="numeric" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={saveMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving…' : isEditing ? 'Save Changes' : 'Save Batch'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
