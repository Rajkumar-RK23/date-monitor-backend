import { Controller, Get, Request, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('history')
  @UseGuards(JwtGuard)
  async getHistory(@Request() req) {
    const data = await this.notificationsService.getHistoryForUser(req.user.id);
    return {
      message: 'Notification history retrieved successfully',
      data,
    };
  }
}
