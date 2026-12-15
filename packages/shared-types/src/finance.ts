export const RECEIPT_PAYMENT_MODES = [
  'CASH',
  'CHEQUE',
  'ONLINE',
  'SWAP_MACHINE',
] as const;

export type ReceiptPaymentMode = (typeof RECEIPT_PAYMENT_MODES)[number];

export const RECEIPT_PAYMENT_MODE_LABELS: Record<ReceiptPaymentMode, string> = {
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  ONLINE: 'Online',
  SWAP_MACHINE: 'Swap Machine',
};

export const FEE_SPLIT_HEADS = ['TUITION', 'HOSTEL', 'MESS', 'OTHER'] as const;

export type FeeSplitHead = (typeof FEE_SPLIT_HEADS)[number];

export const FEE_SPLIT_HEAD_LABELS: Record<FeeSplitHead, string> = {
  TUITION: 'Tuition Fee',
  HOSTEL: 'Hostel Fee',
  MESS: 'Mess Fee',
  OTHER: 'Other Fee',
};

export const BANK_ACCOUNT_CATEGORIES = [
  'TUITION',
  'HOSTEL_MESS',
  'AMENITIES',
  'OTHER',
  'GENERAL',
] as const;

export type BankAccountCategory = (typeof BANK_ACCOUNT_CATEGORIES)[number];

export const BANK_ACCOUNT_CATEGORY_LABELS: Record<BankAccountCategory, string> = {
  TUITION: 'Tuition Fee',
  HOSTEL_MESS: 'Hostel & Mess',
  AMENITIES: 'Amenities & Other Fees',
  OTHER: 'Amenities / Other Fees',
  GENERAL: 'General / Multi-Purpose',
};

export const BANK_TX_DIRECTIONS = [
  'CREDIT',
  'DEBIT',
  'MANUAL_ADJUSTMENT',
] as const;

export type BankTransactionDirection = (typeof BANK_TX_DIRECTIONS)[number];

export const BANK_TX_SOURCE_TYPES = [
  'FEE_PAYMENT',
  'MAINTENANCE_EXPENSE',
  'INVENTORY_PURCHASE',
  'PAYROLL',
  'MANUAL_BALANCE_UPDATE',
] as const;

export type BankTransactionSourceType = (typeof BANK_TX_SOURCE_TYPES)[number];

export const DEFAULT_REFERENCE_BANK_ACCOUNTS = {
  HOSTEL_MESS: '327102000000025',
  TUITION: '327102000000023',
  AMENITIES: '327102000000017',
  OTHER: '327102000000017',
} as const;

export interface BankAccountSummary {
  id: string;
  branchId: string | null;
  accountNumber: string;
  accountLabel: string;
  bankName: string | null;
  defaultFeeCategory: BankAccountCategory;
  currentBalance: number; // Integer paise
  isActive: boolean;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
  recentTransactionCount?: number;
}

export interface BankAccountTransactionItem {
  id: string;
  branchId: string;
  bankAccountId: string;
  direction: BankTransactionDirection;
  amount: number; // Integer paise
  balanceBefore: number;
  balanceAfter: number;
  sourceType: BankTransactionSourceType;
  sourceId: string | null;
  referenceNo: string | null;
  remarks: string | null;
  recordedById: string;
  recordedByName?: string | null;
  createdAt: string;
}

export interface FeePaymentSplitItem {
  id: string;
  feeHead: FeeSplitHead;
  amount: number; // Integer paise
  bankAccountId: string | null;
  accountNumber: string | null;
  accountLabel: string | null;
  utrNumber: string | null;
  installmentId: string | null;
}

export interface UnifiedCollectFeeResponse {
  transaction: {
    id: string;
    amount: number;
    paymentMethod: string;
    referenceNumber: string | null;
    receiptDate: string;
    transactionDate: string | null;
    createdAt: string;
  };
  receipt: {
    id: string;
    receiptNumber: string;
    receiptDate: string;
    transactionDate: string | null;
    receiptBranchId: string | null;
    receiptBranchName: string | null;
    receivedFrom: string | null;
    studentAddressSnapshot: string | null;
    batchNameSnapshot: string | null;
    sessionNameSnapshot: string | null;
    paymentModeLabel: string | null;
    utrChequeNumbers: string | null;
    remainingTuitionFee: number;
    remainingHostelFee: number;
    remainingMessFee: number;
    remainingOtherFee: number;
    remainingHostelMessTillPresentMonth?: number;
    remainingOtherFeeTillPresentMonth?: number;
    collectedByName: string | null;
    documentUrl: string | null;
    splits: FeePaymentSplitItem[];
  };
  headBreakdownAfter: {
    tuitionPending: number;
    hostelPending: number;
    messPending: number;
    otherPending: number;
    remainingHostelMessTillPresentMonth?: number;
    remainingOtherFeeTillPresentMonth?: number;
  };
}

export interface TillPresentMonthDuesSummary {
  remainingTuitionTillPresentMonth: number;
  remainingHostelTillPresentMonth: number;
  remainingMessTillPresentMonth: number;
  remainingHostelMessTillPresentMonth: number;
  remainingOtherFeeTillPresentMonth: number;
  monthEndCutoffDate: string;
}
