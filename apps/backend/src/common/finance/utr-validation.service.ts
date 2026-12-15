import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const DUPLICATE_UTR_CONFLICT_MESSAGE =
  'Duplicate UTR number: this UTR has already been recorded in the system.';

export interface UtrCheckExclusions {
  paymentTransactionId?: string;
  receiptId?: string;
  feePaymentSplitIds?: string[];
  maintenanceExpenseId?: string;
  inventoryPurchaseId?: string;
  payrollRecordId?: string;
  bankAccountTransactionId?: string;
}

export function normalizeUtrNumber(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Splits combined/multi-token UTR strings (e.g. "UTR1, UTR2") into distinct
 * normalized tokens while handling single UTR strings seamlessly.
 */
export function extractNormalizedUtrTokens(raw?: string | null): string[] {
  const single = normalizeUtrNumber(raw);
  if (!single) return [];
  const parts = single
    .split(/[,;]+/)
    .map((p) => p.trim().toUpperCase())
    .filter((p) => p.length > 0);
  return Array.from(new Set(parts));
}

@Injectable()
export class UtrValidationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Globally validates that none of the provided UTR/reference tokens have
   * already been recorded anywhere in the database across payment transactions,
   * fee payment splits, receipts, maintenance expenses, inventory purchases,
   * payroll payouts, or bank account transactions.
   *
   * Throws ConflictException (409) on duplicate match.
   */
  async assertNoDuplicateUtrs(params: {
    client?: any;
    utrValues: Array<string | null | undefined>;
    exclude?: UtrCheckExclusions;
  }): Promise<string[]> {
    const tokenSet = new Set<string>();
    for (const raw of params.utrValues) {
      for (const tok of extractNormalizedUtrTokens(raw)) {
        tokenSet.add(tok);
      }
    }

    const tokens = Array.from(tokenSet);
    if (tokens.length === 0) {
      return [];
    }

    const dbClient = params.client ?? this.prisma;
    if (dbClient && typeof dbClient.$queryRawUnsafe === 'function') {
      const duplicate = await this.checkDuplicatesViaSql(
        dbClient,
        tokens,
        params.exclude ?? {},
      );
      if (duplicate) {
        throw new ConflictException(DUPLICATE_UTR_CONFLICT_MESSAGE);
      }
      return tokens;
    }

    const duplicateInMocks = await this.checkDuplicatesViaDelegates(
      dbClient,
      tokens,
      params.exclude ?? {},
    );
    if (duplicateInMocks) {
      throw new ConflictException(DUPLICATE_UTR_CONFLICT_MESSAGE);
    }

    return tokens;
  }

  private async checkDuplicatesViaSql(
    db: any,
    tokens: string[],
    exclude: UtrCheckExclusions,
  ): Promise<boolean> {
    let prevBypass: string | null = null;
    let toggledBypass = false;

    try {
      const stateRows = (await db.$queryRawUnsafe(
        `SELECT current_setting('app.bypass_rls', true) AS bypass`,
      )) as Array<{ bypass: string | null }>;
      prevBypass = stateRows?.[0]?.bypass === 'true' ? 'true' : 'false';
      if (prevBypass !== 'true') {
        await db.$queryRawUnsafe(`SELECT set_config('app.bypass_rls', 'true', true)`);
        toggledBypass = true;
      }

      const sql = `
        WITH target_utrs AS (
          SELECT UNNEST($1::text[]) AS token
        )
        SELECT 1 AS hit FROM "payment_transactions" pt
        JOIN target_utrs tu ON TRUE
        WHERE pt."reference_number" IS NOT NULL
          AND pt."payment_method"::text <> 'CASH'
          AND pt."status"::text NOT IN ('FAILED', 'REFUNDED')
          AND ($2::uuid IS NULL OR pt."id" <> $2::uuid)
          AND EXISTS (
            SELECT 1 FROM regexp_split_to_table(UPPER(TRIM(pt."reference_number")), '[,;]+') tok
            WHERE TRIM(tok) = tu.token
          )
        UNION ALL
        SELECT 1 AS hit FROM "fee_payment_splits" fps
        JOIN target_utrs tu ON UPPER(TRIM(fps."utr_number")) = tu.token
        WHERE fps."utr_number" IS NOT NULL
          AND (COALESCE(array_length($3::uuid[], 1), 0) = 0 OR NOT (fps."id" = ANY($3::uuid[])))
        UNION ALL
        SELECT 1 AS hit FROM "receipts" r
        JOIN target_utrs tu ON TRUE
        WHERE r."utr_cheque_numbers" IS NOT NULL
          AND ($4::uuid IS NULL OR r."id" <> $4::uuid)
          AND EXISTS (
            SELECT 1 FROM regexp_split_to_table(UPPER(TRIM(r."utr_cheque_numbers")), '[,;]+') tok
            WHERE TRIM(tok) = tu.token
          )
        UNION ALL
        SELECT 1 AS hit FROM "maintenance_expenses" me
        JOIN target_utrs tu ON UPPER(TRIM(me."payment_reference")) = tu.token
        WHERE me."payment_reference" IS NOT NULL
          AND ($5::uuid IS NULL OR me."id" <> $5::uuid)
        UNION ALL
        SELECT 1 AS hit FROM "inventory_purchases" ip
        JOIN target_utrs tu ON UPPER(TRIM(ip."payment_reference")) = tu.token
        WHERE ip."payment_reference" IS NOT NULL
          AND ($6::uuid IS NULL OR ip."id" <> $6::uuid)
        UNION ALL
        SELECT 1 AS hit FROM "payroll_records" pr
        JOIN target_utrs tu ON UPPER(TRIM(pr."payment_reference")) = tu.token
        WHERE pr."payment_reference" IS NOT NULL
          AND ($7::uuid IS NULL OR pr."id" <> $7::uuid)
        UNION ALL
        SELECT 1 AS hit FROM "bank_account_transactions" bat
        JOIN target_utrs tu ON UPPER(TRIM(bat."reference_no")) = tu.token
        WHERE bat."reference_no" IS NOT NULL
          AND ($8::uuid IS NULL OR bat."id" <> $8::uuid)
          AND ($5::uuid IS NULL OR NOT (bat."source_type"::text = 'MAINTENANCE_EXPENSE' AND bat."source_id" = $5::text))
          AND ($2::uuid IS NULL OR NOT (bat."source_type"::text = 'FEE_PAYMENT' AND bat."source_id" = $2::text))
          AND ($6::uuid IS NULL OR NOT (bat."source_type"::text = 'INVENTORY_PURCHASE' AND bat."source_id" = $6::text))
          AND ($7::uuid IS NULL OR NOT (bat."source_type"::text = 'PAYROLL' AND bat."source_id" = $7::text))
          AND NOT (
            bat."source_type"::text = 'FEE_PAYMENT'
            AND EXISTS (
              SELECT 1 FROM "receipts" rc
              WHERE UPPER(TRIM(rc."receipt_number")) = UPPER(TRIM(bat."reference_no"))
                AND (rc."utr_cheque_numbers" IS NULL OR TRIM(rc."utr_cheque_numbers") = '')
            )
          )
        LIMIT 1
      `;

      const hits = (await db.$queryRawUnsafe(
        sql,
        tokens,
        exclude.paymentTransactionId ?? null,
        exclude.feePaymentSplitIds ?? [],
        exclude.receiptId ?? null,
        exclude.maintenanceExpenseId ?? null,
        exclude.inventoryPurchaseId ?? null,
        exclude.payrollRecordId ?? null,
        exclude.bankAccountTransactionId ?? null,
      )) as Array<{ hit: number }>;

      return Array.isArray(hits) && hits.length > 0;
    } finally {
      if (toggledBypass && prevBypass !== null) {
        try {
          await db.$queryRawUnsafe(
            `SELECT set_config('app.bypass_rls', $1, true)`,
            prevBypass,
          );
        } catch {
          // Best-effort restore
        }
      }
    }
  }

  private async checkDuplicatesViaDelegates(
    db: any,
    tokens: string[],
    exclude: UtrCheckExclusions,
  ): Promise<boolean> {
    if (!db) return false;
    const tokenSet = new Set(tokens);

    const checkListHasToken = (val?: string | null) =>
      extractNormalizedUtrTokens(val).some((t) => tokenSet.has(t));

    if (typeof db.paymentTransaction?.findMany === 'function') {
      const pts = await db.paymentTransaction.findMany({
        where: {
          referenceNumber: { not: null },
          ...(exclude.paymentTransactionId ? { id: { not: exclude.paymentTransactionId } } : {}),
        },
        select: { id: true, referenceNumber: true, paymentMethod: true, status: true },
        take: 200,
      });
      if (
        Array.isArray(pts) &&
        pts.some(
          (p: any) =>
            p.paymentMethod !== 'CASH' &&
            p.status !== 'FAILED' &&
            checkListHasToken(p.referenceNumber),
        )
      ) {
        return true;
      }
    }

    if (typeof db.feePaymentSplit?.findFirst === 'function') {
      for (const tok of tokens) {
        const hit = await db.feePaymentSplit.findFirst({
          where: {
            utrNumber: { equals: tok, mode: 'insensitive' },
            ...(exclude.feePaymentSplitIds?.length
              ? { id: { notIn: exclude.feePaymentSplitIds } }
              : {}),
          },
          select: { id: true },
        });
        if (hit) return true;
      }
    }

    if (typeof db.maintenanceExpense?.findFirst === 'function') {
      for (const tok of tokens) {
        const hit = await db.maintenanceExpense.findFirst({
          where: {
            paymentReference: { equals: tok, mode: 'insensitive' },
            ...(exclude.maintenanceExpenseId ? { id: { not: exclude.maintenanceExpenseId } } : {}),
          },
          select: { id: true },
        });
        if (hit) return true;
      }
    }

    if (typeof db.inventoryPurchase?.findFirst === 'function') {
      for (const tok of tokens) {
        const hit = await db.inventoryPurchase.findFirst({
          where: {
            paymentReference: { equals: tok, mode: 'insensitive' },
            ...(exclude.inventoryPurchaseId ? { id: { not: exclude.inventoryPurchaseId } } : {}),
          },
          select: { id: true },
        });
        if (hit) return true;
      }
    }

    if (typeof db.bankAccountTransaction?.findFirst === 'function') {
      for (const tok of tokens) {
        const hit = await db.bankAccountTransaction.findFirst({
          where: {
            referenceNo: { equals: tok, mode: 'insensitive' },
            ...(exclude.bankAccountTransactionId
              ? { id: { not: exclude.bankAccountTransactionId } }
              : {}),
          },
          select: { id: true },
        });
        if (hit) return true;
      }
    }

    return false;
  }
}
