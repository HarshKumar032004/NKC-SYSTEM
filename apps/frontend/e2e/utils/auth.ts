import { Page, expect } from '@playwright/test';
import { generateSync } from 'otplib';

export async function loginAsSuperAdmin(page: Page) {
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  page.on('pageerror', err => console.log('BROWSER ERROR:', err.message));
  await page.goto('/login');
  
  await page.fill('input[type="email"]', 'superadmin@nkc.edu.in');
  await page.fill('input[type="password"]', 'SuperAdmin@2026!');
  await page.waitForTimeout(1000); // wait for React hydration
  
  await Promise.all([
    page.waitForResponse(resp => resp.url().includes('/auth/login') && resp.status() === 201),
    page.click('button[type="submit"]')
  ]);
  await page.waitForURL('**/login/mfa*');
  
  const TEST_MFA_SECRET = process.env.TEST_MFA_SECRET || 'UC3J7KMJCTY7XZVM4VDD6Z2RAODBBFE5';
  
  const token = generateSync({ secret: TEST_MFA_SECRET });
  
  await Promise.all([
    page.waitForResponse(resp => resp.url().includes('/auth/mfa/verify') && (resp.status() === 201 || resp.status() === 200)),
    page.fill('input[placeholder="000000"]', token)
  ]);

  await page.waitForURL('**/');
  // the dashboard is at the root URL
  await expect(page).toHaveURL(/.*localhost:3000\/?$/);
}
