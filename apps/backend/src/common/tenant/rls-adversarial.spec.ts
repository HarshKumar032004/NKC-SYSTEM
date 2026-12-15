import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { FIXTURE_IDS } from '../../../prisma/e2e-fixtures';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantAls } from './tenant.context';
import { CaslAbilityFactory } from '../../casl/casl-ability.factory';
import { Action } from '../../casl/action.enum';
import { UtrValidationService } from '../finance/utr-validation.service';
import { CashLedgerService } from '../../modules/cash-ledger/cash-ledger.service';
import { BranchesService } from '../../modules/branches/branches.service';
import { StudentsService } from '../../modules/students/students.service';
import { AuditService } from '../../modules/audit/audit.service';
import { AuditListener } from '../../modules/audit/audit.listener';
import { InventoryService } from '../../modules/operations/inventory.service';
import { InventoryCategory, InventoryIssueType, PaymentMethod } from '@prisma/client';
import { AuthService } from '../../auth/auth.service';
import { StudentsRecordsService } from '../../modules/students/students-records.service';
import { FeesService } from '../../modules/fees/fees.service';
import { AdmissionsService } from '../../modules/admissions/admissions.service';
import { BankAccountsService } from '../../modules/bank-accounts/bank-accounts.service';
import { MaintenanceService } from '../../modules/maintenance/maintenance.service';
import { ExamsService } from '../../modules/exams/exams.service';
import { ReportsService } from '../../modules/reports/reports.service';
import { WhatsappService } from '../../modules/whatsapp/whatsapp.service';
import { WhatsappProcessor } from '../../modules/whatsapp/whatsapp.processor';
import { UsersService } from '../../modules/users/users.service';
import { generateStaffPassword } from '@nkc/shared-types';
import { ExpenseCategory, ExpensePaymentStatus, ExamStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';

// Authenticate directly as the non-superuser, unprivileged runtime role nkc_app
const APP_DATABASE_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://nkc_app:test_nkc_app_secret@127.0.0.1:5432/nkc_test?schema=public';

describe('PostgreSQL RLS Adversarial Test Suite (Role: nkc_app)', () => {
  let prisma: PrismaClient;
  let prismaService: PrismaService;
  const MAIN_BRANCH_ID = '9005f29a-cc72-45cc-850c-85aa99b75117';
  const NORTH_BRANCH_ID = FIXTURE_IDS.BRANCH_NORTH_ID;

  const runTestCleanup = async (fn: (tx: any) => Promise<void>) =>
    tenantAls.run({ bypassRls: true, requestId: `cleanup-${Date.now()}` }, async () =>
      prismaService.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT set_config('app.allow_test_cleanup', 'true', true)`;
        await fn(tx);
      }),
    );

  before(async () => {
    // Ensure DATABASE_URL is explicitly pointing to the unprivileged test database
    process.env.DATABASE_URL = APP_DATABASE_URL;

    prisma = new PrismaClient({
      datasources: {
        db: { url: APP_DATABASE_URL },
      },
    });
    await prisma.$connect();

    prismaService = new PrismaService();
    await prismaService.$connect();

    // Safe test-database guard: verify database name contains 'test'
    const [dbMeta] = (await prisma.$queryRaw`SELECT current_database() as db`) as any[];
    assert.ok(
      typeof dbMeta?.db === 'string' && dbMeta.db.includes('test'),
      `Safety guard: current_database must be a test database, got: ${dbMeta?.db}`,
    );

    // Verify session user is genuine nkc_app
    const [who] = (await prisma.$queryRaw`SELECT current_user, session_user`) as any[];
    assert.strictEqual(who.current_user, 'nkc_app', 'Must execute as nkc_app role');
    assert.strictEqual(who.session_user, 'nkc_app', 'Session user must be nkc_app');

    // Verify nkc_app is NOSUPERUSER NOBYPASSRLS NOCREATEROLE
    const [roleMeta] = (await prisma.$queryRaw`
      SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = 'nkc_app'
    `) as any[];
    assert.strictEqual(roleMeta.rolsuper, false, 'nkc_app must NOT be a superuser');
    assert.strictEqual(roleMeta.rolbypassrls, false, 'nkc_app must NOT have BYPASSRLS');
    assert.strictEqual(roleMeta.rolcreaterole, false, 'nkc_app must NOT have CREATEROLE');
  });

  after(async () => {
    await prisma.$disconnect();
    await prismaService.$disconnect();
  });

  it('ADV-01: Fail-closed on missing/empty tenant context', async () => {
    // Queries executed with no app.current_branch_id or app.bypass_rls
    const studentCount = await prisma.student.count();
    assert.strictEqual(studentCount, 0, 'Students query must return 0 rows when context is absent');

    const branchCount = await prisma.branch.count();
    assert.strictEqual(branchCount, 0, 'Branches query must return 0 rows when context is absent');

    const courseCount = await prisma.course.count();
    assert.strictEqual(courseCount, 0, 'Courses query must return 0 rows when context is absent');

    const batchCount = await prisma.batch.count();
    assert.strictEqual(batchCount, 0, 'Batches query must return 0 rows when context is absent');

    const enrollmentCount = await prisma.enrollment.count();
    assert.strictEqual(enrollmentCount, 0, 'Enrollments query must return 0 rows when context is absent');
  });

  it('ADV-02: Direct cross-branch read isolation', async () => {
    // 1. In Branch North context, search for Rohan Verma (in Main Branch)
    const northResult = await prisma.$transaction([
      prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
      prisma.student.findUnique({
        where: { id: FIXTURE_IDS.STUDENT_LIFECYCLE_ID },
      }),
    ]);
    assert.strictEqual(northResult[1], null, 'Branch North context must NOT see Main Branch student');

    // 2. In Branch Main context, search for Rohan Verma
    const mainResult = await prisma.$transaction([
      prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`,
      prisma.student.findUnique({
        where: { id: FIXTURE_IDS.STUDENT_LIFECYCLE_ID },
      }),
    ]);
    assert.notStrictEqual(mainResult[1], null, 'Branch Main context must find Rohan Verma');
    assert.strictEqual((mainResult[1] as any).firstName, 'Rohan');

    // 3. In Branch North context, search for Dev Sharma (in North Branch)
    const devResult = await prisma.$transaction([
      prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
      prisma.student.findUnique({
        where: { id: FIXTURE_IDS.STUDENT_NORTH_ID },
      }),
    ]);
    assert.notStrictEqual(devResult[1], null, 'Branch North context must find Dev Sharma');
    assert.strictEqual((devResult[1] as any).firstName, 'Dev');
  });

  it('ADV-03: Direct cross-branch insert prevention (WITH CHECK violation)', async () => {
    // In Branch North context, attempt to insert a student into Main Branch
    let threwRlsError = false;
    try {
      await prisma.$transaction([
        prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
        prisma.student.create({
          data: {
            enrollmentNumber: 'NKC-ADV-0001',
            firstName: 'Attacker',
            lastName: 'CrossBranch',
            dob: new Date('2005-01-01'),
            gender: 'MALE',
            branchId: MAIN_BRANCH_ID, // Alien branch!
            status: 'ENROLLED',
            paymentType: 'LUMP_SUM',
            updatedAt: new Date(),
          },
        }),
      ]);
    } catch (error: any) {
      threwRlsError = true;
      assert.match(
        error.message,
        /violates row-level security policy for table (?:\\"|")?students(?:\\"|")?/i,
        'Must fail with RLS WITH CHECK policy violation',
      );
    }
    assert.strictEqual(threwRlsError, true, 'Cross-branch insert must be rejected by PostgreSQL RLS');
  });

  it('ADV-04: Branch hopping update attack prevention (WITH CHECK violation)', async () => {
    // In Branch North context, attempt to change Dev Sharma branchId to Main Branch
    let threwRlsError = false;
    try {
      await prisma.$transaction([
        prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
        prisma.student.update({
          where: { id: FIXTURE_IDS.STUDENT_NORTH_ID },
          data: {
            branchId: MAIN_BRANCH_ID, // Attempt to transfer branch
            updatedAt: new Date(),
          },
        }),
      ]);
    } catch (error: any) {
      threwRlsError = true;
      assert.match(
        error.message,
        /violates row-level security policy for table (?:\\"|")?students(?:\\"|")?/i,
        'Branch transfer must fail with RLS WITH CHECK violation',
      );
    }
    assert.strictEqual(threwRlsError, true, 'Branch hopping update must be rejected by PostgreSQL RLS');
  });

  it('ADV-05: Alien row update hijack prevention (USING clause hides record)', async () => {
    // In Branch North context, attempt to update Main Branch student's address
    let errorOrNotFound = false;
    try {
      await prisma.$transaction([
        prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
        prisma.student.update({
          where: { id: FIXTURE_IDS.STUDENT_LIFECYCLE_ID },
          data: {
            address: 'Hacked Address',
            updatedAt: new Date(),
          },
        }),
      ]);
    } catch (error: any) {
      errorOrNotFound = true;
      // Prisma throws Record to update not found (P2025) because RLS filtered it out
      assert.match(
        error.message,
        /No record was found for an update|Record to update not found|P2025/i,
      );
    }
    assert.strictEqual(errorOrNotFound, true, 'Alien row update must fail because row is invisible');
  });

  it('ADV-06: Cross-branch foreign-key stitching prevention (Multi-parent junction)', async () => {
    // Attempt to link Dev Sharma (North) to Batch Main 2 (Main)
    // 1. In North context:
    let northAttemptFailed = false;
    try {
      await prisma.$transaction([
        prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${NORTH_BRANCH_ID}, true)`,
        prisma.enrollment.create({
          data: {
            studentId: FIXTURE_IDS.STUDENT_NORTH_ID, // North student
            batchId: FIXTURE_IDS.BATCH_MAIN_2_ID, // Main batch
            status: 'ACTIVE',
          },
        }),
      ]);
    } catch (error: any) {
      northAttemptFailed = true;
      assert.match(
        error.message,
        /violates row-level security policy for table (?:\\"|")?enrollments(?:\\"|")?/i,
        'Enrollment multi-parent stitching must fail in North context',
      );
    }
    assert.strictEqual(northAttemptFailed, true, 'Cross-branch enrollment stitching must fail');

    // 2. In Main context:
    let mainAttemptFailed = false;
    try {
      await prisma.$transaction([
        prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`,
        prisma.enrollment.create({
          data: {
            studentId: FIXTURE_IDS.STUDENT_NORTH_ID, // North student
            batchId: FIXTURE_IDS.BATCH_MAIN_2_ID, // Main batch
            status: 'ACTIVE',
          },
        }),
      ]);
    } catch (error: any) {
      mainAttemptFailed = true;
      assert.match(
        error.message,
        /violates row-level security policy for table (?:\\"|")?enrollments(?:\\"|")?/i,
        'Enrollment multi-parent stitching must fail in Main context',
      );
    }
    assert.strictEqual(mainAttemptFailed, true, 'Cross-branch enrollment stitching must fail');
  });

  it('ADV-07: Soft-delete immutability & safe reactivation under RLS', async () => {
    // In Main Branch context, soft-delete Rohan's enrollment, verify visibility, and reactivate
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`;

      // Soft-delete
      const updated = await tx.enrollment.update({
        where: { id: FIXTURE_IDS.ENROLLMENT_LIFECYCLE_ID },
        data: {
          deletedAt: new Date(),
          status: 'DROPPED',
        },
      });
      assert.strictEqual(updated.status, 'DROPPED');
      assert.notStrictEqual(updated.deletedAt, null);

      // Verify row is still accessible to active branch queries for reactivation lookup
      const found = await tx.enrollment.findUnique({
        where: { id: FIXTURE_IDS.ENROLLMENT_LIFECYCLE_ID },
      });
      assert.notStrictEqual(found, null);

      // Safe reactivation
      const reactivated = await tx.enrollment.update({
        where: { id: FIXTURE_IDS.ENROLLMENT_LIFECYCLE_ID },
        data: {
          deletedAt: null,
          status: 'ACTIVE',
        },
      });
      assert.strictEqual(reactivated.status, 'ACTIVE');
      assert.strictEqual(reactivated.deletedAt, null);

      return reactivated;
    });

    assert.strictEqual(result.status, 'ACTIVE');
  });

  it('ADV-08: Direct SQL session bypass behavior', async () => {
    // In nkc_app session, setting app.bypass_rls = 'true' enables global reads
    const bypassResult = await prisma.$transaction([
      prisma.$queryRaw`SELECT set_config('app.bypass_rls', 'true', true)`,
      prisma.student.count(),
    ]);
    assert.ok(
      (bypassResult[1] as number) > 1,
      'When bypass_rls is true, global student count is returned',
    );

    // After transaction finishes, verify fail-closed immediately returns
    const countAfter = await prisma.student.count();
    assert.strictEqual(countAfter, 0, 'Outside bypass transaction, count immediately resets to 0');
  });

  it('ADV-09: Connection / transaction context isolation (Pool Reset)', async () => {
    // Tx 1: Set context to Main and query
    await prisma.$transaction([
      prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`,
      prisma.student.findMany({ select: { id: true }, take: 5 }),
    ]);

    // Tx 2: Run query on the same client pool with NO context
    const cleanCount = await prisma.student.count();
    assert.strictEqual(cleanCount, 0, 'No context leak across pooled connections');
  });

  it('ADV-10: Cross-exam subject stitching defense', async () => {
    // In Main Branch context, verify that inserting exam results requires subject to match exam
    const mainExam = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`;
      return tx.exam.findFirst({
        where: { branchId: MAIN_BRANCH_ID },
        include: { subjects: true },
      });
    });

    if (mainExam && mainExam.subjects.length > 0) {
      // Create a foreign dummy UUID for subject_id
      const fakeSubjectId = 'e0000000-0000-4000-e000-999999999999';
      let examResultFailed = false;
      try {
        await prisma.$transaction([
          prisma.$queryRaw`SELECT set_config('app.current_branch_id', ${MAIN_BRANCH_ID}, true)`,
          prisma.examResult.create({
            data: {
              examId: mainExam.id,
              studentId: FIXTURE_IDS.STUDENT_LIFECYCLE_ID,
              subjectId: fakeSubjectId,
              marksObtained: 85,
              updatedAt: new Date(),
            },
          }),
        ]);
      } catch (error: any) {
        examResultFailed = true;
        // Either RLS or FK constraint fails because subject does not belong to exam
        assert.ok(error);
      }
      assert.strictEqual(examResultFailed, true, 'Stitched exam subject must be rejected');
    }
  });

  it('ADV-11: SuperAdmin branch existence lookup under real PostgreSQL RLS', async () => {
    // 1. Valid active branch lookup using tenantAls with requested branch ID and bypassRls: false
    // Verifies the exact PrismaService.$extends and transaction hook behavior
    const validBranch = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv11-1' },
      async () => {
        return prismaService.branch.findFirst({
          where: { id: MAIN_BRANCH_ID, isActive: true },
          select: { id: true, name: true, code: true, isActive: true },
        });
      },
    );
    assert.notStrictEqual(validBranch, null, 'Valid active branch must be returned under tenant context');
    assert.strictEqual(validBranch?.id, MAIN_BRANCH_ID);
    assert.strictEqual(validBranch?.isActive, true);

    // 2. Non-existent branch lookup fails to find any row
    const nonExistentBranchId = '00000000-0000-4000-a000-000000000000';
    const nonExistentBranch = await tenantAls.run(
      { branchId: nonExistentBranchId, bypassRls: false, requestId: 'req-adv11-2' },
      async () => {
        return prismaService.branch.findFirst({
          where: { id: nonExistentBranchId, isActive: true },
          select: { id: true, name: true, code: true, isActive: true },
        });
      },
    );
    assert.strictEqual(nonExistentBranch, null, 'Non-existent branch must return null');

    // 3. Cross-branch probing: setting context to Branch Main, but querying for Branch North
    // PostgreSQL RLS policy on branches enforces (id = current_setting('app.current_branch_id')::uuid)
    // Therefore, querying North Branch while context is Main Branch MUST return null
    const crossBranchProbe = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv11-3' },
      async () => {
        return prismaService.branch.findFirst({
          where: { id: NORTH_BRANCH_ID, isActive: true },
          select: { id: true, name: true, code: true, isActive: true },
        });
      },
    );
    assert.strictEqual(crossBranchProbe, null, 'Cross-branch probe must return null under RLS');

    // 4. Outside tenant context, query fail-closes (zero rows visible)
    const contextFreeBranch = await prismaService.branch.findFirst({
      where: { id: MAIN_BRANCH_ID },
    });
    assert.strictEqual(contextFreeBranch, null, 'Branch query outside tenant context must return null');
  });

  it('ADV-12: Concurrent Branch A and Branch B database transaction isolation', async () => {
    // Execute multiple interleaved queries concurrently across Branch Main and Branch North
    const concurrencyFactor = 10;
    const tasks = Array.from({ length: concurrencyFactor * 2 }, (_, i) => {
      const isMain = i % 2 === 0;
      const targetBranchId = isMain ? MAIN_BRANCH_ID : NORTH_BRANCH_ID;

      return tenantAls.run(
        { branchId: targetBranchId, bypassRls: false, requestId: `req-adv12-${i}` },
        async () => {
          const students = await prismaService.student.findMany({
            select: { id: true, branchId: true },
            take: 20,
          });
          return { targetBranchId, students };
        },
      );
    });

    const results = await Promise.all(tasks);

    // Verify every single task preserved strict tenant isolation without contamination
    for (const { targetBranchId, students } of results) {
      assert.ok(students.length > 0, `Expected students for branch ${targetBranchId}`);
      for (const s of students) {
        assert.strictEqual(
          s.branchId,
          targetBranchId,
          `Student ${s.id} branchId ${s.branchId} must match transaction context ${targetBranchId}`,
        );
      }
    }

    // Verify disjoint sets between Main and North
    const mainStudentIds = new Set(
      results
        .filter((r) => r.targetBranchId === MAIN_BRANCH_ID)
        .flatMap((r) => r.students.map((s) => s.id)),
    );
    const northStudentIds = new Set(
      results
        .filter((r) => r.targetBranchId === NORTH_BRANCH_ID)
        .flatMap((r) => r.students.map((s) => s.id)),
    );

    assert.ok(mainStudentIds.size > 0, 'Must have found Main Branch students');
    assert.ok(northStudentIds.size > 0, 'Must have found North Branch students');

    for (const northId of northStudentIds) {
      assert.strictEqual(
        mainStudentIds.has(northId),
        false,
        `Main and North student sets must be disjoint (leaked: ${northId})`,
      );
    }

    // Verify clean connection pool afterwards: queries outside tenant context return 0
    const cleanStudentCount = await prismaService.student.count();
    assert.strictEqual(cleanStudentCount, 0, 'Clean pool after concurrent transactions must return 0');
  });

  it('ADV-13: Enforces strict PostgreSQL RLS isolation on academic_sessions as nkc_app', async () => {
    // 1. Verify RLS is enabled and FORCED on academic_sessions
    const [tbl] = (await prisma.$queryRaw`
      SELECT c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'academic_sessions'
    `) as any[];
    assert.strictEqual(tbl?.relrowsecurity, true, 'academic_sessions must have RLS enabled');
    assert.strictEqual(tbl?.relforcerowsecurity, true, 'academic_sessions must have FORCE ROW LEVEL SECURITY');

    // 2. Fail-closed outside tenant context
    const outsideSessions = await prismaService.academicSession.findMany();
    assert.strictEqual(outsideSessions.length, 0, 'academic_sessions must fail-closed outside tenant context');

    // 3. Branch isolation between MAIN_BRANCH_ID and NORTH_BRANCH_ID
    const mainSessions = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv13-main' },
      async () => prismaService.academicSession.findMany(),
    );
    assert.ok(mainSessions.length >= 1, 'Main branch must see its backfilled academic session(s)');
    assert.ok(
      mainSessions.every((s) => s.branchId === MAIN_BRANCH_ID),
      'Main tenant must only read its own academic_sessions',
    );

    const northSessions = await tenantAls.run(
      { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv13-north' },
      async () => prismaService.academicSession.findMany(),
    );
    assert.ok(northSessions.length >= 1, 'North branch must see its backfilled academic session(s)');
    assert.ok(
      northSessions.every((s) => s.branchId === NORTH_BRANCH_ID),
      'North tenant must only read its own academic_sessions',
    );

    // 4. Cross-branch insert prevention (WITH CHECK violation)
    await assert.rejects(
      async () =>
        tenantAls.run(
          { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv13-insert' },
          async () =>
            prismaService.academicSession.create({
              data: {
                branchId: NORTH_BRANCH_ID,
                name: '2029-30-ILLEGAL',
                startDate: new Date('2029-04-01T00:00:00.000Z'),
                endDate: new Date('2030-03-31T00:00:00.000Z'),
              },
            }),
        ),
      /row-level security/i,
      'Cross-branch INSERT into academic_sessions must fail WITH CHECK RLS policy',
    );
  });

  it('ADV-14: BranchesService creates a second branch and default 2026-27 academic session under nkc_app even when tenantAls holds an older branchId', async () => {
    const branchesService = new BranchesService(prismaService);
    const uniqueSuffix = Date.now().toString().slice(-6);
    const createdCode = `ADV-${uniqueSuffix}`;
    const createdName = `Adversarial Branch ${uniqueSuffix}`;
    let createdBranchId: string | undefined;

    try {
      const created = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv14-create' },
        async () =>
          await branchesService.create({
            name: createdName,
            code: createdCode,
            address: '99 Test Boulevard, Knowledge City',
            contactPhone: '+919876543210',
            hostelFee: 0,
            messFee: 0,
            isActive: true,
          }),
      );

      createdBranchId = created.id;
      assert.strictEqual(created.code, createdCode);
      assert.strictEqual(created.name, createdName);

      // Verify default 2026-27 AcademicSession was created and isolated inside the new branch
      const newBranchSessions = await tenantAls.run(
        { branchId: created.id, bypassRls: false, requestId: 'req-adv14-verify' },
        async () => await prismaService.academicSession.findMany({ where: { branchId: created.id } }),
      );
      assert.strictEqual(newBranchSessions.length, 1);
      assert.strictEqual(newBranchSessions[0].name, '2026-27');
      assert.strictEqual(newBranchSessions[0].isCurrent, true);
    } finally {
      if (createdBranchId) {
        await tenantAls.run(
          { branchId: undefined, bypassRls: true, requestId: 'req-adv14-cleanup' },
          async () => {
            await prismaService.academicSession.deleteMany({ where: { branchId: createdBranchId } });
            await prismaService.branch.deleteMany({ where: { id: createdBranchId } });
          },
        );
      }
    }
  });

  it('ADV-15: Sprint 2 Room metadata and Student extended fields honor strict PostgreSQL RLS isolation under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdRoomId: string | undefined;

    try {
      const room = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv15-room-create' },
        async () =>
          prismaService.room.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `ADV-Lab-${suffix}`,
              capacity: 30,
              roomType: 'COMPUTER_LAB',
              floor: '3rd Floor',
              building: 'Tech Wing',
              facilities: ['AC', 'Projector', 'WiFi'],
              description: 'RLS verified computer lab',
              isActive: true,
            },
          }),
      );

      createdRoomId = room.id;
      assert.strictEqual(room.roomType, 'COMPUTER_LAB');
      assert.deepStrictEqual(room.facilities, ['AC', 'Projector', 'WiFi']);

      // Branch B (NORTH_BRANCH_ID) must NEVER see Branch A's newly created room
      const visibleFromNorth = await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv15-room-north' },
        async () =>
          prismaService.room.findMany({
            where: { id: createdRoomId },
          }),
      );
      assert.strictEqual(visibleFromNorth.length, 0);

      // Cross-branch insert into rooms targeting NORTH while tenantAls is MAIN must trigger PostgreSQL RLS 42501
      await assert.rejects(
        () =>
          tenantAls.run(
            { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv15-room-hijack' },
            async () =>
              prismaService.room.create({
                data: {
                  branchId: NORTH_BRANCH_ID,
                  name: `Illegal-Room-${suffix}`,
                  capacity: 20,
                  roomType: 'CLASSROOM',
                },
              }),
          ),
        /row-level security/i,
      );
    } finally {
      if (createdRoomId) {
        await tenantAls.run(
          { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv15-cleanup' },
          async () => {
            await prismaService.room.deleteMany({ where: { id: createdRoomId } });
          },
        );
      }
    }
  });

  it('ADV-16: Sprint 3 InventoryIssuance table honors strict PostgreSQL RLS isolation under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdItemId: string | undefined;
    let createdIssuanceId: string | undefined;

    try {
      const result = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv16-create' },
        async () => {
          const staffUser = await prismaService.user.findFirst({
            where: { branchId: MAIN_BRANCH_ID },
            select: { id: true },
          });
          assert.ok(staffUser, 'Expected seeded staff user in MAIN_BRANCH_ID for RLS test');

          const item = await prismaService.inventoryItem.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `ADV-Workbook-${suffix}`,
              category: 'STUDY_MATERIAL',
              sku: `ADV-SKU-${suffix}`,
              stockQuantity: 25,
              minStockThreshold: 5,
              price: 35000,
              isStudentIssuable: true,
              isPaidForStudent: true,
              unit: 'pcs',
            },
          });

          const issuance = await prismaService.inventoryIssuance.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              itemId: item.id,
              issueType: 'INTERNAL_USE',
              quantity: 2,
              isPaid: false,
              unitPrice: 0,
              totalAmount: 0,
              issuedById: staffUser.id,
              recipientNote: 'RLS verification issuance',
            },
          });

          return { item, issuance, staffId: staffUser.id };
        },
      );

      createdItemId = result.item.id;
      createdIssuanceId = result.issuance.id;

      // Branch B (NORTH_BRANCH_ID) must NEVER see Branch A's inventory_issuances row
      const visibleFromNorth = await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv16-north-read' },
        async () =>
          prismaService.inventoryIssuance.findMany({
            where: { id: createdIssuanceId },
          }),
      );
      assert.strictEqual(visibleFromNorth.length, 0);

      // Cross-branch insert into inventory_issuances targeting NORTH while tenantAls is MAIN triggers RLS 42501
      await assert.rejects(
        () =>
          tenantAls.run(
            { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv16-hijack' },
            async () =>
              prismaService.inventoryIssuance.create({
                data: {
                  branchId: NORTH_BRANCH_ID,
                  itemId: createdItemId!,
                  issueType: 'INTERNAL_USE',
                  quantity: 1,
                  isPaid: false,
                  unitPrice: 0,
                  totalAmount: 0,
                  issuedById: result.staffId,
                },
              }),
          ),
        /row-level security/i,
      );
    } finally {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv16-cleanup' },
        async () => {
          if (createdIssuanceId) {
            await prismaService.inventoryIssuance.deleteMany({ where: { id: createdIssuanceId } });
          }
          if (createdItemId) {
            await prismaService.inventoryItem.deleteMany({ where: { id: createdItemId } });
          }
        },
      );
    }
  });

  it('ADV-17: Sprint 4 Employee & EmployeeDocument tables enforce strict PostgreSQL RLS isolation under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdEmpId: string | undefined;

    try {
      const emp = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv17-create' },
        async () => {
          const created = await prismaService.employee.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              employeeCode: `EMP-ADV-${suffix}`,
              firstName: 'Suresh',
              lastName: 'Yadav',
              category: 'GATE_GUARD',
              phone: '9876500001',
              baseSalary: 1500000,
            },
          });

          await prismaService.employeeDocument.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              employeeId: created.id,
              title: 'Aadhaar Copy',
              docType: 'ID_PROOF',
              fileName: 'aadhaar.pdf',
              fileKey: `r2/employees/${MAIN_BRANCH_ID}/${created.id}/documents/adv-${suffix}`,
              mimeType: 'application/pdf',
              sizeBytes: 12345,
            },
          });

          return created;
        },
      );

      createdEmpId = emp.id;

      // Branch B must never see Branch A employee or documents
      const [northEmpCount, northDocCount] = await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv17-north' },
        async () =>
          Promise.all([
            prismaService.employee.count({ where: { id: createdEmpId } }),
            prismaService.employeeDocument.count({ where: { employeeId: createdEmpId } }),
          ]),
      );

      assert.strictEqual(northEmpCount, 0);
      assert.strictEqual(northDocCount, 0);

      // Cross-branch insert triggers RLS 42501
      await assert.rejects(
        () =>
          tenantAls.run(
            { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv17-hijack' },
            async () =>
              prismaService.employee.create({
                data: {
                  branchId: NORTH_BRANCH_ID,
                  employeeCode: `EMP-HIJ-${suffix}`,
                  firstName: 'Intruder',
                  lastName: 'Test',
                  category: 'HELPER',
                  phone: '9000000000',
                  baseSalary: 1000,
                },
              }),
          ),
        /row-level security/i,
      );
    } finally {
      if (createdEmpId) {
        await tenantAls.run(
          { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv17-cleanup' },
          async () => {
            await prismaService.employeeDocument.deleteMany({ where: { employeeId: createdEmpId } });
            await prismaService.employee.deleteMany({ where: { id: createdEmpId } });
          },
        );
      }
    }
  });

  it('ADV-18: Sprint 4 InstituteSettings & AuditLog enforce branch RLS (BRANCH_ADMIN isolated vs SUPER_ADMIN bypass)', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdLogId: string | undefined;

    try {
      // Branch-scoped AuditLog in MAIN_BRANCH_ID
      const log = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv18-audit-create' },
        async () =>
          prismaService.auditLog.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              branchName: 'Main Branch',
              module: 'SETTINGS',
              action: 'UPDATE',
              entity: 'InstituteSettings',
              entityId: MAIN_BRANCH_ID,
              summary: `ADV-18 Test Audit ${suffix}`,
            },
          }),
      );
      createdLogId = log.id;

      // NORTH_BRANCH_ID (bypassRls=false) must see ZERO of MAIN_BRANCH_ID's audit logs or institute settings
      const [northLogs, northSettingsForMain] = await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv18-north-read' },
        async () =>
          Promise.all([
            prismaService.auditLog.findMany({ where: { id: createdLogId } }),
            prismaService.instituteSettings.findMany({ where: { branchId: MAIN_BRANCH_ID } }),
          ]),
      );
      assert.strictEqual(northLogs.length, 0);
      assert.strictEqual(northSettingsForMain.length, 0);

      // SUPER_ADMIN global bypass (bypassRls=true) can read across branches cleanly
      const globalLogs = await tenantAls.run(
        { bypassRls: true, requestId: 'req-adv18-global' },
        async () => prismaService.auditLog.findMany({ where: { id: createdLogId } }),
      );
      assert.strictEqual(globalLogs.length, 1);
      assert.strictEqual(globalLogs[0].branchId, MAIN_BRANCH_ID);
    } finally {
      if (createdLogId) {
        await runTestCleanup(async (tx) => {
          await tx.auditLog.deleteMany({ where: { id: createdLogId } });
        });
      }
    }
  });

  it('ADV-19: StudentsService.updateStatus WITHDRAWN -> ENROLLED and concurrent Promise.all tx succeed under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const studentsService = new StudentsService(
      prismaService,
      {} as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => 1, set: async () => 'OK', del: async () => 1 } as any,
      { emit: () => true } as any,
    );

    const adminUser = await prismaService.user.findFirst({
      where: { role: { name: 'SUPER_ADMIN' } },
      select: { id: true, branchId: true, email: true },
    });
    assert.ok(adminUser?.id, 'Seeded SUPER_ADMIN user must exist');

    let createdStudentId: string | undefined;
    try {
      const createdStudent = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv19-setup' },
        async () =>
          prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              enrollmentNumber: `ADV19-${suffix}`,
              firstName: 'Status',
              lastName: 'Transition',
              gender: 'MALE',
              dob: new Date('2008-05-15T00:00:00.000Z'),
              phone: `99999${suffix}`,
              email: `adv19.${suffix}@nkc.test`,
              status: 'ENROLLED',
            },
          }),
      );
      createdStudentId = createdStudent.id;

      // Verify concurrent Promise.all as FIRST operations inside interactive $transaction
      const concResult = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv19-conc' },
        async () =>
          prismaService.$transaction(async (tx: any) => {
            const [sList, bList] = await Promise.all([
              tx.student.findMany({ where: { id: createdStudentId } }),
              tx.branch.findMany({ select: { id: true } }),
            ]);
            return { sLen: sList.length, bIds: bList.map((b: any) => b.id) };
          }),
      );
      assert.strictEqual(concResult.sLen, 1);
      assert.deepStrictEqual(concResult.bIds, [MAIN_BRANCH_ID]);

      // SUPER_ADMIN context: branchId = MAIN_BRANCH_ID + bypassRls = true (as set by TenantInterceptor)
      const withdrawn = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv19-sa-withdraw' },
        async () =>
          studentsService.updateStatus(
            createdStudentId!,
            { status: 'WITHDRAWN', remarks: 'ADV-19 withdraw test' },
            MAIN_BRANCH_ID,
            adminUser as any,
          ),
      );
      assert.strictEqual(withdrawn.status, 'WITHDRAWN');

      // Re-enroll WITHDRAWN -> ENROLLED using BRANCH_ADMIN context (bypassRls: false) proving branch-scoped logAudit sets branchId cleanly
      const reEnrolled = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv19-ba-reenroll' },
        async () =>
          studentsService.updateStatus(
            createdStudentId!,
            { status: 'ENROLLED', remarks: 'ADV-19 re-enroll test' },
            MAIN_BRANCH_ID,
            adminUser as any,
          ),
      );
      assert.strictEqual(reEnrolled.status, 'ENROLLED');

      const auditRows = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv19-audit-check' },
        async () =>
          prismaService.auditLog.findMany({
            where: { entityId: createdStudentId!, module: 'STUDENTS' },
            orderBy: { createdAt: 'desc' },
          }),
      );
      assert.ok(auditRows.length >= 2, 'Status transitions must write branch-scoped audit_logs rows');
      assert.ok(
        auditRows.every((row) => row.branchId === MAIN_BRANCH_ID),
        'StudentsService status transition audit logs must carry student branchId',
      );
    } finally {
      if (createdStudentId) {
        await runTestCleanup(async (tx) => {
          await tx.auditLog.deleteMany({ where: { entityId: createdStudentId } });
          await tx.guardian.deleteMany({ where: { studentId: createdStudentId } });
          await tx.enrollment.deleteMany({ where: { studentId: createdStudentId } });
          await tx.student.deleteMany({ where: { id: createdStudentId } });
        });
      }
    }
  });

  it('ADV-20: SUPER_ADMIN (bypassRls: true with branchId scoped AND global) has unrestricted CRUD across all key modules under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdStudentId: string | undefined;
    let createdGuardianId: string | undefined;
    let createdFeeStructureId: string | undefined;
    let createdExamId: string | undefined;
    let createdExamSubjectId: string | undefined;
    let createdItemId: string | undefined;
    let createdEmpId: string | undefined;
    let createdExpenseId: string | undefined;
    let createdAuditId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv20-crud' },
        async () => {
          // 1. Students + Guardians + Null-branch AuditLog inside interactive tx
          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              enrollmentNumber: `ADV20-${suffix}`,
              firstName: 'Super',
              lastName: 'AdminTest',
              gender: 'FEMALE',
              dob: new Date('2009-02-10T00:00:00.000Z'),
              phone: `98888${suffix}`,
            },
          });
          createdStudentId = student.id;

          const guardian = await prismaService.guardian.create({
            data: {
              studentId: createdStudentId,
              name: 'Guardian Test',
              relationship: 'FATHER',
              phone: `97777${suffix}`,
              isPrimary: true,
            },
          });
          createdGuardianId = guardian.id;

          // Cross-branch write when SUPER_ADMIN works across branches while activeBranchId = MAIN
          const northAudit = await prismaService.auditLog.create({
            data: {
              branchId: null,
              module: 'AUTH',
              action: 'SECURITY',
              entity: 'User',
              entityId: 'global-system-op',
              summary: `ADV-20 global audit ${suffix}`,
            },
          });
          createdAuditId = northAudit.id;

          // 2. Fees (FeeStructure across NORTH_BRANCH_ID)
          const fs = await prismaService.feeStructure.create({
            data: {
              branchId: NORTH_BRANCH_ID,
              name: `ADV20 Structure ${suffix}`,
              totalAmount: 25000,
              tuitionAmount: 25000,
            },
          });
          createdFeeStructureId = fs.id;
          await prismaService.feeStructure.update({
            where: { id: fs.id },
            data: { totalAmount: 27000, tuitionAmount: 27000 },
          });

          // 3. Exams + ExamSubject
          const mainBatch = await prismaService.batch.findFirstOrThrow({
            where: { branchId: MAIN_BRANCH_ID },
            select: { id: true },
          });
          const exam = await prismaService.exam.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              batchId: mainBatch.id,
              name: `ADV20 Exam ${suffix}`,
              examDate: new Date('2026-06-01T00:00:00.000Z'),
              totalMarks: 100,
            },
          });
          createdExamId = exam.id;
          const es = await prismaService.examSubject.create({
            data: {
              examId: exam.id,
              name: 'Physics',
              maxMarks: 100,
              passingMarks: 35,
            },
          });
          createdExamSubjectId = es.id;

          // 4. Inventory
          const item = await prismaService.inventoryItem.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `ADV20 Uniform ${suffix}`,
              sku: `ADV20-SKU-${suffix}`,
              category: 'UNIFORM',
              stockQuantity: 10,
              minStockThreshold: 2,
              price: 500,
            },
          });
          createdItemId = item.id;

          // 5. Employees
          const emp = await prismaService.employee.create({
            data: {
              branchId: NORTH_BRANCH_ID,
              employeeCode: `ADV20-E-${suffix}`,
              firstName: 'Staff',
              lastName: 'Member',
              category: 'OFFICE_STAFF',
              phone: `96666${suffix}`,
              baseSalary: 15000,
            },
          });
          createdEmpId = emp.id;

          // 6. Maintenance Expense
          const exp = await prismaService.maintenanceExpense.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              title: `ADV20 Repair ${suffix}`,
              category: 'MAINTENANCE',
              amount: 1200,
            },
          });
          createdExpenseId = exp.id;

          // 7. Users & Branches read
          const allBranches = await prismaService.branch.findMany();
          const allUsers = await prismaService.user.findMany({ take: 5 });
          assert.ok(allBranches.length >= 2);
          assert.ok(allUsers.length >= 1);
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (createdAuditId) await tx.auditLog.deleteMany({ where: { id: createdAuditId } });
        if (createdGuardianId) await tx.guardian.deleteMany({ where: { id: createdGuardianId } });
        if (createdStudentId) await tx.student.deleteMany({ where: { id: createdStudentId } });
        if (createdFeeStructureId) await tx.feeStructure.deleteMany({ where: { id: createdFeeStructureId } });
        if (createdExamSubjectId) await tx.examSubject.deleteMany({ where: { id: createdExamSubjectId } });
        if (createdExamId) await tx.exam.deleteMany({ where: { id: createdExamId } });
        if (createdItemId) await tx.inventoryItem.deleteMany({ where: { id: createdItemId } });
        if (createdEmpId) await tx.employee.deleteMany({ where: { id: createdEmpId } });
        if (createdExpenseId) await tx.maintenanceExpense.deleteMany({ where: { id: createdExpenseId } });
      });
    }
  });

  it('ADV-21: AuditService.record and AuditListener system logs (branchId: null) succeed under nkc_app while non-SUPER_ADMIN remains strictly isolated', async () => {
    const suffix = Date.now().toString().slice(-6);
    const auditService = new AuditService(prismaService);
    const auditListener = new AuditListener(prismaService);
    const markerEntityId = `adv21-${suffix}`;
    const listenerEntityId = `adv21-listener-${suffix}`;

    try {
      // Simulate unauthenticated request ALS context { requestId } from failed login
      await tenantAls.run({ requestId: `req-adv21-${suffix}` }, async () => {
        await auditService.record({
          userId: null,
          branchId: null,
          module: 'AUTH',
          action: 'SECURITY',
          entity: 'User',
          entityId: markerEntityId,
          summary: `ADV-21 failed login test ${suffix}`,
        });
      });

      // Simulate async EventEmitter2 listener firing outside HTTP tenantAls
      await auditListener.handleAuditLogEvent({
        action: 'UPDATE',
        entity: 'Student',
        entityId: listenerEntityId,
        newData: { event: 'listener-test' },
      });

      const savedGlobal = await tenantAls.run(
        { bypassRls: true, requestId: 'req-adv21-verify' },
        async () =>
          prismaService.auditLog.findMany({
            where: { entityId: { in: [markerEntityId, listenerEntityId] } },
          }),
      );
      assert.strictEqual(savedGlobal.length, 2, 'Both system audit record and listener log must persist cleanly');

      // Non-SUPER_ADMIN with bypassRls: false cannot read null-branch system audit logs
      const northVisible = await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv21-north' },
        async () =>
          prismaService.auditLog.findMany({
            where: { entityId: { in: [markerEntityId, listenerEntityId] } },
          }),
      );
      assert.strictEqual(northVisible.length, 0, 'Non-SUPER_ADMIN must NOT read system-wide null-branch audit logs');
    } finally {
      await runTestCleanup(async (tx) => {
        await tx.auditLog.deleteMany({
          where: { entityId: { in: [markerEntityId, listenerEntityId] } },
        });
      });
    }
  });

  it('ADV-22: SUPER_ADMIN (bypassRls: true with branchId) issues paid student inventory via InventoryService under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const inventoryService = new InventoryService(prismaService);
    const adminUser = await prismaService.user.findFirst({
      where: { role: { name: 'SUPER_ADMIN' } },
      select: { id: true },
    });
    assert.ok(adminUser?.id, 'Seeded SUPER_ADMIN user must exist');

    let createdStudentId: string | undefined;
    let createdItemId: string | undefined;
    let createdIssuanceId: string | undefined;
    let createdInstallmentId: string | undefined;

    try {
      const result = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: `req-adv22-${suffix}` },
        async () => {
          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              enrollmentNumber: `ADV22-${suffix}`,
              firstName: 'Inventory',
              lastName: 'Recipient',
              gender: 'FEMALE',
              dob: new Date('2008-03-10T00:00:00.000Z'),
              phone: `95555${suffix}`,
              status: 'ENROLLED',
            },
          });
          createdStudentId = student.id;

          const item = await inventoryService.addInventoryItem(MAIN_BRANCH_ID, {
            name: `ADV22 Lab Book ${suffix}`,
            category: InventoryCategory.BOOK,
            sku: `ADV22-${suffix}`,
            price: 45000,
            minStockThreshold: 2,
            initialStock: 6,
            isStudentIssuable: true,
            isPaidForStudent: true,
            unit: 'pcs',
          });
          createdItemId = item.id;

          return inventoryService.issueInventory(MAIN_BRANCH_ID, adminUser.id, item.id, {
            issueType: InventoryIssueType.STUDENT_ISSUE,
            studentId: student.id,
            quantity: 2,
            dueDate: '2026-12-20T00:00:00.000Z',
            recipientNote: 'ADV-22 SUPER_ADMIN student issuance',
          });
        },
      );

      createdIssuanceId = result.issuance?.id;
      createdInstallmentId = result.feeInstallment?.id;

      assert.strictEqual(result.item?.stockQuantity, 4);
      assert.strictEqual(result.issuance?.isPaid, true);
      assert.strictEqual(result.issuance?.totalAmount, 90000);
      assert.ok(createdInstallmentId, 'Paid student issuance must create linked FeeInstallment');
    } finally {
      await tenantAls.run({ bypassRls: true, requestId: 'req-adv22-cleanup' }, async () => {
        if (createdIssuanceId) {
          await prismaService.inventoryIssuance.deleteMany({ where: { id: createdIssuanceId } });
        }
        if (createdInstallmentId) {
          await prismaService.feeInstallment.deleteMany({ where: { id: createdInstallmentId } });
        }
        if (createdItemId) {
          await prismaService.stockTransaction.deleteMany({ where: { itemId: createdItemId } });
          await prismaService.inventoryItem.deleteMany({ where: { id: createdItemId } });
        }
        if (createdStudentId) {
          await prismaService.student.deleteMany({ where: { id: createdStudentId } });
        }
      });
    }
  });

  it('ADV-23: Unified Session + Batch + Lead CRUD under nkc_app works with courseId: null and stays tenant-isolated', async () => {
    const suffix = Date.now().toString().slice(-6);
    let createdSessionId: string | null = null;
    let createdBatchId: string | null = null;
    let createdLeadId: string | null = null;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv23-main' },
        async () => {
          const session = await prismaService.academicSession.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `ADV23-${suffix}`,
              startDate: new Date('2026-04-01T00:00:00.000Z'),
              endDate: new Date('2027-03-31T00:00:00.000Z'),
              isCurrent: false,
              isActive: true,
            },
          });
          createdSessionId = session.id;

          const batch = await prismaService.batch.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              sessionId: session.id,
              courseId: null,
              name: `ADV23 NEET Batch ${suffix}`,
              capacity: 45,
              startDate: new Date('2026-04-01T00:00:00.000Z'),
              endDate: new Date('2027-03-31T00:00:00.000Z'),
            },
          });
          createdBatchId = batch.id;
          assert.strictEqual(batch.courseId, null, 'Standalone batch must allow courseId = null');

          const lead = await prismaService.lead.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              sessionId: session.id,
              batchId: batch.id,
              courseId: null,
              name: `ADV23 Lead ${suffix}`,
              phone: `97777${suffix}`,
            },
            include: {
              batch: { select: { id: true, name: true } },
              session: { select: { id: true, name: true } },
            },
          });
          createdLeadId = lead.id;
          assert.strictEqual(lead.batchId, batch.id);
          assert.strictEqual(lead.batch?.name, batch.name);
          assert.strictEqual(lead.session?.name, session.name);
        },
      );

      // Cross-branch isolation check: North Branch must NOT see Main Branch batch or lead
      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv23-north' },
        async () => {
          const crossBatch = await prismaService.batch.findFirst({
            where: { id: createdBatchId! },
          });
          const crossLead = await prismaService.lead.findFirst({
            where: { id: createdLeadId! },
          });
          assert.strictEqual(crossBatch, null, 'Cross-branch batch must be hidden by RLS');
          assert.strictEqual(crossLead, null, 'Cross-branch lead must be hidden by RLS');
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (createdLeadId) {
          await tx.lead.deleteMany({ where: { id: createdLeadId } });
        }
        if (createdBatchId) {
          await tx.batch.deleteMany({ where: { id: createdBatchId } });
        }
        if (createdSessionId) {
          await tx.academicSession.deleteMany({ where: { id: createdSessionId } });
        }
      });
    }
  });

  it('ADV-24: Unauthenticated AuthService forgotPassword & resetPassword execute cleanly under nkc_app (no ambient ALS context) and write audit log under FORCE RLS', async () => {
    const suffix = Date.now().toString().slice(-6);
    const tempEmail = `adv24.reset.${suffix}@nkc.edu`;
    let createdUserId: string | null = null;
    const redisMap = new Map<string, string>();
    let capturedResetToken = '';

    const mockRedis = {
      get: async (k: string) => redisMap.get(k) ?? null,
      set: async (k: string, v: string) => {
        redisMap.set(k, v);
        return 'OK';
      },
      setex: async (k: string, _ttl: number, v: string) => {
        redisMap.set(k, v);
        return 'OK';
      },
      del: async (...keys: string[]) => {
        let count = 0;
        for (const k of keys) {
          if (redisMap.delete(k)) count++;
        }
        return count;
      },
      scan: async () => ['0', []],
    } as any;

    const authService = new AuthService(
      prismaService,
      { sign: () => 'jwt', verify: () => ({ sub: 'x', jti: 'j' }) } as any,
      { get: (k: string) => (k === 'FRONTEND_URL' ? 'http://localhost:3000' : undefined) } as any,
      mockRedis,
      { sendSecurityAlert: async () => {} } as any,
      {
        sendEmail: async (mail: any) => {
          const match = /token=([a-f0-9-]+)/.exec(mail.text || '');
          capturedResetToken = match?.[1] || '';
          return { id: 're_adv24', simulated: true };
        },
      } as any,
    );

    try {
      await tenantAls.run({ bypassRls: true, requestId: 'req-adv24-seed' }, async () => {
        const role = await prismaService.role.findFirstOrThrow({ where: { name: 'BRANCH_ADMIN' } });
        const initialHash = await argon2.hash('OldSecret@2026!');
        const user = await prismaService.user.create({
          data: {
            branchId: MAIN_BRANCH_ID,
            roleId: role.id,
            email: tempEmail,
            passwordHash: initialHash,
            name: `ADV24 Admin ${suffix}`,
            isActive: true,
          },
        });
        createdUserId = user.id;
      });

      // Execute OUTSIDE tenantAls.run (simulating @Public() controller request) under real nkc_app
      assert.strictEqual(tenantAls.getStore(), undefined);
      const forgotRes = await authService.forgotPassword(`  ${tempEmail.toUpperCase()} `);
      assert.strictEqual(forgotRes.success, true);
      assert.ok(capturedResetToken.length > 20, 'Reset token email link must be generated');

      const resetRes = await authService.resetPassword(
        capturedResetToken,
        'UltraUniqueNkcReset#948271!',
      );
      assert.strictEqual(resetRes.success, true);

      // Verify updated hash, cleared reset columns, and audit log written under bypassRls
      await tenantAls.run({ bypassRls: true, requestId: 'req-adv24-verify' }, async () => {
        const updatedUser = await prismaService.user.findUniqueOrThrow({
          where: { id: createdUserId! },
        });
        assert.strictEqual(updatedUser.resetTokenHash, null);
        assert.strictEqual(updatedUser.resetTokenExpires, null);
        const matchesNew = await argon2.verify(
          updatedUser.passwordHash,
          'UltraUniqueNkcReset#948271!',
        );
        assert.strictEqual(matchesNew, true);

        const audit = await prismaService.auditLog.findFirst({
          where: { entityId: createdUserId!, module: 'AUTH', action: 'UPDATE' },
        });
        assert.ok(audit, 'AuditLog must be created cleanly under nkc_app FORCE RLS');
      });

      // Token reuse must fail cleanly with 400
      await assert.rejects(
        () => authService.resetPassword(capturedResetToken, 'AnotherUniquePass#948272!'),
        /Invalid or expired reset token/,
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (createdUserId) {
          await tx.auditLog.deleteMany({
            where: { entityId: createdUserId, module: 'AUTH' },
          });
          await tx.user.deleteMany({ where: { id: createdUserId } });
        }
      });
    }
  });

  it('ADV-25: Permanent retention DB triggers and service guards forbid deleting leads and audit_logs even with bypassRls=true', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await prismaService.user.findFirst({
      where: { role: { name: 'SUPER_ADMIN' } },
      select: { id: true, branchId: true, email: true },
    });
    assert.ok(adminUser?.id, 'SUPER_ADMIN user must exist');

    const auditService = new AuditService(prismaService);
    const admissionsService = new AdmissionsService(
      prismaService,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { emit: () => true } as any,
    );

    assert.throws(() => admissionsService.blockLeadDeletion(), /permanently retained/i);
    assert.throws(() => auditService.blockDeletion(), /permanently retained/i);

    let leadId: string | undefined;
    let auditLogId: string | undefined;
    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv25-setup' },
        async () => {
          const lead = await prismaService.lead.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `Permanent Lead ${suffix}`,
              phone: `99900${suffix}`,
              email: `lead.${suffix}@nkc.test`,
            },
          });
          leadId = lead.id;

          const log = await prismaService.auditLog.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              userId: adminUser.id,
              action: 'CREATE',
              entity: 'Lead',
              entityId: lead.id,
              summary: 'ADV-25 permanence probe',
            },
          });
          auditLogId = log.id;
        },
      );

      // Even with bypassRls=true (without app.allow_test_cleanup), BEFORE DELETE trigger MUST reject deletion
      let leadTriggerThrew = false;
      try {
        await tenantAls.run(
          { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv25-del-lead' },
          async () => {
            await prismaService.lead.delete({ where: { id: leadId! } });
          },
        );
      } catch (err: any) {
        leadTriggerThrew = true;
        assert.match(String(err.message), /permanently retained|42501/i);
      }
      assert.strictEqual(leadTriggerThrew, true, 'Lead DELETE trigger must block deletion');

      let auditTriggerThrew = false;
      try {
        await tenantAls.run(
          { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv25-del-audit' },
          async () => {
            await prismaService.auditLog.delete({ where: { id: auditLogId! } });
          },
        );
      } catch (err: any) {
        auditTriggerThrew = true;
        assert.match(String(err.message), /permanently retained|42501/i);
      }
      assert.strictEqual(auditTriggerThrew, true, 'AuditLog DELETE trigger must block deletion');
    } finally {
      await runTestCleanup(async (tx) => {
        if (auditLogId) await tx.auditLog.deleteMany({ where: { id: auditLogId } });
        if (leadId) await tx.lead.deleteMany({ where: { id: leadId } });
      });
    }
  });

  it('ADV-26: student_hostel_stays & student_fines_complaints enforce strict PostgreSQL RLS isolation under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await prismaService.user.findFirst({
      where: { role: { name: 'SUPER_ADMIN' } },
      select: { id: true, branchId: true, email: true, name: true },
    });
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;
    const recordsService = new StudentsRecordsService(prismaService, { emit: () => true } as any);

    let studentId: string | undefined;
    let stayId: string | undefined;
    let complaintId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv26-setup' },
        async () => {
          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              enrollmentNumber: `ADV26-${suffix}`,
              firstName: 'HostelRls',
              lastName: 'Student',
              dob: new Date('2008-03-15'),
              gender: 'FEMALE',
              status: 'ENROLLED',
              address: '101 RLS Block',
            },
          });
          studentId = student.id;
        },
      );

      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv26-main' },
        async () => {
          const stay = await recordsService.recordHostelCheckIn(
            studentId!,
            MAIN_BRANCH_ID,
            { checkInDate: '2026-04-10', hostelName: 'Girls Wing', roomNo: '12B' },
            actor,
          );
          stayId = stay.id;

          const complaint = await recordsService.createFineComplaint(
            studentId!,
            MAIN_BRANCH_ID,
            {
              type: 'COMPLAINT',
              title: 'Late Curfew Return',
              description: 'Returned 20 mins after hostel curfew',
              incidentDate: '2026-04-15',
            },
            actor,
          );
          complaintId = complaint.id;
        },
      );

      // North Branch tenant context cannot see Main Branch stays or fines/complaints
      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv26-north-read' },
        async () => {
          const stays = await prismaService.studentHostelStay.findMany({ where: { id: stayId } });
          const complaints = await prismaService.studentFineComplaint.findMany({
            where: { id: complaintId },
          });
          assert.strictEqual(stays.length, 0);
          assert.strictEqual(complaints.length, 0);
        },
      );

      // North Branch cross-tenant insert into Main student must fail RLS WITH CHECK
      let crossInsertFailed = false;
      try {
        await tenantAls.run(
          { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv26-north-write' },
          async () => {
            await prismaService.studentHostelStay.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                studentId: studentId!,
                checkInDate: new Date('2026-05-01'),
                recordedById: adminUser.id,
              },
            });
          },
        );
      } catch {
        crossInsertFailed = true;
      }
      assert.strictEqual(crossInsertFailed, true);

      // SUPER_ADMIN bypassRls=true sees both records cleanly
      await tenantAls.run(
        { bypassRls: true, requestId: 'req-adv26-superadmin' },
        async () => {
          const stays = await prismaService.studentHostelStay.findMany({ where: { id: stayId } });
          const complaints = await prismaService.studentFineComplaint.findMany({
            where: { id: complaintId },
          });
          assert.strictEqual(stays.length, 1);
          assert.strictEqual(complaints.length, 1);
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (studentId) {
          await tx.auditLog.deleteMany({ where: { studentId } });
          await tx.studentFineComplaint.deleteMany({ where: { studentId } });
          await tx.studentHostelStay.deleteMany({ where: { studentId } });
          await tx.student.deleteMany({ where: { id: studentId } });
        }
      });
    }
  });

  it('ADV-27: Hostel leave, Fine -> FeeInstallment -> Payment auto-sync, and No-Dues PDF eligibility work end-to-end under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await prismaService.user.findFirst({
      where: { role: { name: 'SUPER_ADMIN' } },
      select: { id: true, branchId: true, email: true, name: true },
    });
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    const recordsService = new StudentsRecordsService(prismaService, { emit: () => true } as any);
    const feesService = new FeesService(
      prismaService,
      {} as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { sendFeeReceiptNotification: async () => undefined } as any,
      { emit: () => true } as any,
    );

    let studentId: string | undefined;
    let fineId: string | undefined;
    let fineInstallmentId: string | undefined;
    let fineStructureId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv27-setup' },
        async () => {
          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              enrollmentNumber: `ADV27-${suffix}`,
              firstName: 'Clearance',
              lastName: 'Student',
              dob: new Date('2007-06-20'),
              gender: 'MALE',
              isHosteler: false,
              status: 'ENROLLED',
              address: '202 Clearance St',
            },
          });
          studentId = student.id;
        },
      );

      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv27-flow' },
        async () => {
          // 1. Check in then leave to Day Scholar -> updates isHosteler true -> false
          const stay = await recordsService.recordHostelCheckIn(
            studentId!,
            MAIN_BRANCH_ID,
            { checkInDate: '2026-04-01', hostelName: 'Ashoka Bhavan', roomNo: '305' },
            actor,
          );
          await recordsService.markHostelLeave(
            studentId!,
            stay.id,
            MAIN_BRANCH_ID,
            { leaveDate: '2026-06-01', status: 'LEFT_TO_DAY_SCHOLAR', remarks: 'Shifted with family' },
            actor,
          );
          const refreshedStudent = await prismaService.student.findUniqueOrThrow({
            where: { id: studentId! },
          });
          assert.strictEqual(refreshedStudent.isHosteler, false);

          // 2. Levy a ₹500 fine -> automatically creates a FINE FeeInstallment
          const fine = await recordsService.createFineComplaint(
            studentId!,
            MAIN_BRANCH_ID,
            {
              type: 'FINE',
              title: `Hostel Property Fine ${suffix}`,
              description: 'Damaged study chair',
              fineAmount: 50000,
              incidentDate: '2026-06-02',
            },
            actor,
          );
          fineId = fine.id;
          fineInstallmentId = fine.feeInstallmentId!;
          assert.ok(fineInstallmentId, 'Fine must generate a FeeInstallment');
          const instRow = await prismaService.feeInstallment.findUniqueOrThrow({
            where: { id: fineInstallmentId },
          });
          fineStructureId = instRow.feeStructureId;
          assert.strictEqual(instRow.chargeType, 'FINE');

          // 3. No-Dues PDF must fail while fine installment is unpaid
          const blockedEligibility = await recordsService.getNoDuesEligibility(
            studentId!,
            MAIN_BRANCH_ID,
          );
          assert.strictEqual(blockedEligibility.eligible, false);
          assert.strictEqual(blockedEligibility.totalPendingDues, 50000);
          await assert.rejects(
            () => recordsService.generateNoDuesCertificatePdf(studentId!, MAIN_BRANCH_ID, actor),
            /pending dues/i,
          );

          // 4. Pay the fine installment via FeesService -> auto-updates fine status to PAID
          await feesService.processPayment(
            studentId!,
            fineInstallmentId,
            50000,
            PaymentMethod.CASH,
            `ADV27-RCPT-${suffix}`,
            actor,
            undefined,
            MAIN_BRANCH_ID,
          );

          const updatedFine = await prismaService.studentFineComplaint.findUniqueOrThrow({
            where: { id: fineId },
          });
          assert.strictEqual(updatedFine.status, 'PAID');

          // 5. No-Dues PDF now succeeds and writes permanent NO_DUES_CERTIFICATE_GENERATED AuditLog
          const clearedEligibility = await recordsService.getNoDuesEligibility(
            studentId!,
            MAIN_BRANCH_ID,
          );
          assert.strictEqual(clearedEligibility.eligible, true);
          assert.strictEqual(clearedEligibility.totalPendingDues, 0);

          const pdf = await recordsService.generateNoDuesCertificatePdf(
            studentId!,
            MAIN_BRANCH_ID,
            actor,
          );
          assert.ok(pdf.buffer.subarray(0, 5).toString('utf8').startsWith('%PDF-'));

          const auditTrail = await recordsService.getStudentAuditLogs(studentId!, MAIN_BRANCH_ID, {
            limit: 20,
          });
          assert.ok(
            auditTrail.data.some((l) => l.action === 'NO_DUES_CERTIFICATE_GENERATED'),
            'Student audit log must contain NO_DUES_CERTIFICATE_GENERATED',
          );
          assert.ok(
            auditTrail.data.some((l) => l.action === 'PAYMENT'),
            'Student audit log must contain PAYMENT linked via studentId',
          );
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (studentId) {
          await tx.auditLog.deleteMany({ where: { studentId } });
          await tx.receipt.deleteMany({ where: { transaction: { studentId } } });
          await tx.paymentTransaction.deleteMany({ where: { studentId } });
          await tx.studentFineComplaint.deleteMany({ where: { studentId } });
          await tx.feeInstallment.deleteMany({ where: { studentId } });
          await tx.studentHostelStay.deleteMany({ where: { studentId } });
          await tx.student.deleteMany({ where: { id: studentId } });
          if (fineStructureId) {
            const count = await tx.feeInstallment.count({ where: { feeStructureId: fineStructureId } });
            if (count === 0) {
              await tx.feeStructure.deleteMany({ where: { id: fineStructureId } });
            }
          }
        }
      });
    }
  });

  it('ADV-28: Sprint B RLS isolation on bank_account_transactions & fee_payment_splits while allowing shared bank_accounts access', async () => {
    const bankService = new BankAccountsService(prismaService, { emit: () => true } as any);

    await tenantAls.run(
      { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv28-north' },
      async () => {
        const accounts = await bankService.findAll(NORTH_BRANCH_ID);
        assert.ok(
          accounts.some((a) => a.accountNumber === '327102000000025'),
          'NORTH branch must see shared reference bank accounts under nkc_app',
        );
      },
    );

    const adminUser = await prismaService.user.findFirst({
      where: { branchId: MAIN_BRANCH_ID, isActive: true },
      select: { id: true, branchId: true, email: true, name: true },
    });
    assert.ok(adminUser?.id);

    const acc025 = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv28-setup' },
      async () =>
        prismaService.bankAccount.findUniqueOrThrow({
          where: { accountNumber: '327102000000025' },
        }),
    );

    const txRecord = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv28-insert' },
      async () =>
        prismaService.bankAccountTransaction.create({
          data: {
            branchId: MAIN_BRANCH_ID,
            bankAccountId: acc025.id,
            direction: 'CREDIT',
            amount: BigInt(10000),
            balanceBefore: acc025.currentBalance,
            balanceAfter: acc025.currentBalance,
            sourceType: 'FEE_PAYMENT',
            remarks: 'ADV-28 cross-branch isolation test',
            recordedById: adminUser!.id,
          },
        }),
    );

    try {
      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv28-cross' },
        async () => {
          const crossVisible = await prismaService.bankAccountTransaction.findMany({
            where: { id: txRecord.id },
          });
          assert.strictEqual(
            crossVisible.length,
            0,
            'NORTH tenant MUST NOT see MAIN branch bank_account_transactions',
          );
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        await tx.bankAccountTransaction.deleteMany({ where: { id: txRecord.id } });
      });
    }
  });

  it('ADV-29: Unified split fee collection credits 3 reference bank accounts, maintains continuous receipts & tuition-only rebate under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv29-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    const bankService = new BankAccountsService(prismaService, { emit: () => true } as any);
    const feesService = new FeesService(
      prismaService,
      { send: async () => undefined } as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { sendSecurityAlert: async () => undefined } as any,
      { emit: () => true } as any,
      bankService,
    );

    const accounts = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv29-accs' },
      async () => bankService.findAll(MAIN_BRANCH_ID),
    );
    const acc025 = accounts.find((a) => a.accountNumber === '327102000000025')!;
    const acc023 = accounts.find((a) => a.accountNumber === '327102000000023')!;
    const acc017 = accounts.find((a) => a.accountNumber === '327102000000017')!;
    assert.ok(acc025 && acc023 && acc017, 'All 3 seeded reference bank accounts must exist');

    const initialSeq = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv29-seq0' },
      async () => prismaService.receiptSequence.findUnique({ where: { scopeKey: 'GLOBAL' } }),
    );
    const initialBal025 = BigInt(acc025.currentBalance);
    const initialBal023 = BigInt(acc023.currentBalance);
    const initialBal017 = BigInt(acc017.currentBalance);

    let studentId: string | undefined;
    let structureId: string | undefined;
    let receiptId: string | undefined;
    let transactionId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv29-setup' },
        async () => {
          const session = await prismaService.academicSession.findFirst({
            where: { branchId: MAIN_BRANCH_ID, isActive: true },
          });
          const struct = await feesService.createFeeStructure(MAIN_BRANCH_ID, {
            name: `ADV29 Unified Plan ${suffix}`,
            sessionId: session!.id,
            tuitionAmount: 2500000, // ₹25,000
            hostelAmount: 1000000,  // ₹10,000
            messAmount: 500000,     // ₹5,000
            otherAmount: 200000,    // ₹2,000
            admissionTuitionAmount: 500000, // ₹5,000 admission tuition
            defaultInstallments: 1,
          });
          structureId = struct.id;

          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              sessionId: session!.id,
              enrollmentNumber: `ADV29-${suffix}`,
              firstName: 'Split',
              lastName: 'Tester',
              dob: new Date('2008-05-12'),
              gender: 'FEMALE',
              isHosteler: true,
              discountPercent: 0,
              tuitionDiscountPercent: 0,
              status: 'ENROLLED',
              address: '101 Knowledge Road',
            },
          });
          studentId = student.id;

          // Assign with 20% tuition rebate -> ₹25,000 -> ₹20,000 Tuition + ₹5,000 Admission Tuition -> ₹4,000
          // Total Tuition net = ₹24,000; Hostel = ₹10,000 (unchanged!); Mess = ₹5,000 (unchanged!); Other = ₹2,000 (unchanged!)
          const assigned = await feesService.assignFeePlan(
            MAIN_BRANCH_ID,
            {
              studentId: student.id,
              feeStructureId: struct.id,
              isHosteler: true,
              discountPercent: 20,
            },
            actor,
          );
          assert.strictEqual(assigned.installmentsCreated, 2, 'Expected Admission Fee + Regular installment');
        },
      );

      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv29-collect' },
        async () => {
          const ledgerBefore = await feesService.getStudentLedger(studentId!, MAIN_BRANCH_ID);
          assert.strictEqual(ledgerBefore.headBreakdown.tuitionPending, 2400000); // ₹24,000 net tuition
          assert.strictEqual(ledgerBefore.headBreakdown.hostelPending, 1000000);  // ₹10,000 untouched
          assert.strictEqual(ledgerBefore.headBreakdown.messPending, 500000);     // ₹5,000 untouched
          assert.strictEqual(ledgerBefore.headBreakdown.otherPending, 200000);    // ₹2,000 untouched

          const customNo = String(Number(initialSeq?.lastNumber ?? 1000) + 250);
          const collected = await feesService.collectUnifiedPayment(
            MAIN_BRANCH_ID,
            {
              studentId: studentId!,
              receiptNumber: customNo,
              receiptDate: '2026-12-10',
              transactionDate: '2026-12-09',
              receiptBranchId: MAIN_BRANCH_ID,
              receiptBranchName: 'Senior Branch',
              receivedFrom: 'Parent Tester',
              address: '101 Knowledge Road',
              paymentMode: PaymentMethod.ONLINE,
              splits: [
                { feeHead: 'TUITION', amount: 1800000, bankAccountId: acc025.id, utrNumber: `UTR-${suffix}-A` },
                { feeHead: 'HOSTEL', amount: 800000, bankAccountId: acc023.id, utrNumber: `UTR-${suffix}-B` },
                { feeHead: 'MESS', amount: 300000, bankAccountId: acc023.id },
                { feeHead: 'OTHER', amount: 100000, bankAccountId: acc017.id },
              ],
            },
            actor,
          );

          receiptId = collected.receipt.id;
          transactionId = collected.transaction.id;

          assert.strictEqual(collected.receipt.receiptNumber, customNo);
          assert.strictEqual(collected.receipt.receiptBranchName, 'Senior Branch');
          assert.strictEqual(collected.receipt.remainingTuitionFee, 600000);  // ₹6,000 remaining
          assert.strictEqual(collected.receipt.remainingHostelFee, 200000);   // ₹2,000 remaining
          assert.strictEqual(collected.receipt.remainingMessFee, 200000);     // ₹2,000 remaining
          assert.strictEqual(collected.receipt.remainingOtherFee, 100000);    // ₹1,000 remaining

          const nextSeq = await feesService.getNextReceiptNumber();
          assert.strictEqual(
            Number(nextSeq.nextReceiptNumber),
            Number(customNo) + 1,
            'Receipt sequence must auto-advance past higher manual receipt number',
          );

          const pdfRes = await feesService.getReceiptPdfBuffer(receiptId!, MAIN_BRANCH_ID);
          assert.strictEqual(pdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

          // Edit receipt number cleanly
          const edited = await feesService.updateReceiptNumber(
            receiptId!,
            MAIN_BRANCH_ID,
            { receiptNumber: `${customNo}A` },
            actor,
          );
          assert.strictEqual(edited.receiptNumber, `${customNo}A`);

          // Verify exact bank balance increments
          const [after025, after023, after017] = await Promise.all([
            prismaService.bankAccount.findUniqueOrThrow({ where: { id: acc025.id } }),
            prismaService.bankAccount.findUniqueOrThrow({ where: { id: acc023.id } }),
            prismaService.bankAccount.findUniqueOrThrow({ where: { id: acc017.id } }),
          ]);
          assert.strictEqual(BigInt(after025.currentBalance), initialBal025 + BigInt(1800000));
          assert.strictEqual(BigInt(after023.currentBalance), initialBal023 + BigInt(1100000));
          assert.strictEqual(BigInt(after017.currentBalance), initialBal017 + BigInt(100000));
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (studentId) {
          await tx.auditLog.deleteMany({ where: { studentId } });
          await tx.feePaymentSplit.deleteMany({ where: { transaction: { studentId } } });
          if (transactionId) {
            await tx.bankAccountTransaction.deleteMany({
              where: { sourceType: 'FEE_PAYMENT', sourceId: transactionId },
            });
          }
          await tx.receipt.deleteMany({ where: { transaction: { studentId } } });
          await tx.paymentTransaction.deleteMany({ where: { studentId } });
          await tx.feeInstallment.deleteMany({ where: { studentId } });
          await tx.student.deleteMany({ where: { id: studentId } });
        }
        if (structureId) {
          await tx.feeStructure.deleteMany({ where: { id: structureId } });
        }
        await tx.bankAccount.update({
          where: { id: acc025.id },
          data: { currentBalance: initialBal025 },
        });
        await tx.bankAccount.update({
          where: { id: acc023.id },
          data: { currentBalance: initialBal023 },
        });
        await tx.bankAccount.update({
          where: { id: acc017.id },
          data: { currentBalance: initialBal017 },
        });
        if (initialSeq) {
          await tx.receiptSequence.update({
            where: { scopeKey: 'GLOBAL' },
            data: { lastNumber: initialSeq.lastNumber },
          });
        }
      });
    }
  });

  it('ADV-30: Maintenance expense partial -> full payment debits reference bank account cleanly without double-deduction', async () => {
    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv30-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    const bankService = new BankAccountsService(prismaService, { emit: () => true } as any);
    const maintenanceService = new MaintenanceService(
      prismaService,
      { emit: () => true } as any,
      bankService,
    );

    const acc017 = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv30-acc' },
      async () =>
        prismaService.bankAccount.findUniqueOrThrow({
          where: { accountNumber: '327102000000017' },
        }),
    );
    const initialBal = BigInt(acc017.currentBalance);
    let expenseId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv30-flow' },
        async () => {
          const created = await maintenanceService.create(
            {
              title: 'ADV-30 Inverter Battery',
              category: ExpenseCategory.ELECTRICAL,
              amount: 500000,
              paymentStatus: ExpensePaymentStatus.PARTIAL,
              paidAmount: 200000,
              paymentMode: PaymentMethod.ONLINE,
              bankAccountId: acc017.id,
              branchId: MAIN_BRANCH_ID,
            },
            actor,
          );
          expenseId = created.id;

          const midAcc = await prismaService.bankAccount.findUniqueOrThrow({
            where: { id: acc017.id },
          });
          assert.strictEqual(BigInt(midAcc.currentBalance), initialBal - BigInt(200000));

          await maintenanceService.recordPayment(
            expenseId!,
            MAIN_BRANCH_ID,
            {
              paymentStatus: ExpensePaymentStatus.PAID,
              paymentMode: PaymentMethod.ONLINE,
              bankAccountId: acc017.id,
            },
            actor,
          );

          const finalAcc = await prismaService.bankAccount.findUniqueOrThrow({
            where: { id: acc017.id },
          });
          assert.strictEqual(BigInt(finalAcc.currentBalance), initialBal - BigInt(500000));
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (expenseId) {
          await tx.bankAccountTransaction.deleteMany({
            where: { sourceType: 'MAINTENANCE_EXPENSE', sourceId: expenseId },
          });
          await tx.maintenanceExpense.deleteMany({ where: { id: expenseId } });
        }
        await tx.bankAccount.update({
          where: { id: acc017.id },
          data: { currentBalance: initialBal },
        });
      });
    }
  });

  it('ADV-31: inventory_purchases & admission_kit_items enforce strict PostgreSQL RLS isolation under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    let mainInvId: string | undefined;
    let northInvId: string | undefined;
    let mainKitId: string | undefined;
    let northKitId: string | undefined;
    let mainPurchaseId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv31-setup-a' },
        async () => {
          const itemA = await prismaService.inventoryItem.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `ADV31 Bag ${suffix}`,
              category: InventoryCategory.MERCH,
              sku: `ADV31-A-${suffix}`,
              stockQuantity: 10,
              minStockThreshold: 2,
              price: 50000,
              unitPurchaseCost: 30000,
              isStudentIssuable: true,
            },
          });
          mainInvId = itemA.id;

          const purA = await (prismaService as any).inventoryPurchase.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              itemId: itemA.id,
              invoiceNumber: `INV-A-${suffix}`,
              supplierName: 'Main Supplier',
              quantity: 10,
              unitCost: 30000,
              totalAmount: 300000,
            },
          });
          mainPurchaseId = purA.id;

          const kitA = await (prismaService as any).admissionKitItem.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              inventoryItemId: itemA.id,
              name: `ADV31 Main Bag ${suffix}`,
              category: 'BAG',
              unitPrice: 50000,
            },
          });
          mainKitId = kitA.id;
        },
      );

      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: true, requestId: 'req-adv31-setup-b' },
        async () => {
          const itemB = await prismaService.inventoryItem.create({
            data: {
              branchId: NORTH_BRANCH_ID,
              name: `ADV31 North Bag ${suffix}`,
              category: InventoryCategory.MERCH,
              sku: `ADV31-B-${suffix}`,
              stockQuantity: 5,
              minStockThreshold: 1,
              price: 45000,
              isStudentIssuable: true,
            },
          });
          northInvId = itemB.id;

          const kitB = await (prismaService as any).admissionKitItem.create({
            data: {
              branchId: NORTH_BRANCH_ID,
              inventoryItemId: itemB.id,
              name: `ADV31 North Kit ${suffix}`,
              category: 'BAG',
              unitPrice: 45000,
            },
          });
          northKitId = kitB.id;
        },
      );

      // Query under NORTH_BRANCH_ID with bypassRls=false — MUST NOT see MAIN_BRANCH_ID rows
      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'req-adv31-isolated' },
        async () => {
          const [visiblePurchases, visibleKits] = await Promise.all([
            (prismaService as any).inventoryPurchase.findMany({
              where: { id: mainPurchaseId },
            }),
            (prismaService as any).admissionKitItem.findMany({
              where: { id: { in: [mainKitId!, northKitId!] } },
            }),
          ]);
          assert.strictEqual(visiblePurchases.length, 0, 'Cross-branch inventory_purchases must be blocked by RLS');
          assert.strictEqual(visibleKits.length, 1);
          assert.strictEqual(visibleKits[0].id, northKitId);
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (mainPurchaseId) await tx.inventoryPurchase.deleteMany({ where: { id: mainPurchaseId } });
        if (mainKitId || northKitId) {
          await tx.admissionKitItem.deleteMany({
            where: { id: { in: [mainKitId, northKitId].filter(Boolean) as string[] } },
          });
        }
        if (mainInvId || northInvId) {
          await tx.inventoryItem.deleteMany({
            where: { id: { in: [mainInvId, northInvId].filter(Boolean) as string[] } },
          });
        }
      });
    }
  });

  it('ADV-32 & ADV-33: Student admission kit issuance -> repeat-issue FeeInstallment -> SUPER_ADMIN custom price override under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const studentsService = new StudentsService(
      prismaService,
      {} as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => Number(suffix), set: async () => 'OK', del: async () => 1 } as any,
      { emit: () => true } as any,
    );
    const inventoryService = new InventoryService(prismaService);

    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv32-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const superActor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    let sessionId: string | undefined;
    let batchId: string | undefined;
    let studentId: string | undefined;
    let kitBagId: string | undefined;
    let invBagId: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv32-setup' },
        async () => {
          const sess = await prismaService.academicSession.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              name: `2099-${suffix.slice(-2)}`,
              startDate: new Date('2099-04-01'),
              endDate: new Date('2100-03-31'),
              isActive: true,
              isCurrent: false,
            },
          });
          sessionId = sess.id;

          const batch = await prismaService.batch.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              sessionId: sess.id,
              name: `ADV32 Batch ${suffix}`,
              startDate: new Date('2099-04-01'),
              endDate: new Date('2100-03-31'),
              capacity: 50,
              isActive: true,
            },
          });
          batchId = batch.id;

          const createdKit = await inventoryService.createAdmissionKitItem(
            MAIN_BRANCH_ID,
            {
              name: `ADV32 Student Bag ${suffix}`,
              category: 'BAG',
              unitPrice: 50000,
              initialStock: 6,
              isIncludedFreeOnAdmission: true,
              maxFreeQuantity: 1,
              sortOrder: 1,
            },
            adminUser.id,
          );
          kitBagId = createdKit.id;
          invBagId = createdKit.inventoryItemId;

          const student = await studentsService.createStudent(
            {
              firstName: 'KitStudent',
              lastName: `Test${suffix}`,
              dob: new Date('2009-06-15'),
              gender: 'MALE',
              branchId: MAIN_BRANCH_ID,
              sessionId: sess.id,
              batchId: batch.id,
              isHosteler: false,
              discountPercent: 0,
              paymentType: 'LUMP_SUM',
              guardians: [
                {
                  name: 'Kit Guardian',
                  relationship: 'FATHER',
                  phone: `9898${suffix}`,
                  isPrimary: true,
                },
              ],
              admissionKitSelections: [
                { kitItemId: kitBagId!, quantity: 1, variantColor: 'Emerald' },
              ],
            } as any,
            MAIN_BRANCH_ID,
            superActor,
          );
          studentId = student.id;
        },
      );

      // Verify free first-time kit issue at admission + eligibility shows prior issue -> charged on repeat
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv32-verify' },
        async () => {
          const eligibility = await studentsService.getStudentKitEligibility(studentId!, MAIN_BRANCH_ID);
          const bagNode = eligibility.items.find((i) => i.kitItemId === kitBagId);
          assert.ok(bagNode);
          assert.strictEqual(bagNode.alreadyIssuedCount, 1);
          assert.strictEqual(bagNode.eligibleForFreeIssue, false);
          assert.strictEqual(bagNode.applicableUnitPrice, 50000);

          // Non-SUPER_ADMIN cannot pass customUnitPrice -> 403
          let nonSuperBlocked = false;
          try {
            await inventoryService.issueInventory(
              MAIN_BRANCH_ID,
              adminUser.id,
              invBagId!,
              {
                issueType: InventoryIssueType.STUDENT_ISSUE,
                studentId: studentId!,
                quantity: 1,
                customUnitPrice: 25000,
              },
              { actorName: 'Branch Admin', actorRole: 'BRANCH_ADMIN' },
            );
          } catch (err: any) {
            nonSuperBlocked = err?.getStatus?.() === 403;
          }
          assert.strictEqual(nonSuperBlocked, true, 'Non-SUPER_ADMIN customUnitPrice must fail with 403');

          // Regular repeat issue as BRANCH_ADMIN automatically bills 50000 paise to FeeInstallment
          const repeatRes = await inventoryService.issueInventory(
            MAIN_BRANCH_ID,
            adminUser.id,
            invBagId!,
            {
              issueType: InventoryIssueType.STUDENT_ISSUE,
              studentId: studentId!,
              quantity: 1,
            },
            { actorName: 'Branch Admin', actorRole: 'BRANCH_ADMIN' },
          );
          assert.strictEqual(repeatRes.issuance.wasPreviouslyIssued, true);
          assert.strictEqual(repeatRes.issuance.settlementStatus, 'CHARGED_TO_FEE_LEDGER');
          assert.strictEqual(repeatRes.feeInstallment?.amountDue, 50000);

          // ADV-33: SUPER_ADMIN issues at discounted custom price ₹300 (30000 paise) -> ZERO new fee debt
          const saRes = await inventoryService.issueInventory(
            MAIN_BRANCH_ID,
            adminUser.id,
            invBagId!,
            {
              issueType: InventoryIssueType.STUDENT_ISSUE,
              studentId: studentId!,
              quantity: 1,
              customUnitPrice: 30000,
              discountRemark: 'Lost bag replacement concession',
            },
            { actorName: 'Super Admin', actorRole: 'SUPER_ADMIN' },
          );
          assert.strictEqual(saRes.issuance.settlementStatus, 'SUPER_ADMIN_SETTLED');
          assert.strictEqual(saRes.issuance.isSuperAdminDiscounted, true);
          assert.strictEqual(saRes.issuance.feeInstallment, null);
          assert.match(saRes.issuance.superAdminDiscountRemark ?? '', /₹500 → ₹300/);

          const studentItemCheck = await prismaService.inventoryItem.findUniqueOrThrow({
            where: { id: invBagId! },
          });
          assert.strictEqual(studentItemCheck.stockQuantity, 3); // 6 - 1 admission - 1 repeat - 1 SA discount
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (studentId) {
          await tx.auditLog.deleteMany({ where: { studentId } });
          await tx.inventoryIssuance.deleteMany({ where: { studentId } });
          await tx.feeInstallment.deleteMany({ where: { studentId } });
          await tx.enrollment.deleteMany({ where: { studentId } });
          await tx.guardian.deleteMany({ where: { studentId } });
          await tx.student.deleteMany({ where: { id: studentId } });
        }
        if (kitBagId) {
          await tx.admissionKitItem.deleteMany({ where: { id: kitBagId } });
        }
        if (invBagId) {
          await tx.stockTransaction.deleteMany({ where: { itemId: invBagId } });
          await tx.inventoryPurchase.deleteMany({ where: { itemId: invBagId } });
          await tx.inventoryItem.deleteMany({ where: { id: invBagId } });
        }
        if (batchId) await tx.batch.deleteMany({ where: { id: batchId } });
        if (sessionId) await tx.academicSession.deleteMany({ where: { id: sessionId } });
      });
    }
  });

  it('ADV-34 & ADV-35: Past-date SCHEDULED exam auto-DONE transition, CSV upload, Student improvement, & Batch/Session comparison under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const mockRedis = { get: async () => null, set: async () => 'OK', del: async () => 1 } as any;
    const examsService = new ExamsService(
      prismaService,
      mockRedis,
      { get: () => 'nkc-ims-vault' } as any,
      {} as any,
      { emit: () => true } as any,
    );
    const reportsService = new ReportsService(
      prismaService,
      { add: async () => ({}) } as any,
      mockRedis,
    );
    const studentsService = new StudentsService(
      prismaService,
      {} as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => Number(suffix), set: async () => 'OK', del: async () => 1 } as any,
      { emit: () => true } as any,
    );

    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv34-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);

    const cohortName = `ADV35_NEET_${suffix}`;
    let sessAId: string | undefined;
    let sessBId: string | undefined;
    let batchAId: string | undefined;
    let batchBId: string | undefined;
    let stu1Id: string | undefined;
    let stu2Id: string | undefined;
    let pastExamId: string | undefined;
    let futureExamId: string | undefined;
    let exam2026Id: string | undefined;

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'req-adv34-setup' },
        async () => {
          const [sessA, sessB] = await Promise.all([
            prismaService.academicSession.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                name: `2081-${suffix.slice(-2)}`,
                startDate: new Date('2081-04-01'),
                endDate: new Date('2082-03-31'),
                isActive: true,
                isCurrent: false,
              },
            }),
            prismaService.academicSession.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                name: `2082-${suffix.slice(-2)}`,
                startDate: new Date('2082-04-01'),
                endDate: new Date('2083-03-31'),
                isActive: true,
                isCurrent: false,
              },
            }),
          ]);
          sessAId = sessA.id;
          sessBId = sessB.id;

          const [batchA, batchB] = await Promise.all([
            prismaService.batch.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                sessionId: sessA.id,
                name: cohortName,
                startDate: new Date('2081-04-01'),
                endDate: new Date('2082-03-31'),
                capacity: 60,
              },
            }),
            prismaService.batch.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                sessionId: sessB.id,
                name: cohortName,
                startDate: new Date('2082-04-01'),
                endDate: new Date('2083-03-31'),
                capacity: 60,
              },
            }),
          ]);
          batchAId = batchA.id;
          batchBId = batchB.id;

          const [stu1, stu2] = await Promise.all([
            prismaService.student.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                enrollmentNumber: `ADV35-A-${suffix}`,
                firstName: 'Kavya',
                lastName: 'Nair',
                dob: new Date('2009-01-10'),
                gender: 'FEMALE',
                sessionId: sessA.id,
                status: 'ENROLLED',
                enrollments: {
                  create: [
                    { batchId: batchA.id, sessionId: sessA.id, status: 'ACTIVE' },
                    { batchId: batchB.id, sessionId: sessB.id, status: 'ACTIVE' },
                  ],
                },
              },
            }),
            prismaService.student.create({
              data: {
                branchId: MAIN_BRANCH_ID,
                enrollmentNumber: `ADV35-B-${suffix}`,
                firstName: 'Dev',
                lastName: 'Malhotra',
                dob: new Date('2009-02-12'),
                gender: 'MALE',
                sessionId: sessA.id,
                status: 'ENROLLED',
                enrollments: {
                  create: [
                    { batchId: batchA.id, sessionId: sessA.id, status: 'ACTIVE' },
                    { batchId: batchB.id, sessionId: sessB.id, status: 'ACTIVE' },
                  ],
                },
              },
            }),
          ]);
          stu1Id = stu1.id;
          stu2Id = stu2.id;

          // Past-date scheduled exam + future scheduled exam
          const pastEx = await prismaService.exam.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              batchId: batchA.id,
              sessionId: sessA.id,
              name: `ADV34 Past Exam ${suffix}`,
              examDate: new Date('2024-05-10'),
              totalMarks: 100,
              status: ExamStatus.SCHEDULED,
              subjects: { create: [{ name: 'Biology', maxMarks: 100, passingMarks: 35 }] },
            },
          });
          pastExamId = pastEx.id;

          const futEx = await prismaService.exam.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              batchId: batchA.id,
              sessionId: sessA.id,
              name: `ADV34 Future Exam ${suffix}`,
              examDate: new Date('2099-05-10'),
              totalMarks: 100,
              status: ExamStatus.SCHEDULED,
              subjects: { create: [{ name: 'Biology', maxMarks: 100, passingMarks: 35 }] },
            },
          });
          futureExamId = futEx.id;

          const ex2 = await prismaService.exam.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              batchId: batchB.id,
              sessionId: sessB.id,
              name: `ADV35 Next Session ${suffix}`,
              examDate: new Date('2025-05-10'),
              totalMarks: 100,
              status: ExamStatus.SCHEDULED,
              subjects: { create: [{ name: 'Biology', maxMarks: 100, passingMarks: 35 }] },
            },
          });
          exam2026Id = ex2.id;
        },
      );

      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'req-adv34-verify' },
        async () => {
          // ADV-34: listExams triggers automatic DONE status on pastExamId while keeping futureExamId SCHEDULED
          const examsInSessA = await examsService.listExams(MAIN_BRANCH_ID, sessAId);
          const pastRow = examsInSessA.find((e) => e.id === pastExamId);
          const futureRow = examsInSessA.find((e) => e.id === futureExamId);
          assert.strictEqual(pastRow?.status, 'DONE');
          assert.strictEqual(futureRow?.status, 'SCHEDULED');

          // ADV-35: Upload CSV marks to pastExamId (Kavya 60, Dev 80) and exam2026Id (Kavya 92, Dev 75)
          const tpl = await examsService.getMarksTemplateCsv(MAIN_BRANCH_ID, pastExamId!);
          assert.ok(tpl.csvContent.includes(`ADV35-A-${suffix}`));

          await examsService.uploadMarksCsv(
            MAIN_BRANCH_ID,
            pastExamId!,
            {
              dryRun: false,
              csvContent: [
                'enrollment_no,marks_obtained,absent,remarks',
                `ADV35-A-${suffix},60,NO,Baseline`,
                `ADV35-B-${suffix},80,NO,Top in S1`,
              ].join('\n'),
              fileName: 'adv35-s1.csv',
            },
            { id: adminUser.id, name: 'Admin', role: 'SUPER_ADMIN' },
          );

          await examsService.uploadMarksCsv(
            MAIN_BRANCH_ID,
            exam2026Id!,
            {
              dryRun: false,
              csvContent: [
                'enrollment_no,marks_obtained,absent,remarks',
                `ADV35-A-${suffix},92,NO,Huge improvement`,
                `ADV35-B-${suffix},75,NO,Consistent`,
              ].join('\n'),
              fileName: 'adv35-s2.csv',
            },
            { id: adminUser.id, name: 'Admin', role: 'SUPER_ADMIN' },
          );

          const studentPerf = await studentsService.getStudentExamPerformance(stu1Id!, MAIN_BRANCH_ID);
          assert.strictEqual(studentPerf.summary.totalExams, 2);
          assert.strictEqual(studentPerf.summary.overallImprovementDelta, 32); // 92 - 60 = +32%
          assert.strictEqual(studentPerf.summary.bestRank, 1);

          const batchPerf = await reportsService.getBatchExamPerformance(MAIN_BRANCH_ID, {
            batchName: cohortName,
          });
          assert.strictEqual(batchPerf.sessionComparison.length, 2);
          assert.strictEqual(batchPerf.sessionComparison[0].averagePercent, 70); // (60+80)/2
          assert.strictEqual(batchPerf.sessionComparison[1].averagePercent, 83.5); // (92+75)/2
          assert.strictEqual(batchPerf.rankLeaderboard[0].studentId, stu1Id);
          assert.strictEqual(batchPerf.rankLeaderboard[0].rank, 1);
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        const examIds = [pastExamId, futureExamId, exam2026Id].filter(Boolean) as string[];
        if (examIds.length > 0) {
          await tx.auditLog.deleteMany({ where: { entityId: { in: examIds } } });
          await tx.examResult.deleteMany({ where: { examId: { in: examIds } } });
          await tx.examSubject.deleteMany({ where: { examId: { in: examIds } } });
          await tx.exam.deleteMany({ where: { id: { in: examIds } } });
        }
        const stuIds = [stu1Id, stu2Id].filter(Boolean) as string[];
        if (stuIds.length > 0) {
          await tx.enrollment.deleteMany({ where: { studentId: { in: stuIds } } });
          await tx.student.deleteMany({ where: { id: { in: stuIds } } });
        }
        const bIds = [batchAId, batchBId].filter(Boolean) as string[];
        if (bIds.length > 0) await tx.batch.deleteMany({ where: { id: { in: bIds } } });
        const sIds = [sessAId, sessBId].filter(Boolean) as string[];
        if (sIds.length > 0) await tx.academicSession.deleteMany({ where: { id: { in: sIds } } });
      });
    }
  });

  it('ADV-36 & ADV-37: Enforces strict RLS on whatsapp_templates/logs AND updates delivery status safely via SECURITY DEFINER webhook helper under nkc_app', async () => {
    const suffix = Date.now().toString(36).slice(-5);
    const appSecret = 'adv37_meta_secret';
    let studentMainId: string | undefined;
    let studentNoPhoneId: string | undefined;
    let batchMainId: string | undefined;
    const createdLogIds: string[] = [];

    const mockConfig: any = {
      get: (key: string) => {
        if (key === 'WHATSAPP_PROVIDER') return 'MOCK';
        if (key === 'WHATSAPP_APP_SECRET') return appSecret;
        if (key === 'WHATSAPP_VERIFY_TOKEN') return 'adv37_verify';
        return undefined;
      },
    };
    const enqueuedJobs: any[] = [];
    const mockQueue: any = {
      addBulk: async (jobs: any[]) => {
        enqueuedJobs.push(...jobs);
      },
    };
    const whatsappService = new WhatsappService(prismaService, mockConfig, undefined, mockQueue);
    const whatsappProcessor = new WhatsappProcessor(prismaService, mockConfig);

    try {
      const adminUser = await tenantAls.run({ bypassRls: true, requestId: 'adv36-admin' }, async () =>
        prismaService.user.findFirst({ where: { branchId: MAIN_BRANCH_ID } }),
      );
      assert.ok(adminUser, 'Main branch user required for ADV-36');

      await tenantAls.run({ branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'adv36-seed' }, async () => {
        const b = await prismaService.batch.create({
          data: {
            branchId: MAIN_BRANCH_ID,
            name: `ADV36-Batch-${suffix}`,
            startDate: new Date('2026-04-01'),
            endDate: new Date('2027-03-31'),
          },
        });
        batchMainId = b.id;

        const st1 = await prismaService.student.create({
          data: {
            branchId: MAIN_BRANCH_ID,
            enrollmentNumber: `ADV36-A-${suffix}`,
            firstName: 'Aarav',
            lastName: 'ParentPhone',
            dob: new Date('2008-05-10'),
            gender: 'MALE',
            guardians: {
              create: [
                { name: 'Rajesh Test', relationship: 'Father', phone: '9876501234', isPrimary: true },
              ],
            },
            enrollments: { create: { batchId: b.id, status: 'ACTIVE' } },
          },
        });
        studentMainId = st1.id;

        const st2 = await prismaService.student.create({
          data: {
            branchId: MAIN_BRANCH_ID,
            enrollmentNumber: `ADV36-B-${suffix}`,
            firstName: 'NoPhone',
            lastName: 'Student',
            dob: new Date('2008-07-12'),
            gender: 'FEMALE',
            enrollments: { create: { batchId: b.id, status: 'ACTIVE' } },
          },
        });
        studentNoPhoneId = st2.id;

        // 1. Auto-seed all 6 templates & compile version update
        const seeded = await whatsappService.getTemplates(MAIN_BRANCH_ID);
        assert.strictEqual(seeded.length, 6);
        const beforeAbsent = seeded.find((t) => t.category === 'ABSENT')!;
        const expectedVersion = beforeAbsent.version + 1;

        const updatedTpl = await whatsappService.updateTemplate(
          MAIN_BRANCH_ID,
          'ABSENT',
          { body: 'Alert from {{institute_name}}: {{student_name}} ({{batch_name}}) absent on {{date}}.' },
          { id: adminUser.id, role: 'BRANCH_ADMIN' },
        );
        assert.strictEqual(updatedTpl.version, expectedVersion);
        assert.strictEqual(updatedTpl.metaTemplateName, `nkc_absent_v${expectedVersion}`);
        assert.deepStrictEqual(updatedTpl.variableOrder, ['institute_name', 'student_name', 'batch_name', 'date']);

        // 2. Preview + Bulk Dispatch (skips student without phone cleanly)
        const dispatched = await whatsappService.dispatchBulk(
          MAIN_BRANCH_ID,
          {
            category: 'ABSENT',
            studentIds: [studentMainId, studentNoPhoneId],
            context: { date: '2026-12-13' },
          },
          { id: adminUser.id, name: adminUser.name, role: 'BRANCH_ADMIN' },
        );
        assert.strictEqual(dispatched.queuedCount, 1);
        assert.strictEqual(dispatched.skippedCount, 1);
        createdLogIds.push(...dispatched.queuedLogIds);
      });

      // 3. Process BullMQ job cleanly under nkc_app RLS
      assert.strictEqual(enqueuedJobs.length, 1);
      const job = enqueuedJobs[0];
      const jobRes = await whatsappProcessor.process({
        id: job.opts.jobId,
        data: job.data,
        attemptsMade: 0,
        opts: job.opts,
      } as any);
      assert.strictEqual(jobRes.status, 'SENT');
      const syntheticMetaId = jobRes.metaMessageId!;
      assert.ok(syntheticMetaId.startsWith('mock_'));

      // 4. ADV-36 Cross-branch RLS check: NORTH_BRANCH_ID sees 0 rows of MAIN_BRANCH_ID templates/logs
      await tenantAls.run({ branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'adv36-cross' }, async () => {
        const crossLogs = await prismaService.whatsappLog.findMany({
          where: { id: { in: createdLogIds } },
        });
        assert.strictEqual(crossLogs.length, 0, 'North branch MUST NOT read Main branch WhatsApp logs');
      });

      // 5. Missing tenant context (fail-closed) returns 0 rows on raw Prisma query
      const unauthLogsCount = await prisma.whatsappLog.count({
        where: { id: { in: createdLogIds } },
      });
      assert.strictEqual(unauthLogsCount, 0, 'Unscoped nkc_app must see 0 whatsapp_logs rows');

      // 6. ADV-37: Unauthenticated Meta Webhook updates status safely via SECURITY DEFINER helper
      const webhookPayload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [
                    { id: syntheticMetaId, status: 'delivered', timestamp: '1765630000' },
                    { id: syntheticMetaId, status: 'read', timestamp: '1765630100' },
                    // Out-of-order delayed 'sent' event MUST NOT downgrade 'READ' back to 'SENT'
                    { id: syntheticMetaId, status: 'sent', timestamp: '1765629900' },
                  ],
                },
              },
            ],
          },
        ],
      };
      const rawBuf = Buffer.from(JSON.stringify(webhookPayload));
      const validSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBuf).digest('hex');

      await assert.rejects(
        () => whatsappService.processWebhook(rawBuf, 'sha256=' + 'f'.repeat(64), webhookPayload),
        /Invalid Meta WhatsApp webhook signature/,
      );

      // Run OUTSIDE tenantAls.run (simulating @Public() Meta webhook call as nkc_app!)
      const webhookRes = await whatsappService.processWebhook(rawBuf, validSig, webhookPayload);
      assert.strictEqual(webhookRes.received, true);
      assert.strictEqual(webhookRes.updatedCount, 3);

      // Confirm persisted state inside MAIN_BRANCH_ID RLS context
      await tenantAls.run({ branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'adv37-verify' }, async () => {
        const updatedLog = await prismaService.whatsappLog.findFirst({
          where: { id: createdLogIds[0] },
        });
        assert.strictEqual(updatedLog?.status, 'READ');
        assert.ok(updatedLog?.sentAt);
        assert.ok(updatedLog?.deliveredAt);
        assert.ok(updatedLog?.readAt);

        // ADV-38: WhatsApp Settings Status & Usage Stats honor strict branch RLS under nkc_app
        const currentMonthIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
          .format(new Date())
          .slice(0, 7);
        const mainSettings = await whatsappService.getSettingsStatus(
          MAIN_BRANCH_ID,
          false,
          { id: adminUser.id, role: 'BRANCH_ADMIN' },
        );
        assert.strictEqual(mainSettings.providerMode, 'MOCK');
        assert.strictEqual(mainSettings.connection.status, 'MOCK_ACTIVE');
        assert.strictEqual(mainSettings.templateSummary.total, 6);
        assert.ok(mainSettings.webhook.lastWebhookReceivedAt, 'Fallback/webhook timestamp must resolve');

        const mainUsage = await whatsappService.getUsageStats(
          MAIN_BRANCH_ID,
          currentMonthIst,
          { id: adminUser.id, role: 'BRANCH_ADMIN' },
        );
        assert.strictEqual(mainUsage.totals.monthTotal, 1);
        assert.strictEqual(mainUsage.totals.read, 1);
        assert.strictEqual(mainUsage.totals.actualEstimatedCostInr, 0);
        assert.ok(mainUsage.totals.projectedCloudCostInr > 0);
      });

      // ADV-38 Cross-branch check: NORTH_BRANCH_ID usage stats MUST NOT count MAIN_BRANCH_ID logs
      await tenantAls.run({ branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'adv38-cross' }, async () => {
        const northUsage = await whatsappService.getUsageStats(
          NORTH_BRANCH_ID,
          undefined,
          { id: 'north-admin', role: 'BRANCH_ADMIN' },
        );
        assert.strictEqual(northUsage.totals.monthTotal, 0, 'North branch must see 0 Main branch WhatsApp logs');
      });
    } finally {
      await runTestCleanup(async (tx) => {
        if (createdLogIds.length > 0) {
          await tx.whatsappLog.deleteMany({ where: { id: { in: createdLogIds } } });
        }
        await tx.whatsappTemplate.deleteMany({ where: { branchId: MAIN_BRANCH_ID } });
        const stuIds = [studentMainId, studentNoPhoneId].filter(Boolean) as string[];
        if (stuIds.length > 0) {
          await tx.auditLog.deleteMany({ where: { studentId: { in: stuIds } } });
          await tx.enrollment.deleteMany({ where: { studentId: { in: stuIds } } });
          await tx.guardian.deleteMany({ where: { studentId: { in: stuIds } } });
          await tx.student.deleteMany({ where: { id: { in: stuIds } } });
        }
        if (batchMainId) {
          await tx.batch.deleteMany({ where: { id: batchMainId } });
        }
      });
    }
  });

  it('ADV-39: UsersService.create executes cleanly under nkc_app RLS, dispatches email non-blockingly, redacts AuditLog, and enforces cross-branch denial', async () => {
    const suffix = Date.now().toString().slice(-6);
    const createdEmail = `adv39.staff.${suffix}@nkc.edu.in`;
    const generatedPw = generateStaffPassword({
      mode: 'EMAIL_REFERENCE',
      email: createdEmail,
    });
    let createdUserId: string | null = null;
    const dispatchedEmails: any[] = [];

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('', { status: 200 })) as typeof fetch;

    try {
      const rolesAndActor = await tenantAls.run(
        { bypassRls: true, requestId: 'adv39-setup' },
        async () => {
          const branchAdmin = await prismaService.user.findFirst({
            where: { branchId: MAIN_BRANCH_ID, role: { name: 'BRANCH_ADMIN' } },
            select: { id: true, email: true, name: true, branchId: true },
          });
          const staffRole = await prismaService.role.findFirst({
            where: { name: 'RECEPTIONIST' },
            select: { id: true, name: true },
          });
          return { branchAdmin, staffRole };
        },
      );

      assert.ok(rolesAndActor.branchAdmin, 'BRANCH_ADMIN user required for ADV-39');
      assert.ok(rolesAndActor.staffRole, 'RECEPTIONIST role required for ADV-39');

      const mockEmailService: any = {
        sendStaffCredentialsEmail: async (params: any) => {
          dispatchedEmails.push(params);
          return { id: 'adv39_email_1', simulated: true, loginUrl: 'http://localhost:3000/login' };
        },
      };

      const usersService = new UsersService(prismaService, mockEmailService);

      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'adv39-create' },
        async () => {
          const createdRes = await usersService.create(
            {
              name: `ADV39 Staff ${suffix}`,
              phone: '9876543210',
              designation: 'Front Desk',
              email: createdEmail,
              password: generatedPw,
              roleId: rolesAndActor.staffRole!.id,
              branchId: MAIN_BRANCH_ID,
            },
            {
              sub: rolesAndActor.branchAdmin!.id,
              email: rolesAndActor.branchAdmin!.email,
              role: 'BRANCH_ADMIN',
              branchId: MAIN_BRANCH_ID,
            },
          );

          createdUserId = createdRes.id;
          assert.deepStrictEqual(createdRes.credentialEmail, {
            attempted: true,
            sent: true,
            recipient: createdEmail,
          });
          assert.strictEqual((createdRes as any).passwordHash, undefined);
          assert.ok(!JSON.stringify(createdRes).includes(generatedPw));
          assert.strictEqual(dispatchedEmails.length, 1);
          assert.strictEqual(dispatchedEmails[0].temporaryPassword, generatedPw);

          const persistedAudit = await prismaService.auditLog.findFirst({
            where: { branchId: MAIN_BRANCH_ID, entity: 'User', entityId: createdUserId },
          });
          assert.ok(persistedAudit, 'Redacted AuditLog must be written under nkc_app RLS');
          assert.ok(
            !JSON.stringify(persistedAudit).includes(generatedPw),
            'Persisted AuditLog MUST NEVER include temporaryPassword',
          );

          // Cross-branch staff creation by BRANCH_ADMIN must still be rejected 403
          await assert.rejects(
            () =>
              usersService.create(
                {
                  name: 'Cross Branch Staff',
                  phone: '9876543211',
                  email: `cross.${suffix}@nkc.edu.in`,
                  password: generatedPw,
                  roleId: rolesAndActor.staffRole!.id,
                  branchId: NORTH_BRANCH_ID,
                },
                {
                  sub: rolesAndActor.branchAdmin!.id,
                  email: rolesAndActor.branchAdmin!.email,
                  role: 'BRANCH_ADMIN',
                  branchId: MAIN_BRANCH_ID,
                },
              ),
            /assigned branch/i,
          );
        },
      );
    } finally {
      globalThis.fetch = origFetch;
      await runTestCleanup(async (tx) => {
        if (createdUserId) {
          await tx.auditLog.deleteMany({
            where: { entity: 'User', entityId: createdUserId },
          });
          await tx.user.deleteMany({ where: { id: createdUserId } });
        }
      });
    }
  });

  it('ADV-40: Bank mapping 025/023/017, Hostel AC+Laundry fees, Till-Present-Month dues & Global UTR 409 prevention under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv40-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    const utrValidation = new UtrValidationService(prismaService);
    const cashLedgerService = new CashLedgerService(prismaService, { emit: () => true } as any);
    const bankService = new BankAccountsService(
      prismaService,
      { emit: () => true } as any,
      utrValidation,
    );
    const feesService = new FeesService(
      prismaService,
      { send: async () => undefined } as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { sendSecurityAlert: async () => undefined } as any,
      { emit: () => true } as any,
      bankService,
      utrValidation,
      cashLedgerService,
    );
    const maintenanceService = new MaintenanceService(
      prismaService,
      { emit: () => true } as any,
      bankService,
      utrValidation,
      cashLedgerService,
    );
    const inventoryService = new InventoryService(prismaService, utrValidation, cashLedgerService);

    const accounts = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv40-accs' },
      async () => bankService.findAll(MAIN_BRANCH_ID),
    );
    const acc025 = accounts.find((a) => a.accountNumber === '327102000000025')!;
    const acc023 = accounts.find((a) => a.accountNumber === '327102000000023')!;
    const acc017 = accounts.find((a) => a.accountNumber === '327102000000017')!;
    assert.ok(acc025 && acc023 && acc017);
    assert.strictEqual(acc025.defaultFeeCategory, 'HOSTEL_MESS', '00025 must map to HOSTEL_MESS');
    assert.strictEqual(acc023.defaultFeeCategory, 'TUITION', '00023 must map to TUITION');
    assert.strictEqual(acc017.defaultFeeCategory, 'AMENITIES', '00017 must map to AMENITIES');

    const initBal025 = BigInt(acc025.currentBalance);
    const initBal023 = BigInt(acc023.currentBalance);
    const initBal017 = BigInt(acc017.currentBalance);

    const dupUtr = `UTR-GLOB-${suffix}`;
    let studentId: string | undefined;
    let student2Id: string | undefined;
    let structureId: string | undefined;
    let northStructureId: string | undefined;
    let cashTxIds: string[] = [];

    try {
      let northSessionId: string | undefined;
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv40-setup' },
        async () => {
          const [session, northSession] = await Promise.all([
            prismaService.academicSession.findFirst({
              where: { branchId: MAIN_BRANCH_ID, isActive: true },
            }),
            prismaService.academicSession.findFirst({
              where: { branchId: NORTH_BRANCH_ID, isActive: true },
            }),
          ]);
          northSessionId = northSession?.id ?? session?.id;

          const struct = await feesService.createFeeStructure(MAIN_BRANCH_ID, {
            name: `ADV40 Hostel AC+Laundry ${suffix}`,
            sessionId: session!.id,
            tuitionAmount: 4000000,    // ₹40,000
            hostelAcFee: 3600000,      // ₹36,000 AC
            hostelNonAcFee: 2400000,   // ₹24,000 Non-AC
            messAmount: 1800000,       // ₹18,000 Mess
            laundryFee: 600000,        // ₹6,000 Laundry (Amenities)
            otherAmount: 200000,       // ₹2,000 Other (Amenities)
            defaultInstallments: 2,    // Split into 2: today & +30d
            installmentIntervalDays: 45,
          });
          structureId = struct.id;

          const student = await prismaService.student.create({
            data: {
              branchId: MAIN_BRANCH_ID,
              sessionId: session!.id,
              enrollmentNumber: `ADV40A-${suffix}`,
              rollNumber: `9999060${suffix.slice(-3)}`,
              firstName: 'Hostel',
              lastName: 'ACStudent',
              dob: new Date('2009-04-10'),
              gender: 'MALE',
              isHosteler: true,
              hostelRoomType: 'AC',
              hasLaundry: true,
              status: 'ENROLLED',
            },
          });
          studentId = student.id;

          await feesService.assignFeePlan(
            MAIN_BRANCH_ID,
            {
              studentId: student.id,
              feeStructureId: struct.id,
              firstDueDate: new Date().toISOString().slice(0, 10),
            },
            actor,
          );

          const student2 = await prismaService.student.create({
            data: {
              branchId: NORTH_BRANCH_ID,
              sessionId: northSessionId,
              enrollmentNumber: `ADV40B-${suffix}`,
              rollNumber: `9998060${suffix.slice(-3)}`,
              firstName: 'Cross',
              lastName: 'Branch',
              dob: new Date('2009-05-10'),
              gender: 'FEMALE',
              isHosteler: false,
              status: 'ENROLLED',
            },
          });
          student2Id = student2.id;

          const northStruct = await feesService.createFeeStructure(NORTH_BRANCH_ID, {
            name: `ADV40 North Plan ${suffix}`,
            sessionId: northSessionId!,
            tuitionAmount: 1000000,
            defaultInstallments: 1,
          });
          northStructureId = northStruct.id;
          await feesService.assignFeePlan(
            NORTH_BRANCH_ID,
            { studentId: student2.id, feeStructureId: northStruct.id },
            actor,
          );

          const ledgerBefore = await feesService.getStudentLedger(student.id, MAIN_BRANCH_ID);
          // Total AC = ₹36k hostel + ₹18k mess = ₹54k; Total Other = ₹2k + ₹6k laundry = ₹8k
          assert.strictEqual(ledgerBefore.headBreakdown.hostelPending, 3600000);
          assert.strictEqual(ledgerBefore.headBreakdown.messPending, 1800000);
          assert.strictEqual(ledgerBefore.headBreakdown.otherPending, 800000);
          // Installment 1 (50%) due today <= month-end, Installment 2 due +45 days (next month) -> till-present-month = 50%
          assert.strictEqual(ledgerBefore.remainingHostelMessTillPresentMonth, 2700000);
          assert.strictEqual(ledgerBefore.remainingOtherFeeTillPresentMonth, 400000);

          // Collect payment on 023 (Tuition), 025 (Hostel), 017 (Amenities) with explicit UTR
          const receiptRes = await feesService.collectUnifiedPayment(
            MAIN_BRANCH_ID,
            {
              studentId: student.id,
              receiptDate: new Date().toISOString().slice(0, 10),
              paymentMode: PaymentMethod.ONLINE,
              splits: [
                { feeHead: 'TUITION', amount: 1000000, bankAccountId: acc023.id, utrNumber: dupUtr },
                { feeHead: 'HOSTEL', amount: 1000000, bankAccountId: acc025.id },
                { feeHead: 'OTHER', amount: 200000, bankAccountId: acc017.id },
              ],
            },
            actor,
          );
          assert.strictEqual(receiptRes.receipt.remainingHostelMessTillPresentMonth, 1700000);
          assert.strictEqual(receiptRes.receipt.remainingOtherFeeTillPresentMonth, 200000);

          // Verify duplicate UTR is REJECTED GLOBALLY (409) in another branch, Maintenance, Inventory & Bank Adjustments
          await assert.rejects(
            () =>
              feesService.collectUnifiedPayment(
                NORTH_BRANCH_ID,
                {
                  studentId: student2.id,
                  receiptDate: new Date().toISOString().slice(0, 10),
                  paymentMode: PaymentMethod.ONLINE,
                  splits: [
                    {
                      feeHead: 'TUITION',
                      amount: 500000,
                      bankAccountId: acc023.id,
                      utrNumber: `  ${dupUtr.toLowerCase()}  `,
                    },
                  ],
                },
                actor,
              ),
            (err: any) =>
              err instanceof ConflictException &&
              err.message === 'Duplicate UTR number: this UTR has already been recorded in the system.',
          );

          await assert.rejects(
            () =>
              maintenanceService.create(
                {
                  title: 'AC Repair Dup UTR',
                  category: ExpenseCategory.HVAC_AC,
                  amount: 100000,
                  paymentStatus: ExpensePaymentStatus.PAID,
                  paidAmount: 100000,
                  paymentMode: PaymentMethod.ONLINE,
                  paymentReference: dupUtr.toLowerCase(),
                },
                actor,
              ),
            (err: any) => err instanceof ConflictException,
          );

          await assert.rejects(
            () =>
              inventoryService.addInventoryItem(
                MAIN_BRANCH_ID,
                {
                  name: `Cleaning Liquid ${suffix}`,
                  category: InventoryCategory.CLEANING_ITEMS,
                  sku: `CLN-${suffix}`,
                  price: 5000,
                  minStockThreshold: 2,
                  initialStock: 5,
                  unitPurchaseCost: 4000,
                  paymentMode: PaymentMethod.ONLINE,
                  utrNumber: dupUtr,
                },
                actor.id,
              ),
            (err: any) => err instanceof ConflictException,
          );

          await assert.rejects(
            () =>
              bankService.adjustBalanceManually(
                acc023.id,
                {
                  newBalance: Number(initBal023) + 1000000 + 500,
                  referenceNo: dupUtr,
                  remarks: 'Duplicate UTR check',
                },
                actor,
                MAIN_BRANCH_ID,
              ),
            (err: any) => err instanceof ConflictException,
          );

          // Collect CASH fee payment and confirm auto-sync to CashTransaction
          const cashPayRes = await feesService.collectUnifiedPayment(
            MAIN_BRANCH_ID,
            {
              studentId: student.id,
              receiptDate: new Date().toISOString().slice(0, 10),
              paymentMode: PaymentMethod.CASH,
              splits: [{ feeHead: 'TUITION', amount: 500000 }],
            },
            actor,
          );

          const syncedCash = await prismaService.cashTransaction.findFirst({
            where: {
              branchId: MAIN_BRANCH_ID,
              referenceType: 'FEE_PAYMENT',
              referenceId: cashPayRes.transaction.id,
            },
          });
          assert.ok(syncedCash, 'CASH fee collection must auto-sync to cash_transactions');
          assert.strictEqual(syncedCash!.direction, 'INFLOW');
          assert.strictEqual(syncedCash!.amount, 500000);
          cashTxIds.push(syncedCash!.id);

          // North structure will be cleaned up reliably in finally block
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (cashTxIds.length > 0) {
          await tx.cashTransaction.deleteMany({ where: { id: { in: cashTxIds } } });
        }
        for (const sid of [studentId, student2Id].filter(Boolean) as string[]) {
          await tx.auditLog.deleteMany({ where: { studentId: sid } });
          await tx.feePaymentSplit.deleteMany({ where: { transaction: { studentId: sid } } });
          const pts = await tx.paymentTransaction.findMany({ where: { studentId: sid }, select: { id: true } });
          if (pts.length > 0) {
            await tx.bankAccountTransaction.deleteMany({
              where: { sourceType: 'FEE_PAYMENT', sourceId: { in: pts.map((p: any) => p.id) } },
            });
          }
          await tx.receipt.deleteMany({ where: { transaction: { studentId: sid } } });
          await tx.paymentTransaction.deleteMany({ where: { studentId: sid } });
          await tx.feeInstallment.deleteMany({ where: { studentId: sid } });
          await tx.student.deleteMany({ where: { id: sid } });
        }
        if (structureId) {
          await tx.feeStructure.deleteMany({ where: { id: structureId } });
        }
        if (northStructureId) {
          await tx.feeStructure.deleteMany({ where: { id: northStructureId } });
        }
        await tx.bankAccount.update({ where: { id: acc025.id }, data: { currentBalance: initBal025 } });
        await tx.bankAccount.update({ where: { id: acc023.id }, data: { currentBalance: initBal023 } });
        await tx.bankAccount.update({ where: { id: acc017.id }, data: { currentBalance: initBal017 } });
      });
    }
  });

  it('ADV-41: Cash Ledger auto-syncs Expenses & Inventory CLEANING_ITEMS/OTHER purchases, supports audited edits & enforces nkc_app RLS', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv41-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { branchId: MAIN_BRANCH_ID, role: { name: 'BRANCH_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, sub: adminUser!.id, role: 'BRANCH_ADMIN' } as any;

    const utrValidation = new UtrValidationService(prismaService);
    const cashLedgerService = new CashLedgerService(prismaService, { emit: () => true } as any);
    const maintenanceService = new MaintenanceService(
      prismaService,
      { emit: () => true } as any,
      undefined,
      utrValidation,
      cashLedgerService,
    );
    const inventoryService = new InventoryService(prismaService, utrValidation, cashLedgerService);

    let createdExpenseId: string | undefined;
    let createdItemId: string | undefined;
    let manualCashId: string | undefined;
    let extraCashIds: string[] = [];

    try {
      await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'adv41-main' },
        async () => {
          const exp = await maintenanceService.create(
            {
              title: `ADV41 Cash Cleaning ${suffix}`,
              category: ExpenseCategory.OTHER,
              customCategory: 'Pest Control',
              customLabel: 'Deep Sanitisation',
              amount: 250000, // ₹2,500
              paymentStatus: ExpensePaymentStatus.PAID,
              paymentMode: PaymentMethod.CASH,
              vendorName: 'CleanCare Co',
            },
            actor,
          );
          createdExpenseId = exp.id;
          assert.strictEqual((exp as any).customCategory, 'Pest Control');

          const item = await inventoryService.addInventoryItem(
            MAIN_BRANCH_ID,
            {
              name: `Floor Disinfectant ${suffix}`,
              category: InventoryCategory.CLEANING_ITEMS,
              customLabel: 'Sanitary Supply',
              sku: `CLN-${suffix}`,
              price: 15000,
              minStockThreshold: 2,
              initialStock: 10,
              unitPurchaseCost: 10000,
              totalPurchaseAmount: 100000, // ₹1,000
              paymentMode: PaymentMethod.CASH,
              supplierName: 'Hygiene Mart',
            },
            actor.id,
          );
          createdItemId = item.id;
          assert.strictEqual(item.category, InventoryCategory.CLEANING_ITEMS);

          // Record manual inflow + deposit & edit one with mandatory reason
          const manualIn = await cashLedgerService.create(
            MAIN_BRANCH_ID,
            {
              direction: 'INFLOW',
              category: 'OTHER',
              customCategory: 'Canteen Rent',
              amount: 1000000, // ₹10,000
              description: `ADV41 Counter Cash ${suffix}`,
              partyName: 'Canteen Vendor',
            },
            actor,
          );
          manualCashId = manualIn.id;

          const depositTx = await cashLedgerService.create(
            MAIN_BRANCH_ID,
            {
              direction: 'OUTFLOW',
              entryType: 'DEPOSIT',
              category: 'CASH_DEPOSIT',
              amount: 400000, // ₹4,000
              description: `ADV41 Bank Deposit ${suffix}`,
            },
            actor,
          );
          extraCashIds.push(depositTx.id);

          const edited = await cashLedgerService.update(
            manualIn.id,
            MAIN_BRANCH_ID,
            {
              amount: 1200000, // ₹12,000 (+₹2k)
              lastEditReason: 'Corrected denomination bundle count',
            },
            actor,
          );
          assert.strictEqual(edited.amount, 1200000);
          assert.strictEqual(edited.lastEditReason, 'Corrected denomination bundle count');

          const editAudit = await prismaService.auditLog.findFirst({
            where: { branchId: MAIN_BRANCH_ID, entity: 'CashTransaction', entityId: manualIn.id, action: 'UPDATE' },
          });
          assert.ok(editAudit && JSON.stringify(editAudit.newData).includes('Corrected denomination bundle count'));

          const ledgerView = await cashLedgerService.findAll(MAIN_BRANCH_ID, {
            search: `ADV41`,
            page: 1,
            limit: 50,
          });
          // Received: 12,00,000 (wait: exp & item descriptions don't have ADV41 on item unless name matched; exp has ADV41, item doesn't -> let's query without search or search all)
          assert.ok(ledgerView.summary.totalCashReceived >= 1200000);
          assert.ok(ledgerView.summary.totalCashDeposited >= 400000);

          const allMain = await cashLedgerService.findAll(MAIN_BRANCH_ID, { page: 1, limit: 100 });
          const syncedExp = allMain.items.find(
            (i: any) => i.referenceType === 'MAINTENANCE_EXPENSE' && i.referenceId === exp.id,
          );
          const syncedInv = allMain.items.find(
            (i: any) => i.referenceType === 'INVENTORY_PURCHASE' && i.description.includes(item.name),
          );
          assert.ok(syncedExp && syncedExp.amount === 250000);
          assert.ok(syncedInv && syncedInv.amount === 100000);
        },
      );

      // Verify strict nkc_app cross-tenant RLS on cash_transactions
      await tenantAls.run(
        { branchId: NORTH_BRANCH_ID, bypassRls: false, requestId: 'adv41-cross' },
        async () => {
          const crossRows = await prismaService.cashTransaction.findMany({
            where: { id: manualCashId! },
          });
          assert.strictEqual(crossRows.length, 0, 'NORTH branch must NOT see MAIN branch cash transactions');
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        if (createdItemId) {
          const purchases = await tx.inventoryPurchase.findMany({ where: { itemId: createdItemId }, select: { id: true } });
          if (purchases.length > 0) {
            await tx.cashTransaction.deleteMany({
              where: { referenceType: 'INVENTORY_PURCHASE', referenceId: { in: purchases.map((p: any) => p.id) } },
            });
          }
          await tx.inventoryPurchase.deleteMany({ where: { itemId: createdItemId } });
          await tx.stockTransaction.deleteMany({ where: { itemId: createdItemId } });
          await tx.inventoryItem.deleteMany({ where: { id: createdItemId } });
        }
        if (createdExpenseId) {
          await tx.cashTransaction.deleteMany({
            where: { referenceType: 'MAINTENANCE_EXPENSE', referenceId: createdExpenseId },
          });
          await tx.maintenanceExpense.deleteMany({ where: { id: createdExpenseId } });
        }
        if (manualCashId) {
          await tx.auditLog.deleteMany({ where: { entity: 'CashTransaction', entityId: manualCashId } });
          await tx.cashTransaction.deleteMany({ where: { id: manualCashId } });
        }
        for (const eid of extraCashIds) {
          await tx.auditLog.deleteMany({ where: { entity: 'CashTransaction', entityId: eid } });
          await tx.cashTransaction.deleteMany({ where: { id: eid } });
        }
      });
    }
  });

  it('ADV-42: Branch JUNIOR/SENIOR, Lead fatherName/address/comments + conversion prefill, and 10-digit Student Reg/Roll generators under nkc_app', async () => {
    const suffix = Date.now().toString().slice(-6);
    const adminUser = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv42-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { role: { name: 'SUPER_ADMIN' } },
          select: { id: true, branchId: true, email: true, name: true },
        }),
    );
    assert.ok(adminUser?.id);
    const actor = { ...adminUser, role: 'SUPER_ADMIN' } as any;

    const branchesService = new BranchesService(prismaService);
    const admissionsService = new AdmissionsService(
      prismaService,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { emit: () => true } as any,
    );
    const studentsService = new StudentsService(
      prismaService,
      {} as any,
      { get: () => 'nkc-ims-vault' } as any,
      { incr: async () => 1, set: async () => 'OK', del: async () => 1 } as any,
      { emit: () => true } as any,
    );

    let juniorBranchId: string | undefined;
    let leadId: string | undefined;
    let convertedStudentId: string | undefined;
    let directStudentId: string | undefined;
    let testSessionId: string | undefined;
    let testBatch11Id: string | undefined;

    try {
      const jrBranch = await branchesService.create({
        name: `NKC Junior Campus ${suffix}`,
        code: `JR-${suffix}`,
        academicLevel: 'JUNIOR',
        address: 'Sector 4, Junior Academic Wing',
        contactPhone: '+919988776655',
        hostelFee: 0,
        messFee: 0,
        isActive: true,
      });
      juniorBranchId = jrBranch.id;
      assert.strictEqual((jrBranch as any).academicLevel, 'JUNIOR');

      await tenantAls.run(
        { branchId: juniorBranchId, bypassRls: false, requestId: 'adv42-flow' },
        async () => {
          const sess = await prismaService.academicSession.findFirst({
            where: { branchId: juniorBranchId!, isActive: true },
          });
          testSessionId = sess!.id;

          const batch11 = await prismaService.batch.create({
            data: {
              branchId: juniorBranchId!,
              sessionId: sess!.id,
              name: '11th NEET',
              startDate: sess!.startDate,
              endDate: sess!.endDate,
              capacity: 60,
            },
          });
          testBatch11Id = batch11.id;

          // Create Lead with fatherName, address, comments (#11)
          const lead = await admissionsService.createLead(juniorBranchId!, {
            name: `Aarav Mishra`,
            fatherName: `Sanjay Mishra ${suffix}`,
            phone: '9876500112',
            address: `Kankarbagh Colony ${suffix}`,
            comments: `Scholarship inquiry for NEET batch ${suffix}`,
            sessionId: sess!.id,
            batchId: batch11.id,
          });
          leadId = lead.id;
          assert.strictEqual((lead as any).fatherName, `Sanjay Mishra ${suffix}`);

          // Search by fatherName / address / comments
          const searchHits = await admissionsService.getLeads(juniorBranchId!, {
            search: `Kankarbagh Colony ${suffix}`,
          });
          assert.ok(searchHits.some((l: any) => l.id === lead.id));

          // Preview next identifiers (#15)
          const preview = await studentsService.getNextIdentifiers(juniorBranchId!, {
            batchId: batch11.id,
            sessionId: sess!.id,
            admissionDate: '2027-02-10',
          });
          assert.strictEqual(preview.enrollmentNumber.length, 10);
          assert.strictEqual(preview.rollNumber.length, 10);
          assert.ok(preview.enrollmentNumber.startsWith('270211'));
          assert.ok(preview.rollNumber.startsWith('2627111')); // session seeded 2026-27 -> 2627, cc=11, o=1

          // Advance lead cleanly through LeadStateMachine before conversion
          await admissionsService.updateLeadStatus(lead.id, 'CONTACTED', actor, juniorBranchId!);
          await admissionsService.updateLeadStatus(lead.id, 'COUNSELED', actor, juniorBranchId!);
          await admissionsService.updateLeadStatus(lead.id, 'ADMISSION_PENDING', actor, juniorBranchId!);

          // Convert Lead -> inherits fatherName guardian + address + generates 10-digit reg & roll
          const conv = await admissionsService.convertLeadToStudent(
            lead.id,
            {
              dob: '2010-03-14',
              gender: 'MALE',
              parentPhone: '9876500112',
            },
            actor,
            undefined,
            juniorBranchId!,
          );
          convertedStudentId = conv.student.id;
          assert.strictEqual(conv.student.address, `Kankarbagh Colony ${suffix}`);
          assert.strictEqual(conv.student.enrollmentNumber.length, 10);
          assert.strictEqual((conv.student as any).rollNumber.length, 10);

          const directCreated = await studentsService.createStudent(
            {
              firstName: 'Second',
              lastName: 'Student',
              dob: new Date('2010-08-20'),
              gender: 'FEMALE',
              branchId: juniorBranchId!,
              batchId: batch11.id,
              sessionId: sess!.id,
              admissionDate: new Date('2027-02-15'),
              isHosteler: false,
              discountPercent: 0,
              paymentType: 'LUMP_SUM',
              guardians: [
                {
                  name: 'Guardian Two',
                  relationship: 'Mother',
                  phone: '9876500222',
                  isPrimary: true,
                },
              ],
            },
            juniorBranchId!,
            actor,
          );
          directStudentId = directCreated.id;
          assert.strictEqual((directCreated as any).academicLevel, 'JUNIOR');
          assert.ok(directCreated.enrollmentNumber.startsWith('270211'));
          assert.ok((directCreated as any).rollNumber.startsWith('2627111'));
          assert.strictEqual(directCreated.enrollmentNumber.length, 10);
          assert.strictEqual((directCreated as any).rollNumber.length, 10);
        },
      );
    } finally {
      await runTestCleanup(async (tx) => {
        for (const sid of [convertedStudentId, directStudentId].filter(Boolean) as string[]) {
          await tx.auditLog.deleteMany({ where: { studentId: sid } });
          await tx.enrollment.deleteMany({ where: { studentId: sid } });
          await tx.guardian.deleteMany({ where: { studentId: sid } });
          await tx.student.deleteMany({ where: { id: sid } });
        }
        if (leadId) {
          await tx.lead.deleteMany({ where: { id: leadId } });
        }
        if (testBatch11Id) {
          await tx.batch.deleteMany({ where: { id: testBatch11Id } });
        }
        if (juniorBranchId) {
          await tx.batch.deleteMany({ where: { branchId: juniorBranchId } });
          await tx.academicSession.deleteMany({ where: { branchId: juniorBranchId } });
          await tx.branch.deleteMany({ where: { id: juniorBranchId } });
        } else if (testSessionId) {
          await tx.academicSession.deleteMany({ where: { id: testSessionId } });
        }
      });
    }
  });

  it('ADV-43: ACCOUNTANT RBAC grants access to /admission, /hr, /staff, /cash-ledger while blocking lead deletion & privilege escalation under nkc_app', async () => {
    const caslFactory = new CaslAbilityFactory(prismaService);
    const accountantAbility = await caslFactory.createForUser({
      sub: 'accountant-id',
      email: 'accountant@nkc.edu.in',
      role: 'ACCOUNTANT',
      branchId: MAIN_BRANCH_ID,
    });

    assert.ok(accountantAbility.can(Action.Read, 'Lead'));
    assert.ok(accountantAbility.can(Action.Create, 'Lead'));
    assert.ok(accountantAbility.can(Action.Update, 'Lead'));
    assert.ok(accountantAbility.can(Action.Read, 'Employee'));
    assert.ok(accountantAbility.can(Action.Create, 'Employee'));
    assert.ok(accountantAbility.can(Action.Update, 'Employee'));
    assert.ok(accountantAbility.can(Action.Read, 'TeacherProfile'));
    assert.ok(accountantAbility.can(Action.Create, 'TeacherProfile'));
    assert.ok(accountantAbility.can(Action.Read, 'PayrollRecord'));
    assert.ok(accountantAbility.can(Action.Read, 'User'));
    assert.ok(accountantAbility.can(Action.Create, 'User'));
    assert.ok(accountantAbility.can(Action.Update, 'User'));
    assert.ok(accountantAbility.can(Action.Read, 'Role'));
    assert.ok(accountantAbility.can(Action.Read, 'CashTransaction'));
    assert.ok(accountantAbility.can(Action.Create, 'CashTransaction'));
    assert.ok(accountantAbility.can(Action.Update, 'CashTransaction'));

    // Admissions permanent retention blocks delete even if role has privileges
    const admissionsService = new AdmissionsService(
      prismaService,
      { incr: async () => 1, set: async () => 'OK' } as any,
      { emit: () => true } as any,
    );
    assert.throws(() => admissionsService.blockLeadDeletion(), /permanently retained/i);

    // ACCOUNTANT cannot assign SUPER_ADMIN role in /users
    const roles = await prismaService.role.findMany({
      where: { name: { in: ['SUPER_ADMIN', 'RECEPTIONIST'] } },
      select: { id: true, name: true },
    });
    const superAdminRole = roles.find((r) => r.name === 'SUPER_ADMIN');
    const recRole = roles.find((r) => r.name === 'RECEPTIONIST');
    assert.ok(superAdminRole && recRole);

    const dispatched: any[] = [];
    const usersService = new UsersService(prismaService, {
      sendStaffCredentialsEmail: async (p: any) => {
        dispatched.push(p);
        return { id: 'em-1', simulated: true, loginUrl: 'http://localhost:3000/login' };
      },
    } as any);

    const pw = generateStaffPassword({ mode: 'RANDOM' });
    await assert.rejects(
      () =>
        usersService.create(
          {
            name: 'Escalated',
            phone: '9876543210',
            email: `esc-${Date.now()}@nkc.edu.in`,
            password: pw,
            roleId: superAdminRole!.id,
            branchId: MAIN_BRANCH_ID,
          },
          {
            sub: 'accountant-id',
            email: 'acc@nkc.edu.in',
            role: 'ACCOUNTANT',
            branchId: MAIN_BRANCH_ID,
          },
        ),
      ForbiddenException,
    );

    // ACCOUNTANT CAN create a regular staff member in own branch and dispatches credential email
    let createdStaffId: string | undefined;
    const realActor = await tenantAls.run(
      { branchId: MAIN_BRANCH_ID, bypassRls: true, requestId: 'adv43-actor' },
      async () =>
        prismaService.user.findFirst({
          where: { branchId: MAIN_BRANCH_ID },
          select: { id: true, email: true, name: true },
        }),
    );
    const accountantActor = {
      sub: realActor!.id,
      email: 'acc@nkc.edu.in',
      name: 'Accountant Actor',
      role: 'ACCOUNTANT',
      branchId: MAIN_BRANCH_ID,
    };
    try {
      const email = `acc.created.${Date.now()}@nkc.edu.in`;
      const created = await tenantAls.run(
        { branchId: MAIN_BRANCH_ID, bypassRls: false, requestId: 'adv43-create' },
        async () =>
          usersService.create(
            {
              name: 'Front Desk From Accountant',
              phone: '9876543212',
              email,
              password: pw,
              roleId: recRole!.id,
              branchId: MAIN_BRANCH_ID,
            },
            accountantActor,
          ),
      );
      createdStaffId = created.id;
      assert.strictEqual(created.credentialEmail.sent, true);
      assert.strictEqual(dispatched.length, 1);
    } finally {
      if (createdStaffId) {
        await runTestCleanup(async (tx) => {
          await tx.auditLog.deleteMany({ where: { entity: 'User', entityId: createdStaffId } });
          await tx.user.deleteMany({ where: { id: createdStaffId } });
        });
      }
    }
  });
});
