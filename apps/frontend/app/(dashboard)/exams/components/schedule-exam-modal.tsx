'use client';

import { useEffect, useMemo, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import * as z from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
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

const subjectSchema = z
  .object({
    name: z.string().trim().min(1, 'Subject name is required'),
    maxMarks: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? undefined : val),
      z.coerce
        .number({ message: 'Enter valid max marks' })
        .int('Max marks must be a whole number')
        .min(1, 'Max marks must be greater than 0'),
    ),
    passingMarks: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? undefined : val),
      z.coerce
        .number({ message: 'Enter valid passing marks' })
        .int('Passing marks must be a whole number')
        .min(0, 'Passing marks cannot be negative'),
    ),
  })
  .refine((sub) => sub.passingMarks <= sub.maxMarks, {
    message: 'Passing marks cannot exceed max marks',
    path: ['passingMarks'],
  });

const formSchema = z.object({
  name: z.string().trim().min(2, 'Exam name must be at least 2 characters'),
  batchId: z.string().uuid('Batch is required'),
  sessionId: z.string().uuid('Academic session is required'),
  examDate: z.string().min(1, 'Exam date is required'),
  invigilatorId: z.string().optional(),
  roomId: z.string().optional(),
  subjects: z.array(subjectSchema).min(1, 'At least one subject is required'),
});

type FormInput = z.input<typeof formSchema>;
type FormValues = z.infer<typeof formSchema>;

interface ScheduleExamModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface BatchOption {
  id: string;
  name: string;
  sessionId?: string | null;
  session?: { id: string; name: string } | null;
}

interface TeacherOption {
  id: string;
  name?: string | null;
}

interface RoomOption {
  id: string;
  name: string;
  capacity: number;
  roomType?: string;
  floor?: string | null;
  building?: string | null;
  isActive?: boolean;
}

export function ScheduleExamModal({ isOpen, onClose }: ScheduleExamModalProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();
  const { sessions, currentSession } = useAcademicSessions();

  const { data: batches = [] } = useQuery<BatchOption[]>({
    queryKey: ['batches', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<BatchOption[]>('/operations/batches', { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!activeBranchId && isOpen,
    staleTime: 5 * 60 * 1000,
  });

  const { data: teachers = [] } = useQuery<TeacherOption[]>({
    queryKey: ['teachers', activeBranchId],
    queryFn: async () =>
      (await apiClient.get<TeacherOption[]>('/hr/teachers', { params: { branchId: activeBranchId } }))
        .data,
    enabled: !!activeBranchId && isOpen,
    staleTime: 5 * 60 * 1000,
  });

  const { data: rooms = [] } = useQuery<RoomOption[]>({
    queryKey: ['rooms', activeBranchId, 'active'],
    queryFn: async () =>
      (
        await apiClient.get<RoomOption[]>('/operations/rooms', {
          params: { branchId: activeBranchId, activeOnly: 'true' },
        })
      ).data,
    enabled: !!activeBranchId && isOpen,
    staleTime: 5 * 60 * 1000,
  });

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      batchId: '',
      sessionId: '',
      examDate: '',
      invigilatorId: '',
      roomId: '',
      subjects: [{ name: '', maxMarks: 100, passingMarks: 35 }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'subjects',
  });

  const defaultSessionId = currentSession?.id ?? sessions[0]?.id ?? '';
  const defaultSessionIdRef = useRef(defaultSessionId);
  defaultSessionIdRef.current = defaultSessionId;

  useEffect(() => {
    if (!isOpen) return;
    form.reset({
      name: '',
      batchId: '',
      sessionId: defaultSessionIdRef.current,
      examDate: '',
      invigilatorId: '',
      roomId: '',
      subjects: [{ name: '', maxMarks: 100, passingMarks: 35 }],
    });
  }, [isOpen, form]);

  useEffect(() => {
    if (isOpen && defaultSessionId && !form.getValues('sessionId')) {
      form.setValue('sessionId', defaultSessionId);
    }
  }, [isOpen, defaultSessionId, form]);

  const watchedSubjects = useWatch({
    control: form.control,
    name: 'subjects',
  });

  const totalMaxMarks = useMemo(() => {
    if (!watchedSubjects) return 0;
    return watchedSubjects.reduce((sum, s) => sum + (Number(s?.maxMarks) || 0), 0);
  }, [watchedSubjects]);

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      await apiClient.post('/exams', {
        name: values.name.trim(),
        batchId: values.batchId,
        sessionId: values.sessionId,
        examDate: values.examDate,
        invigilatorId: values.invigilatorId?.trim() || undefined,
        roomId: values.roomId?.trim() || undefined,
        subjects: values.subjects.map((sub) => ({
          name: sub.name.trim(),
          maxMarks: sub.maxMarks,
          passingMarks: sub.passingMarks,
        })),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exams'] });
      toast.success('Exam scheduled.');
      form.reset();
      onClose();
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to schedule exam. Please try again.'));
    },
  });

  const onSubmit = (values: FormValues) => {
    mutation.mutate(values);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Schedule New Exam</DialogTitle>
          <DialogDescription>
            Configure the exam date, assigned batch, and per-subject grading breakdown.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Exam Name <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Midterm Assessment" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="examDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Exam Date <span className="text-destructive">*</span>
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
                name="batchId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Batch <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        const selectedBatch = batches.find((b) => b.id === value);
                        const batchSessionId =
                          selectedBatch?.sessionId ?? selectedBatch?.session?.id;
                        if (batchSessionId) {
                          form.setValue('sessionId', batchSessionId, { shouldValidate: true });
                        }
                      }}
                      value={field.value}
                    >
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
                name="sessionId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Academic Session <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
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
                name="invigilatorId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invigilator (Optional)</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ''}>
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

              <FormField
                control={form.control}
                name="roomId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Exam Hall / Room (Optional)</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ''}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Assign room" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {rooms.length > 0 ? (
                          rooms.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.name} · Cap {r.capacity}
                              {r.floor ? ` · ${r.floor}` : ''}
                            </SelectItem>
                          ))
                        ) : (
                          <SelectItem value="empty" disabled>
                            No active rooms configured
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="border-t border-border pt-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-foreground">Subjects Breakdown</h3>
                    <Badge variant="primary" className="numeric">
                      Total: {totalMaxMarks}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Define subjects, maximum marks, and minimum passing thresholds.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ name: '', maxMarks: 100, passingMarks: 35 })}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Subject
                </Button>
              </div>

              <div className="space-y-3">
                {fields.map((field, index) => (
                  <div
                    key={field.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-end"
                  >
                    <FormField
                      control={form.control}
                      name={`subjects.${index}.name`}
                      render={({ field: subField }) => (
                        <FormItem className="flex-1">
                          <FormLabel>
                            Subject Name <span className="text-destructive">*</span>
                          </FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. Physics" className="bg-card" {...subField} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`subjects.${index}.maxMarks`}
                      render={({ field: subField }) => (
                        <FormItem className="sm:w-28">
                          <FormLabel>
                            Max Marks <span className="text-destructive">*</span>
                          </FormLabel>
                          <FormControl>
                            <NumericInput
                              allowDecimal={false}
                              className="bg-card"
                              name={subField.name}
                              ref={subField.ref}
                              onBlur={subField.onBlur}
                              value={
                                subField.value === undefined || subField.value === null
                                  ? ''
                                  : (subField.value as string | number)
                              }
                              onValueChange={(value) => subField.onChange(value)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`subjects.${index}.passingMarks`}
                      render={({ field: subField }) => (
                        <FormItem className="sm:w-32">
                          <FormLabel>
                            Passing Marks <span className="text-destructive">*</span>
                          </FormLabel>
                          <FormControl>
                            <NumericInput
                              allowDecimal={false}
                              className="bg-card"
                              name={subField.name}
                              ref={subField.ref}
                              onBlur={subField.onBlur}
                              value={
                                subField.value === undefined || subField.value === null
                                  ? ''
                                  : (subField.value as string | number)
                              }
                              onValueChange={(value) => subField.onChange(value)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    {fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove subject ${index + 1}`}
                        className="shrink-0 text-destructive hover:bg-destructive-subtle hover:text-destructive"
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={mutation.isPending}>
                {mutation.isPending ? 'Scheduling…' : 'Schedule Exam'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
