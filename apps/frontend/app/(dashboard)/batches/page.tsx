'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useBatches } from '@/lib/hooks/use-batches';
import { BatchFormDialog } from './components/batch-form-dialog';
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
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface BatchRecord {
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
  _count?: {
    enrollments?: number;
  };
}

function formatDateBadge(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function BatchesPage() {
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [sessionFilter, setSessionFilter] = useState('ALL');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<BatchRecord | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<BatchRecord | null>(null);

  const { sessions, currentSession } = useAcademicSessions();

  const {
    batches,
    allBatches,
    isLoading,
    isError,
    refetch,
  } = useBatches<BatchRecord>({
    sessionId: sessionFilter === 'ALL' ? null : sessionFilter,
  });

  const initBatchesMutation = useMutation({
    mutationFn: () => apiClient.post('/operations/batches/init'),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      const added = (res.data as { added?: number })?.added ?? 0;
      toast.success(
        added > 0
          ? `Initialized ${added} standard academic batches.`
          : 'All standard batches are already present.',
      );
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to initialize standard batches.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/operations/batches/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsDeleteOpen(false);
      toast.success('Batch deleted.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to delete batch.'));
    },
  });

  const sessionLookup = useMemo(() => {
    const map = new Map<string, (typeof sessions)[number]>();
    for (const s of sessions) {
      map.set(s.id, s);
    }
    return map;
  }, [sessions]);

  const metrics = useMemo(() => {
    let totalCapacity = 0;
    let maxCap = 0;
    for (const b of allBatches) {
      totalCapacity += b.capacity || 0;
      maxCap = Math.max(maxCap, b.capacity || 0);
    }
    return {
      totalSessions: sessions.length,
      totalBatches: allBatches.length,
      totalCapacity,
      maxCap: Math.max(maxCap, 1),
    };
  }, [allBatches, sessions.length]);

  const filteredBatches = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      const resolvedSessionId = b.sessionId ?? b.session?.id ?? '';
      const sessionName =
        b.session?.name ?? (resolvedSessionId ? sessionLookup.get(resolvedSessionId)?.name ?? '' : '');
      const matchesQuery =
        query === '' ||
        b.name.toLowerCase().includes(query) ||
        sessionName.toLowerCase().includes(query);
      const matchesSession = sessionFilter === 'ALL' || resolvedSessionId === sessionFilter;
      return matchesQuery && matchesSession;
    });
  }, [batches, searchQuery, sessionFilter, sessionLookup]);

  const openCreateModal = () => {
    setEditingBatch(null);
    setIsFormOpen(true);
  };

  const handleEditClick = (batch: BatchRecord) => {
    setEditingBatch(batch);
    setIsFormOpen(true);
  };

  const handleDeleteClick = (batch: BatchRecord) => {
    setSelectedBatch(batch);
    setIsDeleteOpen(true);
  };

  const hasActiveFilters = searchQuery !== '' || sessionFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Academic Batches"
        description="Organize classes and cohorts (7th–12th, NEET, JEE) within Academic Sessions, capacities, and term windows."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          isLoading={initBatchesMutation.isPending}
          onClick={() => initBatchesMutation.mutate()}
        >
          {!initBatchesMutation.isPending && <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
          Init Standard
        </Button>
        <Button size="sm" onClick={openCreateModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Batch
        </Button>
      </PageHeader>

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={3} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={6} />
          </div>
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState type="error" retry={refetch} />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Academic Sessions
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <CalendarRange className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalSessions}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {currentSession ? `Current: ${currentSession.name}` : 'Configured academic cycles'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Active Batches
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Layers className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {metrics.totalBatches}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Branch academic cohorts</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Seat Capacity
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalCapacity}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Combined branch seating</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Session Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search batch or session (e.g., NEET, 10th)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search batches"
              />
            </div>

            <Select value={sessionFilter} onValueChange={setSessionFilter}>
              <SelectTrigger className="w-48 bg-background" aria-label="Filter by academic session">
                <SelectValue placeholder="All Sessions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Sessions</SelectItem>
                {sessions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="numeric">{s.name}</span>
                    {s.isCurrent ? ' (Current)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setSessionFilter('ALL');
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {filteredBatches.length} of {batches.length} batches
            </Badge>
          </div>

          {/* Batches Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {filteredBatches.length === 0 ? (
              <EmptyState
                type={hasActiveFilters ? 'search' : 'students'}
                title={hasActiveFilters ? 'No matching batches' : 'No batches configured yet'}
                description={
                  hasActiveFilters
                    ? 'Adjust your search query or academic session filter.'
                    : 'Create a custom batch or initialize the standard class and exam cohorts.'
                }
                action={
                  hasActiveFilters
                    ? {
                        label: 'Clear filters',
                        onClick: () => {
                          setSearchQuery('');
                          setSessionFilter('ALL');
                        },
                      }
                    : { label: 'Add Batch', onClick: openCreateModal }
                }
              />
            ) : (
              <Table aria-label="Academic batches list">
                <TableHeader>
                  <TableRow>
                    <TableHead>Batch Name</TableHead>
                    <TableHead>Academic Session</TableHead>
                    <TableHead>Academic Term</TableHead>
                    <TableHead>Seat Capacity</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBatches.map((batch) => {
                    const resolvedSession =
                      batch.session ??
                      (batch.sessionId ? sessionLookup.get(batch.sessionId) : undefined);
                    const capPct = Math.round(((batch.capacity || 0) / metrics.maxCap) * 100);

                    return (
                      <TableRow key={batch.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/20 bg-primary-subtle text-primary">
                              <Layers className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <span className="font-semibold text-foreground">{batch.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          {resolvedSession ? (
                            <Badge variant={resolvedSession.isCurrent ? 'default' : 'secondary'} className="numeric">
                              {resolvedSession.name}
                            </Badge>
                          ) : (
                            <span className="text-xs italic text-muted-foreground">Unassigned</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="numeric inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatDateBadge(batch.startDate)} → {formatDateBadge(batch.endDate)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="w-32 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="numeric font-semibold text-foreground">
                                {batch.capacity}
                              </span>
                              <span className="text-[11px] text-muted-foreground">seats</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-[width] duration-300"
                                style={{ width: `${Math.min(100, Math.max(8, capPct))}%` }}
                              />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Actions for ${batch.name}`}
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Actions</DropdownMenuLabel>
                              <DropdownMenuItem onClick={() => handleEditClick(batch)}>
                                <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                                Edit Batch
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => handleDeleteClick(batch)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        </>
      )}

      <BatchFormDialog
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingBatch(null);
        }}
        editingBatch={editingBatch}
        sessions={sessions}
        currentSession={currentSession}
      />

      {/* DELETE CONFIRMATION */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete batch?</DialogTitle>
            <DialogDescription>
              This action will permanently remove &ldquo;{selectedBatch?.name}&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (selectedBatch?.id) {
                  deleteMutation.mutate(selectedBatch.id);
                }
              }}
              isLoading={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting…' : 'Delete Batch'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
