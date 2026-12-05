import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAcademicSessionDto, CreateBatchDto } from './dto/operations.dto';
import { CreateLeadDto } from '../admissions/dto/admissions.dto';
import { CreateFeeStructureDto } from '../fees/dto/fees.dto';
import { CreateExamDto } from '../exams/dto/exams.dto';
import {
  BackendCreateStudentSchema,
  BackendUpdateStudentSchema,
} from '../students/dto/students.dto';
import { AdmissionsService } from '../admissions/admissions.service';
import { FeesService } from '../fees/fees.service';
import { ExamsService } from '../exams/exams.service';
import { LeadStatus } from '@prisma/client';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('Feature Sprint 1 — Strict Validation & Module Course/Session Wiring', () => {
  it('trims whitespace and rejects whitespace-only required strings on AcademicSession, Batch, Lead, FeeStructure, and Exam DTOs', async () => {
    const sessionValid = plainToInstance(CreateAcademicSessionDto, {
      name: '  2026-27  ',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    assert.strictEqual(sessionValid.name, '2026-27');
    assert.strictEqual((await validate(sessionValid)).length, 0);

    const sessionBlank = plainToInstance(CreateAcademicSessionDto, {
      name: '    ',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    assert.ok((await validate(sessionBlank)).length > 0, 'Whitespace-only session name must fail');

    const batchMissingSession = plainToInstance(CreateBatchDto, {
      name: '  Morning JEE  ',
      capacity: 40,
      courseId: UUID_1,
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    assert.strictEqual(batchMissingSession.name, 'Morning JEE');
    assert.ok((await validate(batchMissingSession)).length > 0, 'CreateBatchDto must require sessionId');

    const leadBlankPhone = plainToInstance(CreateLeadDto, {
      name: '   ',
      phone: '123',
      courseId: UUID_1,
      sessionId: UUID_2,
    });
    assert.ok((await validate(leadBlankPhone)).length >= 2, 'CreateLeadDto must reject whitespace name and invalid phone');

    const leadMissingCourseSession = plainToInstance(CreateLeadDto, {
      name: '  Riya Patel  ',
      phone: ' +919876543210 ',
    });
    assert.strictEqual(leadMissingCourseSession.name, 'Riya Patel');
    assert.strictEqual(leadMissingCourseSession.phone, '+919876543210');
    assert.ok((await validate(leadMissingCourseSession)).length >= 2, 'CreateLeadDto must require courseId and sessionId');

    const feeMissingSession = plainToInstance(CreateFeeStructureDto, {
      name: '  Tuition  ',
      totalAmount: 100000,
    });
    assert.strictEqual(feeMissingSession.name, 'Tuition');
    assert.ok((await validate(feeMissingSession)).length > 0, 'CreateFeeStructureDto must require sessionId');

    const examBlankName = plainToInstance(CreateExamDto, {
      name: '   ',
      batchId: UUID_1,
      examDate: '2026-10-01',
      subjects: [{ name: '   ', maxMarks: 100, passingMarks: 35 }],
    });
    assert.ok((await validate(examBlankName)).length > 0, 'CreateExamDto must reject whitespace name');
  });

  it('enforces courseId, sessionId, trimmed strings, and guardian phone validation in BackendCreateStudentSchema', () => {
    const missingCourseSession = BackendCreateStudentSchema.safeParse({
      firstName: 'Aarav',
      lastName: 'Sharma',
      dob: '2009-05-10',
      gender: 'MALE',
      branchId: UUID_1,
      batchId: UUID_2,
      guardians: [{ name: 'Rajesh Sharma', relationship: 'Father', phone: '+919876543210', isPrimary: true }],
    });
    assert.strictEqual(missingCourseSession.success, false);

    const validTrimmed = BackendCreateStudentSchema.safeParse({
      firstName: '  Aarav  ',
      lastName: '  Sharma ',
      dob: '2009-05-10',
      gender: 'MALE',
      branchId: UUID_1,
      batchId: UUID_2,
      courseId: UUID_1,
      sessionId: UUID_3,
      email: '   ',
      guardians: [
        {
          name: '  Rajesh Sharma  ',
          relationship: ' Father ',
          phone: ' +919876543210 ',
          isPrimary: true,
        },
      ],
    });
    assert.strictEqual(validTrimmed.success, true);
    if (validTrimmed.success) {
      assert.strictEqual(validTrimmed.data.firstName, 'Aarav');
      assert.strictEqual(validTrimmed.data.lastName, 'Sharma');
      assert.strictEqual(validTrimmed.data.guardians[0].name, 'Rajesh Sharma');
    }
  });

  it('normalizes blank/null optional fields and accepts R2 photoUrl keys in BackendUpdateStudentSchema without relaxing validation or leaking defaults', () => {
    // 1. Photo-only PATCH with R2 storage key must succeed and NOT inject create-time defaults
    const photoPatch = BackendUpdateStudentSchema.safeParse({
      photoUrl: 'r2/students/11111111-1111-4111-8111-111111111111/photos/22222222-2222-4222-8222-222222222222',
    });
    assert.strictEqual(photoPatch.success, true);
    if (photoPatch.success) {
      assert.strictEqual(
        photoPatch.data.photoUrl,
        'r2/students/11111111-1111-4111-8111-111111111111/photos/22222222-2222-4222-8222-222222222222',
      );
      assert.strictEqual(photoPatch.data.isHosteler, undefined);
      assert.strictEqual(photoPatch.data.discountPercent, undefined);
      assert.strictEqual(photoPatch.data.paymentType, undefined);
    }

    // 2. Full edit-form PATCH with blank/null optionals normalizes cleanly to undefined
    const editPatch = BackendUpdateStudentSchema.safeParse({
      firstName: '  Aarav  ',
      lastName: ' Sharma ',
      dob: '2009-05-10T00:00:00.000Z',
      gender: 'MALE',
      bloodGroup: null,
      email: '   ',
      phone: null,
      aadharNumber: '',
      address: '   ',
      previousSchool: null,
      admissionDate: '',
      courseId: UUID_1,
      sessionId: UUID_2,
      photoUrl: '',
      isHosteler: true,
      discountPercent: 10,
      paymentType: 'INSTALLMENT',
      guardians: [
        {
          id: UUID_3,
          name: '  Rajesh Sharma ',
          relationship: ' Father ',
          phone: ' +91 9876543210 ',
          email: '',
          occupation: null,
          isPrimary: true,
        },
        {
          id: null,
          name: 'Meena Sharma',
          relationship: 'Mother',
          phone: '9876543211',
          email: '  ',
          occupation: '  Teacher ',
          isPrimary: false,
        },
      ],
    });
    assert.strictEqual(editPatch.success, true);
    if (editPatch.success) {
      assert.strictEqual(editPatch.data.firstName, 'Aarav');
      assert.strictEqual(editPatch.data.email, undefined);
      assert.strictEqual(editPatch.data.phone, undefined);
      assert.strictEqual(editPatch.data.aadharNumber, undefined);
      assert.strictEqual(editPatch.data.address, undefined);
      assert.strictEqual(editPatch.data.previousSchool, undefined);
      assert.strictEqual(editPatch.data.bloodGroup, undefined);
      assert.strictEqual(editPatch.data.admissionDate, undefined);
      assert.strictEqual(editPatch.data.photoUrl, undefined);
      assert.strictEqual(editPatch.data.guardians?.[0].id, UUID_3);
      assert.strictEqual(editPatch.data.guardians?.[0].email, undefined);
      assert.strictEqual(editPatch.data.guardians?.[0].occupation, undefined);
      assert.strictEqual(editPatch.data.guardians?.[1].id, undefined);
      assert.strictEqual(editPatch.data.guardians?.[1].occupation, 'Teacher');
    }

    // 3. Invalid non-empty values and empty required names must still be rejected
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ firstName: ' ' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ lastName: '' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ email: 'not-an-email' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ phone: '12345' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ aadharNumber: '12345' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ photoUrl: 'javascript:alert(1)' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ courseId: 'invalid-uuid' }).success, false);
    assert.strictEqual(BackendUpdateStudentSchema.safeParse({ dob: 'not-a-date' }).success, false);
  });

  it('AdmissionsService validates cross-branch courseId/sessionId, filters leads, and copies courseId/sessionId on conversion', async () => {
    let createdStudentData: any = null;
    let capturedLeadWhere: any = null;

    const mockPrisma: any = {
      user: { findMany: async () => [] },
      course: { findFirst: async ({ where }: any) => (where.id === UUID_1 ? { id: UUID_1 } : null) },
      academicSession: { findFirst: async ({ where }: any) => (where.id === UUID_2 ? { id: UUID_2 } : null) },
      lead: {
        findMany: async ({ where }: any) => {
          capturedLeadWhere = where;
          return [];
        },
        findFirst: async () => ({
          id: UUID_3,
          branchId: UUID_1,
          name: 'Priya Singh',
          phone: '+919876543210',
          email: 'priya@example.com',
          status: LeadStatus.ADMISSION_PENDING,
          courseId: UUID_1,
          sessionId: UUID_2,
        }),
        update: async () => ({ id: UUID_3, status: LeadStatus.CONVERTED }),
      },
      student: {
        count: async () => 5,
        create: async ({ data }: any) => {
          createdStudentData = data;
          return { id: 'stu-1', ...data };
        },
      },
      auditLog: { create: async () => ({ id: 'aud-1' }) },
      $transaction: async (cb: any) => cb(mockPrisma),
    };

    const service = new AdmissionsService(
      mockPrisma,
      { incr: async () => 2, set: async () => 'OK' } as any,
      { emit: () => true } as any,
    );

    await assert.rejects(
      async () =>
        service.createLead(UUID_1, {
          name: 'Foreign Course Lead',
          phone: '+919876543210',
          courseId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          sessionId: UUID_2,
        }),
      (err: any) => err instanceof NotFoundException,
    );

    await service.getLeads(UUID_1, { sessionId: UUID_2, courseId: UUID_1 });
    assert.strictEqual(capturedLeadWhere.sessionId, UUID_2);
    assert.strictEqual(capturedLeadWhere.courseId, UUID_1);

    await service.convertLeadToStudent(
      UUID_3,
      {
        dob: '2009-01-01',
        gender: 'FEMALE',
        parentName: 'Meena Singh',
        parentRelationship: 'Mother',
        parentPhone: '+919811112222',
      },
      { id: 'user-1', branchId: UUID_1 } as any,
      undefined,
      UUID_1,
    );

    assert.strictEqual(createdStudentData.courseId, UUID_1);
    assert.strictEqual(createdStudentData.sessionId, UUID_2);
  });

  it('FeesService validates sessionId on createFeeStructure and filters by sessionId', async () => {
    let capturedWhere: any = null;
    const mockPrisma: any = {
      academicSession: {
        findFirst: async ({ where }: any) => (where.id === UUID_2 ? { id: UUID_2 } : null),
      },
      feeStructure: {
        findMany: async ({ where }: any) => {
          capturedWhere = where;
          return [];
        },
        create: async ({ data }: any) => ({ id: 'fs-1', ...data }),
      },
    };

    const service = new FeesService(
      mockPrisma,
      {} as any,
      { get: () => 'bucket' } as any,
      {} as any,
      {} as any,
      { emit: () => true } as any,
    );

    await assert.rejects(
      async () =>
        service.createFeeStructure(UUID_1, {
          name: 'Foreign Session Fee',
          totalAmount: 50000,
          sessionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        }),
      (err: any) => err instanceof NotFoundException,
    );

    const created = await service.createFeeStructure(UUID_1, {
      name: 'Annual Tuition',
      totalAmount: 150000,
      sessionId: UUID_2,
    });
    assert.strictEqual(created.sessionId, UUID_2);

    await service.getFeeStructures(UUID_1, UUID_2);
    assert.strictEqual(capturedWhere.sessionId, UUID_2);
  });

  it('ExamsService inherits batch.sessionId cleanly when omitted and rejects missing session when batch has none', async () => {
    let createdExamData: any = null;
    let currentBatchSession: string | null = UUID_2;

    const mockPrisma: any = {
      batch: {
        findFirst: async () => ({ id: UUID_1, sessionId: currentBatchSession }),
      },
      academicSession: {
        findFirst: async ({ where }: any) => (where.id === UUID_2 ? { id: UUID_2 } : null),
      },
      exam: {
        create: async ({ data }: any) => {
          createdExamData = data;
          return { id: 'ex-1', ...data };
        },
      },
    };

    const service = new ExamsService(
      mockPrisma,
      {} as any,
      { get: () => 'bucket' } as any,
      {} as any,
    );

    await service.createExam(UUID_1, {
      name: 'Monthly Test 1',
      batchId: UUID_1,
      examDate: '2026-09-01',
      subjects: [{ name: 'Physics', maxMarks: 100, passingMarks: 33 }],
    });
    assert.strictEqual(createdExamData.sessionId, UUID_2);

    currentBatchSession = null;
    await assert.rejects(
      async () =>
        service.createExam(UUID_1, {
          name: 'Orphan Exam',
          batchId: UUID_1,
          examDate: '2026-09-01',
          subjects: [{ name: 'Physics', maxMarks: 100, passingMarks: 33 }],
        }),
      (err: any) => err instanceof BadRequestException,
    );
  });
});
