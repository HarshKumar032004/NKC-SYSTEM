import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAcademicSessionDto, CreateBatchDto, CreateRoomDto } from './dto/operations.dto';
import { OperationsController } from './operations.controller';
import { TimetableService } from '../timetable/timetable.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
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
import { LeadStatus, RoomType } from '@prisma/client';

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
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    assert.strictEqual(batchMissingSession.name, 'Morning JEE');
    assert.ok((await validate(batchMissingSession)).length > 0, 'CreateBatchDto must require sessionId');

    const batchWithoutCourseValid = plainToInstance(CreateBatchDto, {
      name: '  NEET Foundation  ',
      capacity: 45,
      sessionId: UUID_2,
    });
    assert.strictEqual((await validate(batchWithoutCourseValid)).length, 0, 'CreateBatchDto must succeed without courseId');

    const leadBlankPhone = plainToInstance(CreateLeadDto, {
      name: '   ',
      phone: '123',
      batchId: UUID_1,
      sessionId: UUID_2,
    });
    assert.ok((await validate(leadBlankPhone)).length >= 2, 'CreateLeadDto must reject whitespace name and invalid phone');

    const leadMissingSession = plainToInstance(CreateLeadDto, {
      name: '  Riya Patel  ',
      phone: ' +919876543210 ',
    });
    assert.strictEqual(leadMissingSession.name, 'Riya Patel');
    assert.strictEqual(leadMissingSession.phone, '+919876543210');
    assert.ok((await validate(leadMissingSession)).length >= 1, 'CreateLeadDto must require sessionId');

    const leadWithoutCourseValid = plainToInstance(CreateLeadDto, {
      name: 'Riya Patel',
      phone: '+919876543210',
      sessionId: UUID_2,
      batchId: UUID_1,
    });
    assert.strictEqual((await validate(leadWithoutCourseValid)).length, 0, 'CreateLeadDto must succeed with sessionId + batchId and no courseId');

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

  it('enforces sessionId, batchId, trimmed strings, and guardian phone validation in BackendCreateStudentSchema without requiring courseId', () => {
    const missingSession = BackendCreateStudentSchema.safeParse({
      firstName: 'Aarav',
      lastName: 'Sharma',
      dob: '2009-05-10',
      gender: 'MALE',
      branchId: UUID_1,
      batchId: UUID_2,
      guardians: [{ name: 'Rajesh Sharma', relationship: 'Father', phone: '+919876543210', isPrimary: true }],
    });
    assert.strictEqual(missingSession.success, false);

    const validTrimmed = BackendCreateStudentSchema.safeParse({
      firstName: '  Aarav  ',
      lastName: '  Sharma ',
      dob: '2009-05-10',
      gender: 'MALE',
      branchId: UUID_1,
      batchId: UUID_2,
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

  it('AdmissionsService validates cross-branch batchId/sessionId, filters leads, and copies batchId/sessionId + enrollment on conversion', async () => {
    let createdStudentData: any = null;
    let capturedLeadWhere: any = null;

    const mockPrisma: any = {
      user: { findMany: async () => [] },
      batch: { findFirst: async ({ where }: any) => (where.id === UUID_1 ? { id: UUID_1, sessionId: UUID_2 } : null) },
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
          batchId: UUID_1,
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
          name: 'Foreign Batch Lead',
          phone: '+919876543210',
          batchId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          sessionId: UUID_2,
        }),
      (err: any) => err instanceof NotFoundException,
    );

    await service.getLeads(UUID_1, { sessionId: UUID_2, batchId: UUID_1 });
    assert.strictEqual(capturedLeadWhere.sessionId, UUID_2);
    assert.strictEqual(capturedLeadWhere.batchId, UUID_1);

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

    assert.strictEqual(createdStudentData.sessionId, UUID_2);
    assert.strictEqual(createdStudentData.enrollments?.create?.batchId, UUID_1);
    assert.strictEqual(createdStudentData.enrollments?.create?.sessionId, UUID_2);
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

  it('OperationsController defaults batch dates from AcademicSession when omitted, validates bounds, and filters rich Rooms by roomType', async () => {
    let createdBatchData: any = null;
    let capturedRoomWhere: any = null;
    const sessionStart = new Date('2026-04-01T00:00:00.000Z');
    const sessionEnd = new Date('2027-03-31T00:00:00.000Z');

    const mockPrisma: any = {
      course: {
        findFirst: async () => ({ id: UUID_1 }),
      },
      academicSession: {
        findFirst: async () => ({
          id: UUID_2,
          name: '2026-27',
          startDate: sessionStart,
          endDate: sessionEnd,
        }),
      },
      batch: {
        create: async ({ data }: any) => {
          createdBatchData = data;
          return { id: UUID_3, ...data };
        },
      },
      room: {
        findMany: async ({ where }: any) => {
          capturedRoomWhere = where;
          return [];
        },
        create: async ({ data }: any) => ({ id: 'room-1', ...data }),
      },
    };

    const controller = new OperationsController(
      {} as any,
      {} as any,
      {} as any,
      mockPrisma,
    );

    await controller.createBatch(UUID_1, {
      name: 'Morning JEE',
      capacity: 40,
      sessionId: UUID_2,
    });

    assert.strictEqual(createdBatchData.startDate.toISOString(), sessionStart.toISOString());
    assert.strictEqual(createdBatchData.endDate.toISOString(), sessionEnd.toISOString());

    await assert.rejects(
      async () =>
        controller.createBatch(UUID_1, {
          name: 'Invalid Window',
          capacity: 30,
          sessionId: UUID_2,
          startDate: '2026-02-01',
          endDate: '2027-03-31',
        }),
      (err: any) => err instanceof BadRequestException && err.message.includes('2026-27'),
    );

    const roomDto = plainToInstance(CreateRoomDto, {
      name: '  Physics Lab B ',
      capacity: 32,
      roomType: RoomType.SCIENCE_LAB,
      floor: ' 2nd Floor ',
      building: ' Science Block ',
      facilities: [' Projector ', 'Projector', 'Lab Equipment', ' '],
      isActive: true,
    });
    assert.strictEqual((await validate(roomDto)).length, 0);
    const createdRoom = await controller.createRoom(UUID_1, roomDto);
    assert.strictEqual(createdRoom.roomType, RoomType.SCIENCE_LAB);
    assert.strictEqual(createdRoom.floor, '2nd Floor');
    assert.deepStrictEqual(createdRoom.facilities, ['Projector', 'Lab Equipment']);

    await controller.getRooms(UUID_1, { role: 'BRANCH_ADMIN' } as any, 'COMPUTER_LAB', 'true');
    assert.strictEqual(capturedRoomWhere.roomType, RoomType.COMPUTER_LAB);
    assert.strictEqual(capturedRoomWhere.isActive, true);
  });

  it('TimetableService filters by sessionId and rejects inactive rooms or mismatched session batches', async () => {
    let capturedWhere: any = null;
    const service = new TimetableService(
      {
        timetableSession: {
          findMany: async ({ where }: any) => {
            capturedWhere = where;
            return [];
          },
        },
        batch: {
          findFirst: async () => ({ id: UUID_1, name: 'Batch A', sessionId: UUID_2 }),
        },
        teacherProfile: {
          findFirst: async () => ({ id: UUID_3 }),
        },
        room: {
          findFirst: async () => ({ id: 'room-inactive', name: 'Old Hall', isActive: false }),
        },
      } as any,
      { validateSession: async () => undefined } as any,
    );

    await service.getSessions(UUID_1, UUID_2);
    assert.deepStrictEqual(capturedWhere, { branchId: UUID_1, batch: { sessionId: UUID_2 } });

    await assert.rejects(
      async () =>
        service.createSession(
          UUID_1,
          UUID_1,
          UUID_3,
          'room-inactive',
          'MONDAY' as any,
          '09:00',
          '10:00',
          UUID_2,
        ),
      (err: any) => err instanceof BadRequestException && err.message.includes('inactive'),
    );
  });

  it('MaintenanceService validates optional roomId in branch and returns linked room metadata', async () => {
    let createdExpenseData: any = null;
    const service = new MaintenanceService({
      room: {
        findFirst: async ({ where }: any) =>
          where.id === UUID_3 ? { id: UUID_3 } : null,
      },
      maintenanceExpense: {
        create: async ({ data }: any) => {
          createdExpenseData = data;
          return { id: 'exp-1', ...data };
        },
      },
    } as any);

    await service.create(
      {
        title: 'Projector Bulb Replacement',
        category: 'ELECTRONICS' as any,
        amount: 250000,
        paymentMode: 'UPI' as any,
        roomId: UUID_3,
        branchId: UUID_1,
      },
      { id: 'u-1', role: 'BRANCH_ADMIN', branchId: UUID_1 } as any,
    );
    assert.strictEqual(createdExpenseData.roomId, UUID_3);

    await assert.rejects(
      async () =>
        service.create(
          {
            title: 'Foreign Room Repair',
            category: 'MAINTENANCE' as any,
            amount: 50000,
            paymentMode: 'CASH' as any,
            roomId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
            branchId: UUID_1,
          },
          { id: 'u-1', role: 'BRANCH_ADMIN', branchId: UUID_1 } as any,
        ),
      (err: any) => err instanceof NotFoundException,
    );
  });

  it('validates Sprint 3 FeeStructure, AssignFeePlan, Inventory, and BulkIdCard DTO constraints', async () => {
    const { CreateFeeStructureDto, AssignFeePlanDto } = await import('../fees/dto/fees.dto');
    const { AddInventoryItemDto, IssueInventoryDto, BulkIdCardDto } = await import('./dto/operations.dto');

    const badFeeStruct = plainToInstance(CreateFeeStructureDto, {
      name: 'Annual Batch',
      tuitionAmount: -100,
      sessionId: UUID_1,
    });
    assert.ok((await validate(badFeeStruct)).length > 0);

    const goodFeeStruct = plainToInstance(CreateFeeStructureDto, {
      name: 'Annual Batch',
      tuitionAmount: 5000000,
      hostelAmount: 2500000,
      messAmount: 1500000,
      defaultInstallments: 4,
      installmentIntervalDays: 30,
      sessionId: UUID_1,
    });
    assert.strictEqual((await validate(goodFeeStruct)).length, 0);

    const badAssign = plainToInstance(AssignFeePlanDto, {
      studentId: UUID_1,
      feeStructureId: UUID_2,
      discountPercent: 120,
    });
    assert.ok((await validate(badAssign)).length > 0);

    const goodItem = plainToInstance(AddInventoryItemDto, {
      name: 'Lab Uniform Kit',
      category: 'UNIFORM',
      sku: 'UNI-2026',
      price: 45000,
      minStockThreshold: 5,
      initialStock: 20,
      isStudentIssuable: true,
      isPaidForStudent: true,
      unit: 'set',
    });
    assert.strictEqual((await validate(goodItem)).length, 0);

    const goodIssue = plainToInstance(IssueInventoryDto, {
      issueType: 'STUDENT_ISSUE',
      studentId: UUID_1,
      quantity: 2,
    });
    assert.strictEqual((await validate(goodIssue)).length, 0);

    const goodBulkId = plainToInstance(BulkIdCardDto, {
      sessionId: UUID_1,
      courseId: UUID_2,
      batchId: UUID_3,
    });
    assert.strictEqual((await validate(goodBulkId)).length, 0);
  });
});
