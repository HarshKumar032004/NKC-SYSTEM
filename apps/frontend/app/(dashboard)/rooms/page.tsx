'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Archive,
  DoorOpen,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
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
import { NumericInput } from '@/components/ui/numeric-input';
import { PageHeader } from '@/components/ui/page-header';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';

interface RoomRecord {
  id: string;
  name: string;
  capacity: number;
}

const roomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required'),
  capacity: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ message: 'Seating capacity is required' })
      .int('Seating capacity must be a whole number')
      .min(1, 'Capacity must be greater than 0'),
  ),
});

type RoomFormInput = z.input<typeof roomSchema>;
type RoomFormValues = z.infer<typeof roomSchema>;

function inferRoomTier(capacity: number) {
  if (capacity >= 80) return { label: 'Lecture Hall', variant: 'primary' as const };
  if (capacity >= 35) return { label: 'Classroom', variant: 'info' as const };
  return { label: 'Lab / Seminar', variant: 'warning' as const };
}

export default function RoomsPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<RoomRecord | null>(null);

  const {
    data: rooms = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<RoomRecord[]>({
    queryKey: ['rooms', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<RoomRecord[]>('/operations/rooms');
      return res.data;
    },
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const createMutation = useMutation({
    mutationFn: (data: RoomFormValues) => apiClient.post('/operations/rooms', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
      setIsCreateOpen(false);
      createForm.reset();
      toast.success('Classroom created.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to create room.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; payload: RoomFormValues }) =>
      apiClient.put(`/operations/rooms/${data.id}`, data.payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
      setIsEditOpen(false);
      toast.success('Classroom updated.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to update room.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/operations/rooms/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
      setIsDeleteOpen(false);
      toast.success('Classroom archived.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to archive room.'));
    },
  });

  const createForm = useForm<RoomFormInput, unknown, RoomFormValues>({
    resolver: zodResolver(roomSchema),
    defaultValues: {
      name: '',
      capacity: 30,
    },
  });

  const editForm = useForm<RoomFormInput, unknown, RoomFormValues>({
    resolver: zodResolver(roomSchema),
    defaultValues: {
      name: '',
      capacity: 30,
    },
  });

  const metrics = useMemo(() => {
    let totalSeats = 0;
    let maxCapacity = 0;
    for (const room of rooms) {
      totalSeats += room.capacity || 0;
      maxCapacity = Math.max(maxCapacity, room.capacity || 0);
    }
    const avgCapacity = rooms.length > 0 ? Math.round(totalSeats / rooms.length) : 0;
    return {
      totalRooms: rooms.length,
      totalSeats,
      avgCapacity,
      maxCapacity: Math.max(maxCapacity, 1),
    };
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => r.name.toLowerCase().includes(q));
  }, [rooms, searchQuery]);

  const handleEditClick = (room: RoomRecord) => {
    setSelectedRoom(room);
    editForm.reset({
      name: room.name,
      capacity: room.capacity,
    });
    setIsEditOpen(true);
  };

  const handleDeleteClick = (room: RoomRecord) => {
    setSelectedRoom(room);
    setIsDeleteOpen(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Classrooms & Labs"
        description="Manage physical lecture rooms, labs, and verified seating capacities."
        actions={[
          {
            label: 'Add Room',
            onClick: () => setIsCreateOpen(true),
            icon: <Plus className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {isLoading ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={3} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-44 rounded-xl" />
            ))}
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
          {/* Capacity KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Rooms
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalRooms}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Active instructional spaces</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Seating Capacity
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {metrics.totalSeats}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Simultaneous student seats</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Average Room Size
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.avgCapacity}{' '}
                  <span className="font-sans text-xs font-normal text-muted-foreground">seats</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Per scheduled classroom</p>
              </CardContent>
            </Card>
          </div>

          {/* Search Bar */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search classroom or lab name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search classrooms"
              />
            </div>

            {searchQuery !== '' && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setSearchQuery('')}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {filteredRooms.length} of {rooms.length} rooms
            </Badge>
          </div>

          {/* Room Cards Grid */}
          {filteredRooms.length === 0 ? (
            <Card>
              <CardContent className="p-0">
                <EmptyState
                  type={searchQuery ? 'search' : 'generic'}
                  title={searchQuery ? 'No matching classrooms' : 'No classrooms added yet'}
                  description={
                    searchQuery
                      ? 'Adjust your room search query.'
                      : 'Add classrooms and labs to enable timetable conflict checks.'
                  }
                  action={
                    searchQuery
                      ? { label: 'Clear search', onClick: () => setSearchQuery('') }
                      : { label: 'Add Room', onClick: () => setIsCreateOpen(true) }
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredRooms.map((room) => {
                const tier = inferRoomTier(room.capacity);
                const capPct = Math.round(((room.capacity || 0) / metrics.maxCapacity) * 100);

                return (
                  <Card
                    key={room.id}
                    variant="interactive"
                    className="flex flex-col justify-between overflow-hidden"
                  >
                    <CardHeader className="space-y-3 pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <Badge variant={tier.variant}>{tier.label}</Badge>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${room.name}`}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Actions</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => handleEditClick(room)}>
                              <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                              Edit Room
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => handleDeleteClick(room)}
                            >
                              <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
                              Archive Room
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary-subtle text-primary">
                          <DoorOpen className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <CardTitle className="truncate text-base font-semibold text-foreground">
                          {room.name}
                        </CardTitle>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-2 pb-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Seating capacity</span>
                        <span className="numeric font-bold text-foreground">
                          {room.capacity} seats
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-300"
                          style={{ width: `${Math.min(100, Math.max(10, capPct))}%` }}
                        />
                      </div>
                    </CardContent>

                    <CardFooter className="flex items-center justify-between border-t border-border/70 bg-muted/25 px-6 py-2.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEditClick(room)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                        onClick={() => handleDeleteClick(room)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CREATE MODAL */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Room</DialogTitle>
            <DialogDescription>Register a classroom, seminar space, or lab.</DialogDescription>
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
                    <FormLabel>
                      Room Name / Code <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="Room 101, Physics Lab" {...field} />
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
                    <FormLabel>
                      Seating Capacity <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal={false}
                        placeholder="30"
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
              <DialogFooter className="border-t border-border pt-4">
                <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={createMutation.isPending}>
                  {createMutation.isPending ? 'Saving…' : 'Save Room'}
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
            <DialogTitle>Edit Room</DialogTitle>
            <DialogDescription>Update room label or seating capacity.</DialogDescription>
          </DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((data) => {
                if (!selectedRoom) return;
                updateMutation.mutate({ id: selectedRoom.id, payload: data });
              })}
              className="space-y-4"
            >
              <FormField
                control={editForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Room Name / Code <span className="text-destructive">*</span>
                    </FormLabel>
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
                    <FormLabel>
                      Seating Capacity <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal={false}
                        placeholder="30"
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
              <DialogFooter className="border-t border-border pt-4">
                <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>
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

      {/* ARCHIVE CONFIRMATION */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive classroom?</DialogTitle>
            <DialogDescription>
              &ldquo;{selectedRoom?.name}&rdquo; will be archived and hidden from future timetable
              scheduling.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (selectedRoom?.id) {
                  deleteMutation.mutate(selectedRoom.id);
                }
              }}
              isLoading={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Archiving…' : 'Archive Room'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
