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
  '/students/new',
  // need a valid student ID for these, assume we can mock or wait to see if we can get one
];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const baseUrl = 'http://localhost:3000'; // Assuming frontend runs on 3000

  page.on('console', msg => {
    if (msg.type() === 'error') console.log(`[Console Error]: ${msg.text()}`);
  });
  page.on('pageerror', err => {
    console.log(`[Page Error]: ${err.message}`);
  });

  for (const route of routes) {
    console.log(`\nTesting route: ${route}`);
    try {
      await page.goto(baseUrl + route, { waitUntil: 'networkidle', timeout: 10000 });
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
})();
