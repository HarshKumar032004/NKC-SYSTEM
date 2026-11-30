import { FullConfig } from '@playwright/test';
import { execSync } from 'child_process';
import { resolve } from 'path';

async function globalSetup(config: FullConfig) {
  console.log('--- E2E Global Setup ---');
  
  const rootDir = resolve(__dirname, '../../..');
  
  console.log('Starting dedicated Docker PostgreSQL for E2E tests...');
  try {
    execSync('docker compose -f docker-compose.test.yml up -d --wait', {
      cwd: rootDir,
      stdio: 'inherit'
    });
  } catch (err) {
    console.error('Failed to start Docker PostgreSQL. Aborting.', err);
    process.exit(1);
  }

  // Ensure we are using the test database exclusively
  require('dotenv').config({ path: resolve(rootDir, 'apps/frontend/.env.test') });
  const testDbUrl = process.env.DATABASE_URL;
  const testDirectUrl = process.env.DIRECT_URL || testDbUrl;
  if (!testDbUrl || (!testDbUrl.includes('localhost') && !testDbUrl.includes('127.0.0.1'))) {
    console.error('Invalid test DATABASE_URL in .env.test. Aborting to protect production.');
    process.exit(1);
  }
  if (!testDirectUrl || (!testDirectUrl.includes('localhost') && !testDirectUrl.includes('127.0.0.1'))) {
    console.error('Invalid test DIRECT_URL in .env.test. Aborting to protect production.');
    process.exit(1);
  }
  
  process.env.DATABASE_URL = testDbUrl;
  process.env.DIRECT_URL = testDirectUrl; // Pin migration-owner connection locally, preventing Supabase DIRECT_URL fallback
  
  try {
    console.log('Running Prisma schema push on test database...');
    // Push schema to the test database safely (no accept-data-loss since it is a fresh DB)
    execSync('npx prisma db push --skip-generate', {
      cwd: resolve(rootDir, 'apps/backend'),
      env: { ...process.env },
      stdio: 'inherit'
    });
    
    console.log('Seeding test database...');
    execSync('npx tsx prisma/seed.ts', {
      cwd: resolve(rootDir, 'apps/backend'),
      env: { ...process.env },
      stdio: 'inherit'
    });
    
    console.log('Test database is ready.');
  } catch (error) {
    console.error('Failed to setup test database:', error);
    // Cleanup only if KEEP_TEST_DB is explicitly false
    if (process.env.KEEP_TEST_DB === 'false') {
      execSync('docker compose -f docker-compose.test.yml down -v', { cwd: rootDir, stdio: 'inherit' });
    }
    throw error;
  }
}

export default globalSetup;
