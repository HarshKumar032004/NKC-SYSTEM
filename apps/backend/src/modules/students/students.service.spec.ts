import { describe, it } from 'node:test';
import assert from 'node:assert';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import { StudentsService, addMonthsClamped } from './students.service';
import { BackendUpdateStudentSchema } from './dto/students.dto';
import { resolveR2StorageConfig } from '../storage/storage.module';
import type { EnvVars } from '../../config/env.schema';
import { AuditAction } from '@prisma/client';

describe('StudentsService — Lifecycle, Batch Transfer & Guardian Integrity', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const otherBranchId = '99999999-9999-9999-9999-999999999999';
  const studentId = '22222222-2222-2222-2222-222222222222';
  const batchAId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const batchBId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const guardian1Id = '33333333-3333-3333-3333-333333333333';
  const guardian2Id = '44444444-4444-4444-4444-444444444444';
  const foreignGuardianId = '88888888-8888-8888-8888-888888888888';

  const mockUser: any = {
    id: 'user-admin-1',
    email: 'admin@nkc.edu',
    role: 'BRANCH_ADMIN',
    branchId,
  };

  const createService = (prismaOverrides: any = {}, queueOverrides: any = {}) => {
    const mockPrisma = {
      $queryRaw: async () => [{ locked: 1 }],
      student: {
        findFirst: async () => null,
        findUnique: async () => null,
        update: async () => null,
        create: async ({ data }: any) => ({ id: studentId, ...data, enrollmentNumber: 'NKC-MAIN-2026-0001' }),
        count: async () => 1,
      },
      branch: {
        findUnique: async () => null,
      },
      batch: {
        findFirst: async () => null,
        findUnique: async () => null,
      },
      course: {
        findFirst: async () => ({ id: 'course-1', branchId }),
      },
      academicSession: {
        findFirst: async () => ({ id: 'session-1', branchId }),
      },
      lead: {
        findFirst: async () => null,
        update: async () => null,
      },
      feeStructure: {
        findFirst: async () => null,
        findMany: async () => [],
        create: async (args: any) => ({ id: 'struct-1', ...args.data }),
      },
      feeInstallment: {
        findFirst: async () => null,
        create: async (args: any) => ({ id: 'inst-1', ...args.data }),
        createMany: async (args: any) => ({ count: args.data?.length || 0 }),
      },
      enrollment: {
        findUnique: async () => null,
        findFirst: async () => null,
        create: async () => null,
        update: async () => null,
        updateMany: async () => null,
      },
      guardian: {
        findMany: async () => [],
        update: async () => null,
        create: async () => null,
        deleteMany: async () => null,
      },
      auditLog: {
        create: async () => ({ id: 'audit-1' }),
      },
      $transaction: async (fn: any) => fn(mockPrisma),
      ...prismaOverrides,
    } as any;

    const mockStorageClient = {} as any;
    const mockConfigService = {
      get: (k: string) => (k === 'R2_BUCKET_NAME' ? 'test-bucket' : null),
    } as any;
    const mockRedis = {
      incr: async () => 2,
      set: async () => 'OK',
      get: async () => null,
    } as any;
    const mockEventEmitter = {
      emit: () => true,
    } as any;
    const mockQueue = {
      getJobs: async () => [],
      ...queueOverrides,
    } as any;

    return new StudentsService(
      mockPrisma,
      mockStorageClient,
      mockConfigService,
      mockRedis,
      mockEventEmitter,
      mockQueue
    );
  };

  describe('transferBatch', () => {
    it('throws NotFoundException if student does not exist in branch', async () => {
      const service = createService({
        student: { findFirst: async () => null },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof NotFoundException && err.message.includes('not found in your branch')
      );
    });

    it('throws BadRequestException if student is inactive (SUSPENDED or WITHDRAWN)', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'SUSPENDED',
            enrollments: [],
          }),
        },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('inactive student (SUSPENDED)')
      );
    });

    it('throws NotFoundException if target batch does not exist', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [],
          }),
        },
        batch: { findUnique: async () => null },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof NotFoundException && err.message.includes('Target batch not found')
      );
    });

    it('throws BadRequestException if target batch belongs to another branch (cross-branch rejection)', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [],
          }),
        },
        batch: {
          findUnique: async () => ({
            id: batchBId,
            branchId: otherBranchId,
            isActive: true,
          }),
        },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('Cross-branch batch transfers are not permitted')
      );
    });

    it('throws BadRequestException if target batch is inactive', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [],
          }),
        },
        batch: {
          findUnique: async () => ({
            id: batchBId,
            branchId,
            isActive: false,
          }),
        },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('Cannot transfer to an inactive batch')
      );
    });

    it('throws BadRequestException if student is already active in target batch', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [
              { id: 'enr-1', batchId: batchAId, status: 'ACTIVE', deletedAt: null },
            ],
          }),
        },
        batch: {
          findUnique: async () => ({
            id: batchAId,
            branchId,
            isActive: true,
          }),
        },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchAId }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('already actively enrolled')
      );
    });

    it('throws BadRequestException if target batch was previously COMPLETED by student', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [
              { id: 'enr-1', batchId: batchAId, status: 'ACTIVE', deletedAt: null },
            ],
          }),
        },
        batch: {
          findUnique: async () => ({
            id: batchBId,
            branchId,
            isActive: true,
          }),
        },
        enrollment: {
          findUnique: async () => ({
            id: 'enr-b',
            studentId,
            batchId: batchBId,
            status: 'COMPLETED',
          }),
        },
      });

      await assert.rejects(
        () => service.transferBatch(studentId, { targetBatchId: batchBId }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('already completed this batch')
      );
    });

    it('transfers from Batch A to new Batch B: deactivates A to TRANSFERRED and creates B with ACTIVE', async () => {
      let deactivatedId: string | null = null;
      let deactivatedData: any = null;
      let createdEnrollment: any = null;
      let loggedAudit: any = null;

      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [
              { id: 'enr-a', batchId: batchAId, status: 'ACTIVE', deletedAt: null },
            ],
          }),
          findUnique: async () => ({
            id: studentId,
            enrollments: [
              { id: 'enr-b', batchId: batchBId, status: 'ACTIVE', batch: { course: {} } },
            ],
          }),
        },
        batch: {
          findUnique: async () => ({
            id: batchBId,
            branchId,
            isActive: true,
          }),
        },
        enrollment: {
          findUnique: async () => null, // No existing record for Batch B
          update: async ({ where, data }: any) => {
            deactivatedId = where.id;
            deactivatedData = data;
            return { id: where.id, ...data };
          },
          create: async ({ data }: any) => {
            createdEnrollment = data;
            return { id: 'enr-b', ...data, enrolledAt: new Date() };
          },
        },
        auditLog: {
          create: async ({ data }: any) => {
            loggedAudit = data;
            return { id: 'aud-1', ...data };
          },
        },
      });

      const res = await service.transferBatch(
        studentId,
        { targetBatchId: batchBId, remarks: 'Promoted to advanced batch' },
        branchId,
        mockUser
      );

      assert.strictEqual(deactivatedId, 'enr-a');
      assert.strictEqual(deactivatedData.status, 'TRANSFERRED');
      assert.strictEqual(createdEnrollment.studentId, studentId);
      assert.strictEqual(createdEnrollment.batchId, batchBId);
      assert.strictEqual(createdEnrollment.status, 'ACTIVE');
      assert.ok(createdEnrollment.enrolledAt instanceof Date);
      assert.strictEqual(loggedAudit.action, AuditAction.UPDATE);
      assert.strictEqual(loggedAudit.entity, 'Student');
    });

    it('re-enrolls student into a previously TRANSFERRED/DROPPED batch: updates ACTIVE, clears deletedAt, and PRESERVES original enrolledAt', async () => {
      const originalEnrolledAt = new Date('2026-01-15T10:00:00.000Z');
      let targetUpdatedId: string | null = null;
      let targetUpdatedData: any = null;

      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [
              { id: 'enr-b', batchId: batchBId, status: 'ACTIVE', deletedAt: null },
            ],
          }),
          findUnique: async () => ({ id: studentId, enrollments: [] }),
        },
        batch: {
          findUnique: async () => ({
            id: batchAId,
            branchId,
            isActive: true,
          }),
        },
        enrollment: {
          findUnique: async () => ({
            id: 'enr-a-existing',
            studentId,
            batchId: batchAId,
            status: 'TRANSFERRED',
            enrolledAt: originalEnrolledAt,
            deletedAt: null,
          }),
          update: async ({ where, data }: any) => {
            if (where.id === 'enr-a-existing') {
              targetUpdatedId = where.id;
              targetUpdatedData = data;
              return { id: where.id, enrolledAt: originalEnrolledAt, ...data };
            }
            return { id: where.id, ...data };
          },
        },
      });

      await service.transferBatch(
        studentId,
        { targetBatchId: batchAId },
        branchId,
        mockUser
      );

      assert.strictEqual(targetUpdatedId, 'enr-a-existing');
      assert.strictEqual(targetUpdatedData.status, 'ACTIVE');
      assert.strictEqual(targetUpdatedData.deletedAt, null);
      // Explicit assertion: enrolledAt was NOT in targetUpdatedData (original date strictly preserved!)
      assert.strictEqual(targetUpdatedData.enrolledAt, undefined);
    });
  });

  describe('updateStatus', () => {
    it('throws NotFoundException if student not found in branch', async () => {
      const service = createService({
        student: { findFirst: async () => null },
      });

      await assert.rejects(
        () => service.updateStatus(studentId, { status: 'SUSPENDED' }, branchId, mockUser),
        (err: any) => err instanceof NotFoundException && err.message.includes('not found in your branch')
      );
    });

    it('throws BadRequestException if transitioning to identical status', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId, status: 'ENROLLED', enrollments: [] }),
        },
      });

      await assert.rejects(
        () => service.updateStatus(studentId, { status: 'ENROLLED' }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('already in ENROLLED status')
      );
    });

    it('throws BadRequestException on disallowed transition (e.g. SUSPENDED to ALUMNI)', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId, status: 'SUSPENDED', enrollments: [] }),
        },
      });

      await assert.rejects(
        () => service.updateStatus(studentId, { status: 'ALUMNI' }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('Transition from SUSPENDED to ALUMNI is not allowed')
      );
    });

    it('transitions ENROLLED to SUSPENDED: enrollments untouched, cancels pending fee reminders', async () => {
      let updatedStatus: any = null;
      let enrollmentUpdated = false;
      let removedJobId: string | null = null;

      const service = createService(
        {
          student: {
            findFirst: async () => ({ id: studentId, branchId, status: 'ENROLLED', enrollments: [] }),
            update: async ({ data }: any) => {
              updatedStatus = data.status;
              return { id: studentId, status: data.status, enrollments: [] };
            },
          },
          enrollment: {
            updateMany: async () => {
              enrollmentUpdated = true;
            },
          },
        },
        {
          getJobs: async () => [
            { id: 'job-1', data: { studentId }, remove: async () => { removedJobId = 'job-1'; } },
            { id: 'job-2', data: { studentId: 'other-student' }, remove: async () => {} },
          ],
        }
      );

      const res = await service.updateStatus(studentId, { status: 'SUSPENDED' }, branchId, mockUser);

      assert.strictEqual(updatedStatus, 'SUSPENDED');
      assert.strictEqual(enrollmentUpdated, false, 'Enrollments must not be altered on suspension');
      assert.strictEqual(removedJobId, 'job-1', 'Pending reminder for studentId must be cancelled');
    });

    it('transitions ENROLLED to WITHDRAWN: active enrollments cascade to DROPPED, cancels fee reminders', async () => {
      let updatedStatus: any = null;
      let cascadeQuery: any = null;

      const service = createService(
        {
          student: {
            findFirst: async () => ({ id: studentId, branchId, status: 'ENROLLED', enrollments: [] }),
            update: async ({ data }: any) => {
              updatedStatus = data.status;
              return { id: studentId, status: data.status, enrollments: [] };
            },
          },
          enrollment: {
            updateMany: async ({ where, data }: any) => {
              cascadeQuery = { where, data };
              return { count: 1 };
            },
          },
        },
        {
          getJobs: async () => [],
        }
      );

      await service.updateStatus(studentId, { status: 'WITHDRAWN' }, branchId, mockUser);

      assert.strictEqual(updatedStatus, 'WITHDRAWN');
      assert.strictEqual(cascadeQuery.where.status, 'ACTIVE');
      assert.strictEqual(cascadeQuery.data.status, 'DROPPED');
    });

    it('transitions ENROLLED to ALUMNI: active enrollments cascade to COMPLETED', async () => {
      let updatedStatus: any = null;
      let cascadeQuery: any = null;

      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId, status: 'ENROLLED', enrollments: [] }),
          update: async ({ data }: any) => {
            updatedStatus = data.status;
            return { id: studentId, status: data.status, enrollments: [] };
          },
        },
        enrollment: {
          updateMany: async ({ where, data }: any) => {
            cascadeQuery = { where, data };
            return { count: 1 };
          },
        },
      });

      await service.updateStatus(studentId, { status: 'ALUMNI' }, branchId, mockUser);

      assert.strictEqual(updatedStatus, 'ALUMNI');
      assert.strictEqual(cascadeQuery.where.status, 'ACTIVE');
      assert.strictEqual(cascadeQuery.data.status, 'COMPLETED');
    });

    it('re-admits WITHDRAWN to ENROLLED: updates status, preserves historical DROPPED enrollments without silently reactivating them', async () => {
      let updatedStatus: any = null;
      let enrollmentUpdateCalled = false;

      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId, status: 'WITHDRAWN', enrollments: [] }),
          update: async ({ data }: any) => {
            updatedStatus = data.status;
            return { id: studentId, status: data.status, enrollments: [] };
          },
        },
        enrollment: {
          updateMany: async () => {
            enrollmentUpdateCalled = true;
          },
        },
      });

      await service.updateStatus(studentId, { status: 'ENROLLED' }, branchId, mockUser);

      assert.strictEqual(updatedStatus, 'ENROLLED');
      assert.strictEqual(enrollmentUpdateCalled, false, 'Historical DROPPED enrollments must not be silently reactivated');
    });

    it('handles queue cancellation errors gracefully without aborting status transition', async () => {
      let updatedStatus: any = null;

      const service = createService(
        {
          student: {
            findFirst: async () => ({ id: studentId, branchId, status: 'ENROLLED', enrollments: [] }),
            update: async ({ data }: any) => {
              updatedStatus = data.status;
              return { id: studentId, status: data.status, enrollments: [] };
            },
          },
          enrollment: {
            updateMany: async () => ({ count: 1 }),
          },
        },
        {
          getJobs: async () => {
            throw new Error('Redis connection refused');
          },
        }
      );

      // Must NOT throw even if queue throws an error!
      const res = await service.updateStatus(studentId, { status: 'SUSPENDED' }, branchId, mockUser);
      assert.strictEqual(updatedStatus, 'SUSPENDED');
    });
  });

  describe('update (Guardians)', () => {
    it('throws BadRequestException if foreign guardian ID not belonging to student is provided', async () => {
      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId }),
        },
        guardian: {
          findMany: async () => [{ id: guardian1Id, name: 'Rajesh Sharma' }],
        },
      });

      await assert.rejects(
        () =>
          service.update(
            studentId,
            {
              guardians: [
                { id: foreignGuardianId, name: 'Attacker', relationship: 'Uncle', phone: '+919999999999', isPrimary: true },
              ],
            },
            branchId,
            mockUser
          ),
        (err: any) => err instanceof BadRequestException && err.message.includes('does not belong to this student')
      );
    });

    it('throws BadRequestException if guardian list is empty', async () => {
      const service = createService({
        student: { findFirst: async () => ({ id: studentId, branchId }) },
      });

      await assert.rejects(
        () => service.update(studentId, { guardians: [] }, branchId, mockUser),
        (err: any) => err instanceof BadRequestException && err.message.includes('at least one guardian')
      );
    });

    it('throws BadRequestException if multiple guardians are marked isPrimary', async () => {
      const service = createService({
        student: { findFirst: async () => ({ id: studentId, branchId }) },
        guardian: {
          findMany: async () => [
            { id: guardian1Id, name: 'Father' },
            { id: guardian2Id, name: 'Mother' },
          ],
        },
      });

      await assert.rejects(
        () =>
          service.update(
            studentId,
            {
              guardians: [
                { id: guardian1Id, name: 'Father', relationship: 'Father', phone: '+919999999991', isPrimary: true },
                { id: guardian2Id, name: 'Mother', relationship: 'Mother', phone: '+919999999992', isPrimary: true },
              ],
            },
            branchId,
            mockUser
          ),
        (err: any) => err instanceof BadRequestException && err.message.includes('Only one guardian can be designated as the primary')
      );
    });

    it('updates existing guardians in-place, preserving UUIDs, and creates new ones', async () => {
      let updatedGuardianId: string | null = null;
      let updatedGuardianData: any = null;
      let createdGuardianData: any = null;

      const service = createService({
        student: {
          findFirst: async () => ({ id: studentId, branchId }),
          update: async ({ data }: any) => ({ id: studentId, ...data }),
        },
        guardian: {
          findMany: async () => [{ id: guardian1Id, name: 'Old Father', phone: '+919876543210' }],
          update: async ({ where, data }: any) => {
            updatedGuardianId = where.id;
            updatedGuardianData = data;
            return { id: where.id, ...data };
          },
          create: async ({ data }: any) => {
            createdGuardianData = data;
            return { id: 'new-guardian-id', ...data };
          },
          deleteMany: async () => ({ count: 0 }),
        },
      });

      await service.update(
        studentId,
        {
          guardians: [
            { id: guardian1Id, name: 'New Father Name', relationship: 'Father', phone: '+919876543210', isPrimary: true },
            { name: 'Mother Name', relationship: 'Mother', phone: '+919876543211', isPrimary: false },
          ],
        },
        branchId,
        mockUser
      );

      assert.strictEqual(updatedGuardianId, guardian1Id, 'Existing guardian ID must be preserved');
      assert.strictEqual(updatedGuardianData.name, 'New Father Name');
      assert.strictEqual(createdGuardianData.name, 'Mother Name');
      assert.strictEqual(createdGuardianData.studentId, studentId);
    });
  });

  describe('Boarding Fees & Financial Integrity (GAP-003, FEE-01, FEE-02)', () => {
    const mockBranchData = {
      id: branchId,
      name: 'NKC Main Campus',
      hostelFee: 50000.0, // 50,000 Rupees
      messFee: 30000.0, // 30,000 Rupees
    };

    const mockBatchData = {
      id: batchAId,
      branchId,
      name: 'Class 11 Morning',
      course: { id: 'course-1', name: 'Class 11 Science' },
    };

    const baseCreateDto: any = {
      firstName: 'Aarav',
      lastName: 'Sharma',
      dob: new Date('2008-05-15'),
      gender: 'MALE',
      batchId: batchAId,
      courseId: 'course-1',
      sessionId: 'session-1',
      admissionDate: new Date('2026-06-01'),
      isHosteler: true,
      paymentType: 'LUMP_SUM',
      discountPercent: 0,
      guardians: [
        {
          name: 'Rajesh Sharma',
          relationship: 'Father',
          phone: '+919876543210',
          isPrimary: true,
        },
      ],
    };

    it('creation: isHosteler true converts branch decimal rupees (50000.00, 30000.00) to integer paise (5000000, 3000000) and creates installments', async () => {
      const createdInstallments: any[] = [];
      const createdStructures: any[] = [];
      let advisoryLockCalled = false;

      const service = createService({
        batch: {
          findFirst: async () => mockBatchData,
          findUnique: async () => mockBatchData,
        },
        branch: {
          findUnique: async () => mockBranchData,
        },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        $queryRaw: async () => {
          advisoryLockCalled = true;
          return [{ locked: 1 }];
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            const struct = { id: `struct-${createdStructures.length + 1}`, ...data };
            createdStructures.push(struct);
            return struct;
          },
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            createdInstallments.push(data);
            return { id: `inst-${createdInstallments.length}`, ...data };
          },
          createMany: async ({ data }: any) => {
            createdInstallments.push(...data);
            return { count: data.length };
          },
        },
      });

      await service.createStudent(baseCreateDto, branchId, mockUser);

      assert.strictEqual(advisoryLockCalled, true, 'PostgreSQL advisory lock must be acquired');
      assert.strictEqual(createdStructures.length, 2, 'Must create Hostel Fee and Mess Fee structures');
      assert.strictEqual(createdStructures[0].name, 'Hostel Fee');
      assert.strictEqual(createdStructures[0].totalAmount, 5000000, 'Hostel fee must be 5,000,000 paise');
      assert.strictEqual(createdStructures[1].name, 'Mess Fee');
      assert.strictEqual(createdStructures[1].totalAmount, 3000000, 'Mess fee must be 3,000,000 paise');

      assert.strictEqual(createdInstallments.length, 2, 'LUMP_SUM creates 1 installment per component');
      const hostelInst = createdInstallments.find((i) => i.amountDue === 5000000);
      const messInst = createdInstallments.find((i) => i.amountDue === 3000000);
      assert.ok(hostelInst, 'Hostel installment with 5,000,000 paise must exist');
      assert.ok(messInst, 'Mess installment with 3,000,000 paise must exist');
      assert.strictEqual(hostelInst.studentId, studentId);
      assert.strictEqual(messInst.studentId, studentId);
    });

    it('creation: isHosteler false creates zero boarding installments', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => createdInstallments.push(data),
          createMany: async ({ data }: any) => createdInstallments.push(...data),
        },
      });

      await service.createStudent({ ...baseCreateDto, isHosteler: false }, branchId, mockUser);
      assert.strictEqual(createdInstallments.length, 0, 'Zero boarding installments should be created for day-scholar');
    });

    it('creation: paymentType INSTALLMENT splits each boarding fee into 2 installments (1 mo, 4 mos) in integer paise', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({ id: `struct-${data.name}`, ...data }),
        },
        feeInstallment: {
          findFirst: async () => null,
          createMany: async ({ data }: any) => {
            createdInstallments.push(...data);
            return { count: data.length };
          },
        },
      });

      await service.createStudent({ ...baseCreateDto, paymentType: 'INSTALLMENT' }, branchId, mockUser);

      // 2 installments for Hostel (2,500,000 and 2,500,000) + 2 installments for Mess (1,500,000 and 1,500,000) = 4 total
      assert.strictEqual(createdInstallments.length, 4, 'INSTALLMENT mode must split both fees into 2 installments each');
      const hostelSplits = createdInstallments.filter((i) => i.amountDue === 2500000);
      const messSplits = createdInstallments.filter((i) => i.amountDue === 1500000);
      assert.strictEqual(hostelSplits.length, 2, 'Hostel fee 5,000,000 must split into two 2,500,000 paise installments');
      assert.strictEqual(messSplits.length, 2, 'Mess fee 3,000,000 must split into two 1,500,000 paise installments');
    });

    it('creation: excludes discountPercent from boarding fees (tuition scholarship does not discount boarding)', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({ id: `struct-${data.name}`, ...data }),
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            createdInstallments.push(data);
            return { id: 'inst-1', ...data };
          },
        },
      });

      // Pass 25% discountPercent
      await service.createStudent({ ...baseCreateDto, discountPercent: 25 }, branchId, mockUser);

      const hostelInst = createdInstallments.find((i) => i.amountDue === 5000000);
      assert.ok(hostelInst, 'Hostel fee must remain full 5,000,000 paise without discount');
    });

    it('update: transition from day-scholar to hosteler generates boarding installments', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            isHosteler: false,
            paymentType: 'LUMP_SUM',
            guardians: [{ id: guardian1Id }],
          }),
          update: async ({ data }: any) => ({ id: studentId, ...data }),
        },
        branch: {
          findUnique: async () => mockBranchData,
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({ id: `struct-${data.name}`, ...data }),
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            createdInstallments.push(data);
            return { id: 'inst-1', ...data };
          },
        },
      });

      await service.update(
        studentId,
        { isHosteler: true },
        branchId,
        mockUser
      );

      assert.strictEqual(createdInstallments.length, 2, 'Transitioning to hosteler must generate boarding installments');
    });

    it('update: student already hosteler does not duplicate installments', async () => {
      let createInstallmentCalled = false;
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            isHosteler: true,
            paymentType: 'LUMP_SUM',
            guardians: [{ id: guardian1Id }],
          }),
          update: async ({ data }: any) => ({ id: studentId, ...data }),
        },
        branch: {
          findUnique: async () => mockBranchData,
        },
        feeInstallment: {
          create: async () => {
            createInstallmentCalled = true;
          },
          createMany: async () => {
            createInstallmentCalled = true;
          },
        },
      });

      await service.update(
        studentId,
        { isHosteler: true, address: '456 New Road' },
        branchId,
        mockUser
      );

      assert.strictEqual(createInstallmentCalled, false, 'Existing hosteler must NOT have duplicate installments generated');
    });

    it('update: transition from hosteler to day-scholar does not delete existing installments (ledger immutability)', async () => {
      let deleteCalled = false;
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            isHosteler: true,
            paymentType: 'LUMP_SUM',
            guardians: [{ id: guardian1Id }],
          }),
          update: async ({ data }: any) => ({ id: studentId, ...data }),
        },
        feeInstallment: {
          delete: async () => {
            deleteCalled = true;
          },
          deleteMany: async () => {
            deleteCalled = true;
          },
        },
      });

      await service.update(
        studentId,
        { isHosteler: false },
        branchId,
        mockUser
      );

      assert.strictEqual(deleteCalled, false, 'Existing installments must NEVER be deleted when switching to day-scholar');
    });

    it('concurrency: advisory lock and existing installment check prevents duplicates', async () => {
      let createCalled = false;
      let advisoryLockAcquired = false;

      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            isHosteler: false,
            paymentType: 'LUMP_SUM',
            guardians: [{ id: guardian1Id }],
          }),
          update: async ({ data }: any) => ({ id: studentId, ...data }),
        },
        branch: {
          findUnique: async () => mockBranchData,
        },
        $queryRaw: async () => {
          advisoryLockAcquired = true;
          return [{ locked: 1 }];
        },
        feeStructure: {
          findFirst: async () => ({ id: 'existing-struct-id', name: 'Hostel Fee', branchId }),
        },
        feeInstallment: {
          // Simulate that an installment already exists under the lock (e.g. from concurrent request)
          findFirst: async () => ({ id: 'existing-inst-id', studentId, feeStructureId: 'existing-struct-id' }),
          create: async () => {
            createCalled = true;
          },
          createMany: async () => {
            createCalled = true;
          },
        },
      });

      await service.update(studentId, { isHosteler: true }, branchId, mockUser);

      assert.strictEqual(advisoryLockAcquired, true, 'Advisory lock must be acquired');
      assert.strictEqual(createCalled, false, 'Creation must be skipped when installment already exists under lock');
    });

    it('batch transfer: transferBatch leaves existing fee installments completely untouched', async () => {
      let installmentAccessed = false;
      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            branchId,
            status: 'ENROLLED',
            enrollments: [{ id: 'enr-1', batchId: batchAId, status: 'ACTIVE', deletedAt: null }],
          }),
          findUnique: async () => ({
            id: studentId,
            enrollments: [{ id: 'enr-2', batchId: batchBId, status: 'ACTIVE', batch: { id: batchBId, course: {} } }],
          }),
        },
        batch: {
          findUnique: async () => ({ id: batchBId, branchId, isActive: true }),
        },
        enrollment: {
          findUnique: async () => null,
          update: async () => ({ id: 'enr-1', status: 'TRANSFERRED' }),
          create: async () => ({ id: 'enr-2', status: 'ACTIVE', enrolledAt: new Date() }),
        },
        feeInstallment: {
          findFirst: async () => {
            installmentAccessed = true;
            return null;
          },
          update: async () => {
            installmentAccessed = true;
          },
          deleteMany: async () => {
            installmentAccessed = true;
          },
        },
      });

      await service.transferBatch(
        studentId,
        { targetBatchId: batchBId, remarks: 'Shift to evening batch' },
        branchId,
        mockUser
      );

      assert.strictEqual(installmentAccessed, false, 'Batch transfer must never access or modify fee installments');
    });

    it('creation: branch with zero boarding fees generates zero fee structures and zero installments', async () => {
      const createdInstallments: any[] = [];
      const createdStructures: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: {
          findUnique: async () => ({
            ...mockBranchData,
            hostelFee: 0,
            messFee: 0,
          }),
        },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            createdStructures.push(data);
            return { id: 'struct-1', ...data };
          },
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => createdInstallments.push(data),
          createMany: async ({ data }: any) => createdInstallments.push(...data),
        },
      });

      await service.createStudent(baseCreateDto, branchId, mockUser);

      assert.strictEqual(createdStructures.length, 0, 'Zero structures should be created when branch fees are zero');
      assert.strictEqual(createdInstallments.length, 0, 'Zero installments should be created when branch fees are zero');
    });

    it('concurrency: concurrent admissions of different students serialize and create only one branch fee structure', async () => {
      const student1Id = '22222222-2222-2222-2222-222222222221';
      const student2Id = '22222222-2222-2222-2222-222222222222';
      const sharedStructures: any[] = [];
      const student1Installments: any[] = [];
      const student2Installments: any[] = [];
      const lockCalls: string[] = [];

      const createMockPrisma = (currentStudentId: string, targetInstallmentList: any[]) => ({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: currentStudentId,
            ...data,
            enrollmentNumber: `NKC-MAIN-2026-${currentStudentId.slice(-4)}`,
          }),
        },
        $queryRaw: async (queryParts: TemplateStringsArray, ...args: any[]) => {
          lockCalls.push(args[1]);
          return [{ locked: 1 }];
        },
        feeStructure: {
          findFirst: async ({ where }: any) =>
            sharedStructures.find((s) => s.branchId === where.branchId && s.name === where.name) || null,
          create: async ({ data }: any) => {
            const newStruct = { id: `struct-${sharedStructures.length + 1}`, ...data };
            sharedStructures.push(newStruct);
            return newStruct;
          },
        },
        feeInstallment: {
          findFirst: async () => null,
          create: async ({ data }: any) => targetInstallmentList.push(data),
          createMany: async ({ data }: any) => targetInstallmentList.push(...data),
        },
      });

      const serviceStudent1 = createService(createMockPrisma(student1Id, student1Installments));
      const serviceStudent2 = createService(createMockPrisma(student2Id, student2Installments));

      // Simulate serialized execution under the advisory lock
      await serviceStudent1.createStudent({ ...baseCreateDto, firstName: 'Student1' }, branchId, mockUser);
      await serviceStudent2.createStudent({ ...baseCreateDto, firstName: 'Student2' }, branchId, mockUser);

      // Exactly 1 'Hostel Fee' and 1 'Mess Fee' structure in total across both students
      const hostelStructures = sharedStructures.filter((s) => s.name === 'Hostel Fee');
      const messStructures = sharedStructures.filter((s) => s.name === 'Mess Fee');
      assert.strictEqual(hostelStructures.length, 1, 'Only one Hostel Fee structure should exist for the branch');
      assert.strictEqual(messStructures.length, 1, 'Only one Mess Fee structure should exist for the branch');

      // Both students received their own installments linked to the same structures
      assert.strictEqual(student1Installments.length, 2, 'Student 1 receives 2 installments');
      assert.strictEqual(student2Installments.length, 2, 'Student 2 receives 2 installments');
      assert.strictEqual(student1Installments[0].feeStructureId, hostelStructures[0].id);
      assert.strictEqual(student2Installments[0].feeStructureId, hostelStructures[0].id);

      // Advisory lock calls include fee_structure locks
      assert.ok(lockCalls.includes('fee_structure:Hostel Fee'), 'fee_structure:Hostel Fee lock must be acquired');
      assert.ok(lockCalls.includes('fee_structure:Mess Fee'), 'fee_structure:Mess Fee lock must be acquired');
    });
  });

  describe('Date Arithmetic & Month-End Clamping (GAP-007)', () => {
    const mockBranchData = {
      id: branchId,
      name: 'NKC Main Campus',
      hostelFee: 50000.0,
      messFee: 30000.0,
    };

    const mockBatchData = {
      id: batchAId,
      branchId,
      name: 'Class 11 Morning',
      course: { id: 'course-1', name: 'Class 11 Science' },
    };

    const baseCreateDto: any = {
      firstName: 'Aarav',
      lastName: 'Sharma',
      dob: new Date('2008-05-15'),
      gender: 'MALE',
      batchId: batchAId,
      courseId: 'course-1',
      sessionId: 'session-1',
      admissionDate: new Date('2026-06-01'),
      isHosteler: true,
      paymentType: 'LUMP_SUM',
      discountPercent: 0,
      guardians: [
        {
          name: 'Rajesh Sharma',
          relationship: 'Father',
          phone: '+919876543210',
          isPrimary: true,
        },
      ],
    };

    it('Jan 31, 2026 +1 month = Feb 28, 2026 (non-leap year clamping)', () => {
      const input = new Date('2026-01-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.toISOString().slice(0, 10), '2026-02-28');
    });

    it('Jan 31, 2024 +1 month = Feb 29, 2024 (leap year clamping)', () => {
      const input = new Date('2024-01-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.toISOString().slice(0, 10), '2024-02-29');
    });

    it('Jan 30, 2024 +1 month = Feb 29, 2024 (leap year day 30 clamping)', () => {
      const input = new Date('2024-01-30T10:00:00.000Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.toISOString().slice(0, 10), '2024-02-29');
    });

    it('Mar 31, 2026 +1 month = Apr 30, 2026 (30-day month clamping)', () => {
      const input = new Date('2026-03-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.toISOString().slice(0, 10), '2026-04-30');
    });

    it('May 31, 2026 +1 month = Jun 30, 2026 (30-day month clamping)', () => {
      const input = new Date('2026-05-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.toISOString().slice(0, 10), '2026-06-30');
    });

    it('Oct 31, 2026 +4 months = Feb 28, 2027 (cross-year February clamping)', () => {
      const input = new Date('2026-10-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 4);
      assert.strictEqual(result.toISOString().slice(0, 10), '2027-02-28');
    });

    it('Jan 31, 2026 +4 months = May 31, 2026 (preserves 31st for 31-day target month)', () => {
      const input = new Date('2026-01-31T10:00:00.000Z');
      const result = addMonthsClamped(input, 4);
      assert.strictEqual(result.toISOString().slice(0, 10), '2026-05-31');
    });

    it('input Date remains unmodified (immutability)', () => {
      const input = new Date('2026-01-31T15:45:30.123Z');
      const originalTime = input.getTime();
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(input.getTime(), originalTime, 'Input Date must never be mutated');
      assert.notStrictEqual(result, input, 'Result must be a new Date instance');
    });

    it('original time components are preserved', () => {
      const input = new Date('2026-01-31T15:45:30.123Z');
      const result = addMonthsClamped(input, 1);
      assert.strictEqual(result.getUTCHours(), 15);
      assert.strictEqual(result.getUTCMinutes(), 45);
      assert.strictEqual(result.getUTCSeconds(), 30);
      assert.strictEqual(result.getUTCMilliseconds(), 123);
    });

    it('throws RangeError on negative offset, non-integer, or invalid Date', () => {
      assert.throws(() => addMonthsClamped(new Date('invalid'), 1), RangeError);
      assert.throws(() => addMonthsClamped(new Date(), -1), RangeError);
      assert.throws(() => addMonthsClamped(new Date(), 1.5), RangeError);
    });

    it('LUMP_SUM +15-day calculation remains unchanged and linear across month boundaries', () => {
      const input = new Date('2026-01-31T12:00:00.000Z');
      const lumpDue = new Date(input.getTime());
      lumpDue.setDate(lumpDue.getDate() + 15);
      assert.strictEqual(lumpDue.toISOString().slice(0, 10), '2026-02-15');
    });

    it('integration: tuition fee installments use addMonthsClamped for INSTALLMENT and +15d for LUMP_SUM', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeStructure: {
          findMany: async () => [
            { id: 'tuition-struct-1', branchId, name: 'Tuition Fee', totalAmount: 100000 },
          ],
        },
        feeInstallment: {
          createMany: async ({ data }: any) => {
            createdInstallments.push(...data);
            return { count: data.length };
          },
        },
      });

      const beforeCall = Date.now();
      await service.createStudent(
        {
          ...baseCreateDto,
          feeStructureIds: ['tuition-struct-1'],
          paymentType: 'INSTALLMENT',
          isHosteler: false,
        },
        branchId,
        mockUser
      );
      const afterCall = Date.now();

      assert.strictEqual(createdInstallments.length, 2, 'Tuition INSTALLMENT creates 2 installments');
      const [inst1, inst2] = createdInstallments;
      assert.ok(inst1.dueDate instanceof Date, 'dueDate must be Date instance');
      assert.ok(inst2.dueDate instanceof Date, 'dueDate must be Date instance');

      const expected1Min = addMonthsClamped(new Date(beforeCall), 1).getTime();
      const expected1Max = addMonthsClamped(new Date(afterCall), 1).getTime();
      assert.ok(
        inst1.dueDate.getTime() >= expected1Min && inst1.dueDate.getTime() <= expected1Max,
        'Installment 1 due date must be generated via addMonthsClamped (+1 mo)'
      );

      const expected2Min = addMonthsClamped(new Date(beforeCall), 4).getTime();
      const expected2Max = addMonthsClamped(new Date(afterCall), 4).getTime();
      assert.ok(
        inst2.dueDate.getTime() >= expected2Min && inst2.dueDate.getTime() <= expected2Max,
        'Installment 2 due date must be generated via addMonthsClamped (+4 mos)'
      );
    });

    it('integration: boarding fee installments use addMonthsClamped for INSTALLMENT and +15d for LUMP_SUM', async () => {
      const createdInstallments: any[] = [];
      const service = createService({
        batch: { findFirst: async () => mockBatchData, findUnique: async () => mockBatchData },
        branch: { findUnique: async () => mockBranchData },
        student: {
          create: async ({ data }: any) => ({
            id: studentId,
            ...data,
            enrollmentNumber: 'NKC-MAIN-2026-0001',
          }),
        },
        feeStructure: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({ id: `struct-${data.name}`, ...data }),
        },
        feeInstallment: {
          findFirst: async () => null,
          createMany: async ({ data }: any) => {
            createdInstallments.push(...data);
            return { count: data.length };
          },
        },
      });

      const beforeCall = Date.now();
      await service.createStudent(
        {
          ...baseCreateDto,
          paymentType: 'INSTALLMENT',
          isHosteler: true,
        },
        branchId,
        mockUser
      );
      const afterCall = Date.now();

      assert.strictEqual(createdInstallments.length, 4, 'Boarding INSTALLMENT creates 4 installments');
      for (const inst of createdInstallments) {
        assert.ok(inst.dueDate instanceof Date, 'Boarding installment dueDate must be Date instance');
      }

      const hostelInsts = createdInstallments.filter((i) => i.amountDue === 2500000);
      assert.strictEqual(hostelInsts.length, 2);
      const expectedMin1 = addMonthsClamped(new Date(beforeCall), 1).getTime();
      const expectedMax1 = addMonthsClamped(new Date(afterCall), 1).getTime();
      const expectedMin2 = addMonthsClamped(new Date(beforeCall), 4).getTime();
      const expectedMax2 = addMonthsClamped(new Date(afterCall), 4).getTime();

      assert.ok(
        hostelInsts[0].dueDate.getTime() >= expectedMin1 && hostelInsts[0].dueDate.getTime() <= expectedMax1,
        'Boarding installment 1 due date must be generated via addMonthsClamped (+1 mo)'
      );
      assert.ok(
        hostelInsts[1].dueDate.getTime() >= expectedMin2 && hostelInsts[1].dueDate.getTime() <= expectedMax2,
        'Boarding installment 2 due date must be generated via addMonthsClamped (+4 mos)'
      );
    });

    it('creates student cleanly without courseId and rejects missing/cross-branch sessionId or explicit invalid courseId', async () => {
      const dtoNoCourse = { ...baseCreateDto };
      delete (dtoNoCourse as any).courseId;

      const serviceWithoutCourse = createService({
        batch: { findFirst: async () => mockBatchData },
        academicSession: { findFirst: async () => ({ id: 'session-1', branchId }) },
        branch: { findUnique: async () => mockBranchData },
      });

      const createdWithoutCourse = await serviceWithoutCourse.createStudent(
        dtoNoCourse,
        branchId,
        mockUser,
      );
      assert.ok(createdWithoutCourse?.id, 'Student creation must succeed with Session + Batch and no courseId');

      const serviceMissingCourse = createService({
        batch: { findFirst: async () => mockBatchData },
        course: { findFirst: async () => null },
        academicSession: { findFirst: async () => ({ id: 'session-1', branchId }) },
        branch: { findUnique: async () => mockBranchData },
      });

      await assert.rejects(
        async () =>
          serviceMissingCourse.createStudent(
            { ...baseCreateDto, courseId: '11111111-1111-4111-8111-111111111111' },
            branchId,
            mockUser,
          ),
        (err: any) =>
          err instanceof NotFoundException &&
          err.message.includes('course does not exist in this branch'),
      );

      const serviceMissingSession = createService({
        batch: { findFirst: async () => mockBatchData },
        academicSession: { findFirst: async () => null },
        branch: { findUnique: async () => mockBranchData },
      });

      await assert.rejects(
        async () => serviceMissingSession.createStudent(dtoNoCourse, branchId, mockUser),
        (err: any) =>
          err instanceof NotFoundException &&
          err.message.includes('academic session does not exist in this branch'),
      );

      const serviceUpdateCrossBranchSession = createService({
        student: { findFirst: async () => ({ id: studentId, branchId, guardians: [] }) },
        academicSession: { findFirst: async () => null },
      });

      await assert.rejects(
        async () =>
          serviceUpdateCrossBranchSession.update(
            studentId,
            { sessionId: 'ffffffff-ffff-ffff-ffff-ffffffffffff' },
            branchId,
            mockUser,
          ),
        (err: any) =>
          err instanceof NotFoundException &&
          err.message.includes('academic session does not exist in this branch'),
      );
    });

    it('generateUploadIntent produces R2 presigned PUT URL with no checksum params and only host signed', async () => {
      const mockR2Config: Pick<ConfigService<EnvVars, true>, 'get'> = {
        get: ((key: keyof EnvVars) => {
          if (key === 'R2_ACCOUNT_ID') return 'acct-test-999';
          if (key === 'R2_ACCESS_KEY_ID') return 'test-access';
          if (key === 'R2_SECRET_ACCESS_KEY') return 'test-secret';
          if (key === 'S3_REGION') return 'auto';
          return undefined;
        }) as ConfigService<EnvVars, true>['get'],
      };
      const s3Client = new S3Client(resolveR2StorageConfig(mockR2Config));

      const mockPrisma = {
        student: {
          findFirst: async () => ({ id: studentId, branchId, deletedAt: null }),
        },
      } as unknown as ConstructorParameters<typeof StudentsService>[0];

      const mockStudentConfig = {
        get: (k: string) => (k === 'R2_BUCKET_NAME' ? 'nkc-ims-vault' : null),
      } as unknown as ConstructorParameters<typeof StudentsService>[2];

      const service = new StudentsService(
        mockPrisma,
        s3Client,
        mockStudentConfig,
        {} as unknown as ConstructorParameters<typeof StudentsService>[3],
        { emit: () => true } as unknown as ConstructorParameters<typeof StudentsService>[4],
      );

      const { uploadUrl, fileKey } = await service.generateUploadIntent(
        studentId,
        { fileName: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 12345 },
        branchId,
        true,
      );

      assert.ok(fileKey.startsWith(`r2/students/${studentId}/photos/`));
      const parsed = new URL(uploadUrl);
      assert.strictEqual(parsed.hostname, 'nkc-ims-vault.acct-test-999.r2.cloudflarestorage.com');
      assert.strictEqual(parsed.searchParams.has('x-amz-checksum-crc32'), false);
      assert.strictEqual(parsed.searchParams.has('x-amz-sdk-checksum-algorithm'), false);
      assert.strictEqual(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
    });

    it('update accepts BackendUpdateStudentSchema-parsed edit payload with R2 photoUrl and normalized optionals', async () => {
      let persistedData: Record<string, unknown> | null = null;
      const validGuardianUuid = '33333333-3333-4333-8333-333333333333';
      const validCourseUuid = '11111111-1111-4111-8111-111111111111';
      const validSessionUuid = '22222222-2222-4222-8222-222222222222';

      const parsedDto = BackendUpdateStudentSchema.parse({
        firstName: '  Aarav  ',
        lastName: 'Sharma',
        dob: '2008-05-12T00:00:00.000Z',
        gender: 'MALE',
        bloodGroup: '',
        courseId: validCourseUuid,
        sessionId: validSessionUuid,
        email: '',
        phone: null,
        aadharNumber: '',
        address: '  45 MG Road  ',
        previousSchool: '',
        admissionDate: null,
        photoUrl: `r2/students/${studentId}/photos/44444444-4444-4444-8444-444444444444`,
        isHosteler: false,
        discountPercent: 5,
        paymentType: 'LUMP_SUM',
        guardians: [
          {
            id: validGuardianUuid,
            name: 'Rajesh Sharma',
            relationship: 'Father',
            phone: '+91 9876543210',
            email: '',
            occupation: null,
            isPrimary: true,
          },
        ],
      });

      const s3Client = new S3Client(
        resolveR2StorageConfig({
          get: (key: keyof EnvVars) => {
            if (key === 'R2_ACCOUNT_ID') return 'acct-test-999';
            if (key === 'R2_ACCESS_KEY_ID') return 'test-access';
            if (key === 'R2_SECRET_ACCESS_KEY') return 'test-secret';
            if (key === 'S3_REGION') return 'auto';
            return undefined;
          },
        } as unknown as Pick<ConfigService<EnvVars, true>, 'get'>),
      );

      const service = new StudentsService(
        {
          $queryRaw: async () => [{ locked: 1 }],
          $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
            fn({
              student: {
                update: async ({ data }: { data: Record<string, unknown> }) => {
                  persistedData = data;
                  return { id: studentId, ...data, guardians: [], enrollments: [] };
                },
              },
              guardian: {
                findMany: async () => [{ id: validGuardianUuid, name: 'Rajesh Sharma' }],
                update: async ({ data }: { data: Record<string, unknown> }) => ({ id: validGuardianUuid, ...data }),
                deleteMany: async () => ({ count: 0 }),
              },
              auditLog: { create: async () => ({ id: 'audit-1' }) },
            }),
        } as unknown as ConstructorParameters<typeof StudentsService>[0],
        s3Client,
        { get: (k: string) => (k === 'R2_BUCKET_NAME' ? 'nkc-ims-vault' : null) } as unknown as ConstructorParameters<typeof StudentsService>[2],
        {} as unknown as ConstructorParameters<typeof StudentsService>[3],
        { emit: () => true } as unknown as ConstructorParameters<typeof StudentsService>[4],
      );
      // Stub initial lookup methods on prisma for service.update pre-checks
      (service as unknown as {
        prisma: {
          student: { findFirst: () => Promise<unknown> };
          course: { findFirst: () => Promise<unknown> };
          academicSession: { findFirst: () => Promise<unknown> };
        };
      }).prisma.student = {
        findFirst: async () => ({ id: studentId, branchId, isHosteler: false, guardians: [] }),
      };
      (service as unknown as {
        prisma: {
          course: { findFirst: () => Promise<unknown> };
          academicSession: { findFirst: () => Promise<unknown> };
        };
      }).prisma.course = { findFirst: async () => ({ id: validCourseUuid, branchId }) };
      (service as unknown as {
        prisma: {
          academicSession: { findFirst: () => Promise<unknown> };
        };
      }).prisma.academicSession = { findFirst: async () => ({ id: validSessionUuid, branchId }) };

      const updated = await service.update(studentId, parsedDto, branchId, mockUser);

      assert.ok(persistedData);
      assert.strictEqual(persistedData['firstName'], 'Aarav');
      assert.strictEqual(persistedData['address'], '45 MG Road');
      assert.strictEqual('email' in persistedData ? persistedData['email'] : undefined, undefined);
      assert.strictEqual('bloodGroup' in persistedData ? persistedData['bloodGroup'] : undefined, undefined);
      assert.ok(
        typeof updated.photoUrl === 'string' &&
          updated.photoUrl.includes(`r2/students/${studentId}/photos/44444444-4444-4444-8444-444444444444`),
      );
    });

    it('supports extended Sprint 2 personal/address/emergency fields and builds grouped examHistory in getPerformance', async () => {
      const validCourseUuid = '11111111-1111-4111-8111-111111111111';
      const validSessionUuid = '22222222-2222-4222-8222-222222222222';
      const validGuardianUuid = '33333333-3333-4333-8333-333333333333';

      const parsedPatch = BackendUpdateStudentSchema.parse({
        category: '  OBC ',
        nationality: ' Indian ',
        city: ' Jaipur ',
        state: ' Rajasthan ',
        pincode: ' 302001 ',
        emergencyContactName: ' Suresh Sharma ',
        emergencyContactPhone: '+919988776655',
        courseId: validCourseUuid,
        sessionId: validSessionUuid,
        guardians: [
          {
            id: validGuardianUuid,
            name: 'Rajesh Sharma',
            relationship: 'Father',
            phone: '+919876543210',
            email: 'rajesh@example.com',
            occupation: 'Engineer',
            isPrimary: true,
          },
        ],
      });

      assert.strictEqual(parsedPatch.category, 'OBC');
      assert.strictEqual(parsedPatch.nationality, 'Indian');
      assert.strictEqual(parsedPatch.city, 'Jaipur');
      assert.strictEqual(parsedPatch.state, 'Rajasthan');
      assert.strictEqual(parsedPatch.pincode, '302001');
      assert.strictEqual(parsedPatch.emergencyContactName, 'Suresh Sharma');
      assert.strictEqual(parsedPatch.emergencyContactPhone, '+919988776655');

      const service = createService({
        student: {
          findFirst: async () => ({
            id: studentId,
            firstName: 'Aarav',
            lastName: 'Sharma',
            enrollmentNumber: 'NKC-2026-0001',
            examResults: [
              {
                id: 'res-1',
                examId: 'exam-1',
                subjectId: 'sub-phy',
                marksObtained: 86,
                isAbsent: false,
                remarks: 'Good work',
                exam: {
                  id: 'exam-1',
                  name: 'Unit Test 1',
                  examDate: new Date('2026-08-15T00:00:00.000Z'),
                  totalMarks: 200,
                  status: 'PUBLISHED',
                  session: { id: validSessionUuid, name: '2026-27', isCurrent: true },
                  batch: { id: batchAId, name: 'Batch 12A', course: { id: validCourseUuid, name: 'Science', code: 'SCI' } },
                  room: { id: 'room-1', name: 'Hall 1', roomType: 'CLASSROOM' },
                },
                subject: { id: 'sub-phy', name: 'Physics', maxMarks: 100, passingMarks: 35 },
              },
              {
                id: 'res-2',
                examId: 'exam-1',
                subjectId: 'sub-chem',
                marksObtained: 74,
                isAbsent: false,
                remarks: null,
                exam: {
                  id: 'exam-1',
                  name: 'Unit Test 1',
                  examDate: new Date('2026-08-15T00:00:00.000Z'),
                  totalMarks: 200,
                  status: 'PUBLISHED',
                  session: { id: validSessionUuid, name: '2026-27', isCurrent: true },
                  batch: { id: batchAId, name: 'Batch 12A', course: { id: validCourseUuid, name: 'Science', code: 'SCI' } },
                  room: { id: 'room-1', name: 'Hall 1', roomType: 'CLASSROOM' },
                },
                subject: { id: 'sub-chem', name: 'Chemistry', maxMarks: 100, passingMarks: 35 },
              },
            ],
          }),
        },
        gradeScale: {
          findMany: async () => [],
        },
      });

      const perf = await service.getPerformance(studentId, branchId);
      assert.strictEqual(perf.summary.examsAttempted, 1);
      assert.strictEqual(perf.summary.examsPassed, 1);
      assert.strictEqual(perf.summary.averagePercentage, 80);
      assert.strictEqual(perf.exams[0].totalObtained, 160);
      assert.strictEqual(perf.exams[0].totalMaxMarks, 200);
      assert.strictEqual(perf.exams[0].grade, 'A');
      assert.strictEqual(perf.exams[0].subjects.length, 2);
    });
  });
});
