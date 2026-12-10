import { describe, it } from 'node:test';
import assert from 'node:assert';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';
import { FeeChargeType, InstallmentStatus, InventoryCategory, InventoryIssueType } from '@prisma/client';
import { InventoryService } from './inventory.service';
import { IssueInventoryDto } from './dto/operations.dto';

describe('Sprint 3 InventoryService — Atomic Stock & Paid Fee Auto-Billing', () => {
  const branchId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const studentId = '33333333-3333-4333-8333-333333333333';
  const itemId = '44444444-4444-4444-8444-444444444444';

  it('creates paid student issuance with atomic stock decrement and linked INVENTORY_ITEM fee installment', async () => {
    let stock = 10;
    let createdInstallment: any = null;
    let createdIssuance: any = null;

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Physics Module Set',
              category: InventoryCategory.STUDY_MATERIAL,
              sku: 'PHY-SET-01',
              stockQuantity: stock,
              minStockThreshold: 2,
              price: 55000, // ₹550
              isStudentIssuable: true,
              isPaidForStudent: true,
              unit: 'set',
            }),
            updateMany: async ({ where, data }: any) => {
              if (stock >= (where.stockQuantity?.gte ?? 0)) {
                stock -= data.stockQuantity.decrement;
                return { count: 1 };
              }
              return { count: 0 };
            },
          },
          academicSession: {
            findFirst: async () => ({ id: 'sess-1' }),
          },
          student: {
            findFirst: async () => ({ id: studentId, sessionId: 'sess-1' }),
          },
          $queryRaw: async () => [],
          feeStructure: {
            findFirst: async () => ({ id: 'sys-inv-struct', name: 'Inventory & Materials' }),
          },
          feeInstallment: {
            create: async ({ data }: any) => {
              createdInstallment = { id: 'inst-inv-1', ...data };
              return createdInstallment;
            },
          },
          stockTransaction: {
            create: async () => ({ id: 'stx-1' }),
          },
          inventoryIssuance: {
            create: async ({ data }: any) => {
              createdIssuance = { id: 'iss-1', ...data, feeInstallment: createdInstallment };
              return createdIssuance;
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);
    const result = await service.issueInventory(branchId, userId, itemId, {
      issueType: InventoryIssueType.STUDENT_ISSUE,
      studentId,
      quantity: 2,
      recipientNote: 'Class 12 Batch A distribution',
    });

    assert.strictEqual(stock, 8);
    assert.ok(createdInstallment);
    assert.strictEqual(createdInstallment.chargeType, FeeChargeType.INVENTORY_ITEM);
    assert.strictEqual(createdInstallment.amountDue, 110000); // 2 * ₹550
    assert.strictEqual(createdInstallment.status, InstallmentStatus.PENDING);
    assert.strictEqual(createdIssuance.isPaid, true);
    assert.strictEqual(createdIssuance.totalAmount, 110000);
    assert.strictEqual(createdIssuance.feeInstallmentId, 'inst-inv-1');
    assert.strictEqual(result.feeInstallment?.id, 'inst-inv-1');
  });

  it('rejects STUDENT_ISSUE when item is not student-issuable or stock is insufficient', async () => {
    const internalOnlyPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Projector Lamp',
              category: InventoryCategory.EQUIPMENT,
              sku: 'LAMP-01',
              stockQuantity: 3,
              minStockThreshold: 1,
              price: 0,
              isStudentIssuable: false,
              isPaidForStudent: false,
              unit: 'pcs',
            }),
          },
        }),
    };

    const internalSvc = new InventoryService(internalOnlyPrisma);
    await assert.rejects(
      () =>
        internalSvc.issueInventory(branchId, userId, itemId, {
          issueType: InventoryIssueType.STUDENT_ISSUE,
          studentId,
          quantity: 1,
        }),
      (err: any) =>
        err instanceof BadRequestException &&
        err.message.includes("Mark this item as 'Issuable to Students' in Edit Item"),
    );

    const lowStockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Chemistry Lab Coat',
              category: InventoryCategory.UNIFORM,
              sku: 'COAT-M',
              stockQuantity: 1,
              minStockThreshold: 2,
              price: 30000,
              isStudentIssuable: true,
              isPaidForStudent: true,
              unit: 'pcs',
            }),
            updateMany: async () => ({ count: 0 }),
          },
          student: {
            findFirst: async () => ({ id: studentId, sessionId: 'sess-1' }),
          },
        }),
    };

    const lowSvc = new InventoryService(lowStockPrisma);
    await assert.rejects(
      () =>
        lowSvc.issueInventory(branchId, userId, itemId, {
          issueType: InventoryIssueType.STUDENT_ISSUE,
          studentId,
          quantity: 5,
        }),
      (err: any) => err instanceof BadRequestException && err.message.includes('Only 1 pcs available'),
    );
  });

  it('maps Prisma P2002 duplicate SKU error to ConflictException on addInventoryItem', async () => {
    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            create: async () => {
              const err: any = new Error('Unique constraint failed');
              err.code = 'P2002';
              throw err;
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);
    await assert.rejects(
      () =>
        service.addInventoryItem(branchId, {
          name: 'Duplicate Book',
          category: InventoryCategory.BOOK,
          sku: 'DUP-01',
          price: 10000,
          minStockThreshold: 5,
          initialStock: 10,
        }),
      (err: any) => err instanceof ConflictException && err.message.includes('DUP-01'),
    );
  });

  it('validates IssueInventoryDto cleanly with YYYY-MM-DD dueDate, blank/null optional fields, and rejects invalid dates', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });

    const studentPaid = await pipe.transform(
      {
        issueType: 'STUDENT_ISSUE',
        studentId,
        quantity: '2',
        isPaidOverride: true,
        dueDate: '2026-12-15',
        recipientNote: '  ',
        purpose: null,
        notes: '',
        sessionId: '',
        unitPriceOverride: '',
      },
      { type: 'body', metatype: IssueInventoryDto },
    );

    assert.strictEqual(studentPaid.quantity, 2);
    assert.strictEqual(studentPaid.isPaidOverride, true);
    assert.strictEqual(studentPaid.dueDate, '2026-12-15T00:00:00.000Z');
    assert.strictEqual(studentPaid.recipientNote, undefined);
    assert.strictEqual(studentPaid.purpose, undefined);
    assert.strictEqual(studentPaid.notes, undefined);
    assert.strictEqual(studentPaid.sessionId, undefined);
    assert.strictEqual(studentPaid.unitPriceOverride, undefined);

    const internalUse = await pipe.transform(
      {
        issueType: 'INTERNAL_USE',
        studentId: '',
        quantity: 1,
        isPaidOverride: 'false',
        unitPriceOverride: null,
        dueDate: null,
        notes: 'Lab setup',
      },
      { type: 'body', metatype: IssueInventoryDto },
    );

    assert.strictEqual(internalUse.issueType, InventoryIssueType.INTERNAL_USE);
    assert.strictEqual(internalUse.studentId, undefined);
    assert.strictEqual(internalUse.isPaidOverride, false);
    assert.strictEqual(internalUse.unitPriceOverride, undefined);
    assert.strictEqual(internalUse.dueDate, undefined);
    assert.strictEqual(internalUse.notes, 'Lab setup');

    await assert.rejects(() =>
      pipe.transform(
        {
          issueType: 'STUDENT_ISSUE',
          studentId,
          quantity: 1,
          dueDate: '2026-02-31',
        },
        { type: 'body', metatype: IssueInventoryDto },
      ),
    );
  });

  it('falls back to current AcademicSession for sessionless legacy students and defaults dueDate to +7 days', async () => {
    let stock = 5;
    let createdInstallment: any = null;
    let createdIssuance: any = null;

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Organic Chemistry Workbook',
              category: InventoryCategory.BOOK,
              sku: 'CHM-01',
              stockQuantity: stock,
              minStockThreshold: 1,
              price: 40000,
              isStudentIssuable: true,
              isPaidForStudent: true,
              unit: 'pcs',
            }),
            updateMany: async ({ data }: any) => {
              stock -= data.stockQuantity.decrement;
              return { count: 1 };
            },
          },
          student: {
            findFirst: async () => ({ id: studentId, sessionId: null }),
          },
          academicSession: {
            findFirst: async () => ({ id: '55555555-5555-4555-8555-555555555555' }),
          },
          $queryRaw: async () => [],
          feeStructure: {
            findFirst: async () => ({ id: 'sys-inv-struct', name: 'Inventory & Materials' }),
          },
          feeInstallment: {
            create: async ({ data }: any) => {
              createdInstallment = { id: 'inst-inv-legacy', ...data };
              return createdInstallment;
            },
          },
          stockTransaction: {
            create: async () => ({ id: 'stx-2' }),
          },
          inventoryIssuance: {
            create: async ({ data }: any) => {
              createdIssuance = { id: 'iss-2', ...data, feeInstallment: createdInstallment };
              return createdIssuance;
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);
    const beforeCall = new Date();
    const res = await service.issueInventory(branchId, userId, itemId, {
      issueType: InventoryIssueType.STUDENT_ISSUE,
      studentId,
      quantity: 1,
    });

    assert.strictEqual(createdIssuance.sessionId, '55555555-5555-4555-8555-555555555555');
    assert.ok(res.feeInstallment?.dueDate instanceof Date);
    const expectedMin = new Date(
      Date.UTC(beforeCall.getUTCFullYear(), beforeCall.getUTCMonth(), beforeCall.getUTCDate() + 6),
    );
    assert.ok(res.feeInstallment!.dueDate >= expectedMin, 'Default dueDate must be ~7 days ahead');
  });

  it('supports free student issuance and INTERNAL_USE without creating FeeInstallment', async () => {
    let stock = 10;
    let feeCreated = false;
    let issuancePayload: any = null;

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Printed Formula Sheet',
              category: InventoryCategory.STUDY_MATERIAL,
              sku: 'FRM-01',
              stockQuantity: stock,
              minStockThreshold: 2,
              price: 15000,
              isStudentIssuable: true,
              isPaidForStudent: false,
              unit: 'pcs',
            }),
            updateMany: async ({ data }: any) => {
              stock -= data.stockQuantity.decrement;
              return { count: 1 };
            },
          },
          student: {
            findFirst: async () => ({ id: studentId, sessionId: null }),
          },
          academicSession: {
            findFirst: async () => null,
          },
          feeInstallment: {
            create: async () => {
              feeCreated = true;
              return null;
            },
          },
          stockTransaction: {
            create: async () => ({ id: 'stx-free' }),
          },
          inventoryIssuance: {
            create: async ({ data }: any) => {
              issuancePayload = data;
              return { id: 'iss-free', ...data, feeInstallment: null };
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);
    const freeRes = await service.issueInventory(branchId, userId, itemId, {
      issueType: InventoryIssueType.STUDENT_ISSUE,
      studentId,
      quantity: 2,
      isPaidOverride: false,
    });
    assert.strictEqual(freeRes.feeInstallment, null);
    assert.strictEqual(feeCreated, false);
    assert.strictEqual(issuancePayload.isPaid, false);

    const internalRes = await service.issueInventory(branchId, userId, itemId, {
      issueType: InventoryIssueType.INTERNAL_USE,
      quantity: 3,
      recipientNote: 'Seminar hall distribution',
    });
    assert.strictEqual(internalRes.feeInstallment, null);
    assert.strictEqual(issuancePayload.studentId, null);
    assert.strictEqual(stock, 5);
  });

  it('records InventoryPurchase invoice/supplier metadata on create & restock and computes accurate KPIs', async () => {
    const purchases: any[] = [];
    const createdItems: any[] = [];

    const mockPrisma: any = {
      inventoryItem: {
        findMany: async () => [
          {
            stockQuantity: 18,
            minStockThreshold: 5,
            price: 65000,
            unitPurchaseCost: 40000,
          },
          {
            stockQuantity: 3,
            minStockThreshold: 5,
            price: 30000,
            unitPurchaseCost: 20000,
          },
        ],
      },
      inventoryPurchase: {
        aggregate: async () => ({
          _sum: {
            totalAmount: purchases.reduce((sum, p) => sum + p.totalAmount, 0),
          },
          _count: { _all: purchases.length },
        }),
      },
      inventoryIssuance: {
        aggregate: async () => ({ _sum: { totalAmount: 95000 } }),
        count: async ({ where }: any) => {
          if (where.settlementStatus === 'FREE_ADMISSION_KIT') return 4;
          if (where.wasPreviouslyIssued === true) return 2;
          if (where.isSuperAdminDiscounted === true) return 1;
          return 0;
        },
      },
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            create: async ({ data }: any) => {
              const row = { id: 'item-bag-1', ...data };
              createdItems.push(row);
              return row;
            },
            findFirst: async () => createdItems[0],
            updateMany: async () => ({ count: 1 }),
            update: async ({ data }: any) => {
              Object.assign(createdItems[0], data);
              createdItems[0].stockQuantity += 10;
              return createdItems[0];
            },
          },
          stockTransaction: { create: async () => ({ id: 'stx-p' }) },
          inventoryPurchase: {
            create: async ({ data }: any) => {
              const row = { id: `pur-${purchases.length + 1}`, ...data };
              purchases.push(row);
              return row;
            },
          },
          inventoryIssuance: {
            create: async ({ data }: any) => ({ id: `iss-${purchases.length + 1}`, ...data }),
          },
        }),
    };

    const service = new InventoryService(mockPrisma);
    await service.addInventoryItem(
      branchId,
      {
        name: 'Student Bag',
        category: InventoryCategory.MERCH,
        sku: 'BAG-2026',
        price: 65000,
        unitPurchaseCost: 40000,
        totalPurchaseAmount: 400000,
        minStockThreshold: 5,
        initialStock: 10,
        isStudentIssuable: true,
        isPaidForStudent: false,
        invoiceNumber: 'INV-101',
        buyerName: 'Ramesh Verma',
        supplierName: 'Kota Bags Co',
        supplierContact: '9876543210',
        purchaseDate: '2026-12-01T00:00:00.000Z',
      },
      userId,
    );

    await service.restockItem(
      branchId,
      userId,
      'item-bag-1',
      {
        quantity: 10,
        unitCost: 42000,
        totalAmount: 420000,
        invoiceNumber: 'INV-102',
        buyerName: 'Ramesh Verma',
        supplierName: 'Kota Bags Co',
        supplierContact: '9876543210',
        remarks: 'Second lot',
      },
      undefined,
      { name: 'Ramesh Verma', role: 'SUPER_ADMIN' },
    );

    assert.strictEqual(purchases.length, 2);
    assert.strictEqual(purchases[0].invoiceNumber, 'INV-101');
    assert.strictEqual(purchases[1].invoiceNumber, 'INV-102');
    assert.strictEqual(purchases[1].supplierName, 'Kota Bags Co');

    const kpis = await service.getInventoryKpis(branchId);
    assert.strictEqual(kpis.totalItems, 2);
    assert.strictEqual(kpis.totalStockUnits, 21);
    assert.strictEqual(kpis.lowStockCount, 1);
    assert.strictEqual(kpis.totalPurchasedAmount, 820000);
    assert.strictEqual(kpis.totalInventoryExpense, 820000);
    assert.strictEqual(kpis.currentStockValue, 18 * 40000 + 3 * 20000);
    assert.strictEqual(kpis.totalIssuedValue, 95000);
    assert.strictEqual(kpis.freeKitIssuedCount, 4);
    assert.strictEqual(kpis.chargedRepeatCount, 2);
    assert.strictEqual(kpis.superAdminDiscountCount, 1);
  });

  it('auto-issues first-time admission kit item FREE and charges repeat issuance to FeeInstallment', async () => {
    let stock = 10;
    const pastIssuances: any[] = [];
    const createdInstallments: any[] = [];

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Physics Mechanics Module',
              category: InventoryCategory.STUDY_MATERIAL,
              sku: 'PHY-MOD-1',
              stockQuantity: stock,
              minStockThreshold: 2,
              price: 50000,
              isStudentIssuable: true,
              isPaidForStudent: false,
              unit: 'pcs',
            }),
            updateMany: async ({ data }: any) => {
              if (stock < data.stockQuantity.decrement) return { count: 0 };
              stock -= data.stockQuantity.decrement;
              return { count: 1 };
            },
          },
          student: {
            findFirst: async () => ({
              id: studentId,
              sessionId: '55555555-5555-4555-8555-555555555555',
              admittedById: '99999999-9999-4999-8999-999999999999',
              admittedBy: { id: '99999999-9999-4999-8999-999999999999', name: 'Counselor A', email: 'c@nkc.test' },
            }),
          },
          admissionKitItem: {
            findFirst: async () => ({
              id: 'kit-phy-1',
              branchId,
              name: 'Module 1: Mechanics',
              unitPrice: 50000,
              isIncludedFreeOnAdmission: true,
              maxFreeQuantity: 1,
              size: null,
              color: null,
              parent: { id: 'kit-phy-root', name: 'Physics', subjectName: 'Physics' },
            }),
          },
          inventoryIssuance: {
            count: async () => pastIssuances.length,
            create: async ({ data }: any) => {
              const row = {
                id: `iss-kit-${pastIssuances.length + 1}`,
                ...data,
                feeInstallment:
                  createdInstallments.find((c) => c.id === data.feeInstallmentId) ?? null,
              };
              pastIssuances.push(row);
              return row;
            },
          },
          stockTransaction: { create: async () => ({ id: 'stx-k' }) },
          $queryRaw: async () => [],
          feeStructure: {
            findFirst: async () => ({ id: 'sys-inv-struct', name: 'Inventory & Materials' }),
          },
          feeInstallment: {
            create: async ({ data }: any) => {
              const row = { id: `inst-repeat-${createdInstallments.length + 1}`, ...data };
              createdInstallments.push(row);
              return row;
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);

    // 1st issue -> FREE Admission Kit
    const first = await service.issueInventory(
      branchId,
      userId,
      itemId,
      { issueType: InventoryIssueType.STUDENT_ISSUE, studentId, quantity: 1 },
      { actorName: 'Staff User', actorRole: 'BRANCH_ADMIN' },
    );
    assert.strictEqual(first.issuance.settlementStatus, 'FREE_ADMISSION_KIT');
    assert.strictEqual(first.issuance.wasPreviouslyIssued, false);
    assert.strictEqual(first.issuance.chargedUnitPrice, 0);
    assert.strictEqual(first.issuance.admissionTakenByName, 'Counselor A');
    assert.strictEqual(createdInstallments.length, 0);

    // 2nd (repeat) issue -> CHARGED_TO_FEE_LEDGER automatically!
    const repeat = await service.issueInventory(
      branchId,
      userId,
      itemId,
      { issueType: InventoryIssueType.STUDENT_ISSUE, studentId, quantity: 1 },
      { actorName: 'Staff User', actorRole: 'BRANCH_ADMIN' },
    );
    assert.strictEqual(repeat.issuance.settlementStatus, 'CHARGED_TO_FEE_LEDGER');
    assert.strictEqual(repeat.issuance.wasPreviouslyIssued, true);
    assert.strictEqual(repeat.issuance.chargedUnitPrice, 50000);
    assert.strictEqual(repeat.issuance.totalChargedAmount, 50000);
    assert.strictEqual(createdInstallments.length, 1);
    assert.strictEqual(createdInstallments[0].otherComponent, 50000);
    assert.strictEqual(stock, 8);
  });

  it('enforces SUPER_ADMIN-only customUnitPrice override and settles discounted price without adding fee debt', async () => {
    let stock = 5;
    let feeCreated = false;
    let createdIssuance: any = null;

    const mockPrisma: any = {
      $transaction: async (cb: any) =>
        cb({
          inventoryItem: {
            findFirst: async () => ({
              id: itemId,
              branchId,
              name: 'Institute T-Shirt',
              category: InventoryCategory.UNIFORM,
              sku: 'TSHIRT-L',
              stockQuantity: stock,
              minStockThreshold: 2,
              price: 50000,
              isStudentIssuable: true,
              isPaidForStudent: true,
              unit: 'pcs',
            }),
            updateMany: async ({ data }: any) => {
              stock -= data.stockQuantity.decrement;
              return { count: 1 };
            },
          },
          student: {
            findFirst: async () => ({
              id: studentId,
              sessionId: '55555555-5555-4555-8555-555555555555',
              admittedById: userId,
              admittedBy: { id: userId, name: 'Super Admin', email: 'sa@nkc.test' },
            }),
          },
          inventoryIssuance: {
            count: async () => 1,
            create: async ({ data }: any) => {
              createdIssuance = { id: 'iss-sa', ...data, feeInstallment: null };
              return createdIssuance;
            },
          },
          stockTransaction: { create: async () => ({ id: 'stx-sa' }) },
          feeInstallment: {
            create: async () => {
              feeCreated = true;
              return null;
            },
          },
        }),
    };

    const service = new InventoryService(mockPrisma);

    await assert.rejects(
      () =>
        service.issueInventory(
          branchId,
          userId,
          itemId,
          {
            issueType: InventoryIssueType.STUDENT_ISSUE,
            studentId,
            quantity: 1,
            variantSize: 'L',
            customUnitPrice: 30000,
          },
          { actorName: 'Branch Admin', actorRole: 'BRANCH_ADMIN' },
        ),
      (err: any) =>
        err?.getStatus?.() === 403 &&
        err.message.includes('Only Super Admin can issue inventory items at a custom discounted price.'),
    );

    const saResult = await service.issueInventory(
      branchId,
      userId,
      itemId,
      {
        issueType: InventoryIssueType.STUDENT_ISSUE,
        studentId,
        quantity: 1,
        variantSize: 'L',
        variantColor: 'Emerald',
        customUnitPrice: 30000,
        discountRemark: 'Financial aid replacement',
      },
      { actorName: 'Super Admin', actorRole: 'SUPER_ADMIN' },
    );

    assert.strictEqual(feeCreated, false);
    assert.strictEqual(saResult.issuance.settlementStatus, 'SUPER_ADMIN_SETTLED');
    assert.strictEqual(saResult.issuance.isSuperAdminDiscounted, true);
    assert.strictEqual(saResult.issuance.originalUnitPrice, 50000);
    assert.strictEqual(saResult.issuance.chargedUnitPrice, 30000);
    assert.strictEqual(saResult.issuance.variantSize, 'L');
    assert.match(saResult.issuance.superAdminDiscountRemark ?? '', /₹500 → ₹300/);
    assert.strictEqual(stock, 4);
  });
});
