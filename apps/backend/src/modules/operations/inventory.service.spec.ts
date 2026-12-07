import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { FeeChargeType, InstallmentStatus, InventoryCategory, InventoryIssueType } from '@prisma/client';
import { InventoryService } from './inventory.service';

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
      (err: any) => err instanceof BadRequestException && err.message.includes('internal use only'),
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
});
