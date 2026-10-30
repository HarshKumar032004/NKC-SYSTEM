import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';
import { ensureE2EFixtures, cleanE2EFixtures, FIXTURE_DATA } from './fixtures/test-fixtures';

test.describe('Milestone v6.0 Core Features E2E Verification', () => {
  test.beforeAll(() => {
    ensureE2EFixtures();
  });

  test.afterAll(() => {
    cleanE2EFixtures();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('1. GET /users/roles allows SuperAdmin global branchless access (SEC-03)', async ({ page, request }) => {
    // SuperAdmin calls GET /api/v1/users/roles without x-branch-id header
    const rolesResponse = await page.evaluate(async () => {
      const res = await fetch('/api/v1/users/roles', {
        method: 'GET',
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    });

    // Must succeed with 200 OK and return system roles list
    expect(rolesResponse.status).toBe(200);
    expect(Array.isArray(rolesResponse.body)).toBe(true);
    expect(rolesResponse.body.length).toBeGreaterThan(0);

    const roleNames = rolesResponse.body.map((r: any) => r.name);
    expect(roleNames).toContain('SUPER_ADMIN');

    // Unauthenticated request must be rejected with 401 Unauthorized
    const unauthResponse = await request.get('http://localhost:3001/api/v1/users/roles');
    expect(unauthResponse.status()).toBe(401);
  });

  test('2. POST /attendance/reconcile-alerts executes reconciliation, prevents duplicates, and validates dates (ATT-01..03)', async ({ page }) => {
    const activeDate = '2026-10-18';

    // 1. Valid reconciliation execution under active branch
    const reconcileResponse = await page.evaluate(async ({ branchId, date }) => {
      const res = await fetch('/api/v1/attendance/reconcile-alerts', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-branch-id': branchId,
        },
        credentials: 'include',
        body: JSON.stringify({ date }),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { branchId: FIXTURE_DATA.BRANCH_MAIN_ID, date: activeDate });

    expect([200, 201]).toContain(reconcileResponse.status);
    expect(reconcileResponse.body).toBeDefined();
    expect(reconcileResponse.body.success).toBe(true);
    expect(typeof reconcileResponse.body.enqueued).toBe('number');
    expect(typeof reconcileResponse.body.skipped).toBe('number');
    expect(typeof reconcileResponse.body.errors).toBe('number');

    // 2. Second execution with the same date demonstrates duplicate prevention (enqueued === 0)
    const secondReconcile = await page.evaluate(async ({ branchId, date }) => {
      const res = await fetch('/api/v1/attendance/reconcile-alerts', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-branch-id': branchId,
        },
        credentials: 'include',
        body: JSON.stringify({ date }),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { branchId: FIXTURE_DATA.BRANCH_MAIN_ID, date: activeDate });

    expect([200, 201]).toContain(secondReconcile.status);
    expect(secondReconcile.body.enqueued).toBe(0);

    // 3. Invalid calendar date rejection (e.g. Feb 30)
    const invalidDateResponse = await page.evaluate(async ({ branchId }) => {
      const res = await fetch('/api/v1/attendance/reconcile-alerts', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-branch-id': branchId,
        },
        credentials: 'include',
        body: JSON.stringify({ date: '2026-02-30' }),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { branchId: FIXTURE_DATA.BRANCH_MAIN_ID });

    expect(invalidDateResponse.status).toBe(400);
    const msg = Array.isArray(invalidDateResponse.body?.message)
      ? invalidDateResponse.body.message.join(' ')
      : invalidDateResponse.body?.message || '';
    expect(msg).toMatch(/valid Gregorian calendar date/i);
  });

  test('3. Student boarding fee calculation generates integer paise installments for hosteler (FEE-01, FEE-02)', async ({ page }) => {
    const randomSuffix = Math.floor(100000 + Math.random() * 900000).toString();
    const mainBranchId = FIXTURE_DATA.BRANCH_MAIN_ID;
    const mainBatchId = 'a0000000-0000-4000-a000-000000000001'; // CLS-07-2025-A in Main Campus

    // 1. Admit student with isHosteler: true and LUMP_SUM in Main Campus
    // Main Campus has hostelFee = 50000 (INR) and messFee = 30000 (INR)
    const createStudentResponse = await page.evaluate(async ({ branchId, batchId, suffix }) => {
      const res = await fetch('/api/v1/students', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-branch-id': branchId,
        },
        credentials: 'include',
        body: JSON.stringify({
          firstName: `HostelStudent${suffix}`,
          lastName: 'Sharma',
          dob: '2008-04-12',
          gender: 'MALE',
          branchId: branchId,
          batchId: batchId,
          isHosteler: true,
          paymentType: 'LUMP_SUM',
          discountPercent: 10, // Tuition scholarship discount must NOT apply to boarding fees
          phone: `+9198${suffix}`,
          email: `hostel.student${suffix}@nkctest.edu`,
          guardians: [
            {
              name: `Parent${suffix}`,
              relationship: 'Father',
              phone: `+9197${suffix}`,
              isPrimary: true,
            },
          ],
        }),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, {
      branchId: mainBranchId,
      batchId: mainBatchId,
      suffix: randomSuffix,
    });

    expect(createStudentResponse.status).toBe(201);
    const createdStudent = createStudentResponse.body;
    expect(createdStudent).toBeDefined();
    expect(createdStudent.id).toBeDefined();
    expect(createdStudent.isHosteler).toBe(true);

    // 2. Fetch the student fee ledger
    const ledgerResponse = await page.evaluate(async ({ branchId, studentId }) => {
      const res = await fetch(`/api/v1/fees/student/${studentId}`, {
        method: 'GET',
        headers: {
          'x-branch-id': branchId,
        },
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, {
      branchId: mainBranchId,
      studentId: createdStudent.id,
    });

    expect(ledgerResponse.status).toBe(200);
    const installments = ledgerResponse.body?.feeInstallments || [];
    expect(installments.length).toBeGreaterThanOrEqual(2);

    // 3. Verify Hostel Fee and Mess Fee installments exist with exact integer paise amounts
    // ₹50,000 = 5,000,000 paise
    // ₹30,000 = 3,000,000 paise
    const hostelInstallment = installments.find(
      (inst: any) => inst.feeStructure?.name === 'Hostel Fee'
    );
    const messInstallment = installments.find(
      (inst: any) => inst.feeStructure?.name === 'Mess Fee'
    );

    expect(hostelInstallment).toBeDefined();
    expect(hostelInstallment.amountDue).toBe(5000000);
    expect(Number.isInteger(hostelInstallment.amountDue)).toBe(true);

    expect(messInstallment).toBeDefined();
    expect(messInstallment.amountDue).toBe(3000000);
    expect(Number.isInteger(messInstallment.amountDue)).toBe(true);

    // Scholarship discount (10%) was not applied to boarding fees
    expect(hostelInstallment.amountDue).not.toBe(4500000);
  });
});
