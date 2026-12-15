'use client';

import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ROOM_FACILITY_PRESETS, ROOM_TYPES } from '@nkc/shared-types';
import { X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type RoomTypeValue = (typeof ROOM_TYPES)[number];

export interface RoomModalRecord {
  id: string;
  name: string;
  capacity: number;
  roomType: RoomTypeValue;
  floor?: string | null;
  building?: string | null;
  facilities?: string[];
  description?: string | null;
  isActive: boolean;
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

export function getRoomTypeLabel(roomType?: string): string {
  switch (roomType) {
    case 'SCIENCE_LAB':
      return 'Science Lab';
    case 'COMPUTER_LAB':
      return 'Computer Lab';
    case 'SEMINAR_HALL':
      return 'Seminar Hall';
    case 'AUDITORIUM':
      return 'Auditorium';
    case 'LIBRARY':
      return 'Library';
    case 'OFFICE':
      return 'Office';
    case 'OTHER':
      return 'Other Space';
    case 'CLASSROOM':
    default:
      return 'Classroom';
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

interface RoomFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  editingRoom: RoomModalRecord | null;
}

export function RoomFormDialog({ isOpen, onClose, editingRoom }: RoomFormDialogProps) {
  const queryClient = useQueryClient();
  const isEditing = Boolean(editingRoom);

  const form = useForm<RoomFormInput, unknown, RoomFormValues>({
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

  useEffect(() => {
    if (!isOpen) return;
    if (editingRoom) {
      form.reset({
        name: editingRoom.name,
        capacity: editingRoom.capacity,
        roomType: editingRoom.roomType ?? 'CLASSROOM',
        floor: editingRoom.floor ?? '',
        building: editingRoom.building ?? '',
        facilities: editingRoom.facilities ?? [],
        description: editingRoom.description ?? '',
        isActive: editingRoom.isActive !== false,
      });
    } else {
      form.reset({
        name: '',
        capacity: 30,
        roomType: 'CLASSROOM',
        floor: '',
        building: '',
        facilities: [],
        description: '',
        isActive: true,
      });
    }
  }, [isOpen, editingRoom, form]);

  const invalidateRoomConsumers = () => {
    queryClient.invalidateQueries({ queryKey: ['rooms'] });
    queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (data: RoomFormValues): Promise<void> => {
      if (editingRoom) {
        await apiClient.put(`/operations/rooms/${editingRoom.id}`, {
          ...data,
          floor: data.floor?.trim() ?? '',
          building: data.building?.trim() ?? '',
          description: data.description?.trim() ?? '',
        });
        return;
      }
      await apiClient.post('/operations/rooms', {
        ...data,
        floor: data.floor?.trim() || undefined,
        building: data.building?.trim() || undefined,
        description: data.description?.trim() || undefined,
      });
    },
    onSuccess: () => {
      invalidateRoomConsumers();
      toast.success(editingRoom ? 'Room updated.' : 'Room registered.');
      onClose();
    },
    onError: (error: unknown) => {
      toast.error(
        getApiErrorMessage(error, editingRoom ? 'Failed to update room.' : 'Failed to create room.'),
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
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Room' : 'Add New Room'}</DialogTitle>
          <DialogDescription>
            Configure venue type, capacity, building location, and installed facilities.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((data) => saveMutation.mutate(data))} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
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
                control={form.control}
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
                            {getRoomTypeLabel(rt)}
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
                control={form.control}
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
                control={form.control}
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
                control={form.control}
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
              control={form.control}
              name="facilities"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Facilities &amp; Equipment</FormLabel>
                  <FormControl>
                    <FacilitiesField value={field.value ?? []} onChange={field.onChange} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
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
              control={form.control}
              name="isActive"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
                  <div>
                    <FormLabel className="text-sm font-medium">Active for Scheduling</FormLabel>
                    <p className="text-xs text-muted-foreground">
                      {isEditing
                        ? 'Inactive rooms are hidden from active timetable & exam selection.'
                        : 'Inactive rooms cannot be assigned to new timetable classes or exams.'}
                    </p>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={saveMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving…' : isEditing ? 'Save Changes' : 'Save Room'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
