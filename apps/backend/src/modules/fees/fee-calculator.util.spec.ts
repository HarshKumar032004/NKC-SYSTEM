import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { FeeChargeType, InstallmentStatus, PaymentMethod } from '@prisma/client';
import {
  calculateAdmissionFeeItem,
  calculateFeePlan,
  computeInstallmentHeadBalances,
  computeTillPresentMonthDues,
  resolveEffectiveInstallmentStatus,
} from './fee-calculator.util';
import { FeesService } from './fees.service';

describe('Sprint 3 Fee Calculator & FeesService Partial Payment Policy', () => {
  it('excludes Hostel and Mess components for day scholars while including them for hostelers', () => {
    const baseInput = {
      tuitionAmount: 6000000, // ₹60,000
      hostelAmount: 3600000,  // ₹36,000
      messAmount: 2400000,    // ₹24,000
      otherAmount: 500000,    // ₹5,000
      discountPercent: 0,
      installmentsCount: 1,
      firstDueDate: new Date('2026-07-01T00:00:00.000Z'),
      structureName: 'JEE Annual Plan',
    };

    const dayScholarPlan = calculateFeePlan({ ...baseInput, isHosteler: false });
    assert.strictEqual(dayScholarPlan.tuitionTotal, 6000000);
    assert.strictEqual(dayScholarPlan.hostelTotal, 0);
    assert.strictEqual(dayScholarPlan.messTotal, 0);
    assert.strictEqual(dayScholarPlan.grossTotal, 6500000);
    assert.strictEqual(dayScholarPlan.netTotal, 6500000);
    assert.strictEqual(dayScholarPlan.installments[0].chargeType, FeeChargeType.TUITION_INSTALLMENT);

    const hostelerPlan = calculateFeePlan({ ...baseInput, isHosteler: true });
    assert.strictEqual(hostelerPlan.hostelTotal, 3600000);
    assert.strictEqual(hostelerPlan.messTotal, 2400000);
    assert.strictEqual(hostelerPlan.grossTotal, 12500000);
    assert.strictEqual(hostelerPlan.netTotal, 12500000);
    assert.strictEqual(hostelerPlan.installments[0].chargeType, FeeChargeType.COMBINED_INSTALLMENT);
  });

  it('applies percentage discount and splits rounding remainders evenly onto the final installment', () => {
    const plan = calculateFeePlan({
      tuitionAmount: 100010, // ₹1,000.10
      hostelAmount: 0,
      messAmount: 0,
      otherAmount: 0,
      isHosteler: false,
      discountPercent: 10, // ₹100.01 -> net ₹900.09 (90009 paise)
      installmentsCount: 4,
      firstDueDate: new Date('2026-07-01T00:00:00.000Z'),
      intervalDays: 30,
      structureName: 'Foundation Plan',
    });

    assert.strictEqual(plan.discountAmount, 10001);
    assert.strictEqual(plan.netTotal, 90009);
    assert.strictEqual(plan.installments.length, 4);

    const totalNet = plan.installments.reduce((sum, i) => sum + i.amountDue, 0);
    const totalBase = plan.installments.reduce((sum, i) => sum + i.baseAmount, 0);
    const totalDisc = plan.installments.reduce((sum, i) => sum + i.discountAmount, 0);

    assert.strictEqual(totalNet, plan.netTotal);
    assert.strictEqual(totalBase, plan.grossTotal);
    assert.strictEqual(totalDisc, plan.discountAmount);
    for (const inst of plan.installments) {
      assert.strictEqual(inst.baseAmount - inst.discountAmount, inst.amountDue);
    }
    assert.strictEqual(plan.installments[0].dueDate.toISOString().slice(0, 10), '2026-07-01');
    assert.strictEqual(plan.installments[1].dueDate.toISOString().slice(0, 10), '2026-07-31');
  });

  it('resolves effective OVERDUE status dynamically when unpaid due date is in the past', () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    assert.strictEqual(
      resolveEffectiveInstallmentStatus(
        InstallmentStatus.PENDING,
        new Date('2026-12-06T00:00:00.000Z'),
        10000,
        0,
        now,
      ),
      InstallmentStatus.OVERDUE,
    );
    assert.strictEqual(
      resolveEffectiveInstallmentStatus(
        InstallmentStatus.PENDING,
        new Date('2026-12-07T00:00:00.000Z'),
        10000,
        4000,
        now,
      ),
      InstallmentStatus.PARTIALLY_PAID,
    );
    assert.strictEqual(
      resolveEffectiveInstallmentStatus(
        InstallmentStatus.OVERDUE,
        new Date('2026-12-01T00:00:00.000Z'),
        10000,
        10000,
        now,
      ),
      InstallmentStatus.PAID,
    );
  });

  it('FeesService.processPayment accepts valid partial payments (PARTIALLY_PAID) and rejects overpayments', async () => {
    const installmentState = {
      id: 'inst-1',
      studentId: 'stu-1',
      amountDue: 100000,
      amountPaid: 0,
      status: InstallmentStatus.PENDING,
    };
    const alerts: string[] = [];

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          feeInstallment: {
            findFirst: async () => ({ ...installmentState }),
            update: async ({ data }: any) => {
              installmentState.amountPaid = data.amountPaid;
              installmentState.status = data.status;
              return { ...installmentState };
            },
          },
          paymentTransaction: {
            create: async ({ data }: any) => ({ id: 'tx-1', ...data }),
          },
          receipt: {
            count: async () => 5,
            create: async ({ data }: any) => ({ id: 'rcp-1', ...data }),
          },
          auditLog: {
            create: async () => ({ id: 'aud-1' }),
          },
        }),
    };
    const mockRedis: any = {
      incr: async () => 6,
      set: async () => 'OK',
    };
    const mockAlerts: any = {
      sendSecurityAlert: async (title: string) => {
        alerts.push(title);
      },
    };
    const mockConfig: any = { get: () => 'nkc-ims-vault' };
    const mockEmitter: any = { emit: () => true };

    const service = new FeesService(
      mockPrisma,
      {} as any,
      mockConfig,
      mockRedis,
      mockAlerts,
      mockEmitter,
    );

    const user: any = { id: 'admin-1', branchId: 'branch-1' };

    // 1. Partial payment of 40000 out of 100000
    const partial = await service.processPayment(
      'stu-1',
      'inst-1',
      40000,
      PaymentMethod.UPI,
      'UTR123',
      user,
      undefined,
      'branch-1',
    );
    assert.strictEqual(partial.transaction.amount, 40000);
    assert.strictEqual(installmentState.amountPaid, 40000);
    assert.strictEqual(installmentState.status, InstallmentStatus.PARTIALLY_PAID);

    // 2. Overpayment (70000 > remaining 60000) is blocked
    await assert.rejects(
      () =>
        service.processPayment(
          'stu-1',
          'inst-1',
          70000,
          PaymentMethod.CASH,
          null,
          user,
          undefined,
          'branch-1',
        ),
      (err: any) =>
        err instanceof BadRequestException && err.message.includes('cannot exceed remaining due'),
    );
    assert.strictEqual(alerts.length, 1);

    // 3. Paying remaining 60000 marks PAID
    await service.processPayment(
      'stu-1',
      'inst-1',
      60000,
      PaymentMethod.CASH,
      null,
      user,
      undefined,
      'branch-1',
    );
    assert.strictEqual(installmentState.amountPaid, 100000);
    assert.strictEqual(installmentState.status, InstallmentStatus.PAID);
  });

  it('applies percentage discount STRICTLY to Tuition Fee ONLY while keeping Hostel, Mess & Other intact', () => {
    const plan = calculateFeePlan({
      tuitionAmount: 6000000, // ₹60,000
      hostelAmount: 3600000,  // ₹36,000
      messAmount: 2400000,    // ₹24,000
      otherAmount: 500000,    // ₹5,000
      isHosteler: true,
      discountPercent: 10,    // 10% applies ONLY to ₹60,000 -> -₹6,000
      installmentsCount: 2,
      firstDueDate: new Date('2026-07-01T00:00:00.000Z'),
      structureName: 'Sprint B Hostel Plan',
    });

    assert.strictEqual(plan.grossTuitionTotal, 6000000);
    assert.strictEqual(plan.tuitionDiscountPercent, 10);
    assert.strictEqual(plan.tuitionDiscountAmount, 600000);
    assert.strictEqual(plan.discountAmount, 600000);
    assert.strictEqual(plan.netTuitionTotal, 5400000);
    assert.strictEqual(plan.hostelTotal, 3600000);
    assert.strictEqual(plan.messTotal, 2400000);
    assert.strictEqual(plan.otherTotal, 500000);
    assert.strictEqual(plan.grossTotal, 12500000);
    assert.strictEqual(plan.netTotal, 11900000);

    const sumOther = plan.installments.reduce((s, i) => s + i.otherComponent, 0);
    assert.strictEqual(sumOther, 500000);
  });

  it('builds Admission-Time Fee installment cleanly with tuition-only rebate and computes per-head balances', () => {
    const admItem = calculateAdmissionFeeItem({
      admissionTuitionAmount: 1000000, // ₹10,000
      admissionHostelAmount: 500000,   // ₹5,000
      admissionMessAmount: 200000,     // ₹2,000
      admissionOtherAmount: 100000,    // ₹1,000
      isHosteler: true,
      discountPercent: 20, // 20% off ₹10,000 Tuition = ₹2,000
      structureName: 'Class 12',
    });
    assert.ok(admItem);
    assert.strictEqual(admItem!.discountAmount, 200000);
    assert.strictEqual(admItem!.amountDue, 1600000); // ₹16,000 (₹8k + ₹5k + ₹2k + ₹1k)

    const headSummary = computeInstallmentHeadBalances([
      {
        id: 'i1',
        chargeType: FeeChargeType.COMBINED_INSTALLMENT,
        status: InstallmentStatus.PARTIALLY_PAID,
        amountDue: 4200000, // 25k T + 10k H + 5k M + 2k O
        amountPaid: 3000000,
        tuitionComponent: 2500000,
        hostelComponent: 1000000,
        messComponent: 500000,
        otherComponent: 200000,
        discountAmount: 0,
        paymentSplits: [
          { feeHead: 'TUITION', amount: 1800000 },
          { feeHead: 'HOSTEL', amount: 800000 },
          { feeHead: 'MESS', amount: 300000 },
          { feeHead: 'OTHER', amount: 100000 },
        ],
      },
    ]);

    assert.strictEqual(headSummary.tuitionPending, 700000); // ₹7,000 left
    assert.strictEqual(headSummary.hostelPending, 200000);  // ₹2,000 left
    assert.strictEqual(headSummary.messPending, 200000);    // ₹2,000 left
    assert.strictEqual(headSummary.otherPending, 100000);   // ₹1,000 left
    assert.strictEqual(headSummary.totalPending, 1200000);  // ₹12,000 total
  });

  it('applies Hostel AC vs Non-AC and Laundry fees accurately for hostelers and zero for day scholars', () => {
    const baseStruct = {
      tuitionAmount: 5000000, // ₹50,000
      hostelAcFee: 4500000,   // ₹45,000
      hostelNonAcFee: 3000000,// ₹30,000
      messAmount: 2000000,    // ₹20,000
      laundryFee: 600000,     // ₹6,000 (Amenities)
      otherAmount: 200000,    // ₹2,000 (Amenities)
      discountPercent: 10,    // 10% off Tuition ONLY -> -₹5,000
      installmentsCount: 1,
      firstDueDate: new Date('2026-07-01T00:00:00.000Z'),
    };

    const acWithLaundry = calculateFeePlan({
      ...baseStruct,
      isHosteler: true,
      hostelRoomType: 'AC',
      hasLaundry: true,
    });
    assert.strictEqual(acWithLaundry.netTuitionTotal, 4500000);
    assert.strictEqual(acWithLaundry.hostelTotal, 4500000);
    assert.strictEqual(acWithLaundry.messTotal, 2000000);
    assert.strictEqual(acWithLaundry.otherTotal, 800000); // ₹2k + ₹6k laundry, untouched by discount
    assert.strictEqual(acWithLaundry.installments[0].otherComponent, 800000);

    const nonAcNoLaundry = calculateFeePlan({
      ...baseStruct,
      isHosteler: true,
      hostelRoomType: 'NON_AC',
      hasLaundry: false,
    });
    assert.strictEqual(nonAcNoLaundry.hostelTotal, 3000000);
    assert.strictEqual(nonAcNoLaundry.otherTotal, 200000);

    const dayScholar = calculateFeePlan({
      ...baseStruct,
      isHosteler: false,
      hostelRoomType: 'AC',
      hasLaundry: true,
    });
    assert.strictEqual(dayScholar.hostelTotal, 0);
    assert.strictEqual(dayScholar.messTotal, 0);
    assert.strictEqual(dayScholar.otherTotal, 200000);
  });

  it('computes till-present-month Hostel+Mess and Other/Amenities remaining dues accurately', () => {
    const now = new Date('2026-12-15T10:00:00.000Z');
    const installments = [
      {
        id: 'i-dec',
        dueDate: new Date('2026-12-20T00:00:00.000Z'),
        chargeType: FeeChargeType.COMBINED_INSTALLMENT,
        status: InstallmentStatus.PARTIALLY_PAID,
        amountDue: 2500000,
        amountPaid: 1000000,
        tuitionComponent: 1000000,
        hostelComponent: 800000,
        messComponent: 400000,
        otherComponent: 300000,
        discountAmount: 0,
        paymentSplits: [
          { feeHead: 'TUITION', amount: 800000 },
          { feeHead: 'HOSTEL', amount: 200000 },
        ],
      },
      {
        id: 'i-jan',
        dueDate: new Date('2027-01-15T00:00:00.000Z'), // Future month -> excluded
        chargeType: FeeChargeType.COMBINED_INSTALLMENT,
        status: InstallmentStatus.PENDING,
        amountDue: 1500000,
        amountPaid: 0,
        tuitionComponent: 500000,
        hostelComponent: 500000,
        messComponent: 300000,
        otherComponent: 200000,
        discountAmount: 0,
        paymentSplits: [],
      },
    ];

    const headSummary = computeInstallmentHeadBalances(installments);
    const till = computeTillPresentMonthDues(installments, headSummary, now);

    assert.strictEqual(till.monthEndCutoffDate, '2026-12-31');
    assert.strictEqual(till.remainingHostelTillPresentMonth, 600000);
    assert.strictEqual(till.remainingMessTillPresentMonth, 400000);
    assert.strictEqual(till.remainingHostelMessTillPresentMonth, 1000000);
    assert.strictEqual(till.remainingOtherFeeTillPresentMonth, 300000);
    assert.strictEqual(till.remainingTuitionTillPresentMonth, 200000);
  });
});
