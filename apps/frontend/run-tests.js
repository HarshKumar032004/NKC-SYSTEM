const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', err => errors.push(err));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });

  const responses = [];
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/api/')) {
      responses.push(`${response.status()} ${response.url()}`);
    }
  });

  console.log('Logging in...');
  await page.goto('http://localhost:3000/login');
  await page.fill('input[type="email"]', 'admin@nkc.com');
  await page.fill('input[type="password"]', 'admin123');
  await Promise.all([
    page.waitForNavigation(),
    page.click('button[type="submit"]')
  ]);

  console.log('Navigating to /students...');
  await page.goto('http://localhost:3000/students');
  await page.waitForLoadState('networkidle');

  const viewports = [
    { w: 1440, h: 900 },
    { w: 1024, h: 768 },
    { w: 768, h: 1024 },
    { w: 390, h: 844 },
    { w: 320, h: 700 }
  ];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.waitForTimeout(1000); // Wait for React render/layout
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth || document.body.scrollWidth > document.body.clientWidth;
    });
    console.log(`Viewport ${vp.w}x${vp.h}: Overflow = ${hasOverflow}`);
  }

  console.log('Testing filters...');
  // Type in the search input
  await page.fill('input[placeholder*="Search"]', 'John');
  await page.waitForTimeout(1000);

  console.log('Errors:', errors);
  console.log('Failed Responses:', responses);

  await browser.close();
})();
