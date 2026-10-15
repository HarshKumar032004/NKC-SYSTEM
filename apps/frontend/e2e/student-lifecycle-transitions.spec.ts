import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';
import { ensureE2EFixtures, cleanE2EFixtures, FIXTURE_DATA } from './fixtures/test-fixtures';

test.describe('Student Lifecycle Transitions, Batch Transfer & Guardian Integrity (Phase 11.0.3 / REG-03)', () => {
  test.beforeEach(() => {
    // Reset dedicated fixtures before each test to guarantee isolated state
    ensureE2EFixtures();
  });

  test.afterAll(() => {
    cleanE2EFixtures();
  });

  test('Batch Transfer: transfers student from Batch A to Batch B and preserves historical timeline', async ({ page }) => {
    // 1. Log in as SuperAdmin
    await loginAsSuperAdmin(page);

    // 2. Navigate to dedicated test student profile
    await page.goto(`/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}`);
    await page.waitForLoadState('networkidle');

    // Verify initial student summary details
    await expect(page.locator('section[aria-label="Student summary"]').getByText('Enrolled')).toBeVisible();
    await expect(page.locator('section[aria-label="Student summary"]').getByText('CLS-07-2025-A')).toBeVisible();

    // 3. Open Transfer Batch Modal
    const transferBtn = page.getByRole('button', { name: 'Transfer batch' }).first();
    await expect(transferBtn).toBeVisible();
    await transferBtn.click();

    await expect(page.getByRole('heading', { name: 'Transfer Batch' })).toBeVisible();

    // 4. Select target batch (CLS-07-2025-B)
    await page.click('#target-batch');
    const targetOption = page.getByRole('option', { name: new RegExp(FIXTURE_DATA.BATCH_MAIN_2_NAME, 'i') });
    await expect(targetOption).toBeVisible();
    await targetOption.click();

    // Fill optional remarks
    await page.fill('#transfer-remarks', 'Advancing to section B for accelerated curriculum');

    // 5. Submit and intercept transfer request
    const transferPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/api/v1/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}/transfer-batch`) &&
        resp.status() === 201
    );

    await page.getByRole('button', { name: 'Confirm Transfer' }).click();
    await transferPromise;

    // 6. Verify modal closes
    await expect(page.getByRole('heading', { name: 'Transfer Batch' })).not.toBeVisible();

    // 7. Verify student summary updates active batch
    await expect(page.locator('section[aria-label="Student summary"]').getByText(FIXTURE_DATA.BATCH_MAIN_2_NAME)).toBeVisible();

    // 8. Navigate to Enrollments tab and verify timeline badges
    await page.getByRole('tab', { name: /Enrollments/i }).click();

    // Previous batch must display "Transferred" badge
    const batchARow = page.locator('li').filter({ hasText: 'CLS-07-2025-A' });
    await expect(batchARow.getByText('Transferred')).toBeVisible();

    // New batch must display "Active" badge
    const batchBRow = page.locator('li').filter({ hasText: FIXTURE_DATA.BATCH_MAIN_2_NAME });
    await expect(batchBRow.getByText('Active')).toBeVisible();
  });

  test('Lifecycle Transitions & Financial Immutability: ENROLLED -> SUSPENDED -> WITHDRAWN -> ENROLLED', async ({ page }) => {
    // 1. Log in as SuperAdmin
    await loginAsSuperAdmin(page);

    // 2. Navigate to dedicated test student profile
    await page.goto(`/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}`);
    await page.waitForLoadState('networkidle');

    const changeStatusBtn = page.getByRole('button', { name: 'Change status' }).first();
    await expect(changeStatusBtn).toBeVisible();

    // --- STEP A: Transition to SUSPENDED ---
    await changeStatusBtn.click();
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).toBeVisible();

    await page.click('#new-status');
    await page.getByRole('option', { name: /Suspended/i }).click();
    await page.fill('#status-remarks', 'Temporary leave of absence');

    const suspendPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/api/v1/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}/status`) &&
        resp.status() === 200
    );
    await page.getByRole('button', { name: 'Update Status' }).click();
    await suspendPromise;
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).not.toBeVisible();

    // Verify summary status badge updates to Suspended
    await expect(page.locator('section[aria-label="Student summary"]').getByText('Suspended')).toBeVisible();

    // Verify financial ledger immutability: fee installment remains PENDING with exact amount 50000
    const ledgerCheck = await page.evaluate(async ({ studentId, fallbackBranchId }) => {
      const auth = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      const branchId = auth?.state?.activeBranchId || fallbackBranchId;
      const res = await fetch(`http://localhost:3001/api/v1/fees/student/${studentId}`, {
        headers: { 'x-branch-id': branchId },
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { studentId: FIXTURE_DATA.STUDENT_LIFECYCLE_ID, fallbackBranchId: FIXTURE_DATA.BRANCH_MAIN_ID });
    expect(ledgerCheck.status).toBe(200);
    const installment = ledgerCheck.body?.feeInstallments?.[0];
    expect(installment).toBeDefined();
    expect(installment.amountDue).toBe(50000);
    expect(installment.status).toBe('PENDING');

    // --- STEP B: Transition to WITHDRAWN ---
    await changeStatusBtn.click();
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).toBeVisible();

    await page.click('#new-status');
    await page.getByRole('option', { name: /Withdrawn/i }).click();
    await page.fill('#status-remarks', 'Student withdrew from institute');

    const withdrawPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/api/v1/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}/status`) &&
        resp.status() === 200
    );
    await page.getByRole('button', { name: 'Update Status' }).click();
    await withdrawPromise;
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).not.toBeVisible();

    // Verify summary status badge updates to Withdrawn
    await expect(page.locator('section[aria-label="Student summary"]').getByText('Withdrawn')).toBeVisible();

    // Verify enrollments cascaded to "Dropped"
    await page.getByRole('tab', { name: /Enrollments/i }).click();
    await expect(page.getByText('Dropped').first()).toBeVisible();

    // --- STEP C: Re-Admission (WITHDRAWN -> ENROLLED) ---
    await changeStatusBtn.click();
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).toBeVisible();

    await page.click('#new-status');
    await page.getByRole('option', { name: /Enrolled/i }).click();
    await page.fill('#status-remarks', 'Formal re-admission approved');

    const readmitPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/api/v1/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}/status`) &&
        resp.status() === 200
    );
    await page.getByRole('button', { name: 'Update Status' }).click();
    await readmitPromise;
    await expect(page.getByRole('heading', { name: 'Change Student Status' })).not.toBeVisible();

    // Verify status returns to Enrolled
    await expect(page.locator('section[aria-label="Student summary"]').getByText('Enrolled')).toBeVisible();

    // Verify historical enrollments remain Dropped without silent reactivation
    await page.getByRole('tab', { name: /Enrollments/i }).click();
    await expect(page.locator('section[aria-label="Student summary"]').getByText('No active batch')).toBeVisible();
    await expect(page.locator('li').getByText('Dropped').first()).toBeVisible();
  });

  test('Guardian Integrity: edits guardian in-place while strictly preserving UUID', async ({ page }) => {
    // 1. Log in as SuperAdmin
    await loginAsSuperAdmin(page);

    // 2. Navigate to student edit page
    await page.goto(`/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}/edit`);
    await page.waitForLoadState('networkidle');

    // Verify existing guardian data loaded into inputs
    const phoneInput = page.locator('input[name="guardians.0.phone"]');
    await expect(phoneInput).toBeVisible();
    await expect(phoneInput).toHaveValue(FIXTURE_DATA.GUARDIAN_LIFECYCLE_PHONE);

    // Update phone and occupation
    const newPhone = '+91-9877777777';
    const newOccupation = 'Principal Architect';
    await phoneInput.fill(newPhone);

    const occupationInput = page.locator('input[name="guardians.0.occupation"]');
    await occupationInput.fill(newOccupation);

    // 3. Intercept save request
    const savePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/api/v1/students/${FIXTURE_DATA.STUDENT_LIFECYCLE_ID}`) &&
        resp.request().method() === 'PATCH' &&
        resp.status() === 200
    );

    await page.getByRole('button', { name: 'Save Changes' }).click();
    const saveRes = await savePromise;
    const saveBody = await saveRes.json();

    // 4. Verify API response preserves original guardian UUID
    const updatedGuardian = saveBody.guardians?.find((g: any) => g.phone === newPhone);
    expect(updatedGuardian).toBeDefined();
    expect(updatedGuardian.id).toBe(FIXTURE_DATA.GUARDIAN_LIFECYCLE_ID);
    expect(updatedGuardian.occupation).toBe(newOccupation);

    // 5. Query backend directly to confirm database state preserved guardian UUID
    const dbVerification = await page.evaluate(async ({ studentId, fallbackBranchId }) => {
      const auth = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      const branchId = auth?.state?.activeBranchId || fallbackBranchId;
      const res = await fetch(`http://localhost:3001/api/v1/students/${studentId}`, {
        headers: { 'x-branch-id': branchId },
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { studentId: FIXTURE_DATA.STUDENT_LIFECYCLE_ID, fallbackBranchId: FIXTURE_DATA.BRANCH_MAIN_ID });

    expect(dbVerification.status).toBe(200);
    const dbGuardians = dbVerification.body?.guardians || [];
    expect(dbGuardians.length).toBe(1);
    expect(dbGuardians[0].id).toBe(FIXTURE_DATA.GUARDIAN_LIFECYCLE_ID);
    expect(dbGuardians[0].phone).toBe(newPhone);
  });
});
