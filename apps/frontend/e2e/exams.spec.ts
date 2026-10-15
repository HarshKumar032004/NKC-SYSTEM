import { test, expect } from '@playwright/test';
import { loginAsSuperAdmin } from './utils/auth';

test.describe('Exams & Grading Boundary Verification', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsSuperAdmin(page);
  });

  test('Backend strictly rejects marks exceeding maxMarks', async ({ page }) => {
    // Navigate to exams page
    await page.goto('/exams');
    
    // Create an exam via UI or API. We'll intercept or use API.
    // Since we need to know the ID for the next API call, we'll use page.request for pure backend verification
    // as requested by the user: "Submit marks exceeding maxMarks directly through the API within the E2E test."
    
    const context = page.context();
    // Wait for the cookies to be populated from the loginAsSuperAdmin flow
    const cookies = await context.cookies();
    const branchId = 'NKC-MAIN'; // Seeded branch code or id, the auth fixture might set it.
    
    // 1. Create Exam
    const examPayload = {
      name: 'Midterm Physics',
      batchId: 'a0000000-0000-4000-a000-000000000001', // Seeded batch
      date: '2025-08-15T10:00:00Z',
      subject: 'Physics',
      maxMarks: 100,
      passingMarks: 40
    };
    
    const createExamRes = await page.request.post('/api/v1/exams', {
      data: examPayload
    });
    
    // We expect it to succeed, but if the API path is just '/exams', let's check
    let apiBasePath = '/api/v1';
    if (createExamRes.status() === 404) {
      apiBasePath = 'http://localhost:3001/api/v1'; // Assuming backend runs on 3001
    }
    
    // Let's actually use the frontend API route if they are using Next.js proxies or absolute backend URL.
    // The frontend code uses apiClient.post('/exams', values). This implies there's an Axios client.
    // We can evaluate in the page context.
    
    const result = await page.evaluate(async (payload) => {
      // In browser context, we can fetch
      const fetchReq = await fetch('http://localhost:3000/api/proxy/exams', { // Next.js proxy? Let's just use absolute backend URL or whatever the frontend uses.
        method: 'POST', // This is tricky if we don't know the exact API proxy setup.
      }).catch(() => null);
      return null;
    }, examPayload);
    
    // Let's instead use standard Playwright request against the backend directly, but we need auth token.
    // Since the system uses HttpOnly cookies, `page.request` attached to the browser context will automatically send them to the same origin!
    // So if the frontend uses `apiClient.post('/exams')`, and it hits `http://localhost:3000/api/exams` (proxy):
    
    // Let's create exam via UI to be safe and extract ID.
    await page.getByRole('button', { name: /Schedule|New/i }).first().click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();

    await modal.locator('input[name="name"]').fill('Midterm Test');
    await modal.locator('input[name="subjects.0.name"]').fill('Science');
    await modal.locator('input[name="subjects.0.maxMarks"]').fill('100');
    await modal.locator('input[name="subjects.0.passingMarks"]').fill('40');
    await modal.locator('input[name="examDate"]').fill('2025-08-15');
    
    // Select batch
    await modal.getByRole('combobox').first().click();
    await page.waitForSelector('[role="option"]:not([disabled])');
    await page.getByRole('option').first().click();
    
    const examPromise = page.waitForResponse(resp => resp.url().includes('/exams') && resp.status() === 201 && resp.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Schedule Exam' }).click();
    const examRes = await examPromise;
    const examData = await examRes.json();
    const examId = examData.id;

    expect(examId).toBeTruthy();

    // 2. Submit Marks exceeding maxMarks directly through the API
    let subjectId = examData.subjects?.[0]?.id;
    if (!subjectId) {
      const getExamRes = await page.evaluate(async (url) => {
        const res = await fetch(url);
        return res.json();
      }, `${examRes.request().url()}/${examId}`);
      subjectId = getExamRes.subjects?.[0]?.id;
    }

    const marksPayload = {
      subjectId,
      marks: [
        { studentId: 'a0000000-0000-4000-a000-000000000001', marksObtained: 105 } // score > 100
      ]
    };

    const examUrlObj = new URL(examRes.request().url());
    const marksUrl = `${examUrlObj.origin}${examUrlObj.pathname}/${examId}/marks${examUrlObj.search}`;

    // We can evaluate an authenticated fetch inside the browser context, which guarantees identical headers and cookies as the application.
    const apiResponse = await page.evaluate(async ({ url, payload }) => {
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
    }, { url: marksUrl, payload: marksPayload });

    // Assert the backend rejects the request
    expect(apiResponse.status).toBe(400);
    expect(apiResponse.body.message).toMatch(/exceed maximum allowed/i);
  });
});
