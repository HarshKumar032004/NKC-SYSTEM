import {
  WebSocketGateway,
  WebSocketServer,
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

@WebSocketGateway({
  path: '/socket.io',
  namespace: '/notifications',
  cors: {
    origin: FRONTEND_ORIGINS,
    credentials: true,
  },
})
export class NotificationsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(private readonly jwtService: JwtService) {}

  afterInit(server: Server) {
    server.use(createWsAuthMiddleware(this.jwtService, this.logger));
    this.logger.log('NotificationsGateway initialized with HttpOnly cookie namespace authentication');
  }

  handleConnection(client: Socket) {
    const user = client.data?.user;
    if (!user || !user.sub) {
      this.logger.warn(`Rejected unauthenticated connection attempt in handleConnection: ${client.id}`);
      client.disconnect(true);
      return;
    }

    // Join private room specific to this user to receive direct IN_APP notifications
    const userRoom = `user_${user.sub}`;
    client.join(userRoom);
    this.logger.log(`Client authenticated and connected to notifications: ${client.id} (User: ${user.sub})`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected from notifications: ${client.id}`);
  }

  emitInAppNotification(userId: string, payload: any) {
    this.server.to(`user_${userId}`).emit('notification.received', payload);
  }
}
