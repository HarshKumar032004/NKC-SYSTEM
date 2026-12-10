import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FeeChargeType, InstallmentStatus } from '@prisma/client';
import { computeStudentCarryoverSummary } from './carryover-dues.util';

describe('computeStudentCarryoverSummary (Sprint A #2)', () => {
  const session2025 = {
    id: 'sess-2025',
    name: '2025-26',
    startDate: new Date('2025-04-01T00:00:00.000Z'),
    isCurrent: false,
  };
  const session2026 = {
    id: 'sess-2026',
    name: '2026-27',
    startDate: new Date('2026-04-01T00:00:00.000Z'),
    isCurrent: true,
  };

  it('aggregates prior-session tuition, hostel/mess, inventory, and fine dues separately from current session', () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const summary = computeStudentCarryoverSummary(
      [
        {
          id: 'inst-1',
          amountDue: 1500000, // ₹15,000
          amountPaid: 500000, // ₹5,000 -> ₹10,000 due from 2025-26
          dueDate: new Date('2025-11-10T00:00:00.000Z'),
          status: InstallmentStatus.PARTIALLY_PAID,
          chargeType: FeeChargeType.HOSTEL_MESS,
          sessionId: session2025.id,
          session: session2025,
        },
        {
          id: 'inst-2',
          amountDue: 50000, // ₹500 fine from 2025-26
          amountPaid: 0,
          dueDate: new Date('2026-01-15T00:00:00.000Z'),
          status: InstallmentStatus.PENDING,
          chargeType: FeeChargeType.FINE,
          sessionId: session2025.id,
          session: session2025,
        },
        {
          id: 'inst-3',
          amountDue: 2500000, // ₹25,000 due in current 2026-27 (not yet due)
          amountPaid: 0,
          dueDate: new Date('2026-08-01T00:00:00.000Z'),
          status: InstallmentStatus.PENDING,
          chargeType: FeeChargeType.TUITION_INSTALLMENT,
          sessionId: session2026.id,
          session: session2026,
        },
      ],
      session2026,
      session2026,
      now,
    );

    assert.equal(summary.hasPreviousSessionDues, true);
    assert.equal(summary.previousSessionDueAmount, 1050000);
    assert.equal(summary.currentSessionDueAmount, 2500000);
    assert.equal(summary.totalCombinedDueAmount, 3550000);
    assert.equal(summary.hasOverdue, true);
    assert.equal(summary.overdueCount, 2);
    assert.equal(summary.overdueAmount, 1050000);
    assert.equal(summary.previousSessionDueBreakdown.length, 1);
    assert.deepEqual(summary.previousSessionDueBreakdown[0], {
      sessionId: 'sess-2025',
      sessionName: '2025-26',
      pendingAmount: 1050000,
      overdueCount: 2,
    });
  });

  it('excludes WAIVED installments and PAID installments from carryover and total combined dues', () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const summary = computeStudentCarryoverSummary(
      [
        {
          id: 'inst-waived',
          amountDue: 100000,
          amountPaid: 0,
          dueDate: new Date('2025-09-01T00:00:00.000Z'),
          status: InstallmentStatus.WAIVED,
          chargeType: FeeChargeType.FINE,
          sessionId: session2025.id,
          session: session2025,
        },
        {
          id: 'inst-paid',
          amountDue: 500000,
          amountPaid: 500000,
          dueDate: new Date('2025-10-01T00:00:00.000Z'),
          status: InstallmentStatus.PAID,
          chargeType: FeeChargeType.INVENTORY_ITEM,
          sessionId: session2025.id,
          session: session2025,
        },
      ],
      session2026,
      session2026,
      now,
    );

    assert.equal(summary.hasPreviousSessionDues, false);
    assert.equal(summary.previousSessionDueAmount, 0);
    assert.equal(summary.totalCombinedDueAmount, 0);
    assert.equal(summary.hasOverdue, false);
    assert.deepEqual(summary.previousSessionDueBreakdown, []);
  });

  it('infers session from feeStructure.session when installment.session is null on legacy rows', () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const summary = computeStudentCarryoverSummary(
      [
        {
          id: 'inst-legacy',
          amountDue: 400000,
          amountPaid: 0,
          dueDate: new Date('2025-08-01T00:00:00.000Z'),
          status: InstallmentStatus.PENDING,
          feeStructure: {
            id: 'fs-1',
            name: 'Legacy Tuition 2025',
            sessionId: session2025.id,
            session: session2025,
          },
        },
      ],
      session2026,
      session2026,
      now,
    );

    assert.equal(summary.hasPreviousSessionDues, true);
    assert.equal(summary.previousSessionDueAmount, 400000);
    assert.equal(summary.previousSessionDueBreakdown[0].sessionName, '2025-26');
  });
});
