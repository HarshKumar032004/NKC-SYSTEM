'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  IndianRupee,
  Loader2,
  Package,
  Pencil,
  Printer,
  Receipt,
  Sparkles,
  User,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { openAuthenticatedPdf } from '@/lib/api/download-pdf';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { getFeeChargeTypeLabel } from '@/lib/formatters/fee-calculator';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

import { PaymentModal, type InstallmentSummary } from '../components/payment-modal';
import { AssignFeePlanDialog, type FeeStructureOption } from '../components/assign-fee-plan-dialog';
import {
  EditReceiptNumberDialog,
  type ReceiptToEdit,
} from '../components/edit-receipt-number-dialog';
import { UnifiedCollectFeeDialog } from '../components/unified-collect-fee-dialog';
import {
  ReceiptPrintDialog,
  type PrintableReceiptData,
} from '@/components/fees/receipt-print-dialog';
import { NoDuesCertificateButton } from '@/app/(dashboard)/students/[id]/components/no-dues-certificate-button';

interface PaymentTransaction {
  id: string;
  amount: number;
  paymentMethod: string;
  referenceNumber?: string | null;
  receiptDate?: string | null;
  transactionDate?: string | null;
  createdAt: string;
  receipt?: {
    id: string;
    receiptNumber?: string;
    documentUrl?: string | null;
    receiptBranchName?: string | null;
    receiptDate?: string | null;
    transactionDate?: string | null;
    receiptBranch?: {
      id: string;
      name: string;
      receiptDisplayName?: string | null;
      academicLevel?: string | null;
      address?: string | null;
      city?: string | null;
      state?: string | null;
      zipCode?: string | null;
      contactPhone?: string | null;
    } | null;
    receivedFrom?: string | null;
    studentAddressSnapshot?: string | null;
    batchNameSnapshot?: string | null;
    sessionNameSnapshot?: string | null;
    paymentModeLabel?: string | null;
    utrChequeNumbers?: string | null;
    remainingTuitionFee?: number;
    remainingHostelFee?: number;
    remainingMessFee?: number;
    remainingOtherFee?: number;
    remainingHostelMessTillPresentMonth?: number;
    remainingOtherFeeTillPresentMonth?: number;
    collectedByName?: string | null;
    remarks?: string | null;
    splits?: Array<{
      id: string;
      feeHead: string;
      amount: number;
      utrNumber?: string | null;
      bankAccount?: { accountNumber: string; accountLabel: string } | null;
    }>;
  } | null;
}

interface StudentLedgerDetail {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  rollNumber?: string | null;
  academicLevel?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  status?: string;
  isHosteler?: boolean;
  branch?: {
    id: string;
    name: string;
    receiptDisplayName?: string | null;
    academicLevel?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    zipCode?: string | null;
    contactPhone?: string | null;
  } | null;
  guardians?: Array<{
    id?: string;
    name?: string | null;
    relationship?: string | null;
    phone?: string | null;
    isPrimary?: boolean | null;
  }>;
  discountPercent?: number | string | null;
  tuitionDiscountPercent?: number;
  tuitionDiscountAmount?: number;
  grossTuitionFee?: number;
  netTuitionFee?: number;
  headBreakdown?: {
    tuitionPending: number;
    hostelPending: number;
    messPending: number;
    otherPending: number;
    remainingHostelMessTillPresentMonth?: number;
    remainingOtherFeeTillPresentMonth?: number;
  };
  remainingHostelMessTillPresentMonth?: number;
  remainingOtherFeeTillPresentMonth?: number;
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  enrollments?: Array<{
    id?: string;
    batchId?: string | null;
    batch?: { id: string; name: string } | null;
  }>;
  summary?: {
    grossTotal: number;
    discountTotal: number;
    netTotal: number;
    totalPaid: number;
    balanceDue: number;
    tuitionTotal: number;
    hostelTotal: number;
    messTotal: number;
    otherTotal?: number;
    inventoryChargesTotal: number;
    finesTotal?: number;
    overdueCount: number;
  };
  hasPreviousSessionDues?: boolean;
  previousSessionDueAmount?: number;
  previousSessionDueBreakdown?: Array<{
    sessionId: string | null;
    sessionName: string;
    pendingAmount: number;
    overdueCount: number;
  }>;
  currentSessionDueAmount?: number;
  totalCombinedDueAmount?: number;
  feeInstallments: Array<InstallmentSummary & { feeStructure: { name: string } }>;
  paymentTransactions: PaymentTransaction[];
}

export default function StudentFeeLedgerPage() {
  const { studentId } = useParams();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canEditReceiptNo =
    userRole === 'SUPER_ADMIN' || userRole === 'BRANCH_ADMIN' || userRole === 'ACCOUNTANT';
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isUnifiedCollectOpen, setIsUnifiedCollectOpen] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<ReceiptToEdit | null>(null);
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
  const [printReceipt, setPrintReceipt] = useState<PrintableReceiptData | null>(null);
  const [isAssignPlanOpen, setIsAssignPlanOpen] = useState(false);
  const [selectedInstallment, setSelectedInstallment] = useState<InstallmentSummary | null>(null);

  const { data: feeStructures = [] } = useQuery<FeeStructureOption[]>({
    queryKey: ['fees-structures', activeBranchId, 'student-ledger'],
    queryFn: async () => {
      const res = await apiClient.get<FeeStructureOption[]>('/fees/structures', {
        params: { branchId: activeBranchId },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !!activeBranchId,
  });

  const {
    data: student,
    isLoading,
    isError,
    refetch,
  } = useQuery<StudentLedgerDetail>({
    queryKey: ['student-ledger', studentId],
    queryFn: async () => {
      const res = await apiClient.get<StudentLedgerDetail>(`/fees/student/${studentId}`);
      return res.data;
    },
    enabled: !!studentId,
  });

  const ledgerSummary = useMemo(() => {
    const installments = student?.feeInstallments ?? [];
    let totalDue = 0;
    let totalPaid = 0;
    let hasOverdue = false;

    for (const inst of installments) {
      if (inst.status === 'WAIVED') continue;
      totalDue += inst.amountDue;
      totalPaid += inst.amountPaid;
      if (inst.status === 'OVERDUE') hasOverdue = true;
    }

    const balanceDue = Math.max(0, totalDue - totalPaid);
    const completionPct = totalDue > 0 ? Math.round((totalPaid / totalDue) * 100) : 0;

    return {
      totalDue,
      totalPaid,
      balanceDue,
      hasOverdue,
      completionPct,
    };
  }, [student?.feeInstallments]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-xl" />
        <KpiCardSkeleton count={3} />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-80 rounded-xl" />
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <TableSkeleton rows={5} columns={4} />
          </div>
        </div>
      </div>
    );
  }

  if (isError || !student) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            type={isError ? 'error' : 'fees'}
            title={isError ? 'Unable to load student ledger' : 'Student ledger not found'}
            description="Check the student identifier or return to the Fees Command Center."
            retry={isError ? refetch : undefined}
            action={{ label: 'Back to Fees', href: '/fees' }}
          />
        </CardContent>
      </Card>
    );
  }

  const fullName = `${student.firstName} ${student.lastName}`.trim();
  const initials = `${student.firstName.charAt(0)}${student.lastName.charAt(0)}`.toUpperCase();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/fees">Fees &amp; Financials</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{fullName}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={`${fullName} — Fee Ledger`}
        description="Installment schedule, real-time dues summary, and itemized payment receipts."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/fees">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All Ledgers
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/students/${student.id}`}>
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            Student Profile
          </Link>
        </Button>
        <NoDuesCertificateButton
          studentId={student.id}
          enrollmentNumber={student.enrollmentNumber ?? undefined}
        />
        {feeStructures.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setIsAssignPlanOpen(true)}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Assign Fee Plan
          </Button>
        )}
        {ledgerSummary.balanceDue > 0 && (
          <Button size="sm" onClick={() => setIsUnifiedCollectOpen(true)}>
            <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
            Collect Split Fee
          </Button>
        )}
      </PageHeader>

      {/* Previous Session Carryover Dues Alert Banner (#2) */}
      {student.hasPreviousSessionDues && (student.previousSessionDueAmount ?? 0) > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Unpaid Previous Session Carryover Dues Detected
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                {(student.previousSessionDueBreakdown ?? []).map((item) => (
                  <Badge
                    key={item.sessionName}
                    variant="warning"
                    className="numeric border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                  >
                    Prev. Session Due ({item.sessionName}):{' '}
                    {formatCurrencyFromPaise(item.pendingAmount)}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <div className="numeric text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              Combined Due (All Sessions)
            </p>
            <p className="text-lg font-bold text-rose-700 dark:text-rose-300">
              {formatCurrencyFromPaise(
                student.totalCombinedDueAmount ?? ledgerSummary.balanceDue,
              )}
            </p>
          </div>
        </div>
      )}

      {/* Student Financial Hero Card */}
      <Card className="overflow-hidden">
        <CardContent className="space-y-5 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <Avatar className="h-14 w-14 rounded-xl border border-primary/25">
                <AvatarFallback className="rounded-xl bg-primary-subtle text-base font-bold text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-foreground">{fullName}</h2>
                  {student.status && <StatusBadge status={student.status} />}
                  {student.branch?.name && (
                    <Badge variant="outline">
                      {student.branch.receiptDisplayName || student.branch.name}
                      {(student.academicLevel || student.branch.academicLevel) === 'JUNIOR'
                        ? ' · Junior'
                        : (student.academicLevel || student.branch.academicLevel) === 'SENIOR'
                          ? ' · Senior'
                          : ''}
                    </Badge>
                  )}
                  {student.enrollments?.[0]?.batch?.name && (
                    <Badge variant="outline">{student.enrollments[0].batch.name}</Badge>
                  )}
                  {student.session?.name && (
                    <Badge variant="secondary" className="numeric">
                      {student.session.name}
                    </Badge>
                  )}
                  {student.isHosteler && <Badge variant="info">Hosteler</Badge>}
                  {(student.tuitionDiscountPercent ?? Number(student.discountPercent ?? 0)) > 0 && (
                    <Badge variant="success" className="numeric gap-1">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {student.tuitionDiscountPercent ?? Number(student.discountPercent ?? 0)}% Tuition Rebate
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="numeric font-medium text-foreground">
                    {student.enrollmentNumber || 'No Enrollment ID'}
                  </span>
                  {student.rollNumber && (
                    <span className="numeric font-medium text-foreground">
                      Roll No: {student.rollNumber}
                    </span>
                  )}
                  {student.phone && (
                    <span className="numeric">{student.phone}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="w-full space-y-1.5 sm:max-w-xs">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">Overall Fee Settlement</span>
                <span className="numeric font-bold text-foreground">
                  {ledgerSummary.completionPct}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 dark:bg-emerald-500"
                  style={{ width: `${Math.min(100, ledgerSummary.completionPct)}%` }}
                />
              </div>
            </div>
          </div>

          {student.summary &&
            (student.summary.discountTotal > 0 ||
              student.summary.hostelTotal > 0 ||
              student.summary.messTotal > 0 ||
              student.summary.inventoryChargesTotal > 0 ||
              (student.summary.finesTotal ?? 0) > 0) && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/25 px-4 py-2.5 text-xs">
                <span className="font-medium text-muted-foreground">Breakdown:</span>
                <Badge variant="outline" className="numeric">
                  Gross {formatCurrencyFromPaise(student.summary.grossTotal)}
                </Badge>
                {student.summary.tuitionTotal > 0 && (
                  <Badge variant="secondary" className="numeric">
                    Tuition {formatCurrencyFromPaise(student.summary.tuitionTotal)}
                  </Badge>
                )}
                {student.summary.hostelTotal > 0 && (
                  <Badge variant="info" className="numeric">
                    Hostel {formatCurrencyFromPaise(student.summary.hostelTotal)}
                  </Badge>
                )}
                {student.summary.messTotal > 0 && (
                  <Badge variant="info" className="numeric">
                    Mess {formatCurrencyFromPaise(student.summary.messTotal)}
                  </Badge>
                )}
                {student.summary.discountTotal > 0 && (
                  <Badge variant="success" className="numeric">
                    Tuition Rebate (
                    {student.tuitionDiscountPercent ?? Number(student.discountPercent ?? 0)}%) -
                    {formatCurrencyFromPaise(student.summary.discountTotal)}
                  </Badge>
                )}
                {(student.summary.otherTotal ?? 0) > 0 && (
                  <Badge variant="outline" className="numeric">
                    Other {formatCurrencyFromPaise(student.summary.otherTotal ?? 0)}
                  </Badge>
                )}
                {student.headBreakdown && ledgerSummary.balanceDue > 0 && (
                  <Badge variant="warning" className="numeric">
                    Pending Split: T {formatCurrencyFromPaise(student.headBreakdown.tuitionPending)} · H{' '}
                    {formatCurrencyFromPaise(student.headBreakdown.hostelPending)} · M{' '}
                    {formatCurrencyFromPaise(student.headBreakdown.messPending)} · O{' '}
                    {formatCurrencyFromPaise(student.headBreakdown.otherPending)}
                  </Badge>
                )}
                {student.summary.inventoryChargesTotal > 0 && (
                  <Badge variant="warning" className="numeric">
                    Inventory {formatCurrencyFromPaise(student.summary.inventoryChargesTotal)}
                  </Badge>
                )}
                {(student.summary.finesTotal ?? 0) > 0 && (
                  <Badge variant="error" className="numeric">
                    Fines {formatCurrencyFromPaise(student.summary.finesTotal ?? 0)}
                  </Badge>
                )}
              </div>
            )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-muted/35 p-4">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <span>Total Fee</span>
                <IndianRupee className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <div className="numeric mt-2 text-2xl font-bold text-foreground">
                {formatCurrencyFromPaise(ledgerSummary.totalDue)}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 dark:bg-emerald-500/15">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <span>Total Paid</span>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="numeric mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                {formatCurrencyFromPaise(ledgerSummary.totalPaid)}
              </div>
            </div>

            <div
              className={cn(
                'rounded-xl border p-4',
                ledgerSummary.hasOverdue
                  ? 'border-rose-500/25 bg-rose-500/10 dark:bg-rose-500/15'
                  : ledgerSummary.balanceDue > 0
                    ? 'border-amber-500/25 bg-amber-500/10 dark:bg-amber-500/15'
                    : 'border-border bg-muted/35',
              )}
            >
              <div
                className={cn(
                  'flex items-center justify-between text-xs font-medium uppercase tracking-wider',
                  ledgerSummary.hasOverdue
                    ? 'text-rose-800 dark:text-rose-300'
                    : ledgerSummary.balanceDue > 0
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-muted-foreground',
                )}
              >
                <span>Balance Due</span>
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </div>
              <div
                className={cn(
                  'numeric mt-2 text-2xl font-bold',
                  ledgerSummary.hasOverdue
                    ? 'text-rose-700 dark:text-rose-400'
                    : ledgerSummary.balanceDue > 0
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-foreground',
                )}
              >
                {formatCurrencyFromPaise(ledgerSummary.balanceDue)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/25 px-4 py-2.5">
              <span className="text-xs font-medium text-muted-foreground">
                Remaining Hostel/Mess Fee (Till Present Month)
              </span>
              <span className="numeric text-sm font-bold text-foreground">
                {formatCurrencyFromPaise(
                  student.remainingHostelMessTillPresentMonth ??
                    student.headBreakdown?.remainingHostelMessTillPresentMonth ??
                    0,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/25 px-4 py-2.5">
              <span className="text-xs font-medium text-muted-foreground">
                Remaining Other Fee (Till Present Month)
              </span>
              <span className="numeric text-sm font-bold text-foreground">
                {formatCurrencyFromPaise(
                  student.remainingOtherFeeTillPresentMonth ??
                    student.headBreakdown?.remainingOtherFeeTillPresentMonth ??
                    0,
                )}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Installments Timeline & Transaction History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Installment Schedule</CardTitle>
            <CardDescription>
              Chronological fee tranches and balance collection.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {student.feeInstallments.length === 0 ? (
              <EmptyState
                type="fees"
                title="No fee installments generated"
                description="Fee installments appear here after fee structure enrollment."
              />
            ) : (
              student.feeInstallments.map((inst, idx) => {
                const isFullyPaid = inst.status === 'PAID';
                const remaining = Math.max(0, inst.amountDue - inst.amountPaid);
                const pct =
                  inst.amountDue > 0 ? Math.round((inst.amountPaid / inst.amountDue) * 100) : 0;

                return (
                  <div
                    key={inst.id}
                    className={cn(
                      'flex flex-col gap-3 rounded-xl border p-4 transition-colors',
                      isFullyPaid
                        ? 'border-emerald-500/25 bg-emerald-500/5'
                        : inst.status === 'OVERDUE'
                          ? 'border-rose-500/30 bg-rose-500/5'
                          : 'border-border bg-muted/30',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="numeric inline-flex h-5 items-center rounded bg-muted px-1.5 text-[11px] font-semibold text-muted-foreground">
                            {inst.installmentNumber && inst.totalInstallments
                              ? `${inst.installmentNumber}/${inst.totalInstallments}`
                              : `#${idx + 1}`}
                          </span>
                          <span className="font-semibold text-foreground">
                            {inst.label || inst.feeStructure?.name || 'Fee Installment'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={inst.chargeType === 'INVENTORY_ITEM' ? 'warning' : 'outline'}
                            className="gap-1 text-[10px]"
                          >
                            {inst.chargeType === 'INVENTORY_ITEM' && (
                              <Package className="h-3 w-3" aria-hidden="true" />
                            )}
                            {getFeeChargeTypeLabel(inst.chargeType)}
                          </Badge>
                          {(inst.discountAmount ?? 0) > 0 && (
                            <Badge variant="success" className="numeric text-[10px]">
                              Discount {Number(inst.discountPercent ?? 0)}% (-
                              {formatCurrencyFromPaise(inst.discountAmount ?? 0)})
                            </Badge>
                          )}
                        </div>
                        <div className="numeric flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          Due{' '}
                          {new Date(inst.dueDate).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                      </div>
                      <StatusBadge status={inst.status} />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          Paid{' '}
                          <span className="numeric font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatCurrencyFromPaise(inst.amountPaid)}
                          </span>
                        </span>
                        <span className="text-muted-foreground">
                          Total{' '}
                          <span className="numeric font-semibold text-foreground">
                            {formatCurrencyFromPaise(inst.amountDue)}
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            'h-full rounded-full transition-[width] duration-300',
                            isFullyPaid
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : inst.status === 'OVERDUE'
                                ? 'bg-rose-500'
                                : 'bg-primary',
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {!isFullyPaid && inst.status !== 'WAIVED' && (
                      <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
                        <span className="text-xs text-muted-foreground">
                          Remaining:{' '}
                          <strong className="numeric text-foreground">
                            {formatCurrencyFromPaise(remaining)}
                          </strong>
                        </span>
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelectedInstallment(inst);
                            setIsPaymentModalOpen(true);
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                          Collect Payment
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col overflow-hidden lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
                Transaction History &amp; Receipts
              </CardTitle>
              <CardDescription>
                Completed payments with immutable audit reference numbers.
              </CardDescription>
            </div>
            <Badge variant="secondary" className="numeric">
              {student.paymentTransactions.length}{' '}
              {student.paymentTransactions.length === 1 ? 'receipt' : 'receipts'}
            </Badge>
          </CardHeader>
          <CardContent className="flex-1 border-t border-border p-0">
            {student.paymentTransactions.length === 0 ? (
              <EmptyState
                type="fees"
                title="No payments recorded yet"
                description="Receipts and transaction logs will appear here once an installment is collected."
              />
            ) : (
              <Table aria-label="Student payment transactions">
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {student.paymentTransactions.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="numeric text-xs text-muted-foreground">
                        <div>
                          {new Date(tx.receipt?.receiptDate || tx.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        {tx.receipt?.receiptBranchName && (
                          <Badge variant="secondary" className="mt-1 px-1.5 py-0 text-[10px]">
                            {tx.receipt.receiptBranchName}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <Badge variant="outline">{tx.paymentMethod}</Badge>
                          {tx.receipt?.splits && tx.receipt.splits.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {tx.receipt.splits.map((s) => (
                                <span
                                  key={s.id}
                                  className="numeric rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  {s.feeHead.slice(0, 1)}: {formatCurrencyFromPaise(s.amount)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="numeric text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <span>{tx.receipt?.receiptNumber ? `#${tx.receipt.receiptNumber}` : '—'}</span>
                          {tx.receipt?.id && tx.receipt?.receiptNumber && canEditReceiptNo && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingReceipt({
                                  id: tx.receipt!.id,
                                  receiptNumber: tx.receipt!.receiptNumber!,
                                })
                              }
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Edit Receipt Number"
                              aria-label="Edit Receipt Number"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {tx.referenceNumber && (
                          <div className="mt-0.5 text-[11px]">{tx.referenceNumber}</div>
                        )}
                      </TableCell>
                      <TableCell className="numeric text-right font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatCurrencyFromPaise(tx.amount)}
                      </TableCell>
                      <TableCell className="text-right">
                        {tx.receipt?.id ? (
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                const rcpt = tx.receipt!;
                                const branchSource = rcpt.receiptBranch ?? student.branch;
                                const branchAddressParts = [
                                  branchSource?.address,
                                  branchSource?.city,
                                  branchSource?.state,
                                  branchSource?.zipCode,
                                ].filter(Boolean);
                                const studentAddressParts = [
                                  student.address,
                                  student.city,
                                  student.state,
                                  student.pincode,
                                ].filter(Boolean);
                                const primaryGuardian =
                                  student.guardians?.find((g) => g.isPrimary) ??
                                  student.guardians?.[0];
                                setPrintReceipt({
                                  receiptId: rcpt.id,
                                  receiptNumber: rcpt.receiptNumber || rcpt.id.slice(0, 8),
                                  receiptDate:
                                    rcpt.receiptDate || tx.receiptDate || tx.createdAt,
                                  transactionDate:
                                    rcpt.transactionDate || tx.transactionDate || tx.createdAt,
                                  branchName:
                                    rcpt.receiptBranchName ||
                                    branchSource?.receiptDisplayName ||
                                    branchSource?.name ||
                                    'Main Branch',
                                  branchAcademicLevel:
                                    student.academicLevel ||
                                    branchSource?.academicLevel ||
                                    null,
                                  branchAddress:
                                    branchAddressParts.length > 0
                                      ? branchAddressParts.join(', ')
                                      : null,
                                  branchPhone: branchSource?.contactPhone ?? null,
                                  receivedFrom:
                                    rcpt.receivedFrom || primaryGuardian?.name || fullName,
                                  studentName: fullName,
                                  enrollmentNumber: student.enrollmentNumber || '—',
                                  rollNumber: student.rollNumber ?? null,
                                  batchName:
                                    rcpt.batchNameSnapshot ||
                                    student.enrollments?.[0]?.batch?.name ||
                                    null,
                                  sessionName:
                                    rcpt.sessionNameSnapshot || student.session?.name || null,
                                  address:
                                    rcpt.studentAddressSnapshot ||
                                    (studentAddressParts.length > 0
                                      ? studentAddressParts.join(', ')
                                      : null),
                                  totalAmountPaise: tx.amount,
                                  paymentMode: rcpt.paymentModeLabel || tx.paymentMethod,
                                  utrChequeNumbers:
                                    rcpt.utrChequeNumbers || tx.referenceNumber || null,
                                  splits: (rcpt.splits ?? []).map((s) => ({
                                    feeHead: s.feeHead,
                                    amount: s.amount,
                                    accountNumber: s.bankAccount?.accountNumber ?? null,
                                    accountLabel: s.bankAccount?.accountLabel ?? null,
                                    utrNumber: s.utrNumber ?? null,
                                  })),
                                  remainingTuitionFee:
                                    rcpt.remainingTuitionFee ??
                                    student.headBreakdown?.tuitionPending ??
                                    0,
                                  remainingHostelFee:
                                    rcpt.remainingHostelFee ??
                                    student.headBreakdown?.hostelPending ??
                                    0,
                                  remainingMessFee:
                                    rcpt.remainingMessFee ??
                                    student.headBreakdown?.messPending ??
                                    0,
                                  remainingOtherFee:
                                    rcpt.remainingOtherFee ??
                                    student.headBreakdown?.otherPending ??
                                    0,
                                  remainingHostelMessTillPresentMonth:
                                    rcpt.remainingHostelMessTillPresentMonth ??
                                    student.remainingHostelMessTillPresentMonth ??
                                    student.headBreakdown?.remainingHostelMessTillPresentMonth ??
                                    0,
                                  remainingOtherFeeTillPresentMonth:
                                    rcpt.remainingOtherFeeTillPresentMonth ??
                                    student.remainingOtherFeeTillPresentMonth ??
                                    student.headBreakdown?.remainingOtherFeeTillPresentMonth ??
                                    0,
                                  collectedByName: rcpt.collectedByName ?? null,
                                  remarks: rcpt.remarks ?? null,
                                });
                              }}
                            >
                              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                              Print A4
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              isLoading={downloadingReceiptId === tx.receipt.id}
                              onClick={async () => {
                                const rcptId = tx.receipt!.id;
                                const rcptNo = tx.receipt!.receiptNumber || rcptId;
                                setDownloadingReceiptId(rcptId);
                                try {
                                  await openAuthenticatedPdf(
                                    `/fees/receipts/${rcptId}/pdf`,
                                    `NKC-Receipt-${rcptNo}.pdf`,
                                  );
                                } catch (err: unknown) {
                                  toast.error(
                                    getApiErrorMessage(err, 'Failed to download receipt PDF.'),
                                  );
                                } finally {
                                  setDownloadingReceiptId(null);
                                }
                              }}
                            >
                              {downloadingReceiptId !== tx.receipt.id && (
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Receipt PDF
                            </Button>
                          </div>
                        ) : (
                          <Badge variant="secondary" className="gap-1 text-[11px]">
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            Pending
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <PaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => {
          setIsPaymentModalOpen(false);
          setSelectedInstallment(null);
        }}
        studentId={studentId as string}
        installment={selectedInstallment}
      />

      <AssignFeePlanDialog
        isOpen={isAssignPlanOpen}
        onClose={() => setIsAssignPlanOpen(false)}
        student={{
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
          enrollmentNumber: student.enrollmentNumber,
          isHosteler: student.isHosteler,
          discountPercent: student.discountPercent,
          sessionId: student.sessionId,
          enrollments: student.enrollments,
        }}
        feeStructures={feeStructures}
      />

      <UnifiedCollectFeeDialog
        isOpen={isUnifiedCollectOpen}
        onClose={() => setIsUnifiedCollectOpen(false)}
        student={{
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
          enrollmentNumber: student.enrollmentNumber,
        }}
      />

      <EditReceiptNumberDialog
        receipt={editingReceipt}
        studentId={student.id}
        onClose={() => setEditingReceipt(null)}
      />

      <ReceiptPrintDialog
        receipt={printReceipt}
        onClose={() => setPrintReceipt(null)}
      />
    </div>
  );
}
