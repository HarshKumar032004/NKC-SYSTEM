'use client';

import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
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
import { Switch } from '@/components/ui/switch';

const sessionSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Session name is required (e.g. 2026-27)')
      .max(50, 'Session name must be at most 50 characters'),
    startDate: z.string().trim().min(1, 'Start date is required'),
    endDate: z.string().trim().min(1, 'End date is required'),
    isCurrent: z.boolean(),
    isActive: z.boolean(),
  })
  .refine(
    (data) => {
      const start = new Date(data.startDate);
      const end = new Date(data.endDate);
      return !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && start < end;
    },
    {
      message: 'End date must be strictly after start date',
      path: ['endDate'],
    },
  )
  .refine((data) => !(data.isCurrent && !data.isActive), {
    message: 'Current academic session must remain active',
    path: ['isActive'],
  });

type SessionFormValues = z.infer<typeof sessionSchema>;

function toInputDate(value?: string | null): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().split('T')[0];
}

interface SessionFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingSession: AcademicSessionRecord | null;
}

export function SessionFormDialog({ isOpen, onClose, editingSession }: SessionFormDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(editingSession);

  const form = useForm<SessionFormValues>({
    resolver: zodResolver(sessionSchema),
    mode: 'onBlur',
    defaultValues: {
      name: '',
      startDate: `${new Date().getFullYear()}-04-01`,
      endDate: `${new Date().getFullYear() + 1}-03-31`,
      isCurrent: false,
      isActive: true,
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingSession) {
      form.reset({
        name: editingSession.name,
        startDate: toInputDate(editingSession.startDate),
        endDate: toInputDate(editingSession.endDate),
        isCurrent: editingSession.isCurrent,
        isActive: editingSession.isActive,
      });
    } else {
      form.reset({
        name: '',
        startDate: `${new Date().getFullYear()}-04-01`,
        endDate: `${new Date().getFullYear() + 1}-03-31`,
        isCurrent: false,
        isActive: true,
      });
    }
  }, [isOpen, editingSession, form]);

  const invalidateSessionDependents = () => {
    queryClient.invalidateQueries({ queryKey: ['academic-sessions'] });
    queryClient.invalidateQueries({ queryKey: ['batches'] });
    queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
    queryClient.invalidateQueries({ queryKey: ['timetable'] });
    queryClient.invalidateQueries({ queryKey: ['students'] });
    queryClient.invalidateQueries({ queryKey: ['admissions'] });
    queryClient.invalidateQueries({ queryKey: ['exams'] });
    queryClient.invalidateQueries({ queryKey: ['fees'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (values: SessionFormValues) => {
      const payload = {
        name: values.name.trim(),
        startDate: values.startDate,
        endDate: values.endDate,
        isCurrent: values.isCurrent,
        isActive: values.isActive,
      };
      if (editingSession) {
        return (await apiClient.patch(`/operations/sessions/${editingSession.id}`, payload)).data;
      }
      return (await apiClient.post('/operations/sessions', payload)).data;
    },
    onSuccess: (saved) => {
      toast.success(
        isEditing
          ? `Academic session "${saved?.name || 'Session'}" updated`
          : `Academic session "${saved?.name || 'Session'}" created`,
      );
      invalidateSessionDependents();
      onClose();
    },
    onError: (err) => {
      toast.error(
        getApiErrorMessage(
          err,
          isEditing ? 'Failed to update academic session.' : 'Failed to create academic session.',
        ),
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
          <DialogTitle>{isEditing ? 'Edit Academic Session' : 'Create Academic Session'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update the academic session name, boundaries, or active status.'
              : 'Configure a new academic year for this campus. Dates must span a valid chronological range.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Session Name <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. 2027-28" autoFocus={!isEditing} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Start Date <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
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
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {isEditing && (
              <div className="rounded-lg border border-primary/20 bg-primary-subtle/50 px-3 py-2 text-xs text-foreground">
                Updating start or end dates automatically synchronizes linked batches whose schedule matches this session.
              </div>
            )}

            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <FormField
                control={form.control}
                name="isCurrent"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between space-y-0">
                    <div>
                      <FormLabel className="text-sm font-medium">
                        {isEditing ? 'Current Session' : 'Mark as Current Session'}
                      </FormLabel>
                      <p className="text-xs text-muted-foreground">
                        Default pre-selected session across admissions &amp; enrollment.
                      </p>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={(checked) => {
                          field.onChange(checked);
                          if (checked) form.setValue('isActive', true, { shouldValidate: true });
                        }}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between space-y-0 border-t border-border/60 pt-2.5">
                    <div>
                      <FormLabel className="text-sm font-medium">Active Status</FormLabel>
                      <p className="text-xs text-muted-foreground">
                        {isEditing
                          ? 'Inactive sessions stay linked to history only.'
                          : 'Visible in form dropdowns and operational selectors.'}
                      </p>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={saveMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveMutation.isPending}>
                {saveMutation.isPending
                  ? 'Saving…'
                  : isEditing
                    ? 'Save Changes'
                    : 'Create Session'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
