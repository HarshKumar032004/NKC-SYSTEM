'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BedDouble,
  CalendarDays,
  Loader2,
  LogOut,
  Pencil,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';

function formatDate(value?: string | null) {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

export interface HostelStayRecord {
  id: string;
  branchId: string;
  studentId: string;
  sessionId?: string | null;
  checkInDate: string;
  leaveDate?: string | null;
  hostelName?: string | null;
  roomNo?: string | null;
  status: 'ACTIVE_HOSTELER' | 'LEFT_TO_DAY_SCHOLAR' | 'COMPLETED';
  remarks?: string | null;
  createdAt: string;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  recordedBy?: { id: string; name?: string | null; email: string } | null;
  updatedBy?: { id: string; name?: string | null; email: string } | null;
}

interface HostelHistoryResponse {
  studentId: string;
  isHosteler: boolean;
  activeStay: HostelStayRecord | null;
  stays: HostelStayRecord[];
}

const HOSTEL_EDIT_ROLES = new Set([
  'SUPER_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'RECEPTIONIST',
  'COUNSELOR',
]);

function toInputDateValue(iso?: string | null) {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function getTodayInputDate() {
  return new Date().toISOString().slice(0, 10);
}

function HostelCheckInDialog({
  open,
  onOpenChange,
  studentId,
  defaultSessionId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string;
  defaultSessionId?: string | null;
}) {
  const queryClient = useQueryClient();
  const { sessions } = useAcademicSessions();

  const [checkInDate, setCheckInDate] = useState(getTodayInputDate());
  const [hostelName, setHostelName] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [sessionId, setSessionId] = useState(defaultSessionId || '');
  const [remarks, setRemarks] = useState('');

  const checkInMutation = useMutation({
    mutationFn: async () => {
      await apiClient.post(`/students/${studentId}/hostel-history/check-in`, {
        checkInDate,
        hostelName: hostelName.trim() || undefined,
        roomNo: roomNo.trim() || undefined,
        sessionId: sessionId || undefined,
        remarks: remarks.trim() || undefined,
      });
    },
    onSuccess: async () => {
      toast.success('Hostel check-in recorded and student marked as Hosteler.');
      onOpenChange(false);
      setHostelName('');
      setRoomNo('');
      setRemarks('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-hostel-history', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['students'] }),
      ]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to record hostel check-in.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInDate) {
      toast.error('Please select a check-in date.');
      return;
    }
    checkInMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Record Hostel Check-In</DialogTitle>
          <DialogDescription>
            Log when this student moves into hostel accommodation. Their profile will reflect
            Hosteler status automatically.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="hostel-checkin-date">
                Check-In Date <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="hostel-checkin-date"
                type="date"
                value={checkInDate}
                onChange={(e) => setCheckInDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hostel-session">Academic Session</Label>
              <Select
                value={sessionId || 'AUTO'}
                onValueChange={(v) => setSessionId(v === 'AUTO' ? '' : v)}
              >
                <SelectTrigger id="hostel-session">
                  <SelectValue placeholder="Active session" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">Current / Student Session</SelectItem>
                  {sessions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="hostel-name">Hostel Building</Label>
              <Input
                id="hostel-name"
                value={hostelName}
                onChange={(e) => setHostelName(e.target.value)}
                placeholder="e.g., Ashoka Bhavan"
                maxLength={120}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hostel-room">Room Number</Label>
              <Input
                id="hostel-room"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="e.g., 204-B"
                maxLength={60}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hostel-checkin-remarks">Remarks</Label>
            <Textarea
              id="hostel-checkin-remarks"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Bed/locker allocation details or guardian notes…"
              maxLength={500}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={checkInMutation.isPending}>
              {checkInMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Save Check-In
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HostelLeaveDialog({
  stay,
  onClose,
  studentId,
}: {
  stay: HostelStayRecord | null;
  onClose: () => void;
  studentId: string;
}) {
  const queryClient = useQueryClient();
  const [leaveDate, setLeaveDate] = useState(getTodayInputDate());
  const [status, setStatus] = useState<'LEFT_TO_DAY_SCHOLAR' | 'COMPLETED'>('LEFT_TO_DAY_SCHOLAR');
  const [remarks, setRemarks] = useState('');

  const leaveMutation = useMutation({
    mutationFn: async () => {
      if (!stay) return;
      await apiClient.patch(`/students/${studentId}/hostel-history/${stay.id}/leave`, {
        leaveDate,
        status,
        remarks: remarks.trim() || undefined,
      });
    },
    onSuccess: async () => {
      toast.success(
        status === 'LEFT_TO_DAY_SCHOLAR'
          ? 'Hostel exit recorded. Student transitioned to Day Scholar.'
          : 'Hostel stay marked as completed.',
      );
      onClose();
      setRemarks('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-hostel-history', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['students'] }),
      ]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to record hostel exit date.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveDate) {
      toast.error('Please select the hostel leave date.');
      return;
    }
    leaveMutation.mutate();
  };

  return (
    <Dialog open={Boolean(stay)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Mark Hostel Leave / Day Scholar</DialogTitle>
          <DialogDescription>
            Record the exact date this student left the hostel. Transition history is stored
            permanently for fee reconciliation and No-Dues clearance.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="hostel-leave-date">
              Leave Date <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="hostel-leave-date"
              type="date"
              value={leaveDate}
              min={toInputDateValue(stay?.checkInDate) || undefined}
              onChange={(e) => setLeaveDate(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hostel-leave-status">Transition Type</Label>
            <Select
              value={status}
              onValueChange={(v) => setStatus(v as 'LEFT_TO_DAY_SCHOLAR' | 'COMPLETED')}
            >
              <SelectTrigger id="hostel-leave-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="LEFT_TO_DAY_SCHOLAR">Shifted to Day Scholar</SelectItem>
                <SelectItem value="COMPLETED">Hostel Stay Completed</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hostel-leave-remarks">Remarks</Label>
            <Textarea
              id="hostel-leave-remarks"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Room handover note or reason for shifting to Day Scholar…"
              maxLength={500}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={leaveMutation.isPending}>
              {leaveMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Confirm Hostel Exit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditHostelStayDialog({
  stay,
  onClose,
  studentId,
}: {
  stay: HostelStayRecord | null;
  onClose: () => void;
  studentId: string;
}) {
  const queryClient = useQueryClient();
  const [checkInDate, setCheckInDate] = useState(toInputDateValue(stay?.checkInDate));
  const [leaveDate, setLeaveDate] = useState(toInputDateValue(stay?.leaveDate));
  const [hostelName, setHostelName] = useState(stay?.hostelName ?? '');
  const [roomNo, setRoomNo] = useState(stay?.roomNo ?? '');
  const [remarks, setRemarks] = useState(stay?.remarks ?? '');

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!stay) return;
      await apiClient.patch(`/students/${studentId}/hostel-history/${stay.id}`, {
        checkInDate: checkInDate || undefined,
        leaveDate: stay.status !== 'ACTIVE_HOSTELER' ? leaveDate || null : undefined,
        hostelName: hostelName.trim() || null,
        roomNo: roomNo.trim() || null,
        remarks: remarks.trim() || null,
      });
    },
    onSuccess: async () => {
      toast.success('Hostel stay details updated.');
      onClose();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-hostel-history', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] }),
      ]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to update hostel stay record.'));
    },
  });

  return (
    <Dialog open={Boolean(stay)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Hostel Stay Details</DialogTitle>
          <DialogDescription>
            Adjust hostel dates, building, room number, or notes. All changes are audit-logged.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-hostel-checkin">Check-In Date</Label>
              <Input
                id="edit-hostel-checkin"
                type="date"
                value={checkInDate}
                onChange={(e) => setCheckInDate(e.target.value)}
                required
              />
            </div>

            {stay?.status !== 'ACTIVE_HOSTELER' && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-hostel-leave">Leave Date</Label>
                <Input
                  id="edit-hostel-leave"
                  type="date"
                  value={leaveDate}
                  min={checkInDate || undefined}
                  onChange={(e) => setLeaveDate(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-hostel-name">Hostel Building</Label>
              <Input
                id="edit-hostel-name"
                value={hostelName}
                onChange={(e) => setHostelName(e.target.value)}
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-hostel-room">Room Number</Label>
              <Input
                id="edit-hostel-room"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                maxLength={60}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-hostel-remarks">Remarks</Label>
            <Textarea
              id="edit-hostel-remarks"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={500}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StudentHostelTab({
  studentId,
  initialIsHosteler,
  defaultSessionId,
}: {
  studentId: string;
  branchId?: string | null;
  initialIsHosteler?: boolean;
  defaultSessionId?: string | null;
}) {
  const user = useAuthStore((s) => s.user);
  const canManage = user?.role ? HOSTEL_EDIT_ROLES.has(user.role) : false;

  const [isCheckInOpen, setIsCheckInOpen] = useState(false);
  const [leavingStay, setLeavingStay] = useState<HostelStayRecord | null>(null);
  const [editingStay, setEditingStay] = useState<HostelStayRecord | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<HostelHistoryResponse>({
    queryKey: ['student-hostel-history', studentId],
    queryFn: async () => {
      const res = await apiClient.get<HostelHistoryResponse>(`/students/${studentId}/hostel-history`);
      return res.data;
    },
    enabled: Boolean(studentId),
  });

  const isHosteler = data?.isHosteler ?? Boolean(initialIsHosteler);
  const stays = data?.stays ?? [];
  const activeStay = data?.activeStay ?? null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base font-semibold">Hostel &amp; Residence History</CardTitle>
              <Badge variant={isHosteler ? 'primary' : 'secondary'} showDot>
                {isHosteler ? 'Active Hosteler' : 'Day Scholar'}
              </Badge>
            </div>
            <CardDescription className="mt-1">
              Full chronological record of hostel check-ins, room allocations, and shifts to Day
              Scholar.
            </CardDescription>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              {activeStay ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setLeavingStay(activeStay)}
                  className="gap-1.5"
                >
                  <LogOut className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  Mark Left / Day Scholar
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsCheckInOpen(true)}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Record Hostel Check-In
                </Button>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <TableSkeleton rows={3} columns={4} />
          ) : isError ? (
            <EmptyState type="error" retry={refetch} />
          ) : stays.length === 0 ? (
            <EmptyState
              type="generic"
              title="No hostel stays recorded"
              description="This student is currently recorded as a Day Scholar with no hostel stays yet."
              className="py-8"
              action={
                canManage
                  ? {
                      label: 'Record Hostel Check-In',
                      onClick: () => setIsCheckInOpen(true),
                    }
                  : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-border/80">
              {stays.map((stay) => (
                <li
                  key={stay.id}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <BedDouble className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span className="text-sm font-semibold text-foreground">
                        {stay.hostelName || 'Main Campus Hostel'}
                        {stay.roomNo ? ` · Room ${stay.roomNo}` : ''}
                      </span>
                      <StatusBadge status={stay.status} />
                      {stay.session?.name && (
                        <Badge variant="outline" className="numeric">
                          {stay.session.name}
                        </Badge>
                      )}
                    </div>

                    <div className="numeric flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                        Check-In: <strong className="text-foreground">{formatDate(stay.checkInDate)}</strong>
                      </span>
                      <span>
                        Leave Date:{' '}
                        <strong className="text-foreground">
                          {stay.leaveDate ? formatDate(stay.leaveDate) : 'Currently Residing'}
                        </strong>
                      </span>
                    </div>

                    {stay.remarks && (
                      <p className="text-xs text-muted-foreground">{stay.remarks}</p>
                    )}

                    <p className="text-[11px] text-muted-foreground">
                      Recorded by {stay.recordedBy?.name || stay.recordedBy?.email || 'Staff'}
                      {stay.updatedBy
                        ? ` · Updated by ${stay.updatedBy.name || stay.updatedBy.email}`
                        : ''}
                    </p>
                  </div>

                  {canManage && (
                    <div className="flex shrink-0 items-center gap-2">
                      {stay.status === 'ACTIVE_HOSTELER' && !stay.leaveDate && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setLeavingStay(stay)}
                        >
                          <LogOut className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          Leave
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingStay(stay)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {isCheckInOpen && (
        <HostelCheckInDialog
          open={isCheckInOpen}
          onOpenChange={setIsCheckInOpen}
          studentId={studentId}
          defaultSessionId={defaultSessionId}
        />
      )}

      {leavingStay && (
        <HostelLeaveDialog
          stay={leavingStay}
          onClose={() => setLeavingStay(null)}
          studentId={studentId}
        />
      )}

      {editingStay && (
        <EditHostelStayDialog
          key={editingStay.id}
          stay={editingStay}
          onClose={() => setEditingStay(null)}
          studentId={studentId}
        />
      )}
    </div>
  );
}
