import { FeeChargeType, InstallmentStatus } from '@prisma/client';
import { resolveEffectiveInstallmentStatus } from './fee-calculator.util';

export interface SessionMeta {
  id: string;
  name: string;
  startDate?: Date | string | null;
  isCurrent?: boolean;
}

export interface CarryoverInstallmentInput {
  id: string;
  amountDue: number;
  amountPaid: number;
  dueDate: Date | string;
  status: InstallmentStatus;
  chargeType?: FeeChargeType | string | null;
  label?: string | null;
  sessionId?: string | null;
  session?: SessionMeta | null;
  feeStructure?: {
    id?: string;
    name?: string;
    sessionId?: string | null;
    session?: SessionMeta | null;
  } | null;
}

export interface PreviousSessionDueBreakdownItem {
  sessionId: string | null;
  sessionName: string;
  pendingAmount: number;
  overdueCount: number;
}

export interface StudentCarryoverSummary {
  hasPreviousSessionDues: boolean;
  previousSessionDueAmount: number;
  previousSessionDueBreakdown: PreviousSessionDueBreakdownItem[];
  currentSessionDueAmount: number;
  totalCombinedDueAmount: number;
  hasOverdue: boolean;
  overdueAmount: number;
  overdueCount: number;
  earliestOverdueDate: Date | null;
}

function toTimestamp(val?: Date | string | null): number | null {
  if (!val) return null;
  const ts = new Date(val).getTime();
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Computes unpaid carryover dues from earlier / prior academic sessions alongside
 * current-session and total combined unpaid balances for a student.
 */
export function computeStudentCarryoverSummary(
  installments: CarryoverInstallmentInput[],
  referenceSession?: SessionMeta | null,
  studentSession?: SessionMeta | null,
  now: Date = new Date(),
): StudentCarryoverSummary {
  const effectiveRef = referenceSession ?? studentSession ?? null;
  const refStartTs = toTimestamp(effectiveRef?.startDate);

  const byPrevSession = new Map<
    string,
    {
      sessionId: string | null;
      sessionName: string;
      startTs: number | null;
      pendingAmount: number;
      overdueCount: number;
    }
  >();

  let previousSessionDueAmount = 0;
  let currentSessionDueAmount = 0;
  let totalCombinedDueAmount = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let earliestOverdueDate: Date | null = null;

  for (const inst of installments) {
    const effectiveStatus = resolveEffectiveInstallmentStatus(
      inst.status,
      inst.dueDate,
      inst.amountDue,
      inst.amountPaid,
      now,
    );

    if (effectiveStatus === ('WAIVED' as InstallmentStatus)) {
      continue;
    }

    const remainingDue = Math.max(0, inst.amountDue - inst.amountPaid);
    if (remainingDue <= 0) {
      continue;
    }

    totalCombinedDueAmount += remainingDue;

    const isOverdue = effectiveStatus === InstallmentStatus.OVERDUE;
    if (isOverdue) {
      overdueAmount += remainingDue;
      overdueCount += 1;
      const d = new Date(inst.dueDate);
      if (!Number.isNaN(d.getTime()) && (!earliestOverdueDate || d < earliestOverdueDate)) {
        earliestOverdueDate = d;
      }
    }

    const instSession = inst.session ?? inst.feeStructure?.session ?? null;
    const instSessionId = inst.sessionId ?? inst.feeStructure?.sessionId ?? studentSession?.id ?? null;
    const instSessionName =
      instSession?.name ??
      (instSessionId && instSessionId === studentSession?.id ? studentSession.name : undefined) ??
      'Prior / Unassigned Session';
    const instStartTs = toTimestamp(
      instSession?.startDate ??
        (instSessionId && instSessionId === studentSession?.id ? studentSession.startDate : null),
    );

    let isPreviousSession = false;
    if (effectiveRef && instSessionId !== effectiveRef.id) {
      if (refStartTs !== null && instStartTs !== null) {
        isPreviousSession = instStartTs < refStartTs;
      } else if (instSessionId !== null) {
        // When dates aren't supplied on legacy mocks/rows, non-current sessions distinct from reference count as prior
        isPreviousSession = !instSession?.isCurrent;
      } else if (studentSession && studentSession.id !== effectiveRef.id) {
        const studentSessionStartTs = toTimestamp(studentSession.startDate);
        isPreviousSession =
          refStartTs !== null && studentSessionStartTs !== null
            ? studentSessionStartTs < refStartTs
            : !studentSession.isCurrent;
      }
    }

    if (isPreviousSession) {
      previousSessionDueAmount += remainingDue;
      const bucketKey = instSessionId ?? `name:${instSessionName}`;
      const existing = byPrevSession.get(bucketKey);
      if (existing) {
        existing.pendingAmount += remainingDue;
        if (isOverdue) existing.overdueCount += 1;
      } else {
        byPrevSession.set(bucketKey, {
          sessionId: instSessionId,
          sessionName: instSessionName,
          startTs: instStartTs,
          pendingAmount: remainingDue,
          overdueCount: isOverdue ? 1 : 0,
        });
      }
    } else {
      currentSessionDueAmount += remainingDue;
    }
  }

  const previousSessionDueBreakdown = Array.from(byPrevSession.values())
    .sort((a, b) => {
      if (a.startTs !== null && b.startTs !== null && a.startTs !== b.startTs) {
        return a.startTs - b.startTs;
      }
      return b.pendingAmount - a.pendingAmount;
    })
    .map(({ sessionId, sessionName, pendingAmount, overdueCount: itemOverdueCount }) => ({
      sessionId,
      sessionName,
      pendingAmount,
      overdueCount: itemOverdueCount,
    }));

  return {
    hasPreviousSessionDues: previousSessionDueAmount > 0,
    previousSessionDueAmount,
    previousSessionDueBreakdown,
    currentSessionDueAmount,
    totalCombinedDueAmount,
    hasOverdue: overdueCount > 0,
    overdueAmount,
    overdueCount,
    earliestOverdueDate,
  };
}
