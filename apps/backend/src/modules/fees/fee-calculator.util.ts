import { FeeChargeType, InstallmentStatus } from '@prisma/client';

export interface FeePlanInput {
  tuitionAmount: number;
  hostelAmount?: number;
  hostelAcFee?: number;
  hostelNonAcFee?: number;
  hostelRoomType?: 'AC' | 'NON_AC' | null;
  messAmount?: number;
  laundryFee?: number;
  hasLaundry?: boolean;
  otherAmount?: number;
  isHosteler: boolean;
  discountPercent?: number;
  installmentsCount?: number;
  firstDueDate?: Date;
  intervalDays?: number;
  structureName?: string;
}

export interface TillPresentMonthDuesResult {
  remainingTuitionTillPresentMonth: number;
  remainingHostelTillPresentMonth: number;
  remainingMessTillPresentMonth: number;
  remainingHostelMessTillPresentMonth: number;
  remainingOtherFeeTillPresentMonth: number;
  monthEndCutoffDate: string;
}

export function resolveEffectiveHostelAndLaundryFees(params: {
  isHosteler: boolean;
  hostelRoomType?: 'AC' | 'NON_AC' | null;
  hasLaundry?: boolean;
  hostelAmount?: number;
  hostelAcFee?: number;
  hostelNonAcFee?: number;
  laundryFee?: number;
}): { resolvedHostelAmount: number; resolvedLaundryAmount: number } {
  if (!params.isHosteler) {
    return { resolvedHostelAmount: 0, resolvedLaundryAmount: 0 };
  }

  const acFee = Math.max(0, Math.round(params.hostelAcFee || 0));
  const nonAcFee = Math.max(0, Math.round(params.hostelNonAcFee || 0));
  const fallbackHostel = Math.max(0, Math.round(params.hostelAmount || 0));

  let resolvedHostelAmount = fallbackHostel;
  if (params.hostelRoomType === 'AC' && acFee > 0) {
    resolvedHostelAmount = acFee;
  } else if (params.hostelRoomType === 'NON_AC' && nonAcFee > 0) {
    resolvedHostelAmount = nonAcFee;
  } else if (fallbackHostel === 0 && nonAcFee > 0 && params.hostelRoomType !== 'AC') {
    resolvedHostelAmount = nonAcFee;
  }

  const resolvedLaundryAmount =
    params.hasLaundry && (params.laundryFee ?? 0) > 0
      ? Math.max(0, Math.round(params.laundryFee || 0))
      : 0;

  return { resolvedHostelAmount, resolvedLaundryAmount };
}

export interface CalculatedInstallmentItem {
  installmentNumber: number;
  totalInstallments: number;
  chargeType: FeeChargeType;
  label: string;
  dueDate: Date;
  baseAmount: number;
  discountPercent: number;
  discountAmount: number;
  amountDue: number;
  tuitionComponent: number;
  hostelComponent: number;
  messComponent: number;
  otherComponent: number;
  status: InstallmentStatus;
}

export interface CalculatedFeePlan {
  tuitionTotal: number;
  grossTuitionTotal: number;
  tuitionDiscountPercent: number;
  tuitionDiscountAmount: number;
  netTuitionTotal: number;
  hostelTotal: number;
  messTotal: number;
  otherTotal: number;
  grossTotal: number;
  discountPercent: number;
  discountAmount: number;
  netTotal: number;
  installmentsCount: number;
  installments: CalculatedInstallmentItem[];
}

export interface AdmissionFeeInput {
  admissionTuitionAmount?: number;
  admissionHostelAmount?: number;
  admissionMessAmount?: number;
  admissionOtherAmount?: number;
  isHosteler: boolean;
  discountPercent?: number;
  dueDate?: Date;
  structureName?: string;
}

export type FeeHeadKey = 'TUITION' | 'HOSTEL' | 'MESS' | 'OTHER';

export interface InstallmentHeadRemaining {
  installmentId: string;
  tuitionRemaining: number;
  hostelRemaining: number;
  messRemaining: number;
  otherRemaining: number;
  totalRemaining: number;
}

export interface StudentHeadSummary {
  tuitionPending: number;
  hostelPending: number;
  messPending: number;
  otherPending: number;
  totalPending: number;
  tuitionTotalNet: number;
  tuitionGrossTotal: number;
  tuitionDiscountTotal: number;
  hostelTotal: number;
  messTotal: number;
  otherTotal: number;
  perInstallment: Record<string, InstallmentHeadRemaining>;
}

function splitPaiseEqually(totalPaise: number, count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [totalPaise];
  const base = Math.floor(totalPaise / count);
  const remainder = totalPaise - base * count;
  const result: number[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(i === count - 1 ? base + remainder : base);
  }
  return result;
}

function toUtcDateMidnight(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addUtcDays(date: Date, days: number): Date {
  const base = toUtcDateMidnight(date);
  return new Date(base.getTime() + days * 86_400_000);
}

/**
 * Pure deterministic integer-paise fee calculator.
 * - Tuition and other fees apply to all students.
 * - Hostel and Mess fees apply ONLY when isHosteler is true.
 * - Percentage-only discount (0..100%) applies STRICTLY to Tuition Fee ONLY
 *   (Hostel, Mess, Other, Inventory, and Fines are NEVER discounted).
 * - Rounding remainders are absorbed into the final installment so exact sums hold.
 */
export function calculateFeePlan(input: FeePlanInput): CalculatedFeePlan {
  const tuitionTotal = Math.max(0, Math.round(input.tuitionAmount || 0));
  const { resolvedHostelAmount, resolvedLaundryAmount } = resolveEffectiveHostelAndLaundryFees({
    isHosteler: Boolean(input.isHosteler),
    hostelRoomType: input.hostelRoomType ?? null,
    hasLaundry: Boolean(input.hasLaundry),
    hostelAmount: input.hostelAmount,
    hostelAcFee: input.hostelAcFee,
    hostelNonAcFee: input.hostelNonAcFee,
    laundryFee: input.laundryFee,
  });
  const hostelTotal = resolvedHostelAmount;
  const messTotal = input.isHosteler ? Math.max(0, Math.round(input.messAmount || 0)) : 0;
  const otherTotal = Math.max(0, Math.round(input.otherAmount || 0)) + resolvedLaundryAmount;

  const grossTotal = tuitionTotal + hostelTotal + messTotal + otherTotal;
  const rawDiscount = Number(input.discountPercent ?? 0);
  const discountPercent = Number.isFinite(rawDiscount)
    ? Math.min(100, Math.max(0, Math.round(rawDiscount * 100) / 100))
    : 0;

  // Strictly tuition-only discount
  const discountAmount = Math.round((tuitionTotal * discountPercent) / 100);
  const netTuitionTotal = Math.max(0, tuitionTotal - discountAmount);
  const netTotal = netTuitionTotal + hostelTotal + messTotal + otherTotal;

  const requestedCount = Math.min(12, Math.max(1, Math.round(input.installmentsCount ?? 1)));
  const intervalDays = Math.min(365, Math.max(1, Math.round(input.intervalDays ?? 30)));
  const firstDueDate = toUtcDateMidnight(input.firstDueDate ?? new Date());
  const chargeType: FeeChargeType =
    input.isHosteler && (hostelTotal > 0 || messTotal > 0)
      ? FeeChargeType.COMBINED_INSTALLMENT
      : FeeChargeType.TUITION_INSTALLMENT;

  if (grossTotal === 0) {
    return {
      tuitionTotal,
      grossTuitionTotal: tuitionTotal,
      tuitionDiscountPercent: discountPercent,
      tuitionDiscountAmount: 0,
      netTuitionTotal: 0,
      hostelTotal,
      messTotal,
      otherTotal,
      grossTotal: 0,
      discountPercent,
      discountAmount: 0,
      netTotal: 0,
      installmentsCount: 0,
      installments: [],
    };
  }

  if (netTotal === 0) {
    return {
      tuitionTotal,
      grossTuitionTotal: tuitionTotal,
      tuitionDiscountPercent: discountPercent,
      tuitionDiscountAmount: tuitionTotal,
      netTuitionTotal: 0,
      hostelTotal,
      messTotal,
      otherTotal,
      grossTotal,
      discountPercent,
      discountAmount,
      netTotal: 0,
      installmentsCount: 1,
      installments: [
        {
          installmentNumber: 1,
          totalInstallments: 1,
          chargeType,
          label: input.structureName
            ? `${input.structureName} (100% Tuition Waiver)`
            : '100% Tuition Waiver',
          dueDate: firstDueDate,
          baseAmount: grossTotal,
          discountPercent,
          discountAmount: grossTotal,
          amountDue: 0,
          tuitionComponent: tuitionTotal,
          hostelComponent: hostelTotal,
          messComponent: messTotal,
          otherComponent: otherTotal,
          status: InstallmentStatus.PAID,
        },
      ],
    };
  }

  const effectiveCount = netTotal < requestedCount ? 1 : requestedCount;
  const tuitionSplits = splitPaiseEqually(tuitionTotal, effectiveCount);
  const netTuitionSplits = splitPaiseEqually(netTuitionTotal, effectiveCount);
  const hostelSplits = splitPaiseEqually(hostelTotal, effectiveCount);
  const messSplits = splitPaiseEqually(messTotal, effectiveCount);
  const otherSplits = splitPaiseEqually(otherTotal, effectiveCount);

  const installments: CalculatedInstallmentItem[] = [];
  for (let i = 0; i < effectiveCount; i += 1) {
    const tuitionPart = tuitionSplits[i] ?? 0;
    const netTuitionPart = netTuitionSplits[i] ?? 0;
    const hostelPart = hostelSplits[i] ?? 0;
    const messPart = messSplits[i] ?? 0;
    const otherPart = otherSplits[i] ?? 0;

    const baseAmount = tuitionPart + hostelPart + messPart + otherPart;
    const amountDue = netTuitionPart + hostelPart + messPart + otherPart;
    const rowDiscount = Math.max(0, tuitionPart - netTuitionPart);

    const labelPrefix = input.structureName ? `${input.structureName} — ` : '';
    const label =
      effectiveCount === 1
        ? input.structureName
          ? `${input.structureName} (Full Fee)`
          : 'Full Fee'
        : `${labelPrefix}Installment ${i + 1} of ${effectiveCount}`;

    installments.push({
      installmentNumber: i + 1,
      totalInstallments: effectiveCount,
      chargeType,
      label,
      dueDate: addUtcDays(firstDueDate, i * intervalDays),
      baseAmount,
      discountPercent: tuitionTotal > 0 ? discountPercent : 0,
      discountAmount: rowDiscount,
      amountDue,
      tuitionComponent: tuitionPart,
      hostelComponent: hostelPart,
      messComponent: messPart,
      otherComponent: otherPart,
      status: InstallmentStatus.PENDING,
    });
  }

  return {
    tuitionTotal,
    grossTuitionTotal: tuitionTotal,
    tuitionDiscountPercent: discountPercent,
    tuitionDiscountAmount: discountAmount,
    netTuitionTotal,
    hostelTotal,
    messTotal,
    otherTotal,
    grossTotal,
    discountPercent,
    discountAmount,
    netTotal,
    installmentsCount: effectiveCount,
    installments,
  };
}

/**
 * Generates a deterministic single Admission-Time Fee installment when the
 * selected FeeStructure configures non-zero Admission-Time charges.
 * Tuition-only discount applies only to admissionTuitionAmount.
 */
export function calculateAdmissionFeeItem(
  input: AdmissionFeeInput,
): CalculatedInstallmentItem | null {
  const tuitionComp = Math.max(0, Math.round(input.admissionTuitionAmount || 0));
  const hostelComp = input.isHosteler
    ? Math.max(0, Math.round(input.admissionHostelAmount || 0))
    : 0;
  const messComp = input.isHosteler
    ? Math.max(0, Math.round(input.admissionMessAmount || 0))
    : 0;
  const otherComp = Math.max(0, Math.round(input.admissionOtherAmount || 0));

  const baseAmount = tuitionComp + hostelComp + messComp + otherComp;
  if (baseAmount <= 0) return null;

  const rawDiscount = Number(input.discountPercent ?? 0);
  const discountPercent = Number.isFinite(rawDiscount)
    ? Math.min(100, Math.max(0, Math.round(rawDiscount * 100) / 100))
    : 0;
  const discountAmount = Math.round((tuitionComp * discountPercent) / 100);
  const amountDue = Math.max(0, baseAmount - discountAmount);

  const chargeType: FeeChargeType =
    hostelComp > 0 || messComp > 0
      ? FeeChargeType.COMBINED_INSTALLMENT
      : tuitionComp > 0
        ? FeeChargeType.TUITION_INSTALLMENT
        : FeeChargeType.OTHER;

  return {
    installmentNumber: 0,
    totalInstallments: 1,
    chargeType,
    label: input.structureName
      ? `${input.structureName} — Admission-Time Fee`
      : 'Admission-Time Fee',
    dueDate: toUtcDateMidnight(input.dueDate ?? new Date()),
    baseAmount,
    discountPercent: tuitionComp > 0 ? discountPercent : 0,
    discountAmount,
    amountDue,
    tuitionComponent: tuitionComp,
    hostelComponent: hostelComp,
    messComponent: messComp,
    otherComponent: otherComp,
    status: amountDue === 0 ? InstallmentStatus.PAID : InstallmentStatus.PENDING,
  };
}

/**
 * Computes exact per-head remaining dues across all non-waived installments.
 * Guarantees sum(head remaining) === Math.max(0, amountDue - amountPaid) on every installment.
 */
export function computeInstallmentHeadBalances(
  installments: Array<{
    id: string;
    chargeType: FeeChargeType | string;
    status: InstallmentStatus | string;
    amountDue: number;
    amountPaid: number;
    baseAmount?: number;
    tuitionComponent?: number;
    hostelComponent?: number;
    messComponent?: number;
    otherComponent?: number;
    discountAmount?: number;
    paymentSplits?: Array<{ feeHead: FeeHeadKey | string; amount: number }>;
  }>,
): StudentHeadSummary {
  const result: StudentHeadSummary = {
    tuitionPending: 0,
    hostelPending: 0,
    messPending: 0,
    otherPending: 0,
    totalPending: 0,
    tuitionTotalNet: 0,
    tuitionGrossTotal: 0,
    tuitionDiscountTotal: 0,
    hostelTotal: 0,
    messTotal: 0,
    otherTotal: 0,
    perInstallment: {},
  };

  for (const inst of installments) {
    if (inst.status === 'WAIVED' || inst.status === InstallmentStatus.WAIVED) {
      result.perInstallment[inst.id] = {
        installmentId: inst.id,
        tuitionRemaining: 0,
        hostelRemaining: 0,
        messRemaining: 0,
        otherRemaining: 0,
        totalRemaining: 0,
      };
      continue;
    }

    const totalDue = Math.max(0, Number(inst.amountDue || 0));
    const totalPaid = Math.max(0, Number(inst.amountPaid || 0));
    const discountAmt = Math.max(0, Number(inst.discountAmount || 0));

    let rawTuition = Math.max(0, Number(inst.tuitionComponent || 0));
    let rawHostel = Math.max(0, Number(inst.hostelComponent || 0));
    let rawMess = Math.max(0, Number(inst.messComponent || 0));
    let rawOther = Math.max(0, Number(inst.otherComponent || 0));

    // Legacy fallback when component columns were 0
    if (rawTuition + rawHostel + rawMess + rawOther === 0 && totalDue > 0) {
      if (
        inst.chargeType === FeeChargeType.INVENTORY_ITEM ||
        inst.chargeType === FeeChargeType.FINE ||
        inst.chargeType === FeeChargeType.OTHER
      ) {
        rawOther = totalDue;
      } else if (inst.chargeType === FeeChargeType.HOSTEL_MESS) {
        rawHostel = totalDue;
      } else {
        rawTuition = totalDue + discountAmt;
      }
    }

    // Deduct discount strictly from tuition first; clamp remainder only if legacy over-discount existed
    let tuitionNet = Math.max(0, rawTuition - discountAmt);
    let hostelNet = rawHostel;
    let messNet = rawMess;
    let otherNet = rawOther;

    const componentSum = tuitionNet + hostelNet + messNet + otherNet;
    if (componentSum !== totalDue) {
      if (componentSum > totalDue) {
        // Legacy row where discount exceeded tuition; absorb delta proportionally/safely
        let excess = componentSum - totalDue;
        const takeH = Math.min(hostelNet, excess);
        hostelNet -= takeH;
        excess -= takeH;
        const takeM = Math.min(messNet, excess);
        messNet -= takeM;
        excess -= takeM;
        const takeO = Math.min(otherNet, excess);
        otherNet -= takeO;
      } else {
        // Remaining unclassified portion goes to other or tuition depending on chargeType
        const diff = totalDue - componentSum;
        if (
          inst.chargeType === FeeChargeType.INVENTORY_ITEM ||
          inst.chargeType === FeeChargeType.FINE ||
          inst.chargeType === FeeChargeType.OTHER
        ) {
          otherNet += diff;
        } else {
          tuitionNet += diff;
        }
      }
    }

    result.tuitionGrossTotal += rawTuition;
    result.tuitionDiscountTotal += Math.min(rawTuition, discountAmt);
    result.tuitionTotalNet += tuitionNet;
    result.hostelTotal += hostelNet;
    result.messTotal += messNet;
    result.otherTotal += otherNet;

    // Subtract recorded FeePaymentSplits for this installment first
    const splits = inst.paymentSplits ?? [];
    let trackedPaid = 0;
    for (const split of splits) {
      const amt = Math.max(0, Number(split.amount || 0));
      trackedPaid += amt;
      if (split.feeHead === 'TUITION') tuitionNet = Math.max(0, tuitionNet - amt);
      else if (split.feeHead === 'HOSTEL') hostelNet = Math.max(0, hostelNet - amt);
      else if (split.feeHead === 'MESS') messNet = Math.max(0, messNet - amt);
      else otherNet = Math.max(0, otherNet - amt);
    }

    // Subtract any legacy untracked payments (before Sprint B splits) FIFO
    let untrackedPaid = Math.max(0, totalPaid - trackedPaid);
    if (untrackedPaid > 0) {
      const dT = Math.min(tuitionNet, untrackedPaid);
      tuitionNet -= dT;
      untrackedPaid -= dT;
      const dH = Math.min(hostelNet, untrackedPaid);
      hostelNet -= dH;
      untrackedPaid -= dH;
      const dM = Math.min(messNet, untrackedPaid);
      messNet -= dM;
      untrackedPaid -= dM;
      const dO = Math.min(otherNet, untrackedPaid);
      otherNet -= dO;
    }

    const totalRemaining = tuitionNet + hostelNet + messNet + otherNet;

    result.tuitionPending += tuitionNet;
    result.hostelPending += hostelNet;
    result.messPending += messNet;
    result.otherPending += otherNet;
    result.totalPending += totalRemaining;

    result.perInstallment[inst.id] = {
      installmentId: inst.id,
      tuitionRemaining: tuitionNet,
      hostelRemaining: hostelNet,
      messRemaining: messNet,
      otherRemaining: otherNet,
      totalRemaining,
    };
  }

  return result;
}

/**
 * Computes effective status dynamically so overdue unpaid installments are always surfaced accurately
 * even before the daily BullMQ reminder sweep runs.
 */
export function resolveEffectiveInstallmentStatus(
  status: InstallmentStatus,
  dueDate: Date | string,
  amountDue: number,
  amountPaid: number,
  now: Date = new Date(),
): InstallmentStatus {
  if (status === ('WAIVED' as InstallmentStatus)) {
    return status;
  }
  if (amountPaid >= amountDue || status === InstallmentStatus.PAID) {
    return InstallmentStatus.PAID;
  }
  const todayUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const due = typeof dueDate === 'string' ? new Date(dueDate) : dueDate;
  const dueUtcMidnight = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  if (dueUtcMidnight < todayUtcMidnight) {
    return InstallmentStatus.OVERDUE;
  }
  return amountPaid > 0 ? InstallmentStatus.PARTIALLY_PAID : InstallmentStatus.PENDING;
}

export function getCurrentMonthEndBoundary(now: Date = new Date()): {
  nextMonthStartUtc: number;
  monthEndCutoffDate: string;
} {
  const istNow = new Date(now.getTime() + 330 * 60 * 1000);
  const year = istNow.getUTCFullYear();
  const monthIdx = istNow.getUTCMonth();
  const nextMonthStartUtc = Date.UTC(year, monthIdx + 1, 1);
  const cutoff = new Date(nextMonthStartUtc - 86_400_000);
  return {
    nextMonthStartUtc,
    monthEndCutoffDate: cutoff.toISOString().slice(0, 10),
  };
}

/**
 * Sums unpaid/partial remaining dues across installments whose dueDate falls
 * on or before the end of the current calendar month (in IST).
 */
export function computeTillPresentMonthDues(
  installments: Array<{
    id: string;
    dueDate: Date | string;
    status: InstallmentStatus | string;
    amountDue: number;
    amountPaid: number;
  }>,
  headSummary: StudentHeadSummary,
  now: Date = new Date(),
): TillPresentMonthDuesResult {
  const { nextMonthStartUtc, monthEndCutoffDate } = getCurrentMonthEndBoundary(now);

  let remainingTuitionTillPresentMonth = 0;
  let remainingHostelTillPresentMonth = 0;
  let remainingMessTillPresentMonth = 0;
  let remainingOtherFeeTillPresentMonth = 0;

  for (const inst of installments) {
    if (inst.status === 'WAIVED' || inst.status === InstallmentStatus.WAIVED) {
      continue;
    }
    const due = typeof inst.dueDate === 'string' ? new Date(inst.dueDate) : inst.dueDate;
    if (!due || Number.isNaN(due.getTime())) continue;

    const dueUtcMidnight = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
    if (dueUtcMidnight >= nextMonthStartUtc) {
      continue;
    }

    const rem = headSummary.perInstallment[inst.id];
    if (rem) {
      remainingTuitionTillPresentMonth += rem.tuitionRemaining;
      remainingHostelTillPresentMonth += rem.hostelRemaining;
      remainingMessTillPresentMonth += rem.messRemaining;
      remainingOtherFeeTillPresentMonth += rem.otherRemaining;
    }
  }

  return {
    remainingTuitionTillPresentMonth,
    remainingHostelTillPresentMonth,
    remainingMessTillPresentMonth,
    remainingHostelMessTillPresentMonth:
      remainingHostelTillPresentMonth + remainingMessTillPresentMonth,
    remainingOtherFeeTillPresentMonth,
    monthEndCutoffDate,
  };
}
