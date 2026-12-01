'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  BookOpen,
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
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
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
import { EmptyState } from '@/components/ui/empty-state';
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
  courseId: string;
  startDate?: string | null;
  endDate?: string | null;
}

interface CourseRecord {
  id: string;
  name: string;
  code: string;
  baseFee?: number | null;
}

const batchSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  capacity: z.number().min(1, 'Capacity must be greater than 0'),
  courseId: z.string().min(1, 'Course is required'),
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().min(1, 'End date is required'),
});

type BatchFormValues = z.infer<typeof batchSchema>;

function formatDateBadge(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function BatchesPage() {
  const { activeBranchId } = useAuthStore();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<BatchRecord | null>(null);

  const {
    data: batches = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<BatchRecord[]>({
    queryKey: ['batches', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<BatchRecord[]>('/operations/batches', {
        params: { branchId: activeBranchId },
      });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  const { data: courses = [] } = useQuery<CourseRecord[]>({
    queryKey: ['courses', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<CourseRecord[]>('/operations/courses');
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  const createMutation = useMutation({
    mutationFn: (data: BatchFormValues) => apiClient.post('/operations/batches', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsCreateOpen(false);
      createForm.reset();
      toast.success('Batch created successfully');
    },
    onError: (error: unknown) => {
      const msg = (error as { response?: { data?: { message?: string | string[] } } })?.response
        ?.data?.message;
      toast.error(Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to create batch.');
    },
  });

  const initBatchesMutation = useMutation({
    mutationFn: () => apiClient.post('/operations/batches/init'),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      queryClient.invalidateQueries({ queryKey: ['courses'] });
      const added = (res.data as { added?: number })?.added ?? 0;
      toast.success(
        added > 0
          ? `Initialized ${added} standard academic batches`
          : 'All standard batches are already present',
      );
    },
    onError: (error: unknown) => {
      const msg = (error as { response?: { data?: { message?: string } } })?.response?.data
        ?.message;
      toast.error(msg || 'Failed to initialize standard batches.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; payload: BatchFormValues }) =>
      apiClient.put(`/operations/batches/${data.id}`, data.payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsEditOpen(false);
      toast.success('Batch updated successfully');
    },
    onError: (error: unknown) => {
      const msg = (error as { response?: { data?: { message?: string | string[] } } })?.response
        ?.data?.message;
      toast.error(Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to update batch.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/operations/batches/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsDeleteOpen(false);
      toast.success('Batch deleted successfully');
    },
    onError: (error: unknown) => {
      const msg = (error as { response?: { data?: { message?: string | string[] } } })?.response
        ?.data?.message;
      toast.error(Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to delete batch.');
    },
  });

  const createForm = useForm<BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      name: '',
      capacity: 60,
      courseId: '',
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1))
        .toISOString()
        .split('T')[0],
    },
  });

  const editForm = useForm<BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      name: '',
      capacity: 60,
      courseId: '',
      startDate: '',
      endDate: '',
    },
  });

  const courseLookup = useMemo(() => {
    const map = new Map<string, CourseRecord>();
    for (const c of courses) {
      map.set(c.id, c);
    }
    return map;
  }, [courses]);

  const metrics = useMemo(() => {
    let totalCapacity = 0;
    let maxCap = 0;
    for (const b of batches) {
      totalCapacity += b.capacity || 0;
      maxCap = Math.max(maxCap, b.capacity || 0);
    }
    return {
      totalCourses: courses.length,
      totalBatches: batches.length,
      totalCapacity,
      maxCap: Math.max(maxCap, 1),
    };
  }, [batches, courses.length]);

  const filteredBatches = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      const courseName = courseLookup.get(b.courseId)?.name || '';
      const matchesQuery =
        query === '' ||
        b.name.toLowerCase().includes(query) ||
        courseName.toLowerCase().includes(query);
      const matchesCourse = courseFilter === 'ALL' || b.courseId === courseFilter;
      return matchesQuery && matchesCourse;
    });
  }, [batches, courseFilter, courseLookup, searchQuery]);

  const handleEditClick = (batch: BatchRecord) => {
    setSelectedBatch(batch);
    editForm.reset({
      name: batch.name,
      capacity: batch.capacity,
      courseId: batch.courseId || '',
      startDate: batch.startDate ? new Date(batch.startDate).toISOString().split('T')[0] : '',
      endDate: batch.endDate ? new Date(batch.endDate).toISOString().split('T')[0] : '',
    });
    setIsEditOpen(true);
  };

  const handleDeleteClick = (batch: BatchRecord) => {
    setSelectedBatch(batch);
    setIsDeleteOpen(true);
  };

  const hasActiveFilters = searchQuery !== '' || courseFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Courses & Batches"
        description="Manage academic tracks, active cohort capacities, and term durations."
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
        <Button size="sm" onClick={() => setIsCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Batch
        </Button>
      </PageHeader>

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={3} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={5} />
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
                  Active Courses
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalCourses}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Configured curriculum tracks</p>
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

          {/* Search & Course Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search batch or course..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search batches"
              />
            </div>

            <Select value={courseFilter} onValueChange={setCourseFilter}>
              <SelectTrigger className="w-48 bg-background" aria-label="Filter by course">
                <SelectValue placeholder="All Courses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Courses</SelectItem>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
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
                  setCourseFilter('ALL');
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
                    ? 'Adjust your search query or selected course filter.'
                    : 'Create a custom batch or initialize the standard cohort tracks.'
                }
                action={
                  hasActiveFilters
                    ? {
                        label: 'Clear filters',
                        onClick: () => {
                          setSearchQuery('');
                          setCourseFilter('ALL');
                        },
                      }
                    : { label: 'Add Batch', onClick: () => setIsCreateOpen(true) }
                }
              />
            ) : (
              <Table aria-label="Academic batches list">
                <TableHeader>
                  <TableRow>
                    <TableHead>Batch Name</TableHead>
                    <TableHead>Course Track</TableHead>
                    <TableHead>Academic Term</TableHead>
                    <TableHead>Seat Capacity</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBatches.map((batch) => {
                    const course = courseLookup.get(batch.courseId);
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
                          {course ? (
                            <Badge variant="outline">{course.name}</Badge>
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

      {/* CREATE MODAL */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Batch</DialogTitle>
            <DialogDescription>Configure cohort capacity, track, and schedule window.</DialogDescription>
          </DialogHeader>
          <Form {...createForm}>
            <form
              onSubmit={createForm.handleSubmit((data) => createMutation.mutate(data))}
              className="space-y-4"
            >
              <FormField
                control={createForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name (e.g. 10th Standard)</FormLabel>
                    <FormControl>
                      <Input placeholder="10th" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={createForm.control}
                name="capacity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacity</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        className="numeric"
                        {...field}
                        onChange={(e) => field.onChange(Number.parseInt(e.target.value, 10) || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={createForm.control}
                name="courseId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Course</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select course" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {courses.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={createForm.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Start Date</FormLabel>
                      <FormControl>
                        <Input type="date" className="numeric" {...field} />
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
                      <FormLabel>End Date</FormLabel>
                      <FormControl>
                        <Input type="date" className="numeric" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter className="border-t border-border pt-4">
                <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={createMutation.isPending}>
                  Save Batch
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* EDIT MODAL */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Batch</DialogTitle>
            <DialogDescription>Modify cohort details and seat allocation.</DialogDescription>
          </DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((data) => {
                if (!selectedBatch) return;
                updateMutation.mutate({ id: selectedBatch.id, payload: data });
              })}
              className="space-y-4"
            >
              <FormField
                control={editForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editForm.control}
                name="capacity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Capacity</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        className="numeric"
                        {...field}
                        onChange={(e) => field.onChange(Number.parseInt(e.target.value, 10) || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editForm.control}
                name="courseId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Course</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select course" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {courses.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={editForm.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Start Date</FormLabel>
                      <FormControl>
                        <Input type="date" className="numeric" {...field} />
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
                      <FormLabel>End Date</FormLabel>
                      <FormControl>
                        <Input type="date" className="numeric" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter className="border-t border-border pt-4">
                <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={updateMutation.isPending}>
                  Save Changes
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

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
              Delete Batch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
