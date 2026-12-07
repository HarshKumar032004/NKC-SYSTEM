'use client';

import { useMemo, useRef, useState } from 'react';
import type { EventClickArg, EventContentArg, EventDropArg } from '@fullcalendar/core';
import interactionPlugin from '@fullcalendar/interaction';
import type { EventResizeDoneArg } from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Filter, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import { SessionModal, type TimetableSessionRecord } from './components/session-modal';

const DAY_TO_INDEX = new Map<string, number>([
  ['SUNDAY', 0],
  ['MONDAY', 1],
  ['TUESDAY', 2],
  ['WEDNESDAY', 3],
  ['THURSDAY', 4],
  ['FRIDAY', 5],
  ['SATURDAY', 6],
]);

const INDEX_TO_DAY = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

type FilterType = 'ALL' | 'BATCH' | 'TEACHER' | 'ROOM';

interface FilterEntityOption {
  id: string;
  name?: string | null;
  sessionId?: string | null;
}

export default function TimetablePage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const calendarRef = useRef<FullCalendar>(null);

  const { sessions: academicSessions, currentSession } = useAcademicSessions();
  const [sessionFilter, setSessionFilter] = useState<string>('');
  const effectiveSessionId = sessionFilter || currentSession?.id || 'ALL';

  const [filterType, setFilterType] = useState<FilterType>('ALL');
  const [filterValue, setFilterValue] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<TimetableSessionRecord | null>(null);

  const {
    data: sessions = [],
    isLoading: sessionsLoading,
    isFetching,
    isError: sessionsError,
    refetch,
  } = useQuery<TimetableSessionRecord[]>({
    queryKey: ['timetable-sessions', activeBranchId, effectiveSessionId],
    queryFn: async () => {
      const res = await apiClient.get<TimetableSessionRecord[]>('/timetable', {
        params: effectiveSessionId !== 'ALL' ? { sessionId: effectiveSessionId } : undefined,
      });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  // Secondary filter entity datasets
  const { data: batches = [] } = useQuery<FilterEntityOption[]>({
    queryKey: ['timetable-filter-batches', activeBranchId, effectiveSessionId],
    queryFn: async () =>
      (
        await apiClient.get<FilterEntityOption[]>('/operations/batches', {
          params: effectiveSessionId !== 'ALL' ? { sessionId: effectiveSessionId } : undefined,
        })
      ).data,
    enabled: !!activeBranchId && filterType === 'BATCH',
    staleTime: 5 * 60 * 1000,
  });

  const { data: teachers = [] } = useQuery<FilterEntityOption[]>({
    queryKey: ['timetable-filter-teachers', activeBranchId],
    queryFn: async () => (await apiClient.get<FilterEntityOption[]>('/hr/teachers')).data,
    enabled: !!activeBranchId && filterType === 'TEACHER',
    staleTime: 5 * 60 * 1000,
  });

  const { data: rooms = [] } = useQuery<FilterEntityOption[]>({
    queryKey: ['timetable-filter-rooms', activeBranchId],
    queryFn: async () => (await apiClient.get<FilterEntityOption[]>('/operations/rooms')).data,
    enabled: !!activeBranchId && filterType === 'ROOM',
    staleTime: 5 * 60 * 1000,
  });

  const secondaryOptions =
    filterType === 'BATCH'
      ? batches
      : filterType === 'TEACHER'
        ? teachers
        : filterType === 'ROOM'
          ? rooms
          : [];

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (filterType === 'BATCH' && filterValue && s.batchId !== filterValue) return false;
      if (filterType === 'TEACHER' && filterValue && s.teacherId !== filterValue) return false;
      if (filterType === 'ROOM' && filterValue && s.roomId !== filterValue) return false;
      return true;
    });
  }, [filterType, filterValue, sessions]);

  const calendarEvents = useMemo(() => {
    return filteredSessions.map((s) => {
      const dayNumber = DAY_TO_INDEX.get(s.dayOfWeek) ?? 1;
      return {
        id: s.id,
        title: `${s.batch?.name || 'Batch'} — ${s.teacher?.name || 'Faculty'} (${s.room?.name || 'Room'})`,
        startTime: s.startTime,
        endTime: s.endTime,
        daysOfWeek: [dayNumber],
        extendedProps: s,
      };
    });
  }, [filteredSessions]);

  const updateSessionMutation = useMutation({
    mutationFn: async (data: {
      id: string;
      dayOfWeek: string;
      startTime: string;
      endTime: string;
    }) => {
      const res = await apiClient.put(`/timetable/${data.id}`, data);
      return res.data;
    },
    onSuccess: () => {
      toast.success('Session schedule updated.');
      queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update session.'));
      queryClient.invalidateQueries({ queryKey: ['timetable-sessions'] });
    },
  });

  const handleEventDropOrResize = (info: EventDropArg | EventResizeDoneArg) => {
    const { event } = info;
    if (!event.start || !event.end) return;

    const startStr = event.start.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    const endStr = event.end.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    const dayOfWeek = INDEX_TO_DAY.at(event.start.getDay());
    if (!dayOfWeek) return;

    updateSessionMutation.mutate({
      id: event.id,
      dayOfWeek,
      startTime: startStr,
      endTime: endStr,
    });
  };

  const handleEventClick = (info: EventClickArg) => {
    const raw = info.event.extendedProps as TimetableSessionRecord;
    setSelectedEvent(raw);
    setIsModalOpen(true);
  };

  const renderEventContent = (eventInfo: EventContentArg) => {
    const record = eventInfo.event.extendedProps as TimetableSessionRecord | undefined;
    const roomLocation = record?.room?.floor ? ` (${record.room.floor})` : '';
    return (
      <div className="flex h-full flex-col justify-between overflow-hidden px-1 py-0.5 text-left leading-tight">
        <div className="truncate text-[11px] font-semibold">
          {record?.batch?.name || 'Class Session'}
          {record?.batch?.session?.name ? ` · ${record.batch.session.name}` : ''}
        </div>
        <div className="numeric truncate text-[10px] opacity-90">
          {record?.startTime} – {record?.endTime}
        </div>
        {record?.room?.name && (
          <div className="truncate text-[10px] opacity-80">
            {record.room.name}
            {roomLocation}
            {record.teacher?.name ? ` · ${record.teacher.name}` : ''}
          </div>
        )}
      </div>
    );
  };

  const hasActiveFilter =
    filterType !== 'ALL' || filterValue !== '' || (sessionFilter !== '' && sessionFilter !== 'ALL');

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Timetable"
        description="Coordinate weekly class schedules across batches, faculty, and classrooms."
        actions={[
          {
            label: 'Create Session',
            onClick: () => {
              setSelectedEvent(null);
              setIsModalOpen(true);
            },
            icon: <CalendarPlus className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {/* Filter & Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Filter</span>
          </div>

          <Select
            value={effectiveSessionId}
            onValueChange={(value) => {
              setSessionFilter(value);
              if (filterType === 'BATCH') {
                setFilterValue('');
              }
            }}
          >
            <SelectTrigger className="w-[185px] bg-background" aria-label="Filter timetable by academic session">
              <SelectValue placeholder="Academic Session" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Academic Sessions</SelectItem>
              {academicSessions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  <span className="numeric">{s.name}</span>
                  {s.isCurrent ? ' (Current)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filterType}
            onValueChange={(value) => {
              setFilterType(value as FilterType);
              setFilterValue('');
            }}
          >
            <SelectTrigger className="w-[155px] bg-background" aria-label="Filter sessions by category">
              <SelectValue placeholder="Filter By" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Sessions</SelectItem>
              <SelectItem value="BATCH">By Batch</SelectItem>
              <SelectItem value="TEACHER">By Teacher</SelectItem>
              <SelectItem value="ROOM">By Room</SelectItem>
            </SelectContent>
          </Select>

          {filterType !== 'ALL' && (
            <Select
              value={filterValue || 'ALL'}
              onValueChange={(value) => setFilterValue(value === 'ALL' ? '' : value)}
            >
              <SelectTrigger className="w-[210px] bg-background" aria-label="Select specific filter target">
                <SelectValue
                  placeholder={
                    filterType === 'BATCH'
                      ? 'Select Batch'
                      : filterType === 'TEACHER'
                        ? 'Select Teacher'
                        : 'Select Room'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">
                  All{' '}
                  {filterType === 'BATCH'
                    ? 'Batches'
                    : filterType === 'TEACHER'
                      ? 'Teachers'
                      : 'Rooms'}
                </SelectItem>
                {secondaryOptions.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name || 'Unnamed'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {hasActiveFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setFilterType('ALL');
                setFilterValue('');
              }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {isFetching && !sessionsLoading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Updating timetable" />
          )}
          <Badge variant="secondary" className="numeric px-2.5 py-1">
            {filteredSessions.length} of {sessions.length} sessions
          </Badge>
        </div>
      </div>

      {/* Main Weekly Schedule Grid */}
      {sessionsLoading ? (
        <div className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="grid grid-cols-7 gap-3">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full rounded-md" />
            ))}
          </div>
          <Skeleton className="h-[540px] w-full rounded-lg" />
        </div>
      ) : sessionsError ? (
        <div className="rounded-xl border border-border bg-card shadow-xs">
          <EmptyState type="error" retry={refetch} />
        </div>
      ) : (
        <div className="nkc-timetable h-[calc(100vh-230px)] min-h-[580px] overflow-hidden rounded-xl border border-border bg-card p-4 shadow-xs">
          <FullCalendar
            ref={calendarRef}
            plugins={[timeGridPlugin, interactionPlugin]}
            initialView="timeGridWeek"
            allDaySlot={false}
            slotMinTime="07:00:00"
            slotMaxTime="22:00:00"
            events={calendarEvents}
            editable={true}
            droppable={true}
            eventDrop={handleEventDropOrResize}
            eventResize={handleEventDropOrResize}
            eventClick={handleEventClick}
            eventContent={renderEventContent}
            headerToolbar={{
              left: '',
              center: '',
              right: '',
            }}
            dayHeaderFormat={{ weekday: 'long' }}
            height="100%"
          />
        </div>
      )}

      <SessionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        session={selectedEvent}
        defaultSessionId={effectiveSessionId !== 'ALL' ? effectiveSessionId : currentSession?.id}
      />
    </div>
  );
}
