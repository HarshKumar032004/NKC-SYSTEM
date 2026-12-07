import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { EmployeeCategory, EmployeeStatus } from '@prisma/client';
import { EmployeesService } from './employees.service';
import { HrService } from '../hr/hr.service';

function createPrismaMock() {
  const createdTeachers: any[] = [];
  const createdEmployees: any[] = [];
  const updatedEmployees: any[] = [];
  const createdPayrolls: any[] = [];
  const createdDocs: any[] = [];

  const mock: any = {
    role: {
      findUnique: async () => ({ id: 'role-faculty', name: 'FACULTY' }),
    },
    teacherProfile: {
      findMany: async () => [],
      findFirst: async () => createdTeachers[0] ?? null,
      create: async ({ data }: any) => {
        const rec = { id: `tp-${createdTeachers.length + 1}`, ...data };
        createdTeachers.push(rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const found = createdTeachers.find((t) => t.id === where.id) ?? { id: where.id };
        Object.assign(found, data);
        return {
          ...found,
          employee: createdEmployees.find((e) => e.teacherProfileId === found.id) ?? null,
        };
      },
    },
    employee: {
      findMany: async () => createdEmployees.map((e) => ({ employeeCode: e.employeeCode })),
      findFirst: async ({ where }: any) =>
        createdEmployees.find(
          (e) =>
            (where.id ? e.id === where.id : true) &&
            (where.branchId ? e.branchId === where.branchId : true),
        ) ?? null,
      create: async ({ data }: any) => {
        const rec = { id: `emp-${createdEmployees.length + 1}`, ...data };
        createdEmployees.push(rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const found = createdEmployees.find((e) => e.id === where.id) ?? { id: where.id };
        Object.assign(found, data);
        updatedEmployees.push({ where, data });
        return found;
      },
    },
    employeeDocument: {
      create: async ({ data }: any) => {
        const doc = { id: `doc-${createdDocs.length + 1}`, ...data };
        createdDocs.push(doc);
        return doc;
      },
    },
    payrollRecord: {
      findUnique: async () => null,
      create: async ({ data }: any) => {
        const rec = { id: `pay-${createdPayrolls.length + 1}`, ...data };
        createdPayrolls.push(rec);
        return rec;
      },
      update: async ({ where, data }: any) => ({ id: where.id, ...data }),
    },
    $queryRaw: async () => [],
    $transaction: async (cb: any) => cb(mock),
    _state: { createdTeachers, createdEmployees, updatedEmployees, createdPayrolls, createdDocs },
  };

  return mock;
}

describe('EmployeesService & HrService Sprint 4 sync', () => {
  let prisma: any;
  let emittedEvents: any[];
  let eventEmitter: any;

  beforeEach(() => {
    prisma = createPrismaMock();
    emittedEvents = [];
    eventEmitter = { emit: (evt: string, payload: any) => emittedEvents.push({ evt, payload }) };
  });

  it('auto-creates synchronized TeacherProfile and sequential EMP-001 code when creating TEACHER Employee', async () => {
    const service = new EmployeesService(prisma);

    const created = await service.create('branch-1', {
      firstName: 'Aarav',
      lastName: 'Sharma',
      category: EmployeeCategory.TEACHER,
      designation: 'Senior Physics Faculty',
      phone: '9876543210',
      baseSalary: 6500000,
    });

    assert.equal(created.employeeCode, 'EMP-001');
    assert.equal(created.staffGroup, 'TEACHING');
    assert.equal(prisma._state.createdTeachers.length, 1);
    assert.equal(prisma._state.createdTeachers[0].name, 'Aarav Sharma');
    assert.equal(created.teacherProfileId, prisma._state.createdTeachers[0].id);
  });

  it('auto-creates Employee record when HrService.createTeacher is called and syncs updates back', async () => {
    const hr = new HrService(prisma, eventEmitter);

    const res = await hr.createTeacher('branch-1', {
      name: 'Meera Nair',
      phone: '9123456789',
      specialization: 'Organic Chemistry',
      baseSalary: 5000000,
      hourlyRate: 0,
      createAccount: false,
    });

    assert.equal(prisma._state.createdEmployees.length, 1);
    assert.equal(res.employee.employeeCode, 'EMP-001');
    assert.equal(res.employee.firstName, 'Meera');
    assert.equal(res.employee.lastName, 'Nair');
    assert.equal(res.employee.category, EmployeeCategory.TEACHER);

    await hr.updateTeacher('branch-1', res.teacherProfile.id, {
      name: 'Dr Meera Nair',
      baseSalary: 5500000,
    });

    assert.equal(prisma._state.createdEmployees[0].firstName, 'Dr');
    assert.equal(prisma._state.createdEmployees[0].lastName, 'Meera Nair');
    assert.equal(prisma._state.createdEmployees[0].baseSalary, 5500000);
  });

  it('generates payroll across BOTH active Teachers and active Non-Teaching Employees (excluding inactive)', async () => {
    prisma.teacherProfile.findMany = async () => [
      {
        id: 'tp-active',
        branchId: 'branch-1',
        baseSalary: 4500000,
        hourlyRate: 0,
        employee: { id: 'emp-teach-1', status: EmployeeStatus.ACTIVE },
      },
      {
        id: 'tp-resigned',
        branchId: 'branch-1',
        baseSalary: 3000000,
        hourlyRate: 0,
        employee: { id: 'emp-teach-2', status: EmployeeStatus.TERMINATED },
      },
    ];
    prisma.employee.findMany = async () => [
      {
        id: 'emp-guard-1',
        branchId: 'branch-1',
        category: EmployeeCategory.GATE_GUARD,
        status: EmployeeStatus.ACTIVE,
        baseSalary: 1800000,
        teacherProfileId: null,
      },
      {
        id: 'emp-cook-1',
        branchId: 'branch-1',
        category: EmployeeCategory.COOK,
        status: EmployeeStatus.ACTIVE,
        baseSalary: 2000000,
        teacherProfileId: null,
      },
    ];

    const hr = new HrService(prisma, eventEmitter);
    const result = await hr.generatePayroll('branch-1', 12, 2026);

    assert.equal(result.processedCount, 3);
    assert.equal(prisma._state.createdPayrolls.length, 3);
    assert.equal(prisma._state.createdPayrolls[0].teacherId, 'tp-active');
    assert.equal(prisma._state.createdPayrolls[0].employeeId, 'emp-teach-1');
    assert.equal(prisma._state.createdPayrolls[1].teacherId, null);
    assert.equal(prisma._state.createdPayrolls[1].employeeId, 'emp-guard-1');
    assert.equal(prisma._state.createdPayrolls[1].amountPaid, 1800000);
    assert.equal(emittedEvents[0].evt, 'dashboard.kpis.invalidate');
  });

  it('validates R2 employee upload intents and verifies HeadObjectCommand before confirming photo/doc', async () => {
    prisma._state.createdEmployees.push({
      id: 'emp-100',
      branchId: 'branch-1',
      firstName: 'Kiran',
      lastName: 'Verma',
      category: EmployeeCategory.OFFICE_STAFF,
      status: EmployeeStatus.ACTIVE,
    });

    const sentCommands: any[] = [];
    const s3Mock = new S3Client({
      region: 'auto',
      endpoint: 'https://test-account.r2.cloudflarestorage.com',
      credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    (s3Mock as any).send = async (cmd: any) => {
      sentCommands.push(cmd);
      if (cmd.constructor.name === 'HeadObjectCommand') {
        return { ContentLength: 20480, ContentType: 'image/webp' };
      }
      return {};
    };

    const service = new EmployeesService(prisma, s3Mock, { get: () => 'test-bucket' } as any);

    // Reject PDF for profile photo
    await assert.rejects(
      () =>
        service.generateUploadIntent('emp-100', 'branch-1', {
          fileName: 'avatar.pdf',
          purpose: 'PHOTO',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        }),
      BadRequestException,
    );

    // Reject oversized file (> 10MB)
    await assert.rejects(
      () =>
        service.generateUploadIntent('emp-100', 'branch-1', {
          fileName: 'huge.pdf',
          purpose: 'DOCUMENT',
          mimeType: 'application/pdf',
          sizeBytes: 12 * 1024 * 1024,
        }),
      BadRequestException,
    );

    const intent = await service.generateUploadIntent('emp-100', 'branch-1', {
      fileName: 'photo.webp',
      purpose: 'PHOTO',
      mimeType: 'image/webp',
      sizeBytes: 20480,
    });
    assert.ok(intent.fileKey.startsWith('r2/employees/branch-1/emp-100/photos/'));

    const confirmed = await service.confirmUpload('emp-100', 'branch-1', {
      purpose: 'PHOTO',
      fileKey: intent.fileKey,
    });
    assert.equal(confirmed.fileKey, intent.fileKey);
    assert.equal(prisma._state.createdEmployees[0].photoUrl, intent.fileKey);

    // Document upload confirm
    const docKey = 'r2/employees/branch-1/emp-100/documents/doc-uuid-1';
    const docRes = await service.confirmUpload('emp-100', 'branch-1', {
      purpose: 'DOCUMENT',
      fileKey: docKey,
      title: 'Police Verification',
      fileName: 'verification.webp',
    });
    assert.equal(prisma._state.createdDocs.length, 1);
    assert.equal((docRes as any).document.title, 'Police Verification');
    assert.ok(sentCommands.some((c) => c.constructor.name === 'HeadObjectCommand'));
  });
});
