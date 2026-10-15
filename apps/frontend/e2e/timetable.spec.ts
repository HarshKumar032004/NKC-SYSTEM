import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';

test.describe('Timetable Conflict E2E', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('Backend strictly rejects overlapping timetable sessions', async ({ page }) => {
    // Clean up any existing sessions in this branch so test runs deterministically
    await page.evaluate(async () => {
      try {
        const branchesRes = await fetch('http://localhost:3001/api/v1/operations/branches', { credentials: 'include' });
        const branches = await branchesRes.json();
        const branchId = branches[0]?.id;
        if (branchId) {
          const res = await fetch(`http://localhost:3001/api/v1/timetable?branchId=${branchId}`, { credentials: 'include' });
          if (res.ok) {
            const sessions = await res.json();
            for (const s of sessions) {
              await fetch(`http://localhost:3001/api/v1/timetable/${s.id}?branchId=${branchId}`, { method: 'DELETE', credentials: 'include' });
            }
          }
        }
      } catch (e) {
        console.error('Failed to clear timetable sessions', e);
      }
    });

    await page.goto('/timetable');
    
    // Wait for timetable to load
    await page.waitForLoadState('networkidle');

    // Step 1: Create a valid session
    await page.getByRole('button', { name: /Create Session/i }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    
    // Select Batch
    await modal.locator('button:has-text("Select batch")').click();
    await page.waitForSelector('[role="option"]:not([disabled])');
    await page.getByRole('option').first().click();

    // Select Teacher
    await modal.locator('button:has-text("Select teacher")').click();
    await page.waitForSelector('[role="option"]:not([disabled])');
    await page.getByRole('option').first().click();

    // Select Room
    await modal.locator('button:has-text("Select room")').click();
    await page.waitForSelector('[role="option"]:not([disabled])');
    await page.getByRole('option').first().click();

    const firstSessionPromise = page.waitForResponse(resp => resp.url().includes('/timetable') && resp.status() === 201 && resp.request().method() === 'POST');
    await modal.getByRole('button', { name: /Save Session/i }).click();
    
    const firstRes = await firstSessionPromise;
    expect(firstRes.status()).toBe(201); // Valid session persists
    
    const validSessionData = await firstRes.json();
    const apiUrl = firstRes.request().url();

    // Step 2: Attempt to create conflicting session using the exact same room, teacher, and time
    // We will do this via the API to explicitly check backend enforcement bypassing any UI guards.
    
    const conflictingPayload = {
      startTime: '09:00',
      endTime: '10:00',
      dayOfWeek: 'MONDAY',
      roomId: validSessionData.roomId,
      teacherId: validSessionData.teacherId,
      batchId: validSessionData.batchId,
      subjectId: validSessionData.subjectId || null
    };

    const conflictApiResponse = await page.evaluate(async ({ url, payload }) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      
      return {
        status: res.status,
        body: await res.json().catch(() => ({}))
      };
    }, { url: apiUrl, payload: conflictingPayload });

    // Assert the backend rejects the request with 400 or 409
    expect(conflictApiResponse.status).toBeGreaterThanOrEqual(400);
    expect(conflictApiResponse.status).toBeLessThan(500);
    
    // Verify it was a conflict error
    const errMessage = conflictApiResponse.body.message || '';
    expect(errMessage.toLowerCase()).toMatch(/conflict|overlap|already booked|available/);
  });
});
