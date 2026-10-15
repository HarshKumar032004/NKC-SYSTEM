import { describe, it } from 'node:test';
import assert from 'node:assert';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { StudentsService } from './students.service';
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
      student: {
        findFirst: async () => null,
        findUnique: async () => null,
        update: async () => null,
      },
      batch: {
        findUnique: async () => null,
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
    const mockRedis = {} as any;
    const mockEventEmitter = {} as any;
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
});
