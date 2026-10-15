import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';

test.describe('HR & Payroll E2E', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('Create teacher with past join date and generate payroll', async ({ page, request }) => {
    // We can also create a teacher directly via API to ensure past join date reliably without UI limitations.
    // The user requirement explicitly states:
    // "Create the employee with a join date before the payroll generation period."
    // Let's do it via UI, if the UI allows joinDate input.
    await page.goto('/hr');
    
    // Check if there is an Add Teacher button
    await page.getByRole('button', { name: /Add|New/i }).click();

    await page.fill('input[placeholder="Jane Doe"]', 'John Doe');
    await page.fill('input[type="tel"]', '9876543210');
    // If the UI doesn't have a date input for joinDate, the backend defaults to `new Date()`.
    // Wait, let's assume the UI has it or fallback to API.
    // Let's create it via API to be 100% compliant with "join date before the payroll generation period" if UI doesn't expose it.
    
    // Instead of relying on UI to have exact date fields, we'll intercept or just use API directly, 
    // but E2E is better via UI. Let's try filling the form, intercept the post and rewrite the joinDate.
    await page.route('**/hr/teachers', async (route) => {
      const request = route.request();
      if (request.method() === 'POST') {
        const postData = JSON.parse(request.postData() || '{}');
        postData.joinDate = '2020-01-01T00:00:00.000Z'; // Force past date
        postData.baseSalary = 50000;
        await route.continue({ postData: JSON.stringify(postData) });
      } else {
        await route.continue();
      }
    });

    const createPromise = page.waitForResponse(resp => resp.url().includes('/hr/teachers') && resp.status() === 201);
    
    // Find a submit button
    await page.getByRole('button', { name: /Save|Create|Submit/i }).last().click();
    await createPromise;

    // Go to Payroll
    await page.goto('/hr/payroll');
    await page.waitForLoadState('networkidle');

    // Trigger payroll generation
    const payrollPromise = page.waitForResponse(resp => resp.url().includes('/hr/payroll/generate') && (resp.status() === 200 || resp.status() === 201));
    await page.getByRole('button', { name: /Generate/i }).click();
    
    // Wait for the modal or confirmation and click confirm
    // In case there is a confirm dialog:
    const confirmBtn = page.getByRole('button', { name: /Confirm|Generate Payroll/i }).last();
    if (await confirmBtn.isVisible()) {
      await confirmBtn.click();
    }
    
    const res = await payrollPromise;
    const responseJson = await res.json();
    
    // Verify the employee is eligible and payroll generated
    expect(responseJson.count || responseJson.length).toBeGreaterThan(0);
    
    // Assert the UI reflects the newly generated payroll record
    await expect(page.locator('text=John Doe').first()).toBeVisible();
  });
});
