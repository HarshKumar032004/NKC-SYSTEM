import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  ExpenseCategory,
  ExpensePaymentStatus,
  ExpenseStatus,
  MaintenancePriority,
  MaintenanceWorkStatus,
  PaymentMethod,
} from '@prisma/client';
import { MaintenanceService } from './maintenance.service';
import { ReportsService } from '../reports/reports.service';

describe('MaintenanceService & Reports Dashboard Financial Snapshot', () => {
  let rows: any[];
  let prisma: any;
  let emitted: any[];
  let eventEmitter: any;

  beforeEach(() => {
    rows = [];
    emitted = [];
    eventEmitter = { emit: (evt: string, payload: any) => emitted.push({ evt, payload }) };
    prisma = {
      room: {
        findFirst: async () => ({ id: 'room-1' }),
      },
      maintenanceExpense: {
        findMany: async () => rows,
        findFirst: async ({ where }: any) =>
          rows.find((r) => r.id === where.id && r.branchId === where.branchId) ?? null,
        create: async ({ data }: any) => {
          const item = { id: `exp-${rows.length + 1}`, createdAt: new Date(), ...data };
          rows.push(item);
          return item;
        },
        update: async ({ where, data }: any) => {
          const item = rows.find((r) => r.id === where.id);
          Object.assign(item, data);
          return item;
        },
      },
    };
  });

  it('rejects partial/paid states with invalid amounts or missing paymentMode, and transitions UNPAID -> PARTIAL -> PAID', async () => {
    const service = new MaintenanceService(prisma, eventEmitter);
    const adminUser: any = { id: 'u1', role: 'BRANCH_ADMIN', branchId: 'b1' };

    // Reject PARTIAL with paidAmount >= total
    await assert.rejects(
      () =>
        service.create(
          {
            title: 'DG Diesel Refill',
            category: ExpenseCategory.TRANSPORT_FUEL,
            amount: 500000,
            paymentStatus: ExpensePaymentStatus.PARTIAL,
            paidAmount: 500000,
            paymentMode: PaymentMethod.UPI,
          },
          adminUser,
        ),
      BadRequestException,
    );

    // Reject PAID without paymentMode
    await assert.rejects(
      () =>
        service.create(
          {
            title: 'Electricity Bill',
            category: ExpenseCategory.INTERNET_UTILITIES,
            amount: 1200000,
            paymentStatus: ExpensePaymentStatus.PAID,
          },
          adminUser,
        ),
      BadRequestException,
    );

    // Create UNPAID repair ticket
    const created = await service.create(
      {
        title: 'Lobby AC Compressor Repair',
        category: ExpenseCategory.HVAC_AC,
        priority: MaintenancePriority.URGENT,
        workStatus: MaintenanceWorkStatus.IN_PROGRESS,
        paymentStatus: ExpensePaymentStatus.UNPAID,
        amount: 450000,
        vendorName: 'CoolAir Services',
      },
      adminUser,
    );
    assert.equal(created.paidAmount, 0);
    assert.equal(created.status, ExpenseStatus.PENDING);
    assert.equal(emitted.length, 1);

    // Record partial advance payment
    const partial = await service.recordPayment(
      created.id,
      'b1',
      {
        paymentStatus: ExpensePaymentStatus.PARTIAL,
        paidAmount: 200000,
        paymentMode: PaymentMethod.UPI,
        paymentReference: 'UPI-9988',
      },
      adminUser,
    );
    assert.equal(partial.paidAmount, 200000);
    assert.equal(partial.status, ExpenseStatus.PENDING);

    // Mark work completed + full paid via resolve
    const resolved = await service.resolveExpense(created.id, 'b1', adminUser);
    assert.equal(resolved.paymentStatus, ExpensePaymentStatus.PAID);
    assert.equal(resolved.paidAmount, 450000);
    assert.equal(resolved.status, ExpenseStatus.RESOLVED);
    assert.equal(emitted.filter((e) => e.evt === 'dashboard.kpis.invalidate').length, 3);
  });

  it('rejects unauthorized roles like FACULTY from viewing or logging maintenance expenses', async () => {
    const service = new MaintenanceService(prisma, eventEmitter);
    const facultyUser: any = { id: 'u2', role: 'FACULTY', branchId: 'b1' };

    await assert.rejects(() => service.findAll('b1', undefined, undefined, facultyUser), ForbiddenException);
    await assert.rejects(
      () =>
        service.create(
          {
            title: 'Test',
            category: ExpenseCategory.OTHER,
            amount: 10000,
            paymentMode: PaymentMethod.CASH,
          },
          facultyUser,
        ),
      ForbiddenException,
    );
  });

  it('aggregates Fee Inflow vs Maintenance + Payroll Outflow inside ReportsService.getDashboardKpis financialSnapshot', async () => {
    const now = new Date();
    const reportsPrisma: any = {
      $queryRaw: async () => [],
      student: {
        count: async () => 120,
        findMany: async () => [],
      },
      lead: { count: async () => 14 },
      feeInvoice: {
        findMany: async (args: any) => {
          if (args?.where?.status === 'PAID') return [{ amount: 1500000 }];
          return [];
        },
      },
      exam: { findMany: async () => [] },
      timetableSession: { findMany: async () => [] },
      notice: { findMany: async () => [] },
      paymentTransaction: {
        findMany: async () => [{ amount: 2500000, createdAt: now }],
      },
      maintenanceExpense: {
        findMany: async () => [
          {
            id: 'e1',
            title: 'Roof Waterproofing',
            category: 'BUILDING_REPAIR',
            amount: 800000,
            paidAmount: 500000,
            paymentStatus: 'PARTIAL',
            workStatus: 'IN_PROGRESS',
            expenseDate: now,
            paidDate: now,
            createdAt: now,
            vendorName: 'BuildFix',
          },
        ],
      },
      payrollRecord: {
        findMany: async () => [
          {
            id: 'p1',
            amountPaid: 1000000,
            bonus: 50000,
            deductions: 0,
            month: now.getMonth() + 1,
            year: now.getFullYear(),
            paymentDate: now,
          },
        ],
      },
    };

    const redisMock: any = {
      get: async () => null,
      set: async () => 'OK',
      del: async () => 1,
    };

    const reports = new ReportsService(reportsPrisma, { add: async () => ({}) } as any, redisMock);
    const kpis = await reports.getDashboardKpis('branch-1');

    assert.equal(kpis.realtime.financialSnapshot.feeCollectedThisMonth, 2500000);
    assert.equal(kpis.realtime.financialSnapshot.maintenanceTotalThisMonth, 800000);
    assert.equal(kpis.realtime.financialSnapshot.maintenancePaidThisMonth, 500000);
    assert.equal(kpis.realtime.financialSnapshot.maintenancePendingPayables, 300000);
    assert.equal(kpis.realtime.financialSnapshot.pendingBillsCount, 1);
    assert.equal(kpis.realtime.financialSnapshot.openRepairsCount, 1);
    assert.equal(kpis.realtime.financialSnapshot.payrollPaidThisMonth, 1050000);
    assert.equal(kpis.realtime.financialSnapshot.operatingOutflowThisMonth, 1550000);
    assert.equal(kpis.realtime.financialSnapshot.netSurplusThisMonth, 950000);
    assert.equal(kpis.realtime.financialSnapshot.monthlyCashflow.length, 6);
  });
});
