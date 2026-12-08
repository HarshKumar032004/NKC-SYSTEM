'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ROOM_TYPES } from '@nkc/shared-types';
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
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useRooms } from '@/lib/hooks/use-rooms';
import { cn } from '@/lib/utils';
import { RoomFormDialog, type RoomTypeValue } from './components/room-form-dialog';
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
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';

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

export default function RoomsPage() {
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomRecord | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<RoomRecord | null>(null);

  const { rooms, isLoading, isError, refetch } = useRooms<RoomRecord>();

  const invalidateRoomConsumers = () => {
    queryClient.invalidateQueries({ queryKey: ['rooms'] });
    queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
  };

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

  const openCreateModal = () => {
    setEditingRoom(null);
    setIsFormOpen(true);
  };

  const handleEditClick = (room: RoomRecord) => {
    setEditingRoom(room);
    setIsFormOpen(true);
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
            onClick: openCreateModal,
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
                      : { label: 'Add Room', onClick: openCreateModal }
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

      <RoomFormDialog
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingRoom(null);
        }}
        editingRoom={editingRoom}
      />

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
