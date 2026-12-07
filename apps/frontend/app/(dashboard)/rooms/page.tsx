'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { ROOM_FACILITY_PRESETS, ROOM_TYPES } from '@nkc/shared-types';
import {
  Archive,
  Building2,
  DoorOpen,
  Layers,
  MapPin,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type RoomTypeValue = (typeof ROOM_TYPES)[number];

interface RoomRecord {
  id: string;
  name: string;
  capacity: number;
  roomType: RoomTypeValue;
  floor?: string | null;
  building?: string | null;
  facilities?: string[];
  description?: string | null;
  isActive: boolean;
  _count?: {
    timetableSessions?: number;
    exams?: number;
    maintenanceExpenses?: number;
  };
}

const roomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(100),
  capacity: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ message: 'Seating capacity is required' })
      .int('Seating capacity must be a whole number')
      .min(1, 'Capacity must be greater than 0'),
  ),
  roomType: z.enum(ROOM_TYPES),
  floor: z.string().trim().max(50).optional(),
  building: z.string().trim().max(100).optional(),
  facilities: z.array(z.string().trim()).default([]),
  description: z.string().trim().max(1000).optional(),
  isActive: z.boolean().default(true),
});

type RoomFormInput = z.input<typeof roomSchema>;
type RoomFormValues = z.infer<typeof roomSchema>;

function getRoomTypeMeta(roomType?: string): {
  label: string;
  variant: 'primary' | 'info' | 'warning' | 'success' | 'secondary' | 'outline';
} {
  switch (roomType) {
    case 'SCIENCE_LAB':
      return { label: 'Science Lab', variant: 'primary' };
    case 'COMPUTER_LAB':
      return { label: 'Computer Lab', variant: 'primary' };
    case 'SEMINAR_HALL':
      return { label: 'Seminar Hall', variant: 'secondary' };
    case 'AUDITORIUM':
      return { label: 'Auditorium', variant: 'warning' };
    case 'LIBRARY':
      return { label: 'Library', variant: 'success' };
    case 'OFFICE':
      return { label: 'Office', variant: 'outline' };
    case 'OTHER':
      return { label: 'Other Space', variant: 'outline' };
    case 'CLASSROOM':
    default:
      return { label: 'Classroom', variant: 'info' };
  }
}

function FacilitiesField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [customTag, setCustomTag] = useState('');

  const togglePreset = (preset: string) => {
    const exists = value.some((item) => item.toLowerCase() === preset.toLowerCase());
    if (exists) {
      onChange(value.filter((item) => item.toLowerCase() !== preset.toLowerCase()));
    } else {
      onChange([...value, preset]);
    }
  };

  const addCustomTag = () => {
    const cleaned = customTag.trim();
    if (!cleaned) return;
    if (!value.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      onChange([...value, cleaned]);
    }
    setCustomTag('');
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {ROOM_FACILITY_PRESETS.map((preset) => {
          const active = value.some((item) => item.toLowerCase() === preset.toLowerCase());
          return (
            <button
              key={preset}
              type="button"
              onClick={() => togglePreset(preset)}
              className={cn(
                'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {preset}
            </button>
          );
        })}
        {value
          .filter(
            (item) =>
              !ROOM_FACILITY_PRESETS.some(
                (preset) => preset.toLowerCase() === item.toLowerCase(),
              ),
          )
          .map((custom) => (
            <Badge key={custom} variant="secondary" className="gap-1">
              {custom}
              <button
                type="button"
                aria-label={`Remove facility ${custom}`}
                onClick={() => onChange(value.filter((v) => v !== custom))}
                className="ml-0.5 rounded hover:text-destructive"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </Badge>
          ))}
      </div>
      <div className="flex items-center gap-2">
        <Input
          placeholder="Add custom amenity (e.g. Podium, UPS)..."
          value={customTag}
          onChange={(e) => setCustomTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCustomTag();
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={addCustomTag}>
          Add
        </Button>
      </div>
    </div>
  );
}

export default function RoomsPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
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

  const invalidateRoomConsumers = () => {
    queryClient.invalidateQueries({ queryKey: ['rooms'] });
    queryClient.invalidateQueries({ queryKey: ['timetable-filter-rooms'] });
    queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
  };

  const createMutation = useMutation({
    mutationFn: (data: RoomFormValues) =>
      apiClient.post('/operations/rooms', {
        ...data,
        floor: data.floor?.trim() || undefined,
        building: data.building?.trim() || undefined,
        description: data.description?.trim() || undefined,
      }),
    onSuccess: () => {
      invalidateRoomConsumers();
      setIsCreateOpen(false);
      createForm.reset();
      toast.success('Room registered.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to create room.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; payload: RoomFormValues }) =>
      apiClient.put(`/operations/rooms/${data.id}`, {
        ...data.payload,
        floor: data.payload.floor?.trim() ?? '',
        building: data.payload.building?.trim() ?? '',
        description: data.payload.description?.trim() ?? '',
      }),
    onSuccess: () => {
      invalidateRoomConsumers();
      setIsEditOpen(false);
      toast.success('Room updated.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to update room.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/operations/rooms/${id}`),
    onSuccess: () => {
      invalidateRoomConsumers();
      setIsDeleteOpen(false);
      toast.success('Room archived.');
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
      roomType: 'CLASSROOM',
      floor: '',
      building: '',
      facilities: [],
      description: '',
      isActive: true,
    },
  });

  const editForm = useForm<RoomFormInput, unknown, RoomFormValues>({
    resolver: zodResolver(roomSchema),
    defaultValues: {
      name: '',
      capacity: 30,
      roomType: 'CLASSROOM',
      floor: '',
      building: '',
      facilities: [],
      description: '',
      isActive: true,
    },
  });

  const metrics = useMemo(() => {
    let totalSeats = 0;
    let maxCapacity = 0;
    let activeCount = 0;
    for (const room of rooms) {
      totalSeats += room.capacity || 0;
      maxCapacity = Math.max(maxCapacity, room.capacity || 0);
      if (room.isActive !== false) activeCount += 1;
    }
    const avgCapacity = rooms.length > 0 ? Math.round(totalSeats / rooms.length) : 0;
    return {
      totalRooms: rooms.length,
      activeCount,
      totalSeats,
      avgCapacity,
      maxCapacity: Math.max(maxCapacity, 1),
    };
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (typeFilter !== 'ALL' && r.roomType !== typeFilter) return false;
      if (!q) return true;
      const facilityMatch = (r.facilities ?? []).some((f) => f.toLowerCase().includes(q));
      return (
        r.name.toLowerCase().includes(q) ||
        (r.floor ?? '').toLowerCase().includes(q) ||
        (r.building ?? '').toLowerCase().includes(q) ||
        facilityMatch
      );
    });
  }, [rooms, searchQuery, typeFilter]);

  const handleEditClick = (room: RoomRecord) => {
    setSelectedRoom(room);
    editForm.reset({
      name: room.name,
      capacity: room.capacity,
      roomType: room.roomType ?? 'CLASSROOM',
      floor: room.floor ?? '',
      building: room.building ?? '',
      facilities: room.facilities ?? [],
      description: room.description ?? '',
      isActive: room.isActive !== false,
    });
    setIsEditOpen(true);
  };

  const handleDeleteClick = (room: RoomRecord) => {
    setSelectedRoom(room);
    setIsDeleteOpen(true);
  };

  const hasFilters = searchQuery !== '' || typeFilter !== 'ALL';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Classrooms, Labs & Venues"
        description="Manage physical rooms, room categories, floor/building locations, facilities, and active scheduling availability."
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
              <Skeleton key={i} className="h-52 rounded-xl" />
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Spaces
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.totalRooms}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">{metrics.activeCount}</span> active for scheduling
                </p>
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
                  <Layers className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {metrics.avgCapacity}{' '}
                  <span className="font-sans text-xs font-normal text-muted-foreground">seats</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Across branch venues</p>
              </CardContent>
            </Card>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                placeholder="Search name, floor, building, facility..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background pl-9"
                aria-label="Search classrooms"
              />
            </div>

            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-[180px] bg-background" aria-label="Filter by room type">
                <SelectValue placeholder="All Room Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Room Types</SelectItem>
                {ROOM_TYPES.map((rt) => (
                  <SelectItem key={rt} value={rt}>
                    {getRoomTypeMeta(rt).label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setTypeFilter('ALL');
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}

            <Badge variant="secondary" className="numeric ml-auto">
              {filteredRooms.length} of {rooms.length} rooms
            </Badge>
          </div>

          {filteredRooms.length === 0 ? (
            <Card>
              <CardContent className="p-0">
                <EmptyState
                  type={hasFilters ? 'search' : 'generic'}
                  title={hasFilters ? 'No matching rooms' : 'No classrooms added yet'}
                  description={
                    hasFilters
                      ? 'Adjust your room search or type filter.'
                      : 'Add classrooms, labs, and halls to enable rich timetable & exam scheduling.'
                  }
                  action={
                    hasFilters
                      ? {
                          label: 'Clear filters',
                          onClick: () => {
                            setSearchQuery('');
                            setTypeFilter('ALL');
                          },
                        }
                      : { label: 'Add Room', onClick: () => setIsCreateOpen(true) }
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredRooms.map((room) => {
                const typeMeta = getRoomTypeMeta(room.roomType);
                const capPct = Math.round(((room.capacity || 0) / metrics.maxCapacity) * 100);
                const locationText = [room.building, room.floor].filter(Boolean).join(' · ');

                return (
                  <Card
                    key={room.id}
                    variant="interactive"
                    className={cn(
                      'flex flex-col justify-between overflow-hidden',
                      room.isActive === false && 'opacity-75',
                    )}
                  >
                    <CardHeader className="space-y-3 pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={typeMeta.variant}>{typeMeta.label}</Badge>
                          <Badge variant={room.isActive === false ? 'warning' : 'success'}>
                            {room.isActive === false ? 'Inactive' : 'Active'}
                          </Badge>
                        </div>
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
                          <Building2 className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate text-base font-semibold text-foreground">
                            {room.name}
                          </CardTitle>
                          {locationText && (
                            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {locationText}
                            </p>
                          )}
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3 pb-4">
                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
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
                      </div>

                      {room.facilities && room.facilities.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {room.facilities.map((facility) => (
                            <Badge key={facility} variant="outline" className="text-[11px]">
                              {facility}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {room.description && (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {room.description}
                        </p>
                      )}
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add New Room</DialogTitle>
            <DialogDescription>
              Configure venue type, capacity, building location, and installed facilities.
            </DialogDescription>
          </DialogHeader>
          <Form {...createForm}>
            <form
              onSubmit={createForm.handleSubmit((data) => createMutation.mutate(data))}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                  name="roomType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Room Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROOM_TYPES.map((rt) => (
                            <SelectItem key={rt} value={rt}>
                              {getRoomTypeMeta(rt).label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <FormField
                  control={createForm.control}
                  name="capacity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Capacity <span className="text-destructive">*</span>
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
                <FormField
                  control={createForm.control}
                  name="building"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Building / Wing</FormLabel>
                      <FormControl>
                        <Input placeholder="Main Block" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={createForm.control}
                  name="floor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Floor</FormLabel>
                      <FormControl>
                        <Input placeholder="2nd Floor" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={createForm.control}
                name="facilities"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facilities &amp; Equipment</FormLabel>
                    <FormControl>
                      <FacilitiesField
                        value={field.value ?? []}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={createForm.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes / Accessibility (optional)</FormLabel>
                    <FormControl>
                      <Textarea rows={2} placeholder="AV setup details, seating layout..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={createForm.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
                    <div>
                      <FormLabel className="text-sm font-medium">Active for Scheduling</FormLabel>
                      <p className="text-xs text-muted-foreground">
                        Inactive rooms cannot be assigned to new timetable classes or exams.
                      </p>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Room</DialogTitle>
            <DialogDescription>
              Update venue classification, capacity, location, amenities, or scheduling status.
            </DialogDescription>
          </DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((data) => {
                if (!selectedRoom) return;
                updateMutation.mutate({ id: selectedRoom.id, payload: data });
              })}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                  name="roomType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Room Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROOM_TYPES.map((rt) => (
                            <SelectItem key={rt} value={rt}>
                              {getRoomTypeMeta(rt).label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <FormField
                  control={editForm.control}
                  name="capacity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Capacity <span className="text-destructive">*</span>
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
                <FormField
                  control={editForm.control}
                  name="building"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Building / Wing</FormLabel>
                      <FormControl>
                        <Input placeholder="Main Block" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={editForm.control}
                  name="floor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Floor</FormLabel>
                      <FormControl>
                        <Input placeholder="2nd Floor" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={editForm.control}
                name="facilities"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facilities &amp; Equipment</FormLabel>
                    <FormControl>
                      <FacilitiesField
                        value={field.value ?? []}
                        onChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={editForm.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes / Accessibility (optional)</FormLabel>
                    <FormControl>
                      <Textarea rows={2} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={editForm.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
                    <div>
                      <FormLabel className="text-sm font-medium">Active for Scheduling</FormLabel>
                      <p className="text-xs text-muted-foreground">
                        Inactive rooms are hidden from active timetable &amp; exam selection.
                      </p>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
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
            <DialogTitle>Archive room?</DialogTitle>
            <DialogDescription>
              &ldquo;{selectedRoom?.name}&rdquo; will be archived and hidden from future timetable
              or exam scheduling.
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
