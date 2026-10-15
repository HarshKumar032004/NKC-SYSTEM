import { test, expect } from '@playwright/test';

test('has title', async ({ page }) => {
  await page.goto('/');

  // Expect a title "to contain" a substring.
  // NKC IMS usually redirects to login if unauthenticated, so we just expect the page to load
  await expect(page).toHaveTitle(/NKC Institute Management System/i);
});
