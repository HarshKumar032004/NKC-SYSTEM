'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Coins,
  Filter,
  Loader2,
  MessageSquareWarning,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';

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
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

export interface FineComplaintRecord {
  id: string;
  branchId: string;
  studentId: string;
  sessionId?: string | null;
  type: 'FINE' | 'COMPLAINT';
  title: string;
  description: string;
  incidentDate: string;
  fineAmount: number;
  feeInstallmentId?: string | null;
  status: 'OPEN' | 'PAID' | 'WAIVED' | 'RESOLVED';
  resolutionRemarks?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  session?: { id: string; name: string } | null;
  recordedBy?: { id: string; name?: string | null; email: string } | null;
  resolvedBy?: { id: string; name?: string | null; email: string } | null;
  feeInstallment?: {
    id: string;
    amountDue: number;
    amountPaid: number;
    dueDate: string;
    status: string;
  } | null;
}

interface FinesComplaintsResponse {
  records: FineComplaintRecord[];
  summary: {
    totalFinesCount: number;
    totalFineAmount: number;
    pendingFineAmount: number;
    paidFineAmount: number;
    waivedFineAmount: number;
    complaintsCount: number;
    openComplaintsCount: number;
  };
}

const FINE_MANAGE_ROLES = new Set([
  'SUPER_ADMIN',
  'BRANCH_ADMIN',
  'STAFF',
  'RECEPTIONIST',
  'COUNSELOR',
  'ACCOUNTANT',
]);

function getTodayDate() {
  return new Date().toISOString().slice(0, 10);
}

function AddFineComplaintDialog({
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

  const [type, setType] = useState<'FINE' | 'COMPLAINT'>('FINE');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [incidentDate, setIncidentDate] = useState(getTodayDate());
  const [dueDate, setDueDate] = useState(getTodayDate());
  const [sessionId, setSessionId] = useState(defaultSessionId || '');
  const [fineAmountRupees, setFineAmountRupees] = useState('');

  const createMutation = useMutation({
    mutationFn: async () => {
      const fineAmountPaise =
        type === 'FINE' ? Math.round(Number(fineAmountRupees) * 100) : undefined;

      await apiClient.post(`/students/${studentId}/fines-complaints`, {
        type,
        title: title.trim(),
        description: description.trim(),
        incidentDate,
        dueDate: type === 'FINE' ? dueDate || incidentDate : undefined,
        sessionId: sessionId || undefined,
        ...(type === 'FINE' ? { fineAmount: fineAmountPaise } : {}),
      });
    },
    onSuccess: async () => {
      toast.success(
        type === 'FINE'
          ? 'Fine added and synced directly to Fee Ledger & Defaulters.'
          : 'Complaint recorded permanently on student profile.',
      );
      onOpenChange(false);
      setTitle('');
      setDescription('');
      setFineAmountRupees('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-fines-complaints', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['fees-student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-ledger', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['fees-ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['fees-defaulters'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to save fine or complaint.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      toast.error('Please enter both a title and a clear description.');
      return;
    }
    if (type === 'FINE') {
      const rupees = Number(fineAmountRupees);
      if (!Number.isFinite(rupees) || rupees < 1) {
        toast.error('Fine amount must be at least ₹1.00.');
        return;
      }
    }
    createMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Record Student Fine or Complaint</DialogTitle>
          <DialogDescription>
            {type === 'FINE'
              ? 'Issuing a fine automatically creates a pending installment inside the student’s Fee Ledger and Defaulters tracking.'
              : 'Log a behavioral, hostel, or academic disciplinary incident on the student’s permanent record.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="record-type">
                Record Type <span className="text-rose-500">*</span>
              </Label>
              <Select
                value={type}
                onValueChange={(v) => setType(v as 'FINE' | 'COMPLAINT')}
              >
                <SelectTrigger id="record-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FINE">Monetary Fine (Fee Ledger)</SelectItem>
                  <SelectItem value="COMPLAINT">Disciplinary Complaint</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="record-session">Academic Session</Label>
              <Select
                value={sessionId || 'AUTO'}
                onValueChange={(v) => setSessionId(v === 'AUTO' ? '' : v)}
              >
                <SelectTrigger id="record-session">
                  <SelectValue placeholder="Student / Current Session" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">Student / Current Session</SelectItem>
                  {sessions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="record-title">
              Title <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="record-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'FINE'
                  ? 'e.g., Library Book Late Fee / Hostel Damage'
                  : 'e.g., Unexcused Late Curfew / Classroom Misconduct'
              }
              maxLength={200}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="record-incident-date">
                Incident Date <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="record-incident-date"
                type="date"
                value={incidentDate}
                onChange={(e) => setIncidentDate(e.target.value)}
                required
              />
            </div>

            {type === 'FINE' && (
              <div className="space-y-1.5">
                <Label htmlFor="record-due-date">Fee Due Date</Label>
                <Input
                  id="record-due-date"
                  type="date"
                  value={dueDate}
                  min={incidentDate || undefined}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            )}
          </div>

          {type === 'FINE' && (
            <div className="space-y-1.5">
              <Label htmlFor="record-fine-amount">
                Fine Amount (₹) <span className="text-rose-500">*</span>
              </Label>
              <NumericInput
                id="record-fine-amount"
                allowDecimal
                maxDecimals={2}
                value={fineAmountRupees}
                onChange={(e) => setFineAmountRupees(e.target.value)}
                placeholder="e.g., 500"
                required
              />
              <p className="text-[11px] text-muted-foreground">
                This charge will immediately become payable on `/fees` and affect No-Dues clearance.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="record-description">
              Detailed Description <span className="text-rose-500">*</span>
            </Label>
            <Textarea
              id="record-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide incident details, witness/room info, or calculation breakdown…"
              maxLength={2000}
              required
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {type === 'FINE' ? 'Issue Fine' : 'Log Complaint'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UpdateFineComplaintDialog({
  target,
  onClose,
  studentId,
}: {
  target: { record: FineComplaintRecord; nextStatus: 'WAIVED' | 'RESOLVED' | 'OPEN' } | null;
  onClose: () => void;
  studentId: string;
}) {
  const queryClient = useQueryClient();
  const [resolutionRemarks, setResolutionRemarks] = useState(
    target?.record.resolutionRemarks ?? '',
  );

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!target) return;
      await apiClient.patch(`/students/${studentId}/fines-complaints/${target.record.id}`, {
        status: target.nextStatus,
        resolutionRemarks: resolutionRemarks.trim() || undefined,
      });
    },
    onSuccess: async () => {
      const label =
        target?.nextStatus === 'WAIVED'
          ? 'Fine waived and fee installment cleared.'
          : target?.nextStatus === 'RESOLVED'
            ? 'Complaint marked as resolved.'
            : 'Record reopened.';
      toast.success(label);
      onClose();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-fines-complaints', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['fees-student', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['student-ledger', studentId] }),
        queryClient.invalidateQueries({ queryKey: ['fees-ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['fees-defaulters'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to update fine/complaint status.'));
    },
  });

  const actionTitle =
    target?.nextStatus === 'WAIVED'
      ? 'Waive Student Fine'
      : target?.nextStatus === 'RESOLVED'
        ? 'Resolve Complaint'
        : 'Reopen Record';

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{actionTitle}</DialogTitle>
          <DialogDescription>
            {target?.nextStatus === 'WAIVED'
              ? `Waiving "${target?.record.title}" (${formatCurrencyFromPaise(target?.record.fineAmount ?? 0)}) will mark its linked fee installment as WAIVED and remove it from pending dues.`
              : `Add resolution notes for "${target?.record.title ?? ''}". This action is recorded in the permanent audit trail.`}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="resolution-remarks">Resolution / Approval Remarks</Label>
            <Textarea
              id="resolution-remarks"
              rows={3}
              value={resolutionRemarks}
              onChange={(e) => setResolutionRemarks(e.target.value)}
              placeholder="Optional administrative approval reason or action taken…"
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
              Confirm
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StudentFinesComplaintsTab({
  studentId,
  defaultSessionId,
}: {
  studentId: string;
  branchId?: string | null;
  defaultSessionId?: string | null;
}) {
  const user = useAuthStore((s) => s.user);
  const canManage = user?.role ? FINE_MANAGE_ROLES.has(user.role) : false;

  const [typeFilter, setTypeFilter] = useState<'ALL' | 'FINE' | 'COMPLAINT'>('ALL');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [updateTarget, setUpdateTarget] = useState<{
    record: FineComplaintRecord;
    nextStatus: 'WAIVED' | 'RESOLVED' | 'OPEN';
  } | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<FinesComplaintsResponse>({
    queryKey: ['student-fines-complaints', studentId],
    queryFn: async () => {
      const res = await apiClient.get<FinesComplaintsResponse>(
        `/students/${studentId}/fines-complaints`,
      );
      return res.data;
    },
    enabled: Boolean(studentId),
  });

  const records = data?.records ?? [];
  const summary = data?.summary ?? {
    totalFinesCount: 0,
    totalFineAmount: 0,
    pendingFineAmount: 0,
    paidFineAmount: 0,
    waivedFineAmount: 0,
    complaintsCount: 0,
    openComplaintsCount: 0,
  };

  const filteredRecords = records.filter((r) =>
    typeFilter === 'ALL' ? true : r.type === typeFilter,
  );

  return (
    <div className="space-y-4">
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <KpiCardSkeleton key={idx} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Total Fines ({summary.totalFinesCount})
                </p>
                <Coins className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <p className="numeric mt-1 text-2xl font-bold text-foreground">
                {formatCurrencyFromPaise(summary.totalFineAmount)}
              </p>
              <p className="numeric mt-1 text-xs text-muted-foreground">
                Paid {formatCurrencyFromPaise(summary.paidFineAmount)} · Waived{' '}
                {formatCurrencyFromPaise(summary.waivedFineAmount)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Pending Fines
                </p>
                <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              </div>
              <p
                className={`numeric mt-1 text-2xl font-bold ${
                  summary.pendingFineAmount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {formatCurrencyFromPaise(summary.pendingFineAmount)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Synced directly to student fee ledger
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Disciplinary Complaints
                </p>
                <MessageSquareWarning className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              </div>
              <p className="numeric mt-1 text-2xl font-bold text-foreground">
                {summary.complaintsCount}
              </p>
              <p className="numeric mt-1 text-xs text-muted-foreground">
                {summary.openComplaintsCount} open needing follow-up
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-semibold">Fines &amp; Complaints Register</CardTitle>
            <CardDescription>
              Monetary penalties sync with `/fees` &amp; Defaulters; complaints remain in permanent
              student history.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={typeFilter}
              onValueChange={(v) => setTypeFilter(v as 'ALL' | 'FINE' | 'COMPLAINT')}
            >
              <SelectTrigger className="w-[160px]" aria-label="Filter fines and complaints">
                <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Records ({records.length})</SelectItem>
                <SelectItem value="FINE">Fines Only ({summary.totalFinesCount})</SelectItem>
                <SelectItem value="COMPLAINT">Complaints Only ({summary.complaintsCount})</SelectItem>
              </SelectContent>
            </Select>

            {canManage && (
              <Button type="button" size="sm" onClick={() => setIsAddOpen(true)} className="gap-1.5">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Fine / Complaint
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <TableSkeleton rows={4} columns={4} />
          ) : isError ? (
            <EmptyState type="error" retry={refetch} />
          ) : filteredRecords.length === 0 ? (
            <EmptyState
              type="generic"
              title="No fines or complaints recorded"
              description="Clean disciplinary and penalty record for this student."
              className="py-8"
              action={
                canManage
                  ? {
                      label: 'Add Fine / Complaint',
                      onClick: () => setIsAddOpen(true),
                    }
                  : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-border/80">
              {filteredRecords.map((item) => {
                const installmentPaid = item.feeInstallment?.amountPaid ?? 0;
                const installmentRemaining = item.feeInstallment
                  ? Math.max(0, item.feeInstallment.amountDue - installmentPaid)
                  : item.status === 'OPEN'
                    ? item.fineAmount
                    : 0;
                const canWaiveFine =
                  item.type === 'FINE' && item.status === 'OPEN' && installmentPaid === 0;

                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={item.type === 'FINE' ? 'warning' : 'secondary'}>
                          {item.type === 'FINE' ? 'Fine' : 'Complaint'}
                        </Badge>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <StatusBadge status={item.status} />
                        {item.session?.name && (
                          <Badge variant="outline" className="numeric">
                            {item.session.name}
                          </Badge>
                        )}
                      </div>

                      <p className="text-sm text-muted-foreground">{item.description}</p>

                      <div className="numeric flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Incident: {formatDate(item.incidentDate)}</span>
                        {item.type === 'FINE' && (
                          <>
                            <span>
                              Fine:{' '}
                              <strong className="text-foreground">
                                {formatCurrencyFromPaise(item.fineAmount)}
                              </strong>
                            </span>
                            {item.status === 'OPEN' && installmentRemaining > 0 && (
                              <span className="font-semibold text-rose-700 dark:text-rose-400">
                                Pending: {formatCurrencyFromPaise(installmentRemaining)}
                              </span>
                            )}
                          </>
                        )}
                        <span>
                          By {item.recordedBy?.name || item.recordedBy?.email || 'Staff'}
                        </span>
                      </div>

                      {item.resolutionRemarks && (
                        <p className="rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
                          <strong className="text-foreground">Resolution note:</strong>{' '}
                          {item.resolutionRemarks}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {item.type === 'FINE' && item.status === 'OPEN' && installmentRemaining > 0 && (
                        <Button type="button" size="sm" variant="outline" asChild>
                          <Link href={`/fees/${studentId}`}>
                            Collect in Fees
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </Button>
                      )}

                      {canManage && canWaiveFine && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setUpdateTarget({ record: item, nextStatus: 'WAIVED' })}
                        >
                          <Ban className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          Waive
                        </Button>
                      )}

                      {canManage && item.type === 'COMPLAINT' && item.status === 'OPEN' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setUpdateTarget({ record: item, nextStatus: 'RESOLVED' })}
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                          Resolve
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {isAddOpen && (
        <AddFineComplaintDialog
          open={isAddOpen}
          onOpenChange={setIsAddOpen}
          studentId={studentId}
          defaultSessionId={defaultSessionId}
        />
      )}

      {updateTarget && (
        <UpdateFineComplaintDialog
          key={`${updateTarget.record.id}:${updateTarget.nextStatus}`}
          target={updateTarget}
          onClose={() => setUpdateTarget(null)}
          studentId={studentId}
        />
      )}
    </div>
  );
}
