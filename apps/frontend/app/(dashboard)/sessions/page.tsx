'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  CalendarCheck,
  CalendarRange,
  CheckCircle2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  type AcademicSessionRecord,
  useAcademicSessions,
} from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState, ErrorState } from '@/components/ui/state-patterns';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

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

function formatDateDisplay(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function toInputDate(value?: string | null): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().split('T')[0];
}

export default function AcademicSessionsPage() {
  const { user, activeBranchId } = useAuthStore();
  const queryClient = useQueryClient();
  const canManage = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_ADMIN';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE'>('ALL');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedSession, setSelectedSession] = useState<AcademicSessionRecord | null>(null);

  const {
    allSessions,
    activeSessions,
    currentSession,
    isLoading,
    isError,
    error,
    refetch,
  } = useAcademicSessions();

  const createForm = useForm<SessionFormValues>({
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

  const editForm = useForm<SessionFormValues>({
    resolver: zodResolver(sessionSchema),
    mode: 'onBlur',
    defaultValues: {
      name: '',
      startDate: '',
      endDate: '',
      isCurrent: false,
      isActive: true,
    },
  });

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

  const createMutation = useMutation({
    mutationFn: async (values: SessionFormValues) =>
      (
        await apiClient.post('/operations/sessions', {
          name: values.name.trim(),
          startDate: values.startDate,
          endDate: values.endDate,
          isCurrent: values.isCurrent,
          isActive: values.isActive,
        })
      ).data,
    onSuccess: (created) => {
      toast.success(`Academic session "${created?.name || 'Session'}" created`);
      setIsCreateOpen(false);
      createForm.reset();
      invalidateSessionDependents();
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to create academic session.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<SessionFormValues> & { syncBatchDates?: boolean };
    }) => (await apiClient.patch(`/operations/sessions/${id}`, payload)).data,
    onSuccess: (updated: { updatedBatchesCount?: number }) => {
      const syncedCount = Number(updated?.updatedBatchesCount ?? 0);
      toast.success(
        syncedCount > 0
          ? `Academic session updated and synchronized across ${syncedCount} batch${syncedCount === 1 ? '' : 'es'}`
          : 'Academic session updated',
      );
      setIsEditOpen(false);
      setSelectedSession(null);
      invalidateSessionDependents();
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to update academic session.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      (await apiClient.delete(`/operations/sessions/${id}`)).data,
    onSuccess: () => {
      toast.success('Academic session deleted');
      setIsDeleteOpen(false);
      setSelectedSession(null);
      invalidateSessionDependents();
    },
    onError: (err) => {
      toast.error(
        getApiErrorMessage(
          err,
          'Cannot delete this session because existing records depend on it.',
        ),
      );
    },
  });

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSessions.filter((s) => {
      if (statusFilter === 'ACTIVE' && !s.isActive) return false;
      if (q && !s.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allSessions, searchQuery, statusFilter]);

  const openEditModal = (session: AcademicSessionRecord) => {
    setSelectedSession(session);
    editForm.reset({
      name: session.name,
      startDate: toInputDate(session.startDate),
      endDate: toInputDate(session.endDate),
      isCurrent: session.isCurrent,
      isActive: session.isActive,
    });
    setIsEditOpen(true);
  };

  const openDeleteModal = (session: AcademicSessionRecord) => {
    setSelectedSession(session);
    setIsDeleteOpen(true);
  };

  if (user?.role === 'SUPER_ADMIN' && !activeBranchId) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Academic Sessions"
          description="Select an active campus from the header switcher to manage its academic sessions."
        />
        <EmptyState
          icon={CalendarRange}
          title="No branch selected"
          description="Choose a branch in the top bar before viewing or editing academic sessions."
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Academic Sessions"
        description="Define academic years and designate the active current session across admissions, batches, exams, and fees."
        actions={
          canManage
            ? [
                {
                  label: 'New Session',
                  icon: <Plus className="h-4 w-4" aria-hidden="true" />,
                  onClick: () => {
                    createForm.reset({
                      name: '',
                      startDate: `${new Date().getFullYear()}-04-01`,
                      endDate: `${new Date().getFullYear() + 1}-03-31`,
                      isCurrent: false,
                      isActive: true,
                    });
                    setIsCreateOpen(true);
                  },
                },
              ]
            : []
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="border-border bg-card shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Total Sessions
              </CardTitle>
              <CalendarRange className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-foreground">
                {allSessions.length}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Configured for this branch
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Current Session
              </CardTitle>
              <Star className="h-4 w-4 text-primary" aria-hidden="true" />
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <span className="numeric text-2xl font-bold text-foreground">
                  {currentSession?.name ?? 'None'}
                </span>
                {currentSession && (
                  <Badge variant="success" showDot>
                    Current
                  </Badge>
                )}
              </div>
              <p className="numeric mt-1 text-xs text-muted-foreground">
                {currentSession
                  ? `${formatDateDisplay(currentSession.startDate)} – ${formatDateDisplay(currentSession.endDate)}`
                  : 'Mark an active session as current'}
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Active Sessions
              </CardTitle>
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-foreground">
                {activeSessions.length}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Available in admissions &amp; enrollment forms
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <Card className="border-border bg-card shadow-xs">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search sessions (e.g. 2026-27)…"
              aria-label="Search academic sessions"
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
            {(['ALL', 'ACTIVE'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === tab
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab === 'ALL' ? `All (${allSessions.length})` : `Active (${activeSessions.length})`}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Main Content */}
      {isError ? (
        <ErrorState
          title="Could not load academic sessions"
          description={getApiErrorMessage(error, 'Failed to fetch sessions.')}
          onRetry={() => refetch()}
        />
      ) : isLoading ? (
        <TableSkeleton rows={5} columns={5} />
      ) : filteredSessions.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={searchQuery ? 'No matching sessions found' : 'No academic sessions yet'}
          description={
            searchQuery
              ? 'Try clearing the search query or switching filters.'
              : 'Create your first academic session (e.g. 2026-27) to organize admissions, batches, and fees.'
          }
          actionLabel={!searchQuery && canManage ? 'New Session' : undefined}
          onAction={!searchQuery && canManage ? () => setIsCreateOpen(true) : undefined}
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid gap-3 md:hidden">
            {filteredSessions.map((session) => (
              <Card key={session.id} className="border-border bg-card shadow-xs">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="numeric text-base font-semibold text-foreground">
                          {session.name}
                        </span>
                        {session.isCurrent && (
                          <Badge variant="success" showDot>
                            Current
                          </Badge>
                        )}
                      </div>
                      <p className="numeric mt-1 text-xs text-muted-foreground">
                        {formatDateDisplay(session.startDate)} – {formatDateDisplay(session.endDate)}
                      </p>
                    </div>
                    <Badge variant={session.isActive ? 'info' : 'inactive'}>
                      {session.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                      {!session.isCurrent && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              id: session.id,
                              payload: { isCurrent: true, isActive: true },
                            })
                          }
                        >
                          <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          Set Current
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditModal(session)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => openDeleteModal(session)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Desktop Table */}
          <Card className="hidden overflow-hidden border-border bg-card shadow-xs md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Academic Session</TableHead>
                  <TableHead>Start Date</TableHead>
                  <TableHead>End Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSessions.map((session) => (
                  <TableRow key={session.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="numeric font-semibold text-foreground">
                          {session.name}
                        </span>
                        {session.isCurrent && (
                          <Badge variant="success" showDot>
                            Current
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="numeric text-muted-foreground">
                      {formatDateDisplay(session.startDate)}
                    </TableCell>
                    <TableCell className="numeric text-muted-foreground">
                      {formatDateDisplay(session.endDate)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={session.isActive ? 'info' : 'inactive'}>
                        {session.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {canManage ? (
                        <div className="flex items-center justify-end gap-2">
                          {!session.isCurrent && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={updateMutation.isPending}
                              onClick={() =>
                                updateMutation.mutate({
                                  id: session.id,
                                  payload: { isCurrent: true, isActive: true },
                                })
                              }
                            >
                              <Star className="h-3.5 w-3.5" aria-hidden="true" />
                              Set as Current
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Actions for session ${session.name}`}
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Manage Session</DropdownMenuLabel>
                              <DropdownMenuItem onClick={() => openEditModal(session)}>
                                <Pencil className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                                Edit Session
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => openDeleteModal(session)}
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                                Delete Session
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">View only</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}

      {/* Create Session Modal */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Create Academic Session</DialogTitle>
            <DialogDescription>
              Configure a new academic year for this campus. Dates must span a valid chronological range.
            </DialogDescription>
          </DialogHeader>
          <Form {...createForm}>
            <form
              onSubmit={createForm.handleSubmit((values) => createMutation.mutate(values))}
              className="space-y-4"
            >
              <FormField
                control={createForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Session Name <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. 2027-28" autoFocus {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={createForm.control}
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
                  control={createForm.control}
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

              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                <FormField
                  control={createForm.control}
                  name="isCurrent"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between space-y-0">
                      <div>
                        <FormLabel className="text-sm font-medium">Mark as Current Session</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Default pre-selected session across admissions &amp; enrollment.
                        </p>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            field.onChange(checked);
                            if (checked) createForm.setValue('isActive', true, { shouldValidate: true });
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={createForm.control}
                  name="isActive"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between space-y-0 border-t border-border/60 pt-2.5">
                      <div>
                        <FormLabel className="text-sm font-medium">Active Status</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Visible in form dropdowns and operational selectors.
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
                  onClick={() => setIsCreateOpen(false)}
                  disabled={createMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={createMutation.isPending}>
                  {createMutation.isPending ? 'Creating…' : 'Create Session'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Edit Session Modal */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>Edit Academic Session</DialogTitle>
            <DialogDescription>
              Update the academic session name, boundaries, or active status.
            </DialogDescription>
          </DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((values) => {
                if (!selectedSession) return;
                updateMutation.mutate({
                  id: selectedSession.id,
                  payload: {
                    name: values.name.trim(),
                    startDate: values.startDate,
                    endDate: values.endDate,
                    isCurrent: values.isCurrent,
                    isActive: values.isActive,
                  },
                });
              })}
              className="space-y-4"
            >
              <FormField
                control={editForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Session Name <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. 2026-27" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={editForm.control}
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
                  control={editForm.control}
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

              <div className="rounded-lg border border-primary/20 bg-primary-subtle/50 px-3 py-2 text-xs text-foreground">
                Updating start or end dates automatically synchronizes linked batches whose schedule matches this session.
              </div>

              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                <FormField
                  control={editForm.control}
                  name="isCurrent"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between space-y-0">
                      <div>
                        <FormLabel className="text-sm font-medium">Current Session</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Default session across branch workflows.
                        </p>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            field.onChange(checked);
                            if (checked) editForm.setValue('isActive', true, { shouldValidate: true });
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={editForm.control}
                  name="isActive"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between space-y-0 border-t border-border/60 pt-2.5">
                      <div>
                        <FormLabel className="text-sm font-medium">Active Status</FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Inactive sessions stay linked to history only.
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
                  onClick={() => setIsEditOpen(false)}
                  disabled={updateMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={updateMutation.isPending}>
                  {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Delete Academic Session</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete session{' '}
              <span className="numeric font-semibold text-foreground">
                {selectedSession?.name}
              </span>
              ? Sessions linked to existing students, batches, exams, leads, or fees cannot be deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDeleteOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              isLoading={deleteMutation.isPending}
              onClick={() => {
                if (selectedSession) deleteMutation.mutate(selectedSession.id);
              }}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete Session'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
