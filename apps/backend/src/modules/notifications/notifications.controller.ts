import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { NotificationsService } from './notifications.service';
import {
  CreateNotificationTemplateDto,
  UpdateNotificationTemplateDto,
} from './notifications.dto';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  private resolveUserId(user: JwtPayload): string {
    if (user?.role === 'STUDENT') {
      throw new ForbiddenException('Student accounts cannot access staff notifications.');
    }
    const userId = user?.id || user?.sub;
    if (!userId) {
      throw new ForbiddenException('Authenticated user identifier is missing');
    }
    return userId;
  }

  private assertAdminRole(user: JwtPayload): void {
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_ADMIN') {
      throw new ForbiddenException('Only administrators can manage notification templates');
    }
  }

  @Get()
  getMyNotifications(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
  ) {
    return this.notificationsService.getMyNotifications(this.resolveUserId(user), branchId);
  }

  @Patch('read-all')
  markAllAsRead(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
  ) {
    return this.notificationsService.markAllAsRead(this.resolveUserId(user), branchId);
  }

  @Get('templates')
  listTemplates(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
  ) {
    this.assertAdminRole(user);
    return this.notificationsService.listTemplates(branchId);
  }

  @Post('templates')
  createTemplate(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
    @Body() dto: CreateNotificationTemplateDto,
  ) {
    this.assertAdminRole(user);
    return this.notificationsService.createTemplate(branchId, dto);
  }

  @Patch('templates/:id')
  updateTemplate(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationTemplateDto,
  ) {
    this.assertAdminRole(user);
    return this.notificationsService.updateTemplate(id, branchId, dto);
  }

  @Delete('templates/:id')
  deleteTemplate(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.assertAdminRole(user);
    return this.notificationsService.deleteTemplate(id, branchId);
  }

  @Patch(':id/read')
  markAsRead(
    @CurrentUser() user: JwtPayload,
    @ActiveBranch() branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.markAsRead(id, this.resolveUserId(user), branchId);
  }
}
