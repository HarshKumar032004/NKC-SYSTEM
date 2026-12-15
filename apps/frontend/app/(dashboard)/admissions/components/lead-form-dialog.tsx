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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

export interface LeadModalRecord {
  id: string;
  name: string;
  fatherName?: string | null;
  phone: string;
  email?: string | null;
  address?: string | null;
  comments?: string | null;
  source?: string | null;
  status: string;
  batchId?: string | null;
  sessionId?: string | null;
  batch?: { id: string; name: string } | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
}

const PHONE_VALIDATION = z
  .string()
  .trim()
  .refine(
    (v) => /^[0-9+\-()\s]{7,20}$/.test(v) && v.replace(/\D/g, '').length >= 10,
    'Enter a valid phone number with at least 10 digits',
  );

const leadFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 non-whitespace characters')
    .max(100, 'Full name cannot exceed 100 characters'),
  fatherName: z
    .string()
    .trim()
    .max(120, "Father's name cannot exceed 120 characters")
    .optional(),
  phone: PHONE_VALIDATION,
  sessionId: z.string().uuid('Please select an academic session'),
  batchId: z.string().optional(),
  source: z
    .string()
    .trim()
    .min(2, 'Lead source is required (e.g. Walk-in, Referral)')
    .max(50, 'Source cannot exceed 50 characters'),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Please enter a valid email address')
    .optional(),
  address: z
    .string()
    .trim()
    .max(500, 'Address cannot exceed 500 characters')
    .optional(),
  comments: z
    .string()
    .trim()
    .max(1000, 'Comments cannot exceed 1000 characters')
    .optional(),
  notes: z
    .string()
    .trim()
    .max(500, 'Initial note must be under 500 characters')
    .optional(),
});

type LeadFormValues = z.infer<typeof leadFormSchema>;

interface LeadFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  leadToEdit?: LeadModalRecord | null;
  activeSessions: AcademicSessionRecord[];
  allSessions: AcademicSessionRecord[];
  currentSessionId?: string;
  batches: BatchOptionRecord[];
  sourceOptions: string[];
}

export function LeadFormDialog({
  isOpen,
  onClose,
  leadToEdit,
  activeSessions,
  allSessions,
  currentSessionId,
  batches,
  sourceOptions,
}: LeadFormDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(leadToEdit);

  const form = useForm<LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    mode: 'onBlur',
    defaultValues: {
      name: '',
      fatherName: '',
      phone: '',
      sessionId: currentSessionId ?? '',
      batchId: '',
      source: 'Walk-in',
      email: '',
      address: '',
      comments: '',
      notes: '',
    },
  });

  const watchedSessionId = useWatch({ control: form.control, name: 'sessionId' });

  useEffect(() => {
    if (!isOpen) return;
    if (leadToEdit) {
      form.reset({
        name: leadToEdit.name,
        fatherName: leadToEdit.fatherName || '',
        phone: leadToEdit.phone,
        sessionId: leadToEdit.sessionId || leadToEdit.session?.id || currentSessionId || '',
        batchId: leadToEdit.batchId || leadToEdit.batch?.id || '',
        source: leadToEdit.source || 'Walk-in',
        email: leadToEdit.email || '',
        address: leadToEdit.address || '',
        comments: leadToEdit.comments || '',
        notes: '',
      });
    } else {
      form.reset({
        name: '',
        fatherName: '',
        phone: '',
        sessionId: currentSessionId ?? activeSessions[0]?.id ?? '',
        batchId: '',
        source: 'Walk-in',
        email: '',
        address: '',
        comments: '',
        notes: '',
      });
    }
  }, [isOpen, leadToEdit, currentSessionId, activeSessions, form]);

  const modalBatches = useMemo(() => {
    if (!watchedSessionId) return batches;
    return batches.filter((b) => !b.sessionId || b.sessionId === watchedSessionId);
  }, [batches, watchedSessionId]);

  const invalidateLeadsAndDashboard = () => {
    queryClient.invalidateQueries({ queryKey: ['leads'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    queryClient.invalidateQueries({ queryKey: ['reports', 'kpis'] });
  };

  const saveLeadMutation = useMutation({
    mutationFn: async (values: LeadFormValues) => {
      const cleanBatchId =
        values.batchId && values.batchId !== '__NONE__' ? values.batchId : undefined;
      const payload = {
        name: values.name.trim(),
        fatherName: values.fatherName?.trim() || undefined,
        phone: values.phone.trim(),
        sessionId: values.sessionId,
        ...(cleanBatchId ? { batchId: cleanBatchId } : {}),
        source: values.source.trim(),
        email: values.email?.trim() ? values.email.trim() : undefined,
        address: values.address?.trim() || undefined,
        comments: values.comments?.trim() || undefined,
      };

      if (leadToEdit) {
        const { data } = await apiClient.patch<LeadModalRecord>(
          `/admissions/leads/${leadToEdit.id}`,
          payload,
        );
        return data;
      }

      const { data: created } = await apiClient.post<LeadModalRecord>('/admissions/leads', payload);
      if (values.notes?.trim() && created?.id) {
        await apiClient.post(`/admissions/leads/${created.id}/follow-up`, {
          contactMethod: 'IN_PERSON',
          notes: values.notes.trim(),
        });
      }
      return created;
    },
    onSuccess: (saved) => {
      invalidateLeadsAndDashboard();
      toast.success(
        leadToEdit
          ? `Updated lead "${saved?.name || 'Lead'}"`
          : `Lead "${saved?.name || 'New Lead'}" created`,
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(
        getApiErrorMessage(
          err,
          leadToEdit
            ? 'Failed to update lead details.'
            : 'Failed to create lead. Please check the form fields.',
        ),
      );
    },
  });

  const sessionOptions = isEditing ? allSessions : activeSessions;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] w-[95vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Lead Details' : 'Create New Lead'}</DialogTitle>
          <DialogDescription>
            {isEditing ? (
              <>
                Update contact details, academic session, or target batch for{' '}
                <span className="font-medium text-foreground">{leadToEdit?.name}</span>.
              </>
            ) : (
              'Capture an inquiry with its academic session and target batch.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((values) => saveLeadMutation.mutate(values))}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Full Name <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Aarav Verma" autoFocus={!isEditing} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Phone Number <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="+91 9876543210" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="fatherName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Father&apos;s Name</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Rajesh Kumar Verma" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email (optional)</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="student@example.com" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                      onValueChange={(val) => {
                        field.onChange(val);
                        form.setValue('batchId', '');
                      }}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select session" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {sessionOptions.map((session) => (
                          <SelectItem key={session.id} value={session.id}>
                            {session.name} {session.isCurrent ? '(Current)' : ''}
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
                    <FormLabel>Target Batch (Optional)</FormLabel>
                    <Select
                      value={field.value || '__NONE__'}
                      onValueChange={(val) => field.onChange(val === '__NONE__' ? '' : val)}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select target batch" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__NONE__">Undecided / Any Batch</SelectItem>
                        {modalBatches.map((batch) => (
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
              name="source"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Lead Source <span className="text-destructive">*</span>
                  </FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select source" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {sourceOptions.map((src) => (
                        <SelectItem key={src} value={src}>
                          {src}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Residential Address</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="House no., locality, city, PIN..."
                        rows={2}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="comments"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Inquiry Comments / Background</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Course preferences, scholarship requests, parent remarks..."
                        rows={2}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {!isEditing && (
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Initial Notes (optional)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Counselor notes from inquiry call or walk-in visit…"
                        rows={2}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={saveLeadMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveLeadMutation.isPending}>
                {saveLeadMutation.isPending
                  ? isEditing
                    ? 'Saving Changes…'
                    : 'Creating Lead…'
                  : isEditing
                    ? 'Save Changes'
                    : 'Create Lead'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
