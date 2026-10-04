const { chromium } = require('playwright');
const viewports = [
  { w: 1440, h: 900 },
  { w: 1024, h: 768 },
  { w: 768, h: 1024 },
  { w: 390, h: 844 },
  { w: 320, h: 700 }
];
const routes = [
  '/students',
  '/students/new'
];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const baseUrl = 'http://localhost:3000'; // Assuming frontend runs on 3000

  // Set auth cookie assuming JWT in HttpOnly cookie, but we can't easily do that here without login.
  // Wait, if it redirects to login we might not test the actual page. Let's see if we can just navigate.
  
  let totalErrors = 0;

  console.log('Logging in...');
  try {
    await page.goto(baseUrl + '/login', { waitUntil: 'networkidle', timeout: 15000 });
    await page.fill('input[id="email"]', 'superadmin@nkc.edu.in');
    await page.fill('input[id="password"]', 'SuperAdmin@2026!');
    await page.click('button[type="submit"]');
    await page.waitForURL(url => !url.href.includes('/login'), { timeout: 10000 });
    console.log('Login successful.');
  } catch (e) {
    console.log('Login failed: ' + e.message);
  }


  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log(`[Console Error]: ${msg.text()}`);
      totalErrors++;
    }
  });
  page.on('pageerror', err => {
    console.log(`[Page Error]: ${err.message}`);
    totalErrors++;
  });

  for (const route of routes) {
    console.log(`\nTesting route: ${route}`);
    try {
      await page.goto(baseUrl + route, { waitUntil: 'networkidle', timeout: 15000 });
      console.log(`Current URL after navigation: ${page.url()}`);
    } catch (e) {
      console.log(`Navigation failed for ${route}: ${e.message}`);
      continue;
    }
    
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.waitForTimeout(500); 
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth || document.body.scrollWidth > document.body.clientWidth;
      });
      console.log(`Viewport ${vp.w}x${vp.h}: Overflow = ${overflow}`);
    }
  }
  await browser.close();
  console.log(`\nPlaywright test finished with ${totalErrors} errors.`);
})();
