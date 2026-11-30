import { FullConfig } from '@playwright/test';
import { execSync } from 'child_process';
import { resolve } from 'path';

async function globalTeardown(config: FullConfig) {
  console.log('--- E2E Global Teardown ---');
  if (process.env.KEEP_TEST_DB !== 'false') {
    console.log('KEEP_TEST_DB is enabled (default). Skipping container removal to preserve local test database.');
    return;
  }
  const rootDir = resolve(__dirname, '../../..');
  
  try {
    console.log('Stopping and removing Docker PostgreSQL test container...');
    execSync('docker compose -f docker-compose.test.yml down -v', {
      cwd: rootDir,
      stdio: 'inherit'
    });
    console.log('Teardown complete.');
  } catch (error) {
    console.error('Failed to tear down test database container:', error);
  }
}

export default globalTeardown;
