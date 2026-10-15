import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/notifications'
})
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(private readonly jwtService: JwtService) {}

  async handleConnection(client: Socket) {
    try {
      let token = client.handshake.auth?.token || client.handshake.headers?.authorization?.split(' ')[1];
      
      if (!token && client.handshake.headers?.cookie) {
        const cookies = client.handshake.headers.cookie.split(';');
        for (const cookie of cookies) {
          const [name, val] = cookie.trim().split('=');
          if (name === 'accessToken') {
            token = val;
            break;
          }
        }
      }

      if (!token) {
        this.disconnectWithCode(client, 4001, 'Unauthorized: No token provided');
        return;
      }

      const decoded = this.jwtService.verify(token);
      client.data.user = decoded;
      
      // Join a room specific to this user to receive direct IN_APP notifications
      const userRoom = `user_${decoded.sub}`;
      client.join(userRoom);
      
      this.logger.log(`Client connected to notifications: ${client.id} (User: ${decoded.sub})`);
    } catch (err) {
      this.logger.error(`Connection failed: ${(err as any).message}`);
      this.disconnectWithCode(client, 4001, 'Unauthorized: Invalid token');
    }
  }

  private disconnectWithCode(client: Socket, code: number, reason: string) {
    if (client.conn && typeof (client.conn as any).close === 'function') {
      try {
        (client.conn as any).close(code, reason);
      } catch (e) {
        client.disconnect(true);
      }
    } else {
      client.emit('error', reason);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected from notifications: ${client.id}`);
  }

  emitInAppNotification(userId: string, payload: any) {
    this.server.to(`user_${userId}`).emit('notification.received', payload);
  }
}
