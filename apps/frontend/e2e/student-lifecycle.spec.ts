import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';

test.describe('Guardian Data Integrity', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('existing guardians retain their IDs when edited, and new ones are added correctly', async ({ page }) => {
    // Navigate to a specific student's edit page
    // Note: In global.setup.ts, we should seed a student and their guardian to have a known state.
    // For this test, we assume a known student ID exists or we create a new one first.
    
    // Step 1: Create a new student with 1 guardian
    await page.goto('/students/new');
    
    // Fill in required personal details
    // Step 1: Personal details
    await page.fill('input[name="firstName"]', 'Test');
    await page.fill('input[name="lastName"]', 'Student');
    await page.fill('input[name="dob"]', '2010-01-01');
    await page.getByRole('button', { name: /Continue/i }).click();
    
    // Step 2: Guardians
    await expect(page.locator('input[name="guardians.0.name"]')).toBeVisible();
    await page.fill('input[name="guardians.0.name"]', 'Guardian One');
    await page.fill('input[name="guardians.0.relationship"]', 'Father');
    await page.fill('input[name="guardians.0.phone"]', '9999999991');
    await page.getByRole('button', { name: /Continue/i }).click();

    // Step 3: Academic & Allocation
    await expect(page.locator('#batchId')).toBeVisible();
    await page.locator('#batchId').click();
    await page.waitForSelector('[role="option"]:not([disabled])');
    await page.getByRole('option').first().click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Continue/i }).click();

    // Step 4: Finance & Hostel
    await expect(page.getByText('Opt-in for Hostel & Mess')).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Continue/i }).click();
    
    // Step 5: Documents & Submit
    await page.waitForTimeout(500);
    const completeAdmissionBtn = page.locator('#complete-admission-btn');
    await expect(completeAdmissionBtn).toBeVisible();
    const submitEnrollmentPromise = page.waitForResponse(
      (resp) => resp.url().includes('/students') && resp.status() === 201 && resp.request().method() === 'POST'
    );
    await completeAdmissionBtn.evaluate((btn: HTMLButtonElement) => {
      if (!btn.disabled) {
        btn.click();
      }
    });
    await submitEnrollmentPromise;
    await page.waitForURL(/\/students\/[a-zA-Z0-9-]{36}/);

    const studentId = page.url().split('/').pop();
    expect(studentId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    
    // Step 2: Navigate to Edit Page
    await page.goto(`/students/${studentId}/edit`);
    
    // Wait for the existing guardian name to populate
    await expect(page.locator('input[name="guardians.0.name"]')).toHaveValue('Guardian One');
    
    // Modify existing guardian
    await page.fill('input[name="guardians.0.name"]', 'Guardian One Modified');
    
    // Add a second guardian
    await page.click('text="+ Add Another Guardian"');
    await page.fill('input[name="guardians.1.name"]', 'Guardian Two');
    await page.fill('input[name="guardians.1.relationship"]', 'Mother');
    await page.fill('input[name="guardians.1.phone"]', '9999999992');
    
    // Save changes
    const responsePromise = page.waitForResponse(resp => resp.url().includes(`/students/${studentId}`) && resp.status() === 200 && resp.request().method() === 'PATCH');
    await page.click('button:has-text("Save Changes")');
    
    const patchResponse = await responsePromise;
    
    // We expect the backend responded 200, but we also can verify in DB or by intercepting the PATCH payload
    // Let's verify the frontend actually sent the ID for guardian 0.
    const requestData = patchResponse.request().postDataJSON();
    
    expect(requestData.guardians[0]).toHaveProperty('id');
    expect(requestData.guardians[0].name).toBe('Guardian One Modified');
    
    // The second guardian should NOT have an ID since it's newly created on the frontend
    expect(requestData.guardians[1]).not.toHaveProperty('id');
    expect(requestData.guardians[1].name).toBe('Guardian Two');
  });
});
