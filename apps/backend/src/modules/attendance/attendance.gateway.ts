import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { createWsAuthMiddleware } from '../../common/websockets/ws-cookie-auth.util';

const FRONTEND_ORIGINS = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : [process.env.FRONTEND_URL || 'http://localhost:3000', 'http://127.0.0.1:3000'];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@WebSocketGateway({
  path: '/socket.io',
  namespace: '/attendance',
  cors: {
    origin: FRONTEND_ORIGINS,
    credentials: true,
  },
})
export class AttendanceGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(AttendanceGateway.name);

  constructor(private readonly jwtService: JwtService) {}

  afterInit(server: Server) {
    server.use(createWsAuthMiddleware(this.jwtService, this.logger));
    this.logger.log('AttendanceGateway initialized with HttpOnly cookie namespace authentication');
  }

  handleConnection(client: Socket) {
    const user = client.data?.user;
    if (!user || !user.sub) {
      this.logger.warn(`Rejected unauthenticated connection attempt in AttendanceGateway: ${client.id}`);
      client.disconnect(true);
      return;
    }
    this.logger.log(`Client authenticated and connected to attendance: ${client.id} (User: ${user.sub}, Role: ${user.role})`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected from attendance: ${client.id}`);
  }

  @SubscribeMessage('joinBranch')
  handleJoinBranch(client: Socket, branchId: string) {
    if (typeof branchId !== 'string' || !UUID_REGEX.test(branchId.trim())) {
      client.emit('error', {
        code: 'INVALID_BRANCH_ID',
        message: 'Invalid branch ID format',
      });
      return;
    }

    const normalizedBranchId = branchId.trim();
    const user = client.data?.user;

    if (!user) {
      client.emit('error', {
        code: 'UNAUTHENTICATED',
        message: 'Unauthenticated',
      });
      return;
    }

    if (user.role === 'STUDENT') {
      this.logger.warn(
        `Forbidden branch room access attempt: Student ${user.sub} tried to join branch_${normalizedBranchId}`,
      );
      client.emit('error', {
        code: 'FORBIDDEN',
        message: 'Students cannot join branch broadcast rooms',
      });
      return;
    }

    if (user.role === 'SUPER_ADMIN' || user.branchId === normalizedBranchId) {
      client.join(`branch_${normalizedBranchId}`);
      client.emit('joinedRoom', `branch_${normalizedBranchId}`);
    } else {
      this.logger.warn(
        `Forbidden branch room access attempt: User ${user.sub} (assigned to ${user.branchId}) tried to join branch_${normalizedBranchId}`,
      );
      client.emit('error', {
        code: 'FORBIDDEN',
        message: 'Unauthorized branch room access',
      });
    }
  }

  /**
   * Broadcast attendance update to a specific branch room.
   */
  emitAttendanceUpdate(branchId: string, batchId: string, stats: any) {
    this.server.to(`branch_${branchId}`).emit('attendance.updated', { batchId, stats });
  }
}
