'use client';

import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clock, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import * as z from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const DAY_OPTIONS = [
  { value: 'MONDAY', label: 'Monday' },
  { value: 'TUESDAY', label: 'Tuesday' },
  { value: 'WEDNESDAY', label: 'Wednesday' },
  { value: 'THURSDAY', label: 'Thursday' },
  { value: 'FRIDAY', label: 'Friday' },
  { value: 'SATURDAY', label: 'Saturday' },
  { value: 'SUNDAY', label: 'Sunday' },
] as const;

const sessionSchema = z
  .object({
    batchId: z.string().uuid('Batch is required'),
    teacherId: z.string().uuid('Teacher is required'),
    roomId: z.string().uuid('Room is required'),
    dayOfWeek: z.enum([
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
      'SUNDAY',
    ]),
    startTime: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid time format (HH:mm)'),
    endTime: z.string().regex(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid time format (HH:mm)'),
  })
  .refine((data) => data.startTime < data.endTime, {
    message: 'Start time must be before end time',
    path: ['endTime'],
  });

type SessionFormValues = z.infer<typeof sessionSchema>;

export interface TimetableSessionRecord {
  id: string;
  batchId: string;
  teacherId: string;
  roomId: string;
  dayOfWeek: SessionFormValues['dayOfWeek'];
  startTime: string;
  endTime: string;
  batch?: { id: string; name: string } | null;
  teacher?: { id: string; name: string } | null;
  room?: { id: string; name: string; capacity?: number } | null;
}

interface SessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  session?: TimetableSessionRecord | null;
}

interface BatchOption {
  id: string;
  name: string;
}

interface TeacherOption {
  id: string;
  name?: string | null;
}

interface RoomOption {
  id: string;
  name: string;
  capacity?: number;
}

export function SessionModal({ isOpen, onClose, session }: SessionModalProps) {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const { data: batches = [] } = useQuery<BatchOption[]>({
    queryKey: ['batches', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<BatchOption[]>('/operations/batches', { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const { data: teachers = [] } = useQuery<TeacherOption[]>({
    queryKey: ['teachers', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<TeacherOption[]>('/hr/teachers', { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const { data: rooms = [] } = useQuery<RoomOption[]>({
    queryKey: ['rooms', activeBranchId],
    queryFn: async () => (await apiClient.get<RoomOption[]>('/operations/rooms')).data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const form = useForm<SessionFormValues>({
    resolver: zodResolver(sessionSchema),
    defaultValues: {
      batchId: '',
      teacherId: '',
      roomId: '',
      dayOfWeek: 'MONDAY',
      startTime: '09:00',
      endTime: '10:00',
    },
  });

  useEffect(() => {
    if (session) {
      form.reset({
        batchId: session.batchId,
        teacherId: session.teacherId,
        roomId: session.roomId,
        dayOfWeek: session.dayOfWeek,
        startTime: session.startTime,
        endTime: session.endTime,
      });
    } else {
      form.reset({
        batchId: '',
        teacherId: '',
        roomId: '',
        dayOfWeek: 'MONDAY',
        startTime: '09:00',
        endTime: '10:00',
      });
    }
    setConflictError(null);
    setConfirmingDelete(false);
  }, [session, isOpen, form]);

  const saveMutation = useMutation({
    mutationFn: async (data: SessionFormValues) => {
      if (session) {
        return apiClient.put(`/timetable/${session.id}`, data);
      }
      return apiClient.post('/timetable', data);
    },
    onSuccess: () => {
      toast.success(session ? 'Timetable session updated.' : 'Timetable session created.');
      queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
      onClose();
    },
    onError: (err: unknown) => {
      setConflictError(
        getApiErrorMessage(err, 'Unable to save the schedule right now. Please try again.')
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!session) return;
      return apiClient.delete(`/timetable/${session.id}`);
    },
    onSuccess: () => {
      toast.success('Timetable session deleted.');
      queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
      setConfirmingDelete(false);
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to delete session.'));
      setConfirmingDelete(false);
    },
  });

  const onSubmit = (data: SessionFormValues) => {
    setConflictError(null);
    saveMutation.mutate(data);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{session ? 'Edit Session' : 'Create Session'}</DialogTitle>
          <DialogDescription>
            Schedule a weekly batch slot with room and teacher conflict verification.
          </DialogDescription>
        </DialogHeader>

        {conflictError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive-subtle p-3 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <span className="font-semibold">Conflict detected: </span>
              <span>{conflictError}</span>
            </div>
          </div>
        )}

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="batchId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Batch <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select batch" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {batches.length > 0 ? (
                          batches.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))
                        ) : (
                          <SelectItem value="empty" disabled>
                            No batches found
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="teacherId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Teacher <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select teacher" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {teachers.length > 0 ? (
                          teachers.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name || 'Unnamed Teacher'}
                            </SelectItem>
                          ))
                        ) : (
                          <SelectItem value="empty" disabled>
                            No teachers found
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="roomId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Room <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select room" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {rooms.length > 0 ? (
                          rooms.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.name}
                              {r.capacity != null ? ` (Cap: ${r.capacity})` : ''}
                            </SelectItem>
                          ))
                        ) : (
                          <SelectItem value="empty" disabled>
                            No rooms found
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="dayOfWeek"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Day of Week <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {DAY_OPTIONS.map((d) => (
                          <SelectItem key={d.value} value={d.value}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="startTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Start Time <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <div className="relative flex items-center">
                        <Clock
                          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input type="time" className="numeric pl-8" {...field} />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="endTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      End Time <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <div className="relative flex items-center">
                        <Clock
                          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input type="time" className="numeric pl-8" {...field} />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {session && confirmingDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive-subtle p-3">
                <span className="text-xs font-medium text-destructive">
                  Delete this timetable session permanently?
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmingDelete(false)}
                    disabled={deleteMutation.isPending}
                  >
                    Keep
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => deleteMutation.mutate()}
                    isLoading={deleteMutation.isPending}
                  >
                    {deleteMutation.isPending ? 'Deleting…' : 'Confirm Delete'}
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t border-border pt-4">
              {session ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={deleteMutation.isPending || confirmingDelete}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </Button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving…' : 'Save Session'}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
