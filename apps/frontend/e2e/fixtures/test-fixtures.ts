import { execSync } from 'child_process';
import { resolve } from 'path';

export const FIXTURE_DATA = {
  BRANCH_MAIN_ID: '9005f29a-cc72-45cc-850c-85aa99b75117',
  BRANCH_NORTH_ID: 'f0000000-0000-4000-b000-000000000001',
  BRANCH_NORTH_CODE: 'NKC-NORTH',
  BRANCH_NORTH_NAME: 'NKC North Campus',
  COURSE_NORTH_ID: 'c0000000-0000-4000-b000-000000000001',
  BATCH_NORTH_ID: 'a0000000-0000-4000-b000-000000000001',
  STUDENT_NORTH_ID: 'e0000000-0000-4000-b000-000000000001',
  STUDENT_NORTH_NAME: 'Dev Sharma',
  BATCH_MAIN_2_ID: 'a0000000-0000-4000-a000-000000000002',
  BATCH_MAIN_2_NAME: 'CLS-07-2025-B',
  STUDENT_LIFECYCLE_ID: 'e0000000-0000-4000-a000-000000000099',
  STUDENT_LIFECYCLE_NAME: 'Rohan Verma',
  GUARDIAN_LIFECYCLE_ID: 'c0000000-0000-4000-a000-000000000099',
  GUARDIAN_LIFECYCLE_PHONE: '+91-9811234567',
  ENROLLMENT_LIFECYCLE_ID: 'e0000000-0000-4000-e000-000000000099',
  INVOICE_LIFECYCLE_ID: 'd0000000-0000-4000-a000-000000000099',
};

const backendDir = resolve(__dirname, '../../../../apps/backend');

export function ensureE2EFixtures(): void {
  try {
    execSync('npx tsx prisma/e2e-fixtures.ts --setup', {
      cwd: backendDir,
      env: { ...process.env },
      stdio: 'inherit',
    });
  } catch (error) {
    console.error('Failed to setup E2E fixtures:', error);
    throw error;
  }
}

export function cleanE2EFixtures(): void {
  try {
    execSync('npx tsx prisma/e2e-fixtures.ts --teardown', {
      cwd: backendDir,
      env: { ...process.env },
      stdio: 'inherit',
    });
  } catch (error) {
    console.warn('Warning during E2E fixture cleanup:', error);
  }
}
