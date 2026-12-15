'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  IndianRupee,
  Landmark,
  Printer,
  Receipt,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_REFERENCE_BANK_ACCOUNTS,
  FEE_SPLIT_HEADS,
  FEE_SPLIT_HEAD_LABELS,
  RECEIPT_PAYMENT_MODES,
  RECEIPT_PAYMENT_MODE_LABELS,
  type BankAccountSummary,
  type FeeSplitHead,
  type ReceiptPaymentMode,
  type UnifiedCollectFeeResponse,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { openAuthenticatedPdf } from '@/lib/api/download-pdf';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useBankAccounts } from '@/lib/hooks/use-bank-accounts';
import { useBranches } from '@/lib/hooks/use-branches';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { ReceiptPrintDialog, type PrintableReceiptData } from '@/components/fees/receipt-print-dialog';
import { Button } from '@/components/ui/button';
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
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

interface SplitRowState {
  amountRupees: string;
  bankAccountId: string;
  utrNumber: string;
}

type SplitRowsMap = Record<FeeSplitHead, SplitRowState>;

interface LedgerForCollect {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  isHosteler?: boolean;
  tuitionDiscountPercent?: number;
  tuitionDiscountAmount?: number;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  branchId?: string;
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
  rollNumber?: string | null;
  academicLevel?: string | null;
  session?: { id: string; name: string } | null;
  enrollments?: Array<{ batch?: { id: string; name: string } | null }>;
  guardians?: Array<{ name: string; relationship: string; isPrimary?: boolean }>;
  headBreakdown?: {
    tuitionPending: number;
    hostelPending: number;
    messPending: number;
    otherPending: number;
  };
  remainingHostelMessTillPresentMonth?: number;
  remainingOtherFeeTillPresentMonth?: number;
  summary?: {
    balanceDue: number;
    tuitionTotal?: number;
    hostelTotal?: number;
    messTotal?: number;
    otherTotal?: number;
  };
}

export interface UnifiedCollectStudentHint {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
}

interface UnifiedCollectFeeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  student: UnifiedCollectStudentHint | null;
  onCollected?: (result: UnifiedCollectFeeResponse) => void;
}

const HEAD_LABELS = new Map<FeeSplitHead, string>([
  ['TUITION', FEE_SPLIT_HEAD_LABELS.TUITION],
  ['HOSTEL', FEE_SPLIT_HEAD_LABELS.HOSTEL],
  ['MESS', FEE_SPLIT_HEAD_LABELS.MESS],
  ['OTHER', FEE_SPLIT_HEAD_LABELS.OTHER],
]);

const MODE_LABELS = new Map<ReceiptPaymentMode, string>([
  ['CASH', RECEIPT_PAYMENT_MODE_LABELS.CASH],
  ['CHEQUE', RECEIPT_PAYMENT_MODE_LABELS.CHEQUE],
  ['ONLINE', RECEIPT_PAYMENT_MODE_LABELS.ONLINE],
  ['SWAP_MACHINE', RECEIPT_PAYMENT_MODE_LABELS.SWAP_MACHINE],
]);

function getHeadNum(rec: Record<FeeSplitHead, number>, head: FeeSplitHead): number {
  switch (head) {
    case 'TUITION':
      return rec.TUITION;
    case 'HOSTEL':
      return rec.HOSTEL;
    case 'MESS':
      return rec.MESS;
    case 'OTHER':
      return rec.OTHER;
  }
}

function getSplitRow(splits: SplitRowsMap, head: FeeSplitHead): SplitRowState {
  switch (head) {
    case 'TUITION':
      return splits.TUITION;
    case 'HOSTEL':
      return splits.HOSTEL;
    case 'MESS':
      return splits.MESS;
    case 'OTHER':
      return splits.OTHER;
  }
}

function updateSplitRow(
  splits: SplitRowsMap,
  head: FeeSplitHead,
  patch: Partial<SplitRowState>,
): SplitRowsMap {
  switch (head) {
    case 'TUITION':
      return { ...splits, TUITION: { ...splits.TUITION, ...patch } };
    case 'HOSTEL':
      return { ...splits, HOSTEL: { ...splits.HOSTEL, ...patch } };
    case 'MESS':
      return { ...splits, MESS: { ...splits.MESS, ...patch } };
    case 'OTHER':
      return { ...splits, OTHER: { ...splits.OTHER, ...patch } };
  }
}

const NONE_BANK_VALUE = '__CASH_UNLINKED__';

function parseRupeesToPaise(val?: string): number {
  const clean = (val ?? '').trim();
  if (!clean) return 0;
  const num = Number.parseFloat(clean);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function paiseToInputStr(paise: number): string {
  if (!paise || paise <= 0) return '';
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

function resolveDefaultBankId(
  head: FeeSplitHead,
  accounts: BankAccountSummary[],
  mode: ReceiptPaymentMode,
): string {
  if (mode === 'CASH') return NONE_BANK_VALUE;
  const targetNo =
    head === 'TUITION'
      ? DEFAULT_REFERENCE_BANK_ACCOUNTS.TUITION
      : head === 'HOSTEL' || head === 'MESS'
        ? DEFAULT_REFERENCE_BANK_ACCOUNTS.HOSTEL_MESS
        : DEFAULT_REFERENCE_BANK_ACCOUNTS.AMENITIES;

  const byNumber = accounts.find((a) => a.accountNumber === targetNo);
  if (byNumber) return byNumber.id;

  if (head === 'TUITION') {
    return (
      accounts.find((a) => a.defaultFeeCategory === 'TUITION')?.id ??
      accounts[0]?.id ??
      NONE_BANK_VALUE
    );
  }
  if (head === 'HOSTEL' || head === 'MESS') {
    return (
      accounts.find((a) => a.defaultFeeCategory === 'HOSTEL_MESS')?.id ??
      accounts[0]?.id ??
      NONE_BANK_VALUE
    );
  }
  return (
    accounts.find(
      (a) => a.defaultFeeCategory === 'AMENITIES' || a.defaultFeeCategory === 'OTHER',
    )?.id ??
    accounts[0]?.id ??
    NONE_BANK_VALUE
  );
}

export function UnifiedCollectFeeDialog({
  isOpen,
  onClose,
  student,
  onCollected,
}: UnifiedCollectFeeDialogProps) {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userBranchId = useAuthStore((s) => s.user?.branchId);

  const studentId = student?.id ?? '';

  const { data: ledger, isLoading: ledgerLoading } = useQuery<LedgerForCollect>({
    queryKey: ['student-ledger', studentId, 'collect-modal'],
    queryFn: async () => {
      const { data } = await apiClient.get<LedgerForCollect>(`/fees/student/${studentId}`);
      return data;
    },
    enabled: Boolean(isOpen && studentId),
    staleTime: 0,
  });

  const { data: nextSeq } = useQuery<{ nextReceiptNumber: string }>({
    queryKey: ['next-receipt-number'],
    queryFn: async () => {
      const { data } = await apiClient.get<{ nextReceiptNumber: string }>(
        '/fees/receipts/next-number',
      );
      return data;
    },
    enabled: Boolean(isOpen),
    staleTime: 0,
    gcTime: 0,
  });

  const { accounts: bankAccounts } = useBankAccounts({ enabled: isOpen });
  const { branches } = useBranches({ activeOnly: true, enabled: isOpen });

  const [receiptNumber, setReceiptNumber] = useState('');
  const [receiptBranchId, setReceiptBranchId] = useState('');
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transactionDate, setTransactionDate] = useState('');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [address, setAddress] = useState('');
  const [paymentMode, setPaymentMode] = useState<ReceiptPaymentMode>('ONLINE');
  const [utrChequeNumbers, setUtrChequeNumbers] = useState('');
  const [remarks, setRemarks] = useState('');
  const [quickTotalRupees, setQuickTotalRupees] = useState('');
  const [receiptResult, setReceiptResult] = useState<UnifiedCollectFeeResponse | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printPreviewData, setPrintPreviewData] = useState<PrintableReceiptData | null>(null);
  const [utrInlineError, setUtrInlineError] = useState<string | null>(null);

  const [splits, setSplits] = useState<SplitRowsMap>({
    TUITION: { amountRupees: '', bankAccountId: NONE_BANK_VALUE, utrNumber: '' },
    HOSTEL: { amountRupees: '', bankAccountId: NONE_BANK_VALUE, utrNumber: '' },
    MESS: { amountRupees: '', bankAccountId: NONE_BANK_VALUE, utrNumber: '' },
    OTHER: { amountRupees: '', bankAccountId: NONE_BANK_VALUE, utrNumber: '' },
  });

  // Reset modal cleanly when opened
  useEffect(() => {
    if (!isOpen) {
      setReceiptResult(null);
      return;
    }
    setReceiptResult(null);
    setReceiptDate(new Date().toISOString().slice(0, 10));
    setTransactionDate('');
    setPaymentMode('ONLINE');
    setUtrChequeNumbers('');
    setRemarks('');
    setQuickTotalRupees('');
    setSplits({
      TUITION: {
        amountRupees: '',
        bankAccountId: NONE_BANK_VALUE,
        utrNumber: '',
      },
      HOSTEL: {
        amountRupees: '',
        bankAccountId: NONE_BANK_VALUE,
        utrNumber: '',
      },
      MESS: {
        amountRupees: '',
        bankAccountId: NONE_BANK_VALUE,
        utrNumber: '',
      },
      OTHER: {
        amountRupees: '',
        bankAccountId: NONE_BANK_VALUE,
        utrNumber: '',
      },
    });
  }, [isOpen, studentId]);

  useEffect(() => {
    if (!isOpen) return;
    if (nextSeq?.nextReceiptNumber) {
      setReceiptNumber((prev) => prev || nextSeq.nextReceiptNumber);
    }
  }, [isOpen, nextSeq?.nextReceiptNumber]);

  // Apply reference bank defaults once bankAccounts load if user hasn't picked custom ones yet
  useEffect(() => {
    if (!isOpen || bankAccounts.length === 0) return;
    setSplits((prev) => {
      let next = prev;
      for (const head of FEE_SPLIT_HEADS) {
        const current = getSplitRow(next, head);
        if (current.bankAccountId === NONE_BANK_VALUE && paymentMode !== 'CASH') {
          next = updateSplitRow(next, head, {
            bankAccountId: resolveDefaultBankId(head, bankAccounts, paymentMode),
          });
        }
      }
      return next;
    });
  }, [isOpen, bankAccounts, paymentMode]);

  useEffect(() => {
    if (!isOpen || !ledger) return;
    const defaultBranch = ledger.branchId || activeBranchId || userBranchId || branches[0]?.id || '';
    setReceiptBranchId((prev) => prev || defaultBranch);

    const primaryGuardian = ledger.guardians?.[0];
    const fullName = `${ledger.firstName} ${ledger.lastName}`.trim();
    setReceivedFrom(
      primaryGuardian?.name ? `${primaryGuardian.name} (${fullName})` : fullName,
    );

    const addrParts = [ledger.address, ledger.city, ledger.state, ledger.pincode]
      .filter(Boolean)
      .join(', ');
    setAddress(addrParts);
  }, [isOpen, ledger, activeBranchId, userBranchId, branches]);

  const headPending = useMemo(
    () => ({
      TUITION: ledger?.headBreakdown?.tuitionPending ?? 0,
      HOSTEL: ledger?.headBreakdown?.hostelPending ?? 0,
      MESS: ledger?.headBreakdown?.messPending ?? 0,
      OTHER: ledger?.headBreakdown?.otherPending ?? 0,
    }),
    [ledger],
  );

  const totalPendingAllHeads =
    headPending.TUITION + headPending.HOSTEL + headPending.MESS + headPending.OTHER;

  const enteredPaiseByHead = useMemo(
    () => ({
      TUITION: parseRupeesToPaise(splits.TUITION.amountRupees),
      HOSTEL: parseRupeesToPaise(splits.HOSTEL.amountRupees),
      MESS: parseRupeesToPaise(splits.MESS.amountRupees),
      OTHER: parseRupeesToPaise(splits.OTHER.amountRupees),
    }),
    [splits],
  );

  const totalEnteredPaise =
    enteredPaiseByHead.TUITION +
    enteredPaiseByHead.HOSTEL +
    enteredPaiseByHead.MESS +
    enteredPaiseByHead.OTHER;

  const remainingAfterPayment = useMemo(
    () => ({
      TUITION: Math.max(0, headPending.TUITION - enteredPaiseByHead.TUITION),
      HOSTEL: Math.max(0, headPending.HOSTEL - enteredPaiseByHead.HOSTEL),
      MESS: Math.max(0, headPending.MESS - enteredPaiseByHead.MESS),
      OTHER: Math.max(0, headPending.OTHER - enteredPaiseByHead.OTHER),
    }),
    [headPending, enteredPaiseByHead],
  );

  const handleModeChange = (nextMode: ReceiptPaymentMode) => {
    setPaymentMode(nextMode);
    setSplits((prev) => ({
      TUITION: {
        ...prev.TUITION,
        bankAccountId: resolveDefaultBankId('TUITION', bankAccounts, nextMode),
      },
      HOSTEL: {
        ...prev.HOSTEL,
        bankAccountId: resolveDefaultBankId('HOSTEL', bankAccounts, nextMode),
      },
      MESS: {
        ...prev.MESS,
        bankAccountId: resolveDefaultBankId('MESS', bankAccounts, nextMode),
      },
      OTHER: {
        ...prev.OTHER,
        bankAccountId: resolveDefaultBankId('OTHER', bankAccounts, nextMode),
      },
    }));
  };

  const handlePayFullPending = () => {
    setSplits((prev) => ({
      TUITION: { ...prev.TUITION, amountRupees: paiseToInputStr(headPending.TUITION) },
      HOSTEL: { ...prev.HOSTEL, amountRupees: paiseToInputStr(headPending.HOSTEL) },
      MESS: { ...prev.MESS, amountRupees: paiseToInputStr(headPending.MESS) },
      OTHER: { ...prev.OTHER, amountRupees: paiseToInputStr(headPending.OTHER) },
    }));
    setQuickTotalRupees(paiseToInputStr(totalPendingAllHeads));
  };

  const handleAutoDistribute = () => {
    const budget = parseRupeesToPaise(quickTotalRupees);
    if (budget <= 0) {
      toast.error('Enter a positive total amount in ₹ to distribute across heads.');
      return;
    }
    if (budget > totalPendingAllHeads) {
      toast.error(
        `Total ₹${(budget / 100).toLocaleString('en-IN')} exceeds total pending balance ${formatCurrencyFromPaise(totalPendingAllHeads)}.`,
      );
      return;
    }

    let left = budget;
    const allocatedTuition = Math.min(headPending.TUITION, left);
    left -= allocatedTuition;
    const allocatedHostel = Math.min(headPending.HOSTEL, left);
    left -= allocatedHostel;
    const allocatedMess = Math.min(headPending.MESS, left);
    left -= allocatedMess;
    const allocatedOther = Math.min(headPending.OTHER, left);

    setSplits((prev) => ({
      TUITION: { ...prev.TUITION, amountRupees: paiseToInputStr(allocatedTuition) },
      HOSTEL: { ...prev.HOSTEL, amountRupees: paiseToInputStr(allocatedHostel) },
      MESS: { ...prev.MESS, amountRupees: paiseToInputStr(allocatedMess) },
      OTHER: { ...prev.OTHER, amountRupees: paiseToInputStr(allocatedOther) },
    }));
  };

  const collectMutation = useMutation({
    mutationFn: async () => {
      if (!studentId) throw new Error('Student is required');
      const selectedBranch = branches.find((b) => b.id === receiptBranchId);
      const splitPayload = FEE_SPLIT_HEADS.map((head) => {
        const row = getSplitRow(splits, head);
        return {
          feeHead: head,
          amount: getHeadNum(enteredPaiseByHead, head),
          bankAccountId:
            row.bankAccountId && row.bankAccountId !== NONE_BANK_VALUE
              ? row.bankAccountId
              : undefined,
          utrNumber: row.utrNumber.trim() || undefined,
        };
      }).filter((row) => row.amount > 0);

      const { data } = await apiClient.post<UnifiedCollectFeeResponse>(
        '/fees/collect-unified',
        {
          studentId,
          receiptNumber: receiptNumber.trim() || undefined,
          receiptDate,
          transactionDate: transactionDate.trim() || undefined,
          receiptBranchId: receiptBranchId || undefined,
          receiptBranchName: selectedBranch
            ? selectedBranch.receiptDisplayName || selectedBranch.name
            : undefined,
          receivedFrom: receivedFrom.trim() || undefined,
          address: address.trim() || undefined,
          paymentMode,
          utrChequeNumbers: utrChequeNumbers.trim() || undefined,
          remarks: remarks.trim() || undefined,
          splits: splitPayload,
        },
        {
          headers: {
            'Idempotency-Key': crypto.randomUUID(),
          },
        },
      );
      return data;
    },
    onSuccess: (data) => {
      toast.success(
        `Receipt #${data.receipt.receiptNumber} recorded (${formatCurrencyFromPaise(data.transaction.amount)}).`,
      );
      queryClient.invalidateQueries({ queryKey: ['student-ledger', studentId] });
      queryClient.invalidateQueries({ queryKey: ['student', studentId] });
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['fees-defaulters'] });
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['next-receipt-number'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
      setUtrInlineError(null);
      setReceiptResult(data);
      onCollected?.(data);
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to collect split payment.');
      if (msg.toLowerCase().includes('utr')) {
        setUtrInlineError(msg);
      }
      toast.error(msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalEnteredPaise <= 0) {
      toast.error('Enter at least one positive split fee amount to collect.');
      return;
    }
    for (const head of FEE_SPLIT_HEADS) {
      const entered = getHeadNum(enteredPaiseByHead, head);
      const pending = getHeadNum(headPending, head);
      if (entered > pending) {
        toast.error(
          `${HEAD_LABELS.get(head)} payment exceeds remaining balance (${formatCurrencyFromPaise(pending)}).`,
        );
        return;
      }
    }
    collectMutation.mutate();
  };

  const handleDownloadPdf = async () => {
    if (!receiptResult?.receipt?.id) return;
    setDownloadingPdf(true);
    try {
      await openAuthenticatedPdf(
        `/fees/receipts/${receiptResult.receipt.id}/pdf`,
        `NKC-Receipt-${receiptResult.receipt.receiptNumber}.pdf`,
      );
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to open receipt PDF.'));
    } finally {
      setDownloadingPdf(false);
    }
  };

  const openPrintDuplicateModal = () => {
    if (!receiptResult || !ledger) return;
    const selectedBranch =
      branches.find((b) => b.id === (receiptResult.receipt.receiptBranchId || receiptBranchId)) ??
      ledger.branch;
    const fullBranchAddress = selectedBranch
      ? [
          selectedBranch.address,
          selectedBranch.city,
          selectedBranch.state,
          selectedBranch.zipCode,
        ]
          .filter(Boolean)
          .join(', ')
      : null;

    setPrintPreviewData({
      receiptId: receiptResult.receipt.id,
      receiptNumber: receiptResult.receipt.receiptNumber,
      receiptDate: receiptResult.receipt.receiptDate,
      transactionDate: receiptResult.receipt.transactionDate,
      branchName:
        receiptResult.receipt.receiptBranchName ||
        selectedBranch?.receiptDisplayName ||
        selectedBranch?.name ||
        'Main Campus',
      branchAcademicLevel: selectedBranch?.academicLevel ?? ledger.academicLevel ?? null,
      branchAddress: fullBranchAddress,
      branchPhone: selectedBranch?.contactPhone ?? null,
      receivedFrom:
        receiptResult.receipt.receivedFrom ||
        `${ledger.firstName} ${ledger.lastName}`.trim(),
      studentName: `${ledger.firstName} ${ledger.lastName}`.trim(),
      enrollmentNumber: ledger.enrollmentNumber || 'N/A',
      rollNumber: ledger.rollNumber ?? null,
      batchName: receiptResult.receipt.batchNameSnapshot || ledger.enrollments?.[0]?.batch?.name || null,
      sessionName: receiptResult.receipt.sessionNameSnapshot || ledger.session?.name || null,
      address: receiptResult.receipt.studentAddressSnapshot || address || null,
      totalAmountPaise: receiptResult.transaction.amount,
      paymentMode: receiptResult.receipt.paymentModeLabel || receiptResult.transaction.paymentMethod,
      utrChequeNumbers: receiptResult.receipt.utrChequeNumbers,
      splits: receiptResult.receipt.splits ?? [],
      remainingTuitionFee: receiptResult.receipt.remainingTuitionFee,
      remainingHostelFee: receiptResult.receipt.remainingHostelFee,
      remainingMessFee: receiptResult.receipt.remainingMessFee,
      remainingOtherFee: receiptResult.receipt.remainingOtherFee,
      remainingHostelMessTillPresentMonth:
        receiptResult.receipt.remainingHostelMessTillPresentMonth,
      remainingOtherFeeTillPresentMonth:
        receiptResult.receipt.remainingOtherFeeTillPresentMonth,
      collectedByName: receiptResult.receipt.collectedByName,
      remarks: remarks.trim() || null,
    });
  };

  return (
    <>
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !collectMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[95vw] sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
            Collect Split Fee Payment &amp; Issue Receipt
          </DialogTitle>
          <DialogDescription>
            Split a single receipt across Tuition, Hostel, Mess &amp; Other heads and credit the respective bank accounts automatically.
          </DialogDescription>
        </DialogHeader>

        {receiptResult ? (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-base font-semibold text-foreground">
                    Money Receipt #{receiptResult.receipt.receiptNumber} Issued
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Collected{' '}
                    <strong className="numeric text-foreground">
                      {formatCurrencyFromPaise(receiptResult.transaction.amount)}
                    </strong>{' '}
                    under branch{' '}
                    <strong className="text-foreground">
                      {receiptResult.receipt.receiptBranchName}
                    </strong>{' '}
                    via <Badge variant="outline">{receiptResult.receipt.paymentModeLabel}</Badge>
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-border bg-card p-2.5 text-xs">
                  <div className="text-muted-foreground">Rem. Tuition</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(receiptResult.receipt.remainingTuitionFee)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card p-2.5 text-xs">
                  <div className="text-muted-foreground">Rem. Hostel</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(receiptResult.receipt.remainingHostelFee)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card p-2.5 text-xs">
                  <div className="text-muted-foreground">Rem. Mess</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(receiptResult.receipt.remainingMessFee)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card p-2.5 text-xs">
                  <div className="text-muted-foreground">Rem. Other</div>
                  <div className="numeric font-semibold text-foreground">
                    {formatCurrencyFromPaise(receiptResult.receipt.remainingOtherFee)}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                  <div className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                    Hostel/Mess (Till Month)
                  </div>
                  <div className="numeric font-bold text-emerald-900 dark:text-emerald-200">
                    {formatCurrencyFromPaise(
                      receiptResult.receipt.remainingHostelMessTillPresentMonth ??
                        receiptResult.receipt.remainingHostelFee +
                          receiptResult.receipt.remainingMessFee,
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
                  <div className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                    Other Fee (Till Month)
                  </div>
                  <div className="numeric font-bold text-emerald-900 dark:text-emerald-200">
                    {formatCurrencyFromPaise(
                      receiptResult.receipt.remainingOtherFeeTillPresentMonth ??
                        receiptResult.receipt.remainingOtherFee,
                    )}
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={openPrintDuplicateModal}>
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print A4 Duplicate
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadPdf}
                isLoading={downloadingPdf}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download PDF Receipt
              </Button>
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : ledgerLoading || !ledger ? (
          <div className="space-y-4 py-4">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : totalPendingAllHeads <= 0 ? (
          <div className="space-y-4 py-4 text-center">
            <p className="text-sm text-muted-foreground">
              {ledger.firstName} {ledger.lastName} has zero remaining unpaid dues across all heads.
            </p>
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {/* Student Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                  <span>
                    {ledger.firstName} {ledger.lastName}
                  </span>
                  {ledger.enrollmentNumber && (
                    <Badge variant="outline" className="numeric text-[11px]">
                      {ledger.enrollmentNumber}
                    </Badge>
                  )}
                  {(ledger.tuitionDiscountPercent ?? 0) > 0 && (
                    <Badge variant="success" className="numeric gap-1 text-[10px]">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {ledger.tuitionDiscountPercent}% Tuition Rebate
                    </Badge>
                  )}
                </div>
                <div className="text-muted-foreground">
                  {ledger.enrollments?.[0]?.batch?.name || 'No Batch'}
                  {ledger.session?.name ? ` • ${ledger.session.name}` : ''}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Total Pending Due
                </div>
                <div className="numeric text-base font-bold text-foreground">
                  {formatCurrencyFromPaise(totalPendingAllHeads)}
                </div>
              </div>
            </div>

            {/* Receipt Meta Controls */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="collect-rcpt-no">Receipt No. *</Label>
                <Input
                  id="collect-rcpt-no"
                  className="numeric font-semibold"
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  placeholder="e.g. 1001"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="collect-branch">Receipt Branch *</Label>
                <Select value={receiptBranchId} onValueChange={setReceiptBranchId}>
                  <SelectTrigger id="collect-branch">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.receiptDisplayName || b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="collect-date">Receipt Date *</Label>
                <Input
                  id="collect-date"
                  type="date"
                  className="numeric"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="collect-tx-date">TX-Date (Optional)</Label>
                <Input
                  id="collect-tx-date"
                  type="date"
                  className="numeric"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="collect-mode">Payment Mode *</Label>
                <Select
                  value={paymentMode}
                  onValueChange={(v) => handleModeChange(v as ReceiptPaymentMode)}
                >
                  <SelectTrigger id="collect-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RECEIPT_PAYMENT_MODES.map((m) => (
                      <SelectItem key={m} value={m}>
                        {MODE_LABELS.get(m) ?? m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="collect-utr">UTR / Cheque Number(s)</Label>
                <Input
                  id="collect-utr"
                  aria-invalid={Boolean(utrInlineError)}
                  value={utrChequeNumbers}
                  onChange={(e) => {
                    setUtrInlineError(null);
                    setUtrChequeNumbers(e.target.value);
                  }}
                  placeholder="Optional UTR / Cheque reference(s) for receipt"
                />
                {utrInlineError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {utrInlineError}
                  </p>
                )}
              </div>
            </div>

            {/* Smart Total & Distribute Bar */}
            <div className="flex flex-wrap items-end justify-between gap-2 rounded-xl border border-primary/25 bg-primary-subtle/40 p-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-40 space-y-1">
                  <Label htmlFor="quick-total" className="text-xs">
                    Quick Total (₹)
                  </Label>
                  <NumericInput
                    id="quick-total"
                    allowDecimal
                    maxDecimals={2}
                    value={quickTotalRupees}
                    onValueChange={setQuickTotalRupees}
                    placeholder="e.g. 30000"
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleAutoDistribute}>
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Auto-Distribute
                </Button>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={handlePayFullPending}>
                <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                Fill Full Pending ({formatCurrencyFromPaise(totalPendingAllHeads)})
              </Button>
            </div>

            {/* 4-Head Split Allocation Rows */}
            <div className="space-y-2 rounded-xl border border-border bg-card p-3">
              <div className="flex items-center justify-between border-b border-border pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Split Allocation Across Fee Heads &amp; Bank Accounts</span>
                <span className="numeric text-foreground">
                  Total Receipt: {formatCurrencyFromPaise(totalEnteredPaise)}
                </span>
              </div>

              <div className="space-y-2.5">
                {FEE_SPLIT_HEADS.map((head) => {
                  const pending = getHeadNum(headPending, head);
                  const row = getSplitRow(splits, head);
                  const entered = getHeadNum(enteredPaiseByHead, head);
                  const overLimit = entered > pending;

                  return (
                    <div
                      key={head}
                      className="grid grid-cols-1 items-center gap-2 rounded-lg border border-border/70 bg-muted/20 p-2.5 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-3">
                        <div className="text-xs font-semibold text-foreground">
                          {HEAD_LABELS.get(head)}
                        </div>
                        <div className="numeric text-[11px] text-muted-foreground">
                          Pending: {formatCurrencyFromPaise(pending)}
                        </div>
                      </div>

                      <div className="sm:col-span-3">
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          value={row.amountRupees}
                          disabled={pending <= 0}
                          onValueChange={(val) =>
                            setSplits((prev) => updateSplitRow(prev, head, { amountRupees: val }))
                          }
                          placeholder="₹ Amount"
                          aria-label={`${HEAD_LABELS.get(head)} amount`}
                        />
                        {overLimit && (
                          <p className="mt-0.5 text-[10px] font-medium text-destructive">
                            Exceeds pending due
                          </p>
                        )}
                      </div>

                      <div className="sm:col-span-4">
                        <Select
                          value={row.bankAccountId}
                          onValueChange={(val) =>
                            setSplits((prev) => updateSplitRow(prev, head, { bankAccountId: val }))
                          }
                        >
                          <SelectTrigger className="h-9 text-xs">
                            <Landmark className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <SelectValue placeholder="Credit Bank A/C" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_BANK_VALUE}>
                              Cash Drawer / No Bank Account
                            </SelectItem>
                            {bankAccounts.map((acc) => (
                              <SelectItem key={acc.id} value={acc.id}>
                                {acc.accountLabel} ({acc.accountNumber.slice(-4)})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="sm:col-span-2">
                        <Input
                          className="h-9 text-xs"
                          value={row.utrNumber}
                          onChange={(e) =>
                            setSplits((prev) =>
                              updateSplitRow(prev, head, { utrNumber: e.target.value }),
                            )
                          }
                          placeholder="Row UTR"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Payer + Address + Remarks */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="collect-received-from">Received With Thanks From</Label>
                <Input
                  id="collect-received-from"
                  value={receivedFrom}
                  onChange={(e) => setReceivedFrom(e.target.value)}
                  placeholder="Guardian / Student Name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="collect-address">Student Address (Receipt Copy)</Label>
                <Input
                  id="collect-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Address printed on Money Receipt"
                />
              </div>
            </div>

            {/* Live Post-Payment Remaining Summary */}
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-muted-foreground">Rem. Tuition</div>
                <div className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(remainingAfterPayment.TUITION)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Rem. Hostel</div>
                <div className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(remainingAfterPayment.HOSTEL)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Rem. Mess</div>
                <div className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(remainingAfterPayment.MESS)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Rem. Other</div>
                <div className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(remainingAfterPayment.OTHER)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="collect-remarks">Remarks (Optional)</Label>
              <Input
                id="collect-remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional note recorded on receipt and audit log"
              />
            </div>

            <DialogFooter className="border-t border-border pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={collectMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                isLoading={collectMutation.isPending}
                disabled={totalEnteredPaise <= 0}
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Collect {formatCurrencyFromPaise(totalEnteredPaise)} &amp; Issue Receipt
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>

    <ReceiptPrintDialog
      receipt={printPreviewData}
      onClose={() => setPrintPreviewData(null)}
    />
    </>
  );
}
