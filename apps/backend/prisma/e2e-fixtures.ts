import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  datasources: {
    db: { url: process.env.DIRECT_URL || process.env.DATABASE_URL },
  },
});

export const FIXTURE_IDS = {
  BRANCH_NORTH_ID: 'f0000000-0000-4000-b000-000000000001',
  BRANCH_NORTH_CODE: 'NKC-NORTH',
  BRANCH_NORTH_NAME: 'NKC North Campus',
  COURSE_NORTH_ID: 'c0000000-0000-4000-b000-000000000001',
  BATCH_NORTH_ID: 'a0000000-0000-4000-b000-000000000001',
  STUDENT_NORTH_ID: 'e0000000-0000-4000-b000-000000000001',
  BATCH_MAIN_2_ID: 'a0000000-0000-4000-a000-000000000002',
  STUDENT_LIFECYCLE_ID: 'e0000000-0000-4000-a000-000000000099',
  GUARDIAN_LIFECYCLE_ID: 'c0000000-0000-4000-a000-000000000099',
  ENROLLMENT_LIFECYCLE_ID: 'e0000000-0000-4000-e000-000000000099',
  INVOICE_LIFECYCLE_ID: 'd0000000-0000-4000-a000-000000000099',
  STRUCTURE_LIFECYCLE_ID: 'd0000000-0000-4000-b000-000000000099',
  INSTALLMENT_LIFECYCLE_ID: 'd0000000-0000-4000-c000-000000000099',
};

function assertTestDatabase() {
  const dbUrl = process.env.DATABASE_URL || '';
  const isTestDb = dbUrl.includes('nkc_test');
  const isLocal = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
  if (!isTestDb || !isLocal) {
    throw new Error(
      `CRITICAL SAFETY GUARD: E2E fixtures can ONLY run against local test database (nkc_test). Blocked execution against: ${dbUrl}`
    );
  }
}

export async function setupFixtures() {
  assertTestDatabase();
  console.log('🔧 [E2E Fixtures] Setting up dedicated test fixtures...');

  const mainBranch = await prisma.branch.findUniqueOrThrow({
    where: { code: 'NKC-MAIN' },
  });

  // 1. Secondary Branch (named lexicographically after 'NKC Main Campus' to preserve branches[0] order)
  await prisma.branch.upsert({
    where: { code: FIXTURE_IDS.BRANCH_NORTH_CODE },
    update: { name: FIXTURE_IDS.BRANCH_NORTH_NAME, isActive: true },
    create: {
      id: FIXTURE_IDS.BRANCH_NORTH_ID,
      code: FIXTURE_IDS.BRANCH_NORTH_CODE,
      name: FIXTURE_IDS.BRANCH_NORTH_NAME,
      address: '456 Science Park, Tech City, KN 400002',
      contactPhone: '+91-9800000002',
      email: 'admin.north@nkc.edu.in',
      hostelFee: 45000,
      messFee: 28000,
      isActive: true,
      settings: {
        academicYear: '2025-2026',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
      },
    },
  });

  // 2. Course & Batch in North Campus
  await prisma.course.upsert({
    where: {
      branchId_code: {
        branchId: FIXTURE_IDS.BRANCH_NORTH_ID,
        code: 'CLS-08',
      },
    },
    update: { isActive: true },
    create: {
      id: FIXTURE_IDS.COURSE_NORTH_ID,
      branchId: FIXTURE_IDS.BRANCH_NORTH_ID,
      code: 'CLS-08',
      name: 'Class 8th',
      credits: 120,
      semester: 1,
      baseFee: 45000,
      isActive: true,
    },
  });

  await prisma.batch.upsert({
    where: { id: FIXTURE_IDS.BATCH_NORTH_ID },
    update: { isActive: true },
    create: {
      id: FIXTURE_IDS.BATCH_NORTH_ID,
      courseId: FIXTURE_IDS.COURSE_NORTH_ID,
      branchId: FIXTURE_IDS.BRANCH_NORTH_ID,
      name: 'CLS-08-2025-A',
      capacity: 60,
      startDate: new Date('2025-07-01'),
      endDate: new Date('2026-04-30'),
      isActive: true,
    },
  });

  // 3. Student in North Campus
  await prisma.student.upsert({
    where: { enrollmentNumber: 'NKC-NORTH-0001' },
    update: { branchId: FIXTURE_IDS.BRANCH_NORTH_ID, deletedAt: null },
    create: {
      id: FIXTURE_IDS.STUDENT_NORTH_ID,
      enrollmentNumber: 'NKC-NORTH-0001',
      firstName: 'Dev',
      lastName: 'Sharma',
      dob: new Date('2006-05-20'),
      gender: 'MALE',
      branchId: FIXTURE_IDS.BRANCH_NORTH_ID,
      status: 'ENROLLED',
      address: '77 North Extension, Tech City',
    },
  });

  // 4. Second batch under course CLS-07 in Main Campus
  const mainCourse = await prisma.course.findFirstOrThrow({
    where: { branchId: mainBranch.id, code: 'CLS-07' },
  });

  await prisma.batch.upsert({
    where: { id: FIXTURE_IDS.BATCH_MAIN_2_ID },
    update: { isActive: true },
    create: {
      id: FIXTURE_IDS.BATCH_MAIN_2_ID,
      courseId: mainCourse.id,
      branchId: mainBranch.id,
      name: 'CLS-07-2025-B',
      capacity: 60,
      startDate: new Date('2025-07-01'),
      endDate: new Date('2026-04-30'),
      isActive: true,
    },
  });

  // 5. Dedicated Student for Lifecycle Transitions in Main Campus
  const rohan = await prisma.student.upsert({
    where: { enrollmentNumber: 'NKC-TEST-0099' },
    update: { status: 'ENROLLED', deletedAt: null },
    create: {
      id: FIXTURE_IDS.STUDENT_LIFECYCLE_ID,
      enrollmentNumber: 'NKC-TEST-0099',
      firstName: 'Rohan',
      lastName: 'Verma',
      dob: new Date('2007-08-10'),
      gender: 'MALE',
      branchId: mainBranch.id,
      status: 'ENROLLED',
      address: '12 Rose Lane, Knowledge City',
    },
  });

  await prisma.guardian.upsert({
    where: { id: FIXTURE_IDS.GUARDIAN_LIFECYCLE_ID },
    update: { phone: '+91-9811234567' },
    create: {
      id: FIXTURE_IDS.GUARDIAN_LIFECYCLE_ID,
      studentId: rohan.id,
      name: 'Vikram Verma',
      relationship: 'Father',
      phone: '+91-9811234567',
      email: 'vikram.verma@email.com',
      isPrimary: true,
    },
  });

  // Initial active enrollment in Batch A
  const batchA = await prisma.batch.findUniqueOrThrow({
    where: { id: 'a0000000-0000-4000-a000-000000000001' },
  });

  await prisma.enrollment.upsert({
    where: {
      studentId_batchId: {
        studentId: rohan.id,
        batchId: batchA.id,
      },
    },
    update: { status: 'ACTIVE', deletedAt: null },
    create: {
      id: FIXTURE_IDS.ENROLLMENT_LIFECYCLE_ID,
      studentId: rohan.id,
      batchId: batchA.id,
      status: 'ACTIVE',
    },
  });

  // Dedicated Fee Invoice for Immutability Verification
  await prisma.feeInvoice.upsert({
    where: { invoiceNo: 'INV-TEST-0099' },
    update: { status: 'PENDING' },
    create: {
      id: FIXTURE_IDS.INVOICE_LIFECYCLE_ID,
      studentId: rohan.id,
      invoiceNo: 'INV-TEST-0099',
      amount: 500.0,
      status: 'PENDING',
      dueDate: new Date('2026-11-01'),
      description: 'Term 1 Tuition Fee',
    },
  });

  // Dedicated Fee Structure and Installment for Immutability Verification
  await prisma.feeStructure.upsert({
    where: { id: FIXTURE_IDS.STRUCTURE_LIFECYCLE_ID },
    update: { totalAmount: 50000 },
    create: {
      id: FIXTURE_IDS.STRUCTURE_LIFECYCLE_ID,
      branchId: mainBranch.id,
      name: 'Term 1 Tuition Structure',
      totalAmount: 50000,
    },
  });

  await prisma.feeInstallment.upsert({
    where: { id: FIXTURE_IDS.INSTALLMENT_LIFECYCLE_ID },
    update: { amountDue: 50000, status: 'PENDING' },
    create: {
      id: FIXTURE_IDS.INSTALLMENT_LIFECYCLE_ID,
      studentId: rohan.id,
      feeStructureId: FIXTURE_IDS.STRUCTURE_LIFECYCLE_ID,
      amountDue: 50000,
      dueDate: new Date('2026-11-01'),
      status: 'PENDING',
    },
  });

  console.log('✅ [E2E Fixtures] Dedicated fixtures successfully created/updated.');
}

export async function teardownFixtures() {
  assertTestDatabase();
  console.log('🧹 [E2E Fixtures] Cleaning up dedicated test fixtures by specific IDs...');

  try {
    await prisma.feeInstallment.deleteMany({
      where: { id: FIXTURE_IDS.INSTALLMENT_LIFECYCLE_ID },
    });
    await prisma.feeStructure.deleteMany({
      where: { id: FIXTURE_IDS.STRUCTURE_LIFECYCLE_ID },
    });
    await prisma.feeInvoice.deleteMany({
      where: { id: FIXTURE_IDS.INVOICE_LIFECYCLE_ID },
    });
    await prisma.enrollment.deleteMany({
      where: { studentId: FIXTURE_IDS.STUDENT_LIFECYCLE_ID },
    });
    await prisma.guardian.deleteMany({
      where: { id: FIXTURE_IDS.GUARDIAN_LIFECYCLE_ID },
    });
    await prisma.student.deleteMany({
      where: { id: FIXTURE_IDS.STUDENT_LIFECYCLE_ID },
    });
    await prisma.batch.deleteMany({
      where: { id: FIXTURE_IDS.BATCH_MAIN_2_ID },
    });
    await prisma.feeInstallment.deleteMany({
      where: { student: { firstName: { startsWith: 'HostelStudent' } } },
    });
    await prisma.enrollment.deleteMany({
      where: { student: { firstName: { startsWith: 'HostelStudent' } } },
    });
    await prisma.guardian.deleteMany({
      where: { student: { firstName: { startsWith: 'HostelStudent' } } },
    });
    await prisma.student.deleteMany({
      where: { firstName: { startsWith: 'HostelStudent' } },
    });
    await prisma.student.deleteMany({
      where: { id: FIXTURE_IDS.STUDENT_NORTH_ID },
    });
    await prisma.batch.deleteMany({
      where: { id: FIXTURE_IDS.BATCH_NORTH_ID },
    });
    await prisma.course.deleteMany({
      where: { id: FIXTURE_IDS.COURSE_NORTH_ID },
    });
    await prisma.branch.deleteMany({
      where: { id: FIXTURE_IDS.BRANCH_NORTH_ID },
    });
    console.log('✅ [E2E Fixtures] Targeted cleanup complete.');
  } catch (error) {
    console.warn('⚠️ [E2E Fixtures] Warning during targeted cleanup:', error);
  } finally {
    await prisma.$disconnect();
  }
}

// Support CLI invocation (npx tsx prisma/e2e-fixtures.ts [--setup|--teardown])
if (require.main === module) {
  const arg = process.argv[2];
  if (arg === '--teardown') {
    teardownFixtures()
      .then(() => process.exit(0))
      .catch((e) => {
        console.error(e);
        process.exit(1);
      });
  } else {
    setupFixtures()
      .then(() => process.exit(0))
      .catch((e) => {
        console.error(e);
        process.exit(1);
      });
  }
}
