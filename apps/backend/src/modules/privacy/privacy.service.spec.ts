import { describe, it } from 'node:test';
import assert from 'node:assert';
import { NotFoundException } from '@nestjs/common';
import { PrivacyService } from './privacy.service';

describe('PrivacyService — DPDP Data Portability & Query Scoping', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const studentId = '22222222-2222-2222-2222-222222222222';

  const mockStudentRecord = {
    id: studentId,
    branchId,
    firstName: 'Aarav',
    lastName: 'Sharma',
    dob: new Date('2007-05-15T00:00:00.000Z'),
    gender: 'MALE',
    bloodGroup: 'O_POSITIVE',
    address: '123 Civil Lines, Jaipur',
    deletedAt: null,
    guardians: [
      {
        firstName: 'Rajesh',
        lastName: 'Sharma',
        relation: 'FATHER',
        phone: '+919876543210',
        email: 'rajesh@example.com',
      },
    ],
    enrollments: [
      {
        batch: { name: 'JEE-Advanced-2025' },
      },
    ],
    attendanceRecords: [
      {
        date: new Date('2026-10-01'),
        status: 'PRESENT',
        remarks: 'On time',
      },
    ],
    examResults: [
      {
        marksObtained: 85,
        remarks: 'Excellent',
        subject: { name: 'Physics' },
      },
    ],
  };

  it('queries prisma.student.findFirst with id, branchId, and deletedAt: null', async () => {
    let capturedQuery: any;
    const mockPrisma: any = {
      student: {
        findFirst: async (args: any) => {
          capturedQuery = args;
          return mockStudentRecord;
        },
      },
    };

    const service = new PrivacyService(mockPrisma);
    const result = await service.exportStudentPii(studentId, branchId);

    assert.deepStrictEqual(capturedQuery.where, {
      id: studentId,
      branchId,
      deletedAt: null,
    });
    assert.strictEqual(result.personalInfo.id, studentId);
    assert.strictEqual(result.personalInfo.firstName, 'Aarav');
    assert.strictEqual(result.personalInfo.lastName, 'Sharma');
    assert.strictEqual(result.guardians.length, 1);
    assert.strictEqual(result.guardians[0].phone, '+919876543210');
    assert.deepStrictEqual(result.enrollments, ['JEE-Advanced-2025']);
    assert.strictEqual(result.attendanceHistory.length, 1);
    assert.strictEqual(result.examHistory.length, 1);
  });

  it('throws NotFoundException when student is not found or belongs to another branch', async () => {
    const mockPrisma: any = {
      student: {
        findFirst: async () => null,
      },
    };

    const service = new PrivacyService(mockPrisma);

    await assert.rejects(
      async () => service.exportStudentPii(studentId, branchId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Student not found or access denied.');
        return true;
      },
    );
  });

  it('throws NotFoundException when student is soft-deleted (findFirst returns null due to deletedAt filter)', async () => {
    let capturedWhere: any;
    const mockPrisma: any = {
      student: {
        findFirst: async ({ where }: any) => {
          capturedWhere = where;
          // Emulating DB where row exists with deletedAt !== null, so findFirst with deletedAt: null returns null
          return null;
        },
      },
    };

    const service = new PrivacyService(mockPrisma);

    await assert.rejects(
      async () => service.exportStudentPii(studentId, branchId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Student not found or access denied.');
        return true;
      },
    );
    assert.strictEqual(capturedWhere.deletedAt, null);
  });
});
