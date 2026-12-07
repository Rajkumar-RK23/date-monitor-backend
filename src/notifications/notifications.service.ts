import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  NotificationDeliveryStatus,
  NotificationLog,
  NotificationRecipientType,
} from './entities/notification-log.entity';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(NotificationLog)
    private readonly logsRepository: Repository<NotificationLog>,
  ) {}

  async getHistoryForUser(userId: number, limit = 30): Promise<NotificationLog[]> {
    return this.logsRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async findByPeriodAndRecipient(
    periodId: number,
    recipientType: NotificationRecipientType,
  ): Promise<NotificationLog | null> {
    return this.logsRepository.findOne({
      where: { periodId, recipientType },
      order: { createdAt: 'DESC' },
    });
  }

  async recordAttempt(params: {
    userId: number;
    periodId: number;
    recipientType: NotificationRecipientType;
    recipientEmail: string;
    scheduledFor: Date;
    status: NotificationDeliveryStatus;
    errorMessage?: string | null;
  }): Promise<NotificationLog> {
    const existing = await this.findByPeriodAndRecipient(
      params.periodId,
      params.recipientType,
    );

    if (existing) {
      existing.recipientEmail = params.recipientEmail;
      existing.scheduledFor = params.scheduledFor;
      existing.status = params.status;
      existing.attempts = existing.attempts + 1;
      existing.errorMessage = params.errorMessage ?? null;
      existing.sentAt = params.status === 'sent' ? new Date() : existing.sentAt;
      return this.logsRepository.save(existing);
    }

    const log = this.logsRepository.create({
      userId: params.userId,
      periodId: params.periodId,
      recipientType: params.recipientType,
      recipientEmail: params.recipientEmail,
      scheduledFor: params.scheduledFor,
      status: params.status,
      attempts: 1,
      errorMessage: params.errorMessage ?? null,
      sentAt: params.status === 'sent' ? new Date() : null,
    });

    return this.logsRepository.save(log);
  }
}
