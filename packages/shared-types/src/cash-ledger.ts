import { z } from 'zod';

export const CASH_TRANSACTION_DIRECTIONS = ['INFLOW', 'OUTFLOW'] as const;
export type CashTransactionDirection = (typeof CASH_TRANSACTION_DIRECTIONS)[number];

export const CASH_TRANSACTION_ENTRY_TYPES = ['RECEIVED', 'DEPOSIT', 'PAID'] as const;
export type CashTransactionEntryType = (typeof CASH_TRANSACTION_ENTRY_TYPES)[number];

export const CASH_LEDGER_CATEGORIES = [
  'FEE_COLLECTION',
  'HOSTEL_MESS',
  'FINE',
  'INVENTORY_PURCHASE',
  'EXPENSE',
  'CASH_DEPOSIT',
  'OTHER',
] as const;
export type CashTransactionCategory = (typeof CASH_LEDGER_CATEGORIES)[number];

export const CASH_LEDGER_CATEGORY_LABELS: Record<CashTransactionCategory, string> = {
  FEE_COLLECTION: 'Fee Collection',
  HOSTEL_MESS: 'Hostel & Mess',
  FINE: 'Fine / Penalty',
  INVENTORY_PURCHASE: 'Inventory Purchase',
  EXPENSE: 'Maintenance / Expense',
  CASH_DEPOSIT: 'Bank Cash Deposit',
  OTHER: 'Other',
};

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (v) => {
      if (v === null || v === undefined) return undefined;
      if (typeof v !== 'string') return v;
      const trimmed = v.trim();
      return trimmed === '' ? undefined : trimmed;
    },
    z.string().max(max).optional(),
  );

export const CreateCashTransactionSchema = z.object({
  transactionDate: z.coerce.date().optional(),
  direction: z.enum(CASH_TRANSACTION_DIRECTIONS),
  entryType: z.enum(CASH_TRANSACTION_ENTRY_TYPES).optional(),
  category: z.enum(CASH_LEDGER_CATEGORIES),
  customCategory: optionalTrimmedString(100),
  amount: z.coerce.number().int().min(1, 'Cash transaction amount must be greater than zero'),
  description: z.string().trim().min(2, 'Description is required').max(1000),
  partyName: optionalTrimmedString(180),
  referenceType: optionalTrimmedString(60),
  referenceId: optionalTrimmedString(80),
});

export type CreateCashTransactionDto = z.infer<typeof CreateCashTransactionSchema>;

export const UpdateCashTransactionSchema = z.object({
  transactionDate: z.coerce.date().optional(),
  direction: z.enum(CASH_TRANSACTION_DIRECTIONS).optional(),
  entryType: z.enum(CASH_TRANSACTION_ENTRY_TYPES).optional(),
  category: z.enum(CASH_LEDGER_CATEGORIES).optional(),
  customCategory: z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v !== 'string') return v;
      const trimmed = v.trim();
      return trimmed === '' ? null : trimmed;
    },
    z.string().max(100).nullable().optional(),
  ),
  amount: z.coerce.number().int().min(1, 'Cash transaction amount must be greater than zero').optional(),
  description: z.string().trim().min(2, 'Description is required').max(1000).optional(),
  partyName: z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v !== 'string') return v;
      const trimmed = v.trim();
      return trimmed === '' ? null : trimmed;
    },
    z.string().max(180).nullable().optional(),
  ),
  lastEditReason: z
    .string()
    .trim()
    .min(3, 'Edit reason (at least 3 characters) is required when modifying a cash transaction')
    .max(500),
});

export type UpdateCashTransactionDto = z.infer<typeof UpdateCashTransactionSchema>;

export const CashLedgerQuerySchema = z.object({
  startDate: optionalTrimmedString(40),
  endDate: optionalTrimmedString(40),
  direction: z.enum(CASH_TRANSACTION_DIRECTIONS).optional(),
  entryType: z.enum(CASH_TRANSACTION_ENTRY_TYPES).optional(),
  category: z.enum(CASH_LEDGER_CATEGORIES).optional(),
  search: optionalTrimmedString(120),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CashLedgerQueryDto = z.infer<typeof CashLedgerQuerySchema>;

export interface CashTransactionItem {
  id: string;
  branchId: string;
  transactionDate: string;
  direction: CashTransactionDirection;
  entryType: CashTransactionEntryType;
  category: CashTransactionCategory;
  customCategory: string | null;
  amount: number; // Integer paise
  description: string;
  partyName: string | null;
  referenceType: string | null;
  referenceId: string | null;
  createdById: string;
  createdByName?: string | null;
  updatedById: string | null;
  updatedByName?: string | null;
  lastEditReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CashLedgerSummaryKpis {
  totalCashReceived: number; // Integer paise (INFLOW entries)
  totalCashDeposited: number; // Integer paise (DEPOSIT / CASH_DEPOSIT OUTFLOW)
  totalCashPaid: number; // Integer paise (non-deposit OUTFLOW: PAID / EXPENSE / INVENTORY_PURCHASE)
  totalOutflow: number;
  netCashInHand: number;
  transactionCount: number;
}

export interface CashLedgerListResponse {
  items: CashTransactionItem[];
  summary: CashLedgerSummaryKpis;
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
