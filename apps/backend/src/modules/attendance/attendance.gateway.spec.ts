import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AttendanceGateway } from './attendance.gateway';
import { JwtService } from '@nestjs/jwt';

describe('AttendanceGateway & Branch Room Authorization', () => {
  const secret = 'test-jwt-access-secret-32-chars-long!!';
  const jwtService = new JwtService({ secret });

  const branchA = '11111111-1111-1111-1111-111111111111';
  const branchB = '22222222-2222-2222-2222-222222222222';

  const staffUser = {
    sub: '33333333-3333-3333-3333-333333333333',
    email: 'staff@nkc.edu',
    role: 'STAFF',
    branchId: branchA,
  };

  const superAdminUser = {
    sub: '44444444-4444-4444-4444-444444444444',
    email: 'superadmin@nkc.edu',
    role: 'SUPER_ADMIN',
    branchId: branchA,
  };

  it('rejects handleJoinBranch if branchId format is invalid', () => {
    const gateway = new AttendanceGateway(jwtService);
    let emittedError: any = null;

    const mockSocket: any = {
      id: 'sock-att-1',
      data: { user: staffUser },
      emit: (event: string, payload: any) => {
        if (event === 'error') emittedError = payload;
      },
    };

    gateway.handleJoinBranch(mockSocket, 'invalid-non-uuid-branch-id');
    assert.deepStrictEqual(emittedError, {
      code: 'INVALID_BRANCH_ID',
      message: 'Invalid branch ID format',
    });
  });

  it('rejects handleJoinBranch if socket has no authenticated user', () => {
    const gateway = new AttendanceGateway(jwtService);
    let emittedError: any = null;

    const mockSocket: any = {
      id: 'sock-att-2',
      data: {},
      emit: (event: string, payload: any) => {
        if (event === 'error') emittedError = payload;
      },
    };

    gateway.handleJoinBranch(mockSocket, branchA);
    assert.deepStrictEqual(emittedError, {
      code: 'UNAUTHENTICATED',
      message: 'Unauthenticated',
    });
  });

  it('authorizes non-superadmin to join assigned branch room', () => {
    const gateway = new AttendanceGateway(jwtService);
    const joinedRooms: string[] = [];
    let joinedRoomEvent: any = null;

    const mockSocket: any = {
      id: 'sock-att-3',
      data: { user: staffUser },
      join: (room: string) => joinedRooms.push(room),
      emit: (event: string, payload: any) => {
        if (event === 'joinedRoom') joinedRoomEvent = payload;
      },
    };

    gateway.handleJoinBranch(mockSocket, branchA);
    assert.deepStrictEqual(joinedRooms, [`branch_${branchA}`]);
    assert.strictEqual(joinedRoomEvent, `branch_${branchA}`);
  });

  it('rejects non-superadmin attempting to join cross-branch room', () => {
    const gateway = new AttendanceGateway(jwtService);
    const joinedRooms: string[] = [];
    let emittedError: any = null;

    const mockSocket: any = {
      id: 'sock-att-4',
      data: { user: staffUser }, // user assigned to branchA
      join: (room: string) => joinedRooms.push(room),
      emit: (event: string, payload: any) => {
        if (event === 'error') emittedError = payload;
      },
    };

    // Attempting to join branchB
    gateway.handleJoinBranch(mockSocket, branchB);
    assert.strictEqual(joinedRooms.length, 0, 'Must not join unauthorized branch room');
    assert.deepStrictEqual(emittedError, {
      code: 'FORBIDDEN',
      message: 'Unauthorized branch room access',
    });
  });

  it('authorizes SUPER_ADMIN to join any branch room', () => {
    const gateway = new AttendanceGateway(jwtService);
    const joinedRooms: string[] = [];
    let joinedRoomEvent: any = null;

    const mockSocket: any = {
      id: 'sock-att-5',
      data: { user: superAdminUser },
      join: (room: string) => joinedRooms.push(room),
      emit: (event: string, payload: any) => {
        if (event === 'joinedRoom') joinedRoomEvent = payload;
      },
    };

    // SuperAdmin joining branchB
    gateway.handleJoinBranch(mockSocket, branchB);
    assert.deepStrictEqual(joinedRooms, [`branch_${branchB}`]);
    assert.strictEqual(joinedRoomEvent, `branch_${branchB}`);
  });

  it('rejects STUDENT role attempting to join their own branch broadcast room', () => {
    const gateway = new AttendanceGateway(jwtService);
    const joinedRooms: string[] = [];
    let emittedError: any = null;

    const studentSocket: any = {
      id: 'sock-att-student',
      data: {
        user: {
          sub: '66666666-6666-6666-6666-666666666666',
          email: 'student@nkc.edu',
          role: 'STUDENT',
          branchId: branchA,
        },
      },
      join: (room: string) => joinedRooms.push(room),
      emit: (event: string, payload: any) => {
        if (event === 'error') emittedError = payload;
      },
    };

    gateway.handleJoinBranch(studentSocket, branchA);
    assert.strictEqual(joinedRooms.length, 0, 'Student must never join branch broadcast room');
    assert.deepStrictEqual(emittedError, {
      code: 'FORBIDDEN',
      message: 'Students cannot join branch broadcast rooms',
    });
  });

  it('emitAttendanceUpdate broadcasts to the specific branch room', () => {
    const gateway = new AttendanceGateway(jwtService);
    let targetedRoom = '';
    let emittedEvent = '';
    let emittedPayload: any = null;

    gateway.server = {
      to: (room: string) => {
        targetedRoom = room;
        return {
          emit: (event: string, payload: any) => {
            emittedEvent = event;
            emittedPayload = payload;
          },
        };
      },
    } as any;

    const testStats = { total: 40, present: 38, absent: 2 };
    const batchId = '55555555-5555-5555-5555-555555555555';
    gateway.emitAttendanceUpdate(branchA, batchId, testStats);

    assert.strictEqual(targetedRoom, `branch_${branchA}`);
    assert.strictEqual(emittedEvent, 'attendance.updated');
    assert.deepStrictEqual(emittedPayload, { batchId, stats: testStats });
  });
});
