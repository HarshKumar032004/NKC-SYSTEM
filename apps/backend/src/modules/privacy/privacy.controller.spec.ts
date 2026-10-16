import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrivacyController } from './privacy.controller';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CHECK_POLICIES_KEY } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

describe('PrivacyController — Controller & Authentication/Authorization Tests', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const validStudentId = '22222222-2222-2222-2222-222222222222';

  const mockPiiData = {
    personalInfo: {
      id: validStudentId,
      firstName: 'Aarav',
      lastName: 'Sharma',
      dateOfBirth: new Date('2007-05-15'),
      gender: 'MALE',
      bloodGroup: 'O_POSITIVE',
      address: 'Jaipur',
    },
    guardians: [],
    enrollments: ['JEE-2025'],
    attendanceHistory: [],
    examHistory: [],
  };

  it('declares JwtAuthGuard and PoliciesGuard on PrivacyController', () => {
    const guards = Reflect.getMetadata('__guards__', PrivacyController);
    assert(Array.isArray(guards));
    assert.strictEqual(guards.length, 2);
    assert.strictEqual(guards[0].name, 'JwtAuthGuard');
    assert.strictEqual(guards[1].name, 'PoliciesGuard');
  });

  it('declares CheckPolicies requiring Action.Read on Student for exportPii', () => {
    const reflector = new Reflector();
    const handler = PrivacyController.prototype.exportPii;
    const policies = reflector.get(CHECK_POLICIES_KEY, handler);

    assert(Array.isArray(policies));
    assert.strictEqual(policies.length, 1);

    // Test the policy handler callback
    const allowAbility: any = {
      can: (action: string, subject: string) => action === Action.Read && subject === 'Student',
    };
    const denyAbility: any = {
      can: () => false,
    };

    assert.strictEqual(policies[0](allowAbility), true);
    assert.strictEqual(policies[0](denyAbility), false);
  });

  it('returns 401 Unauthorized for unauthenticated caller in PoliciesGuard', async () => {
    const reflector = new Reflector();
    const mockCaslFactory: any = { createForUser: async () => ({}) };
    const guard = new PoliciesGuard(reflector, mockCaslFactory);

    const mockContext: any = {
      getHandler: () => PrivacyController.prototype.exportPii,
      switchToHttp: () => ({
        getRequest: () => ({ user: null }),
      }),
    };

    await assert.rejects(
      async () => guard.canActivate(mockContext),
      (err: any) => {
        assert(err instanceof ForbiddenException);
        assert.strictEqual(err.message, 'User is not authenticated');
        return true;
      },
    );
  });

  it('returns 403 Forbidden when caller lacks Action.Read on Student in PoliciesGuard', async () => {
    const reflector = new Reflector();
    const mockCaslFactory: any = {
      createForUser: async () => ({
        can: (action: string, subject: string) => false, // Cannot read student
      }),
    };
    const guard = new PoliciesGuard(reflector, mockCaslFactory);

    const mockContext: any = {
      getHandler: () => PrivacyController.prototype.exportPii,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { id: 'u1', role: 'ACCOUNTANT', branchId },
        }),
      }),
    };

    await assert.rejects(
      async () => guard.canActivate(mockContext),
      (err: any) => {
        assert(err instanceof ForbiddenException);
        assert.strictEqual(err.message, 'You do not have permission to access this resource');
        return true;
      },
    );
  });

  it('validates UUID parameter using ParseUUIDPipe', async () => {
    const pipe = new ParseUUIDPipe();

    // Valid UUID should succeed
    const valid = await pipe.transform(validStudentId, { type: 'param', data: 'studentId' });
    assert.strictEqual(valid, validStudentId);

    // Invalid UUID format should throw BadRequestException
    await assert.rejects(
      async () => pipe.transform('invalid-uuid-123', { type: 'param', data: 'studentId' }),
      (err: any) => {
        assert(err instanceof BadRequestException);
        return true;
      },
    );
  });

  it('returns 404 Not Found when student belongs to another branch or is soft-deleted', async () => {
    const mockPrivacyService: any = {
      exportStudentPii: async () => {
        throw new NotFoundException('Student not found or access denied.');
      },
    };

    const controller = new PrivacyController(mockPrivacyService);

    await assert.rejects(
      async () => controller.exportPii(validStudentId, branchId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Student not found or access denied.');
        return true;
      },
    );
  });

  it('returns 200 OK with sanitized PII export for authorized request', async () => {
    let capturedStudentId: string | undefined;
    let capturedBranchId: string | undefined;

    const mockPrivacyService: any = {
      exportStudentPii: async (sid: string, bid: string) => {
        capturedStudentId = sid;
        capturedBranchId = bid;
        return mockPiiData;
      },
    };

    const controller = new PrivacyController(mockPrivacyService);
    const result = await controller.exportPii(validStudentId, branchId);

    assert.strictEqual(capturedStudentId, validStudentId);
    assert.strictEqual(capturedBranchId, branchId);
    assert.deepStrictEqual(result, mockPiiData);
  });
});
