'use client';

import { use, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Calendar, Clock, DollarSign, FileText, Loader2, MapPin, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';

interface TeacherProfile {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  specialization: string | null;
  qualification: string | null;
  joiningDate: string;
  baseSalary: number;
  hourlyRate: number;
  user?: {
    email: string;
    isActive: boolean;
  } | null;
  teacherSubjects: Array<{ subject: { name: string } }>;
  payrollRecords: Array<{
    id: string;
    month: number;
    year: number;
    amountPaid: number;
    bonus: number;
    deductions: number;
    status: string;
    paymentDate: string | null;
  }>;
}

interface TimetableSession {
  id: string;
  teacherId: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  batch?: { name: string; course?: { name: string } | null } | null;
  room?: { name: string } | null;
}

const DAY_ORDER: Record<string, number> = {
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
  SUNDAY: 7,
};

export default function TeacherProfilePage({ params }: { params: Promise<{ teacherId: string }> }) {
  const { teacherId } = use(params);
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [workloadMonth, setWorkloadMonth] = useState(new Date().getMonth() + 1);
  const [workloadYear, setWorkloadYear] = useState(new Date().getFullYear());

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    address: '',
    specialization: '',
    baseSalary: 0,
    hourlyRate: 0,
  });

  const { data: teacher, isLoading } = useQuery({
    queryKey: ['teacher', teacherId],
    queryFn: async () => {
      const { data } = await apiClient.get<TeacherProfile>(`/hr/teachers/${teacherId}`);
      return data;
    },
  });

  const { data: workload } = useQuery({
    queryKey: ['teacher-workload', teacherId, workloadMonth, workloadYear],
    queryFn: async () => {
      const { data } = await apiClient.get(`/hr/teachers/${teacherId}/workload`, {
        params: { month: workloadMonth, year: workloadYear },
      });
      return data;
    },
    enabled: !!teacherId,
  });

  const { data: allSessions = [], isLoading: scheduleLoading } = useQuery<TimetableSession[]>({
    queryKey: ['timetable-sessions', activeBranchId],
    queryFn: async () => (await apiClient.get<TimetableSession[]>('/timetable')).data,
    enabled: !!activeBranchId,
  });

  const teacherSessions = useMemo(() => {
    return allSessions
      .filter((s) => s.teacherId === teacherId)
      .slice()
      .sort((a, b) => {
        const dayDiff = (DAY_ORDER[a.dayOfWeek] ?? 99) - (DAY_ORDER[b.dayOfWeek] ?? 99);
        if (dayDiff !== 0) return dayDiff;
        return a.startTime.localeCompare(b.startTime);
      });
  }, [allSessions, teacherId]);

  const updateTeacherMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      phone?: string;
      address?: string;
      specialization?: string;
      baseSalary: number;
      hourlyRate: number;
    }) => (await apiClient.patch<TeacherProfile>(`/hr/teachers/${teacherId}`, payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teacher', teacherId] });
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      setIsEditOpen(false);
      toast.success('Teacher profile updated successfully');
    },
    onError: (err: any) => {
      const message = err?.response?.data?.message;
      toast.error(
        Array.isArray(message)
          ? message.join(', ')
          : message || 'Failed to update teacher profile',
      );
    },
  });

  const openEditModal = () => {
    if (!teacher) return;
    setEditForm({
      name: teacher.name,
      phone: teacher.phone ?? '',
      address: teacher.address ?? '',
      specialization: teacher.specialization ?? '',
      baseSalary: Number((teacher.baseSalary / 100).toFixed(2)),
      hourlyRate: Number((teacher.hourlyRate / 100).toFixed(2)),
    });
    setIsEditOpen(true);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm.name.trim()) {
      toast.error('Teacher name is required');
      return;
    }
    updateTeacherMutation.mutate({
      name: editForm.name.trim(),
      phone: editForm.phone.trim(),
      address: editForm.address.trim(),
      specialization: editForm.specialization.trim(),
      baseSalary: Math.max(0, Math.round(Number(editForm.baseSalary || 0) * 100)),
      hourlyRate: Math.max(0, Math.round(Number(editForm.hourlyRate || 0) * 100)),
    });
  };

  if (isLoading) return <div className="p-6 text-sm text-content-muted">Loading profile...</div>;
  if (!teacher) return <div className="p-8 text-center text-red-500">Teacher not found.</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{teacher.name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
            {teacher.specialization || 'Teacher'}
            {teacher.user?.email && (
              <>
                <span className="text-xs text-slate-400">•</span>
                {teacher.user.email}
              </>
            )}
            <span className="text-xs text-slate-400">•</span>
            Joined {format(new Date(teacher.joiningDate), 'MMMM yyyy')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={openEditModal}>
            <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
            Edit Profile
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Base Salary</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyFromPaise(teacher.baseSalary)}</div>
            <p className="text-xs text-muted-foreground">per month</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Hourly Rate</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyFromPaise(teacher.hourlyRate)}</div>
            <p className="text-xs text-muted-foreground">per hour</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Subjects</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{teacher.teacherSubjects.length}</div>
            <p className="text-xs text-muted-foreground">
              {teacher.teacherSubjects.map((ts) => ts.subject.name).join(', ') || 'None assigned'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="workload" className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="workload">Workload Analytics</TabsTrigger>
          <TabsTrigger value="payroll">Payroll History</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
        </TabsList>

        <TabsContent value="workload" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Monthly Workload</CardTitle>
                  <CardDescription>Total teaching hours based on Timetable sessions.</CardDescription>
                </div>
                <div className="flex gap-2">
                  <select
                    className="rounded border bg-background px-3 py-1"
                    value={workloadMonth}
                    onChange={(e) => setWorkloadMonth(Number(e.target.value))}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        {format(new Date(2000, m - 1), 'MMMM')}
                      </option>
                    ))}
                  </select>
                  <select
                    className="rounded border bg-background px-3 py-1"
                    value={workloadYear}
                    onChange={(e) => setWorkloadYear(Number(e.target.value))}
                  >
                    {[2024, 2025, 2026].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {workload ? (
                <div className="flex flex-col items-center justify-center rounded-lg border bg-slate-50 p-8 dark:bg-slate-900/50">
                  <Clock className="mb-4 h-12 w-12 text-primary" />
                  <div className="text-5xl font-black text-primary">
                    {workload.totalHours}{' '}
                    <span className="text-2xl font-semibold text-muted-foreground">hours</span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    ({workload.totalMinutes} total minutes in{' '}
                    {format(new Date(workloadYear, workloadMonth - 1), 'MMMM yyyy')})
                  </p>

                  {teacher.hourlyRate > 0 && (
                    <div className="mt-6 w-full max-w-sm border-t pt-6 text-center">
                      <p className="text-sm font-medium">Estimated Hourly Payout</p>
                      <p className="text-2xl font-bold text-green-600 dark:text-green-400">
                        {formatCurrencyFromPaise((workload.totalMinutes / 60) * teacher.hourlyRate)}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <span className="text-slate-500">Loading workload data...</span>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payroll">
          <Card>
            <CardHeader>
              <CardTitle>Payroll Records</CardTitle>
              <CardDescription>Historical payout records for this teacher.</CardDescription>
            </CardHeader>
            <CardContent>
              {teacher.payrollRecords.length > 0 ? (
                <div className="divide-y rounded-md border">
                  {teacher.payrollRecords.map((record) => (
                    <div
                      key={record.id}
                      className="flex items-center justify-between p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/50"
                    >
                      <div className="flex items-center gap-4">
                        <div
                          className={`rounded-full p-2 ${
                            record.status === 'PAID'
                              ? 'bg-green-100 text-green-600'
                              : 'bg-amber-100 text-amber-600'
                          }`}
                        >
                          <DollarSign className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="font-semibold">
                            {format(new Date(record.year, record.month - 1), 'MMMM yyyy')}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Base/Hourly: {formatCurrencyFromPaise(record.amountPaid)} | Bonus:{' '}
                            {formatCurrencyFromPaise(record.bonus)} | Deductions:{' '}
                            {formatCurrencyFromPaise(record.deductions)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-bold">
                          {formatCurrencyFromPaise(
                            record.amountPaid + record.bonus - record.deductions,
                          )}
                        </p>
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                            record.status === 'PAID'
                              ? 'bg-green-100 text-green-700'
                              : record.status === 'PROCESSED'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {record.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
                  No payroll records found for this teacher.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="schedule">
          <Card>
            <CardHeader>
              <CardTitle>Timetable Schedule</CardTitle>
              <CardDescription>Weekly recurring classes assigned to this teacher.</CardDescription>
            </CardHeader>
            <CardContent>
              {scheduleLoading ? (
                <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Loading schedule...
                </div>
              ) : teacherSessions.length > 0 ? (
                <div className="divide-y rounded-md border">
                  {teacherSessions.map((session) => (
                    <div
                      key={session.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className="min-w-[100px] justify-center">
                          {session.dayOfWeek}
                        </Badge>
                        <div>
                          <p className="font-medium">
                            {session.batch?.name || 'Batch'}
                            {session.batch?.course?.name ? ` • ${session.batch.course.name}` : ''}
                          </p>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            {session.room?.name || 'Assigned Room'}
                          </p>
                        </div>
                      </div>
                      <div className="numeric flex items-center gap-1.5 text-sm font-semibold">
                        <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        {session.startTime} – {session.endTime}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
                  <Calendar className="mx-auto mb-2 h-8 w-8 opacity-50" />
                  No recurring timetable sessions assigned to this teacher.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={isEditOpen}
        onOpenChange={(open) => {
          if (!updateTeacherMutation.isPending) {
            setIsEditOpen(open);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Teacher Profile</DialogTitle>
            <DialogDescription>
              Update contact details, specialization, and compensation rates.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-teacher-name">Full Name *</Label>
              <Input
                id="edit-teacher-name"
                required
                disabled={updateTeacherMutation.isPending}
                value={editForm.name}
                onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-phone">Phone</Label>
                <Input
                  id="edit-teacher-phone"
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.phone}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-spec">Specialization</Label>
                <Input
                  id="edit-teacher-spec"
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.specialization}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, specialization: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-teacher-address">Address</Label>
              <Textarea
                id="edit-teacher-address"
                disabled={updateTeacherMutation.isPending}
                value={editForm.address}
                onChange={(e) => setEditForm((prev) => ({ ...prev, address: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-salary">Base Salary (₹/month)</Label>
                <Input
                  id="edit-teacher-salary"
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.baseSalary}
                  onChange={(e) =>
                    setEditForm((prev) => ({
                      ...prev,
                      baseSalary: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-teacher-rate">Hourly Rate (₹/hr)</Label>
                <Input
                  id="edit-teacher-rate"
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={updateTeacherMutation.isPending}
                  value={editForm.hourlyRate}
                  onChange={(e) =>
                    setEditForm((prev) => ({
                      ...prev,
                      hourlyRate: Number(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={updateTeacherMutation.isPending}
                onClick={() => setIsEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={updateTeacherMutation.isPending}>
                {updateTeacherMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
