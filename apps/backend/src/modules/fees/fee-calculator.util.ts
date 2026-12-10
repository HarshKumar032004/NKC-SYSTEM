import { FeeChargeType, InstallmentStatus } from '@prisma/client';

export interface FeePlanInput {
  tuitionAmount: number;
  hostelAmount?: number;
  messAmount?: number;
  otherAmount?: number;
  isHosteler: boolean;
  discountPercent?: number;
  installmentsCount?: number;
  firstDueDate?: Date;
  intervalDays?: number;
  structureName?: string;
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
  status: InstallmentStatus;
}

export interface CalculatedFeePlan {
  tuitionTotal: number;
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
 * - Percentage-only discount (0..100%) applied cleanly before installment split.
 * - Rounding remainders are absorbed into the final installment so exact sums hold.
 */
export function calculateFeePlan(input: FeePlanInput): CalculatedFeePlan {
  const tuitionTotal = Math.max(0, Math.round(input.tuitionAmount || 0));
  const hostelTotal = input.isHosteler ? Math.max(0, Math.round(input.hostelAmount || 0)) : 0;
  const messTotal = input.isHosteler ? Math.max(0, Math.round(input.messAmount || 0)) : 0;
  const otherTotal = Math.max(0, Math.round(input.otherAmount || 0));

  const grossTotal = tuitionTotal + hostelTotal + messTotal + otherTotal;
  const rawDiscount = Number(input.discountPercent ?? 0);
  const discountPercent = Number.isFinite(rawDiscount)
    ? Math.min(100, Math.max(0, Math.round(rawDiscount * 100) / 100))
    : 0;

  const discountAmount = Math.round((grossTotal * discountPercent) / 100);
  const netTotal = Math.max(0, grossTotal - discountAmount);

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
            ? `${input.structureName} (100% Fee Waiver)`
            : '100% Fee Waiver',
          dueDate: firstDueDate,
          baseAmount: grossTotal,
          discountPercent,
          discountAmount: grossTotal,
          amountDue: 0,
          tuitionComponent: tuitionTotal,
          hostelComponent: hostelTotal,
          messComponent: messTotal,
          status: InstallmentStatus.PAID,
        },
      ],
    };
  }

  const effectiveCount = netTotal < requestedCount ? 1 : requestedCount;
  const baseSplits = splitPaiseEqually(grossTotal, effectiveCount);
  const netSplits = splitPaiseEqually(netTotal, effectiveCount);
  const tuitionSplits = splitPaiseEqually(tuitionTotal, effectiveCount);
  const hostelSplits = splitPaiseEqually(hostelTotal, effectiveCount);
  const messSplits = splitPaiseEqually(messTotal, effectiveCount);

  const installments: CalculatedInstallmentItem[] = [];
  for (let i = 0; i < effectiveCount; i += 1) {
    const baseAmount = baseSplits[i] ?? 0;
    const amountDue = netSplits[i] ?? 0;
    const rowDiscount = Math.max(0, baseAmount - amountDue);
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
      discountPercent,
      discountAmount: rowDiscount,
      amountDue,
      tuitionComponent: tuitionSplits[i] ?? 0,
      hostelComponent: hostelSplits[i] ?? 0,
      messComponent: messSplits[i] ?? 0,
      status: InstallmentStatus.PENDING,
    });
  }

  return {
    tuitionTotal,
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
