import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BankAccountCategory,
  ExpenseCategory,
  ExpensePaymentStatus,
  PaymentMethod,
} from '@prisma/client';
import {
  buildNkcMoneyReceiptPdf,
  numberToIndianRupeesWords,
} from './nkc-receipt-pdf.util';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { MaintenanceService } from '../maintenance/maintenance.service';

describe('Sprint B — NKC Money Receipt PDF, Bank Accounts Ledger & Expense Delta Debit', () => {
  it('converts integer paise accurately to Indian Rupees words', () => {
    assert.strictEqual(numberToIndianRupeesWords(0), 'Zero Only');
    assert.strictEqual(numberToIndianRupeesWords(3000000), 'Thirty Thousand Only');
    assert.strictEqual(
      numberToIndianRupeesWords(12550050),
      'One Lakh Twenty Five Thousand Five Hundred and Fifty Paise Only',
    );
    assert.strictEqual(numberToIndianRupeesWords(1000000000), 'One Crore Only');
  });

  it('builds valid single-page 2-on-1 A4 duplicate NKC Money Receipt PDF buffer with both copies & updated header', async () => {
    const buffer = await buildNkcMoneyReceiptPdf({
      receiptNumber: '3225',
      receiptDate: new Date('2026-12-10T00:00:00.000Z'),
      transactionDate: new Date('2026-12-09T00:00:00.000Z'),
      branchName: 'Senior Branch',
      branchAddress: 'Boring Road, Patna, Bihar - 800001',
      branchAcademicLevel: 'SENIOR',
      branchPhone: '+91 9876543210',
      receivedFrom: 'Ramesh Verma',
      studentName: 'Aarav Verma',
      enrollmentNumber: '2612110042',
      rollNumber: '2627111042',
      batchName: 'Class 12 NEET',
      sessionName: '2026-27',
      address: 'Kankarbagh, Patna, Bihar - 800020',
      totalAmountPaise: 3000000,
      paymentMode: 'ONLINE',
      utrChequeNumbers: 'UTR99887766, UTR55443322',
      splits: [
        {
          feeHead: 'TUITION',
          amount: 1800000,
          accountNumber: '327102000000023',
          accountLabel: 'Tuition Fee Account (023)',
          utrNumber: 'UTR99887766',
        },
        {
          feeHead: 'HOSTEL',
          amount: 800000,
          accountNumber: '327102000000025',
          accountLabel: 'Hostel & Mess Account (025)',
        },
        {
          feeHead: 'MESS',
          amount: 300000,
          accountNumber: '327102000000025',
          accountLabel: 'Hostel & Mess Account (025)',
        },
        {
          feeHead: 'OTHER',
          amount: 100000,
          accountNumber: '327102000000017',
          accountLabel: 'Amenities Account (017)',
        },
      ],
      remainingTuitionFee: 700000,
      remainingHostelFee: 200000,
      remainingMessFee: 200000,
      remainingOtherFee: 100000,
      remainingHostelMessTillPresentMonth: 400000,
      remainingOtherFeeTillPresentMonth: 100000,
      collectedByName: 'Priya Accounts',
      remarks: 'Split receipt verified',
    });

    assert.ok(buffer instanceof Buffer);
    assert.ok(buffer.length > 1500, 'Expected substantial PDF buffer output');
    assert.strictEqual(buffer.subarray(0, 5).toString('utf8'), '%PDF-');
    const pdfText = buffer.toString('latin1');
    const decodedText = pdfText
      .replace(/>\s*-?\d+(?:\.\d+)?\s*</g, '')
      .replace(/<([0-9a-fA-F]+)>/g, (_, hex: string) =>
        Buffer.from(hex, 'hex').toString('latin1'),
      );
    assert.ok(pdfText.includes('/Count 1'), '2-on-1 duplicate receipt must fit on 1 single A4 page');
    assert.ok(decodedText.includes('NAVODAYA KNOWLEDGE CITY'));
    assert.ok(decodedText.includes('An Institute of IIT | JEE | NEET'));
    assert.ok(decodedText.includes('PARENT / STUDENT COPY'));
    assert.ok(decodedText.includes('INSTITUTE / OFFICE COPY'));
    assert.ok(!decodedText.includes('NKC CAMPUS'));
  });

  it('BankAccountsService tracks manual reconciliation adjustments and incremental expense debits without double deduction', async () => {
    const bankAccountState = {
      id: '11111111-1111-4111-8111-111111111017',
      branchId: null,
      accountNumber: '327102000000017',
      accountLabel: 'Other Account (017)',
      bankName: 'Navodaya Reference Bank',
      defaultFeeCategory: BankAccountCategory.OTHER,
      currentBalance: BigInt(1000000), // ₹10,000
      isActive: true,
      updatedById: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const bankTxs: any[] = [];
    const auditLogs: any[] = [];
    const expenses: any[] = [];

    const mockPrisma: any = {
      bankAccount: {
        findFirst: async ({ where }: any) =>
          where.id === bankAccountState.id ? { ...bankAccountState } : null,
        update: async ({ data }: any) => {
          bankAccountState.currentBalance = data.currentBalance;
          bankAccountState.updatedById = data.updatedById;
          return { ...bankAccountState };
        },
      },
      bankAccountTransaction: {
        create: async ({ data }: any) => {
          const tx = { id: `btx-${bankTxs.length + 1}`, createdAt: new Date(), ...data };
          bankTxs.push(tx);
          return tx;
        },
      },
      auditLog: {
        create: async ({ data }: any) => {
          auditLogs.push(data);
          return { id: `aud-${auditLogs.length}` };
        },
      },
      maintenanceExpense: {
        findFirst: async ({ where }: any) =>
          expenses.find((e) => e.id === where.id && e.branchId === where.branchId) ?? null,
        create: async ({ data }: any) => {
          const item = { id: `exp-${expenses.length + 1}`, createdAt: new Date(), ...data };
          expenses.push(item);
          return item;
        },
        update: async ({ where, data }: any) => {
          const item = expenses.find((e) => e.id === where.id);
          Object.assign(item, data);
          return item;
        },
      },
      $transaction: async (cb: any) => cb(mockPrisma),
    };

    const bankService = new BankAccountsService(mockPrisma, { emit: () => true } as any);
    const maintenanceService = new MaintenanceService(
      mockPrisma,
      { emit: () => true } as any,
      bankService,
    );
    const adminUser: any = {
      id: '22222222-2222-4222-8222-222222222222',
      role: 'BRANCH_ADMIN',
      branchId: 'branch-main',
      name: 'Branch Admin',
    };

    // 1. Manual balance adjustment ₹10,000 -> ₹15,000
    const manualRes = await bankService.adjustBalanceManually(
      bankAccountState.id,
      { newBalance: 1500000, remarks: 'Passbook opening reconciliation' },
      adminUser,
      'branch-main',
    );
    assert.strictEqual(manualRes.account.currentBalance, 1500000);
    assert.strictEqual(manualRes.transaction.direction, 'MANUAL_ADJUSTMENT');
    assert.strictEqual(auditLogs.length, 1);

    // 2. Create PARTIAL expense ₹5,000 with ₹2,000 paid from ...017 -> balance becomes ₹13,000
    const exp = await maintenanceService.create(
      {
        title: 'Plumbing Repair',
        category: ExpenseCategory.PLUMBING,
        amount: 500000,
        paymentStatus: ExpensePaymentStatus.PARTIAL,
        paidAmount: 200000,
        paymentMode: PaymentMethod.ONLINE,
        bankAccountId: bankAccountState.id,
      },
      adminUser,
    );
    assert.strictEqual(Number(bankAccountState.currentBalance), 1300000);
    assert.strictEqual(exp.bankDeductedAmount, 200000);

    // 3. Pay remaining ₹3,000 (total paid ₹5,000) -> ONLY delta ₹3,000 is deducted (balance ₹10,000)
    const settled = await maintenanceService.recordPayment(
      exp.id,
      'branch-main',
      {
        paymentStatus: ExpensePaymentStatus.PAID,
        paymentMode: PaymentMethod.ONLINE,
        bankAccountId: bankAccountState.id,
      },
      adminUser,
    );
    assert.strictEqual(Number(bankAccountState.currentBalance), 1000000);
    assert.strictEqual(settled.bankDeductedAmount, 500000);

    // 4. Subsequent metadata edit on already-PAID expense must NOT double-deduct!
    await maintenanceService.update(
      exp.id,
      'branch-main',
      { title: 'Plumbing Repair Verified' },
      adminUser,
    );
    assert.strictEqual(Number(bankAccountState.currentBalance), 1000000);
    assert.strictEqual(
      bankTxs.filter((t) => t.direction === 'DEBIT').length,
      2,
      'Exactly 2 DEBIT ledger rows (₹2k + ₹3k), zero duplicate deductions',
    );
  });
});
