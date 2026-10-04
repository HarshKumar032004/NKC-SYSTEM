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

  console.log('Checking for Load More button...');
  const loadMoreBtn = await page.$('text="Load more"');
  if (loadMoreBtn) {
    console.log('Load More button is visible. Clicking it...');
    await loadMoreBtn.click();
    await page.waitForTimeout(2000);
  } else {
    console.log('Load More button not present, maybe only 1 page of data.');
  }

  // Type in the search input
  await page.fill('input[placeholder*="Search"]', 'John');
  await page.waitForTimeout(1000);
  
  const loadMoreAfterSearch = await page.$('text="Load more"');
  console.log('Load More after search present?', !!loadMoreAfterSearch);

  console.log('Errors:', errors);
  if (errors.length > 0) {
    process.exit(1);
  }

  await browser.close();
})();
