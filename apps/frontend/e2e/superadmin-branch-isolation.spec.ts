import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';
import { ensureE2EFixtures, cleanE2EFixtures, FIXTURE_DATA } from './fixtures/test-fixtures';

test.describe('SuperAdmin Branch Isolation & Query Cache Eviction (GAP-006 / REG-03)', () => {
  test.beforeAll(() => {
    ensureE2EFixtures();
  });

  test.afterAll(() => {
    cleanE2EFixtures();
  });

  test('enforces x-branch-id header, query cache eviction, and cross-branch data isolation', async ({ page }) => {
    // 1. Log in as SuperAdmin
    await loginAsSuperAdmin(page);

    // 2. Navigate to students list under default Main Campus
    const mainStudentsPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/v1/students') && resp.request().method() === 'GET'
    );
    await page.goto('/students');
    const mainStudentsRes = await mainStudentsPromise;

    // Verify Main Campus request carries valid x-branch-id header
    const mainBranchHeader = mainStudentsRes.request().headers()['x-branch-id'];
    expect(mainBranchHeader).toBeDefined();
    expect(mainBranchHeader).not.toBe(FIXTURE_DATA.BRANCH_NORTH_ID);

    // Verify Main Campus response does NOT contain North Campus student
    const mainBody = await mainStudentsRes.json();
    const mainStudentsList = mainBody.data || [];
    const hasNorthStudentInMain = mainStudentsList.some((s: any) => s.id === FIXTURE_DATA.STUDENT_NORTH_ID);
    expect(hasNorthStudentInMain).toBe(false);

    // 3. Switch active branch to "NKC North Campus" via header switcher
    const switcherBtn = page.getByRole('button', { name: /Switch branch/i });
    await expect(switcherBtn).toBeVisible();
    await switcherBtn.click();

    const northRadioItem = page.getByRole('menuitemradio', { name: FIXTURE_DATA.BRANCH_NORTH_NAME });
    await expect(northRadioItem).toBeVisible();

    const northStudentsPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/api/v1/students') &&
        resp.request().method() === 'GET' &&
        resp.request().headers()['x-branch-id'] === FIXTURE_DATA.BRANCH_NORTH_ID
    );

    await northRadioItem.click();

    // 4. Verify branch switcher button label updates
    await expect(switcherBtn).toContainText(FIXTURE_DATA.BRANCH_NORTH_NAME);

    // 5. Verify store state in browser has updated to North Campus ID
    const activeBranchIdInStore = await page.evaluate(() => {
      const authStorage = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      return authStorage?.state?.activeBranchId;
    });
    expect(activeBranchIdInStore).toBe(FIXTURE_DATA.BRANCH_NORTH_ID);

    // 6. Verify fresh API response scoped to North Campus
    const northStudentsRes = await northStudentsPromise;
    expect(northStudentsRes.status()).toBe(200);

    const northBody = await northStudentsRes.json();
    const northStudentsList = northBody.data || [];

    // North Campus response must contain Dev Sharma
    const hasNorthStudent = northStudentsList.some((s: any) => s.id === FIXTURE_DATA.STUDENT_NORTH_ID);
    expect(hasNorthStudent).toBe(true);

    // North Campus response must NOT contain Main Campus students (zero cross-tenant leaks)
    const hasMainStudentInNorth = northStudentsList.some(
      (s: any) => s.id === FIXTURE_DATA.STUDENT_LIFECYCLE_ID || s.enrollmentNumber === 'NKC-2025-0001'
    );
    expect(hasMainStudentInNorth).toBe(false);

    // 7. Verify UI rendered student table reflects North Campus student
    await expect(page.getByRole('link', { name: FIXTURE_DATA.STUDENT_NORTH_NAME }).first()).toBeVisible();
  });

  test('strictly rejects non-SuperAdmin attempting cross-branch access with 403 Forbidden', async ({ page }) => {
    // 1. Clear SuperAdmin session to isolate non-SuperAdmin test
    await page.context().clearCookies();
    await page.goto('/login');

    await page.fill('input[type="email"]', 'branchadmin@nkc.edu.in');
    await page.fill('input[type="password"]', 'BranchAdmin@2026!');
    await page.waitForTimeout(1000); // wait for React hydration

    await Promise.all([
      page.waitForResponse((resp) => resp.url().includes('/auth/login') && resp.status() === 201),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForURL((url) => url.pathname === '/' || url.pathname === '');

    // 2. Non-SuperAdmin attempts to access North Campus data by sending x-branch-id header
    const crossBranchResponse = await page.evaluate(async (northBranchId) => {
      const res = await fetch(`http://localhost:3001/api/v1/students`, {
        method: 'GET',
        headers: {
          'x-branch-id': northBranchId,
        },
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, FIXTURE_DATA.BRANCH_NORTH_ID);

    // Backend TenantInterceptor must reject cross-branch spoofing with 403 Forbidden
    expect(crossBranchResponse.status).toBe(403);
    expect(crossBranchResponse.body?.message).toMatch(/You cannot access data outside your assigned branch/i);
  });
});
