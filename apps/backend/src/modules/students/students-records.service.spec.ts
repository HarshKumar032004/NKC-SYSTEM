import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuditAction, FeeChargeType, InstallmentStatus, User } from '@prisma/client';
import { StudentsRecordsService } from './students-records.service';

describe('StudentsRecordsService (Sprint A #3, #4, #10, #16)', () => {
  const actorUser = {
    id: 'user-admin-1',
    name: 'Principal Verma',
    email: 'admin@nkc.edu.in',
    role: 'BRANCH_ADMIN',
  } as unknown as User;

  const baseStudent = {
    id: 'student-1',
    branchId: 'branch-1',
    firstName: 'Aarav',
    lastName: 'Sharma',
    enrollmentNumber: 'NKC-2026-001',
    isHosteler: false,
    paymentType: 'INSTALLMENTS',
    sessionId: 'sess-2026',
    admissionDate: new Date('2026-04-01T00:00:00.000Z'),
    status: 'ACTIVE',
  };

  function createServiceWithMocks(overrides?: {
    student?: any;
    tx?: any;
    branch?: any;
    settings?: any;
    installments?: any[];
    auditLogs?: any[];
    auditLogsCount?: number;
  }) {
    const emittedEvents: Array<{ event: string; payload: any }> = [];
    const createdAuditLogs: any[] = [];
    const studentRow = overrides?.student ?? { ...baseStudent };

    const defaultTx = {
      studentHostelStay: {
        findFirst: async () => null,
        create: async ({ data }: any) => ({
          id: 'stay-1',
          ...data,
          session: { id: 'sess-2026', name: '2026-27' },
          recordedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
        }),
        update: async ({ where, data }: any) => ({
          id: where.id,
          ...data,
          session: { id: 'sess-2026', name: '2026-27' },
          recordedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
          updatedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
        }),
        count: async () => 0,
      },
      academicSession: {
        findFirst: async () => ({ id: 'sess-2026' }),
      },
      student: {
        update: async ({ data }: any) => ({ ...studentRow, ...data }),
      },
      $queryRaw: async () => [],
      feeStructure: {
        findFirst: async () => null,
        create: async ({ data }: any) => ({ id: 'fs-fine-1', ...data }),
      },
      feeInstallment: {
        create: async ({ data }: any) => ({ id: 'inst-fine-1', ...data }),
        update: async ({ where, data }: any) => ({ id: where.id, ...data }),
      },
      studentFineComplaint: {
        create: async ({ data }: any) => ({
          id: 'fc-1',
          ...data,
          session: { id: 'sess-2026', name: '2026-27' },
          recordedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
          feeInstallment: data.feeInstallmentId
            ? {
                id: data.feeInstallmentId,
                amountDue: data.fineAmount,
                amountPaid: 0,
                dueDate: new Date('2026-06-10T00:00:00.000Z'),
                status: InstallmentStatus.PENDING,
              }
            : null,
        }),
        findFirst: async () => null,
        update: async ({ where, data }: any) => ({
          id: where.id,
          ...data,
          session: { id: 'sess-2026', name: '2026-27' },
          recordedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
          resolvedBy: { id: actorUser.id, name: 'Principal Verma', email: 'admin@nkc.edu.in' },
          feeInstallment: null,
        }),
      },
      auditLog: {
        create: async ({ data }: any) => {
          createdAuditLogs.push(data);
          return { id: `audit-${createdAuditLogs.length}`, ...data };
        },
      },
      ...(overrides?.tx || {}),
    };

    const prismaMock: any = {
      student: {
        findFirst: async () => studentRow,
      },
      branch: {
        findUnique: async () =>
          overrides?.branch ?? {
            id: 'branch-1',
            name: 'Main Campus',
            code: 'MAIN',
            address: 'Kota, Rajasthan',
            phone: '+91 9876543210',
          },
      },
      instituteSettings: {
        findUnique: async () =>
          overrides?.settings ?? {
            displayName: 'NKC Academy',
            tagline: 'Excellence in Education',
            supportPhone: '+91 9876543210',
            supportEmail: 'office@nkc.edu.in',
            address: 'Main Road, Kota',
          },
      },
      feeInstallment: {
        findMany: async () => overrides?.installments ?? [],
      },
      auditLog: {
        create: async ({ data }: any) => {
          createdAuditLogs.push(data);
          return { id: `audit-${createdAuditLogs.length}`, ...data };
        },
        findMany: async () => overrides?.auditLogs ?? [],
        count: async () => overrides?.auditLogsCount ?? 0,
      },
      $transaction: async (cb: any) => cb(defaultTx),
    };

    const eventEmitterMock: any = {
      emit: (event: string, payload: any) => {
        emittedEvents.push({ event, payload });
      },
    };

    const service = new StudentsRecordsService(prismaMock, eventEmitterMock);
    return { service, emittedEvents, createdAuditLogs, defaultTx };
  }

  it('records hostel check-in, promotes student isHosteler=true, and logs student audit entry', async () => {
    let studentHostelerUpdatedTo: boolean | null = null;
    const { service, createdAuditLogs } = createServiceWithMocks({
      tx: {
        student: {
          update: async ({ data }: any) => {
            studentHostelerUpdatedTo = data.isHosteler;
            return { ...baseStudent, ...data };
          },
        },
      },
    });

    const stay = await service.recordHostelCheckIn(
      'student-1',
      'branch-1',
      { checkInDate: '2026-04-05', hostelName: 'Boys Hostel A', roomNo: '204', remarks: 'Joined hostel' },
      actorUser,
    );

    assert.equal(stay.status, 'ACTIVE_HOSTELER');
    assert.equal(stay.hostelName, 'Boys Hostel A');
    assert.equal(studentHostelerUpdatedTo, true);
    assert.equal(createdAuditLogs.length, 1);
    assert.equal(createdAuditLogs[0].studentId, 'student-1');
    assert.equal(createdAuditLogs[0].action, AuditAction.UPDATE);
  });

  it('prevents overlapping active hostel check-in and rejects leave date earlier than check-in date', async () => {
    const { service: conflictService } = createServiceWithMocks({
      tx: {
        studentHostelStay: {
          findFirst: async () => ({
            id: 'stay-existing',
            checkInDate: new Date('2026-04-05T00:00:00.000Z'),
            status: 'ACTIVE_HOSTELER',
            leaveDate: null,
          }),
        },
      },
    });

    await assert.rejects(
      () =>
        conflictService.recordHostelCheckIn(
          'student-1',
          'branch-1',
          { checkInDate: '2026-05-01' },
          actorUser,
        ),
      (err: unknown) => err instanceof ConflictException,
    );

    const { service: leaveDateService } = createServiceWithMocks({
      student: { ...baseStudent, isHosteler: true },
      tx: {
        studentHostelStay: {
          findFirst: async () => ({
            id: 'stay-existing',
            studentId: 'student-1',
            branchId: 'branch-1',
            checkInDate: new Date('2026-05-10T00:00:00.000Z'),
            status: 'ACTIVE_HOSTELER',
            leaveDate: null,
          }),
        },
      },
    });

    await assert.rejects(
      () =>
        leaveDateService.markHostelLeave(
          'student-1',
          'stay-existing',
          'branch-1',
          { leaveDate: '2026-05-01', status: 'LEFT_TO_DAY_SCHOLAR' },
          actorUser,
        ),
      (err: unknown) =>
        err instanceof BadRequestException &&
        /earlier than the hostel check-in date/i.test(err.message),
    );
  });

  it('creates a Fine atomically with a FINE FeeInstallment and lets unpaid fines be waived', async () => {
    let createdInstallment: any = null;
    let waivedInstallmentData: any = null;

    const { service, emittedEvents, createdAuditLogs } = createServiceWithMocks({
      tx: {
        feeInstallment: {
          create: async ({ data }: any) => {
            createdInstallment = { id: 'inst-fine-1', ...data };
            return createdInstallment;
          },
          update: async ({ data }: any) => {
            waivedInstallmentData = data;
            return { id: 'inst-fine-1', ...data };
          },
        },
        studentFineComplaint: {
          create: async ({ data }: any) => ({
            id: 'fc-fine-1',
            ...data,
            feeInstallment: createdInstallment,
          }),
          findFirst: async () => ({
            id: 'fc-fine-1',
            type: 'FINE',
            title: 'Lab Glassware Damage',
            status: 'OPEN',
            resolutionRemarks: null,
            feeInstallmentId: 'inst-fine-1',
            feeInstallment: {
              id: 'inst-fine-1',
              amountDue: 75000,
              amountPaid: 0,
              status: InstallmentStatus.PENDING,
            },
          }),
          update: async ({ where, data }: any) => ({
            id: where.id,
            type: 'FINE',
            title: 'Lab Glassware Damage',
            ...data,
          }),
        },
      },
    });

    const createdFine = await service.createFineComplaint(
      'student-1',
      'branch-1',
      {
        type: 'FINE',
        title: 'Lab Glassware Damage',
        description: 'Broke beaker during physics practical',
        fineAmount: 75000, // ₹750.00
        incidentDate: '2026-06-02',
      },
      actorUser,
    );

    assert.equal(createdFine.type, 'FINE');
    assert.equal(createdFine.feeInstallmentId, 'inst-fine-1');
    assert.equal(createdInstallment.chargeType, FeeChargeType.FINE);
    assert.equal(createdInstallment.amountDue, 75000);
    assert.equal(emittedEvents[0]?.event, 'dashboard.kpis.invalidate');

    const waived = await service.updateFineComplaint(
      'student-1',
      'fc-fine-1',
      'branch-1',
      { status: 'WAIVED', resolutionRemarks: 'First-time warning waiver' },
      actorUser,
    );

    assert.equal(waived.status, 'WAIVED');
    assert.equal(waivedInstallmentData.status, InstallmentStatus.WAIVED);
    assert.equal(createdAuditLogs.length, 2);
  });

  it('blocks No-Dues PDF with 400 when dues remain and generates a valid PDF when dues equal zero', async () => {
    const unpaidStudent = {
      ...baseStudent,
      session: { id: 'sess-2026', name: '2026-27' },
      guardians: [{ name: 'Rajesh Sharma', relation: 'Father', phone: '9876543210' }],
      enrollments: [{ batch: { id: 'b-1', name: 'JEE Target', session: { id: 'sess-2026', name: '2026-27' } } }],
      hostelStays: [],
    };

    const { service: blockedService } = createServiceWithMocks({
      student: unpaidStudent,
      installments: [
        {
          id: 'inst-unpaid',
          dueDate: new Date('2026-05-01T00:00:00.000Z'),
          amountDue: 500000,
          amountPaid: 100000,
          status: InstallmentStatus.PARTIALLY_PAID,
          chargeType: FeeChargeType.TUITION_INSTALLMENT,
          label: 'Tuition Term 1',
          sessionId: 'sess-2026',
          session: { id: 'sess-2026', name: '2026-27' },
        },
      ],
    });

    const blockedEligibility = await blockedService.getNoDuesEligibility('student-1', 'branch-1');
    assert.equal(blockedEligibility.eligible, false);
    assert.equal(blockedEligibility.totalPendingDues, 400000);

    await assert.rejects(
      () => blockedService.generateNoDuesCertificatePdf('student-1', 'branch-1', actorUser),
      (err: unknown) =>
        err instanceof BadRequestException && /pending dues/i.test(err.message),
    );

    const { service: clearedService, createdAuditLogs } = createServiceWithMocks({
      student: unpaidStudent,
      installments: [
        {
          id: 'inst-paid',
          dueDate: new Date('2026-05-01T00:00:00.000Z'),
          amountDue: 500000,
          amountPaid: 500000,
          status: InstallmentStatus.PAID,
          chargeType: FeeChargeType.TUITION_INSTALLMENT,
          label: 'Tuition Term 1',
          sessionId: 'sess-2026',
          session: { id: 'sess-2026', name: '2026-27' },
        },
        {
          id: 'inst-waived-fine',
          dueDate: new Date('2026-05-05T00:00:00.000Z'),
          amountDue: 50000,
          amountPaid: 0,
          status: InstallmentStatus.WAIVED,
          chargeType: FeeChargeType.FINE,
          label: 'Fine: Late Library Return',
          sessionId: 'sess-2026',
          session: { id: 'sess-2026', name: '2026-27' },
        },
      ],
    });

    const pdf = await clearedService.generateNoDuesCertificatePdf('student-1', 'branch-1', actorUser);
    assert.ok(Buffer.isBuffer(pdf.buffer));
    assert.ok(pdf.buffer.subarray(0, 5).toString('utf8').startsWith('%PDF-'));
    assert.equal(pdf.filename, 'no_dues_NKC-2026-001.pdf');
    assert.equal(createdAuditLogs.length, 1);
    assert.equal(createdAuditLogs[0].action, AuditAction.NO_DUES_CERTIFICATE_GENERATED);
    assert.equal(createdAuditLogs[0].studentId, 'student-1');
  });

  it('returns student-scoped audit logs with resolved actorName and pagination metadata', async () => {
    const { service } = createServiceWithMocks({
      auditLogs: [
        {
          id: 'audit-1',
          studentId: 'student-1',
          action: AuditAction.PAYMENT,
          entity: 'FeePayment',
          summary: 'Collected ₹5,000 fee payment',
          actorName: null,
          actorRole: null,
          createdAt: new Date('2026-06-05T10:00:00.000Z'),
          user: { id: 'u1', name: 'Accounts Desk', email: 'acc@nkc.edu.in', role: { name: 'ACCOUNTANT' } },
          branch: { id: 'branch-1', name: 'Main Campus', code: 'MAIN' },
        },
      ],
      auditLogsCount: 1,
    });

    const result = await service.getStudentAuditLogs('student-1', 'branch-1', { page: 1, limit: 25 });
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].actorName, 'Accounts Desk');
    assert.equal(result.data[0].actorRole, 'ACCOUNTANT');
    assert.equal(result.meta.total, 1);
  });
});
