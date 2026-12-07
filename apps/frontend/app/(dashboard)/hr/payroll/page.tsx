'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Calculator,
  CheckCircle2,
  IndianRupee,
  Lock,
  MinusCircle,
  Pencil,
  Play,
  PlusCircle,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { EMPLOYEE_CATEGORY_LABELS } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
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
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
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

type PayrollStatus = 'PENDING' | 'PROCESSED' | 'PAID';

interface UnifiedPayrollEntry {
  id: string;
  month: number;
  year: number;
  amountPaid: number;
  bonus: number;
  deductions: number;
  status: PayrollStatus;
  resolvedEmployeeId: string | null;
  resolvedTeacherId: string | null;
  employeeCode: string | null;
  employeeName: string;
  category: string;
  designation: string | null;
  staffGroup: 'TEACHING' | 'NON_TEACHING';
  photoUrl: string | null;
}

const CATEGORY_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_CATEGORY_LABELS));

function getPayrollBadgeProps(status: PayrollStatus) {
  if (status === 'PAID') return { variant: 'success' as const, label: 'Paid' };
  if (status === 'PROCESSED') return { variant: 'info' as const, label: 'Processed' };
  return { variant: 'pending' as const, label: 'Pending' };
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export default function PayrollProcessingPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canManageHR =
    userRole === 'SUPER_ADMIN' ||
    userRole === 'BRANCH_ADMIN' ||
    userRole === 'HR_ADMIN' ||
    userRole === 'BRANCH_MANAGER' ||
    userRole === 'ACCOUNTANT';

  const queryClient = useQueryClient();
  const currentYear = new Date().getFullYear();
  const [targetMonth, setTargetMonth] = useState(new Date().getMonth() + 1);
  const [targetYear, setTargetYear] = useState(currentYear);
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'TEACHING' | 'NON_TEACHING'>('ALL');
  const [markingId, setMarkingId] = useState<string | null>(null);

  const [editingEntry, setEditingEntry] = useState<UnifiedPayrollEntry | null>(null);
  const [bonusInput, setBonusInput] = useState('0');
  const [deductionsInput, setDeductionsInput] = useState('0');
  const [statusInput, setStatusInput] = useState<PayrollStatus>('PENDING');

  const yearOptions = useMemo(
    () => [currentYear - 2, currentYear - 1, currentYear, currentYear + 1],
    [currentYear],
  );

  const {
    data: payrollEntries = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<UnifiedPayrollEntry[]>({
    queryKey: ['payroll-ledger', activeBranchId, targetMonth, targetYear, groupFilter],
    queryFn: async () => {
      const { data } = await apiClient.get<UnifiedPayrollEntry[]>('/hr/payroll', {
        params: {
          month: targetMonth,
          year: targetYear,
          ...(groupFilter !== 'ALL' ? { group: groupFilter } : {}),
        },
      });
      return data;
    },
    enabled: Boolean(activeBranchId) && canManageHR,
    placeholderData: keepPreviousData,
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post('/hr/payroll/generate', {
        month: targetMonth,
        year: targetYear,
      });
      return data as { message?: string; processedCount?: number };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['employee'] });
      toast.success(
        data.message || 'Monthly payroll drafts generated across all active employees.',
      );
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to generate payroll.'));
    },
  });

  const updatePayrollMutation = useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: { bonus?: number; deductions?: number; status?: PayrollStatus };
    }) => {
      const response = await apiClient.put(`/hr/payroll/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['teacher'] });
      queryClient.invalidateQueries({ queryKey: ['employee'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success('Payroll record updated and synced with Dashboard cashflow.');
      setEditingEntry(null);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update payroll record.'));
    },
    onSettled: () => {
      setMarkingId(null);
    },
  });

  const periodStats = useMemo(() => {
    let grossBase = 0;
    let totalBonuses = 0;
    let totalDeductions = 0;
    let netPayableTotal = 0;
    let paidCount = 0;

    for (const rec of payrollEntries) {
      grossBase += rec.amountPaid;
      totalBonuses += rec.bonus;
      totalDeductions += rec.deductions;
      netPayableTotal += rec.amountPaid + rec.bonus - rec.deductions;
      if (rec.status === 'PAID') paidCount += 1;
    }

    return {
      grossBase,
      totalBonuses,
      totalDeductions,
      netPayableTotal,
      generatedCount: payrollEntries.length,
      paidCount,
    };
  }, [payrollEntries]);

  const previewNetPaise = useMemo(() => {
    if (!editingEntry) return 0;
    const parsedBonus = Math.max(0, Math.round((Number.parseFloat(bonusInput) || 0) * 100));
    const parsedDeductions = Math.max(
      0,
      Math.round((Number.parseFloat(deductionsInput) || 0) * 100),
    );
    return editingEntry.amountPaid + parsedBonus - parsedDeductions;
  }, [bonusInput, deductionsInput, editingEntry]);

  if (!canManageHR) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            type="permission"
            title="Restricted Payroll Access"
            description="Only branch administrators, accountants, and HR managers can inspect or process payroll."
            action={{ label: 'Return to Employees Directory', href: '/employees' }}
          />
        </CardContent>
      </Card>
    );
  }

  const openEditModal = (entry: UnifiedPayrollEntry) => {
    if (entry.status === 'PAID') return;
    setEditingEntry(entry);
    setBonusInput((entry.bonus / 100).toFixed(2));
    setDeductionsInput((entry.deductions / 100).toFixed(2));
    setStatusInput(entry.status);
  };

  const handleSaveAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry || editingEntry.status === 'PAID') return;

    const bonusPaise = Math.round((Number.parseFloat(bonusInput) || 0) * 100);
    const deductionsPaise = Math.round((Number.parseFloat(deductionsInput) || 0) * 100);

    if (bonusPaise < 0 || deductionsPaise < 0) {
      toast.error('Bonus and deductions must be zero or positive.');
      return;
    }

    updatePayrollMutation.mutate({
      id: editingEntry.id,
      data: {
        bonus: bonusPaise,
        deductions: deductionsPaise,
        status: statusInput,
      },
    });
  };

  const handleMarkPaid = (payrollId: string) => {
    setMarkingId(payrollId);
    updatePayrollMutation.mutate({
      id: payrollId,
      data: { status: 'PAID' },
    });
  };

  const periodLabel = format(new Date(targetYear, targetMonth - 1), 'MMMM yyyy');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/employees">Employees</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Payroll Runs</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title="Unified Payroll Workbench"
        description={`Generate monthly drafts, adjust bonuses or deductions, and settle salaries for all teaching & support staff (${periodLabel}).`}
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/employees">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Directory
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(targetMonth)} onValueChange={(v) => setTargetMonth(Number(v))}>
            <SelectTrigger className="h-9 w-[135px] bg-card" aria-label="Payroll month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {format(new Date(2000, m - 1), 'MMMM')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={String(targetYear)} onValueChange={(v) => setTargetYear(Number(v))}>
            <SelectTrigger className="numeric h-9 w-[95px] bg-card" aria-label="Payroll year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)} className="numeric">
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            size="sm"
            onClick={() => generateMutation.mutate()}
            isLoading={generateMutation.isPending}
          >
            {!generateMutation.isPending && <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            {generateMutation.isPending ? 'Generating…' : 'Generate Payroll'}
          </Button>
        </div>
      </PageHeader>

      {isLoading && !payrollEntries.length ? (
        <div className="space-y-6">
          <KpiCardSkeleton count={4} />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={6} columns={8} />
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
          {/* Period Financial KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Total Gross Base
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <IndianRupee className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(periodStats.grossBase)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">
                    {periodStats.generatedCount}
                  </span>{' '}
                  employee records for {periodLabel}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Bonuses
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-primary">
                  +{formatCurrencyFromPaise(periodStats.totalBonuses)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Incentives &amp; extra hours</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Deductions
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                  <MinusCircle className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-destructive">
                  −{formatCurrencyFromPaise(periodStats.totalDeductions)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Advances, leave &amp; TDS</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Net Payable
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="numeric text-2xl font-bold text-foreground">
                  {formatCurrencyFromPaise(periodStats.netPayableTotal)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="numeric font-semibold text-primary">
                    {periodStats.paidCount}
                  </span>{' '}
                  of <span className="numeric">{periodStats.generatedCount}</span> settled
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Group Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { value: 'ALL', label: 'All Staff' },
                  { value: 'TEACHING', label: 'Teaching Faculty' },
                  { value: 'NON_TEACHING', label: 'Office & Support' },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.value}
                  type="button"
                  size="sm"
                  variant={groupFilter === tab.value ? 'default' : 'ghost'}
                  className="h-7 text-xs"
                  onClick={() => setGroupFilter(tab.value)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">
              Click <strong>Generate Payroll</strong> to draft entries for any newly added active staff.
            </span>
          </div>

          {/* Payroll Ledger Table */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {payrollEntries.length === 0 ? (
              <EmptyState
                type="staff"
                title={`No payroll drafted for ${periodLabel}`}
                description="Click Generate Payroll above to compute salaries for all active Teachers and Office/Support staff."
                action={{
                  label: 'Generate Payroll Now',
                  onClick: () => generateMutation.mutate(),
                }}
              />
            ) : (
              <Table aria-label={`Payroll ledger for ${periodLabel}`}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Role &amp; Group</TableHead>
                    <TableHead className="text-right">Calculated Base</TableHead>
                    <TableHead className="text-right">Bonus</TableHead>
                    <TableHead className="text-right">Deductions</TableHead>
                    <TableHead className="text-right">Net Payable</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payrollEntries.map((record) => {
                    const netPayable = record.amountPaid + record.bonus - record.deductions;
                    const isPaid = record.status === 'PAID';
                    const statusBadge = getPayrollBadgeProps(record.status);
                    const profileHref = record.resolvedEmployeeId
                      ? `/employees/${record.resolvedEmployeeId}`
                      : record.resolvedTeacherId
                        ? `/hr/${record.resolvedTeacherId}`
                        : '/employees';

                    return (
                      <TableRow key={record.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8 rounded-lg border border-border">
                              {record.photoUrl ? (
                                <AvatarImage src={record.photoUrl} alt={record.employeeName} />
                              ) : null}
                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-bold text-primary">
                                {getInitials(record.employeeName)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <Link
                                href={profileHref}
                                className="font-medium text-foreground hover:text-primary"
                              >
                                {record.employeeName}
                              </Link>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                {record.employeeCode ? (
                                  <span className="font-mono">{record.employeeCode}</span>
                                ) : null}
                                {record.designation ? <span>• {record.designation}</span> : null}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium">
                              {CATEGORY_LABELS.get(record.category) ?? record.category}
                            </span>
                            <Badge
                              variant={record.staffGroup === 'TEACHING' ? 'info' : 'secondary'}
                              className="w-fit text-[10px]"
                            >
                              {record.staffGroup === 'TEACHING' ? 'Teaching' : 'Support Staff'}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="numeric text-right text-foreground">
                          {formatCurrencyFromPaise(record.amountPaid)}
                        </TableCell>
                        <TableCell className="numeric text-right font-medium text-primary">
                          +{formatCurrencyFromPaise(record.bonus)}
                        </TableCell>
                        <TableCell className="numeric text-right font-medium text-destructive">
                          −{formatCurrencyFromPaise(record.deductions)}
                        </TableCell>
                        <TableCell className="numeric text-right font-bold text-foreground">
                          {formatCurrencyFromPaise(netPayable)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadge.variant} showDot>
                            {statusBadge.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {isPaid ? (
                            <Badge
                              variant="success"
                              className="ml-auto inline-flex gap-1"
                              title="Paid payroll records are locked against modification"
                            >
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Locked · Paid
                            </Badge>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openEditModal(record)}
                                disabled={updatePayrollMutation.isPending}
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Adjust
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                isLoading={markingId === record.id}
                                disabled={updatePayrollMutation.isPending}
                                onClick={() => handleMarkPaid(record.id)}
                              >
                                {markingId !== record.id && (
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                Mark Paid
                              </Button>
                            </div>
                          )}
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

      {/* Update Payroll Adjustment Modal */}
      <Dialog
        open={!!editingEntry}
        onOpenChange={(open) => {
          if (!open && !updatePayrollMutation.isPending) {
            setEditingEntry(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
              Update Payroll Entry
            </DialogTitle>
            <DialogDescription>
              {editingEntry?.employeeName} · {periodLabel}
            </DialogDescription>
          </DialogHeader>

          {editingEntry && (
            <form onSubmit={handleSaveAdjustment} className="space-y-4 pt-1">
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
                <span className="text-muted-foreground">Calculated Base Pay</span>
                <span className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(editingEntry.amountPaid)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="payroll-bonus">Bonus (₹)</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-primary">
                      +₹
                    </span>
                    <NumericInput
                      id="payroll-bonus"
                      allowDecimal
                      maxDecimals={2}
                      placeholder="0.00"
                      className="pl-9"
                      value={bonusInput}
                      onValueChange={setBonusInput}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="payroll-deductions">Deductions (₹)</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-destructive">
                      −₹
                    </span>
                    <NumericInput
                      id="payroll-deductions"
                      allowDecimal
                      maxDecimals={2}
                      placeholder="0.00"
                      className="pl-9"
                      value={deductionsInput}
                      onValueChange={setDeductionsInput}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="payroll-status">Status</Label>
                <Select
                  value={statusInput}
                  onValueChange={(v) => setStatusInput(v as PayrollStatus)}
                >
                  <SelectTrigger id="payroll-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="PROCESSED">Processed</SelectItem>
                    <SelectItem value="PAID">Paid (Lock &amp; Settle)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary-subtle px-3.5 py-2.5 text-sm">
                <span className="font-medium text-foreground">Net Payable Preview</span>
                <span className="numeric text-base font-bold text-primary">
                  {formatCurrencyFromPaise(Math.max(0, previewNetPaise))}
                </span>
              </div>

              <DialogFooter className="border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingEntry(null)}
                  disabled={updatePayrollMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={updatePayrollMutation.isPending}>
                  Save Payroll Entry
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
