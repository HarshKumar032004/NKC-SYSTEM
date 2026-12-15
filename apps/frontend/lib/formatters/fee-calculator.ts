import { FEE_CHARGE_TYPE_LABELS, type FeeChargeType } from '@nkc/shared-types';

const CHARGE_TYPE_MAP = new Map<string, string>(
  Object.entries(FEE_CHARGE_TYPE_LABELS),
);

export function getFeeChargeTypeLabel(chargeType?: string | null): string {
  if (!chargeType) return 'Fee Installment';
  return CHARGE_TYPE_MAP.get(chargeType) ?? 'Fee Installment';
}

export interface FeePreviewInput {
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
}

export function resolveEffectiveHostelAndLaundryFeesClient(params: {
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

export interface FeePreviewInstallment {
  installmentNumber: number;
  totalInstallments: number;
  dueDate: Date;
  baseAmount: number;
  discountAmount: number;
  amountDue: number;
}

export interface FeePreviewPlan {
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
  installments: FeePreviewInstallment[];
}

function splitPaise(total: number, count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [total];
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(i === count - 1 ? base + remainder : base);
  }
  return out;
}

export function previewFeePlanClient(input: FeePreviewInput): FeePreviewPlan {
  const { resolvedHostelAmount, resolvedLaundryAmount } =
    resolveEffectiveHostelAndLaundryFeesClient({
      isHosteler: input.isHosteler,
      hostelRoomType: input.hostelRoomType,
      hasLaundry: input.hasLaundry,
      hostelAmount: input.hostelAmount,
      hostelAcFee: input.hostelAcFee,
      hostelNonAcFee: input.hostelNonAcFee,
      laundryFee: input.laundryFee,
    });
  const tuitionTotal = Math.max(0, Math.round(input.tuitionAmount || 0));
  const hostelTotal = resolvedHostelAmount;
  const messTotal = input.isHosteler ? Math.max(0, Math.round(input.messAmount || 0)) : 0;
  const otherTotal = Math.max(0, Math.round(input.otherAmount || 0)) + resolvedLaundryAmount;

  const grossTotal = tuitionTotal + hostelTotal + messTotal + otherTotal;
  const rawDisc = Number(input.discountPercent ?? 0);
  const discountPercent = Number.isFinite(rawDisc)
    ? Math.min(100, Math.max(0, Math.round(rawDisc * 100) / 100))
    : 0;

  // Discount / rebate applies strictly to Tuition Fee ONLY
  const discountAmount = Math.round((tuitionTotal * discountPercent) / 100);
  const netTuitionTotal = Math.max(0, tuitionTotal - discountAmount);
  const netTotal = netTuitionTotal + hostelTotal + messTotal + otherTotal;

  const count = Math.min(12, Math.max(1, Math.round(input.installmentsCount ?? 1)));
  const intervalDays = Math.min(365, Math.max(1, Math.round(input.intervalDays ?? 30)));
  const start = input.firstDueDate ? new Date(input.firstDueDate) : new Date();
  const baseUtc = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());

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
      discountAmount: grossTotal,
      netTotal: 0,
      installments: [
        {
          installmentNumber: 1,
          totalInstallments: 1,
          dueDate: new Date(baseUtc),
          baseAmount: grossTotal,
          discountAmount: grossTotal,
          amountDue: 0,
        },
      ],
    };
  }

  const effectiveCount = netTotal < count ? 1 : count;
  const baseSplits = splitPaise(grossTotal, effectiveCount);
  const netSplits = splitPaise(netTotal, effectiveCount);
  const installments: FeePreviewInstallment[] = [];

  for (let i = 0; i < effectiveCount; i += 1) {
    const baseAmount = baseSplits.at(i) ?? 0;
    const amountDue = netSplits.at(i) ?? 0;
    installments.push({
      installmentNumber: i + 1,
      totalInstallments: effectiveCount,
      dueDate: new Date(baseUtc + i * intervalDays * 86_400_000),
      baseAmount,
      discountAmount: Math.max(0, baseAmount - amountDue),
      amountDue,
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
    installments,
  };
}

export function formatRupeeInputFromPaise(paise?: number | null): string {
  if (!paise || paise <= 0) return '0';
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

export type { FeeChargeType };
