import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PeriodsService } from '../periods/periods.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private readonly periodsService: PeriodsService,
    private readonly emailService: EmailService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private isSameUtcDay(a: Date, b: Date): boolean {
    return (
      a.getUTCFullYear() === b.getUTCFullYear() &&
      a.getUTCMonth() === b.getUTCMonth() &&
      a.getUTCDate() === b.getUTCDate()
    );
  }

  /**
   * Daily 4-day advance reminder job (9:00 AM IST).
   * Sends once per day starting 4 days before expected period UNTIL the user
   * clicks "Yes, my period started today" in the email or logs a new period.
   */
  @Cron('0 9 * * *', { timeZone: 'Asia/Kolkata' })
  async sendPeriodReminders(): Promise<void> {
    this.logger.debug('Running 9:00 AM IST period reminder job...');

    try {
      const periods = await this.periodsService.getAllPeriodsForNotification();
      if (periods.length === 0) return;

      // Only notify for each user's latest unnotified period (skip stale historical rows)
      const latestByUser = new Map<number, (typeof periods)[number]>();
      for (const p of periods) {
        const prev = latestByUser.get(p.userId);
        if (!prev || new Date(p.startDate).getTime() > new Date(prev.startDate).getTime()) {
          latestByUser.set(p.userId, p);
        }
      }

      const today = new Date();
      const apiBaseUrl = (process.env.API_PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');

      for (const period of latestByUser.values()) {
        const user = period.user;
        if (!user) continue;

        const nextPeriodDate = new Date(period.nextPeriodDate);
        const scheduledFor = new Date(period.reminderDate);
        const confirmToken = await this.periodsService.ensureConfirmToken(period.id);
        const confirmUrl = `${apiBaseUrl}/api/periods/confirm-from-email?token=${encodeURIComponent(confirmToken)}`;

        // 1. User daily reminder (max 1 per day until confirmed)
        const existingUserLog = await this.notificationsService.findByPeriodAndRecipient(
          period.id,
          'user',
        );
        const alreadySentUserToday =
          existingUserLog?.status === 'sent' &&
          existingUserLog.sentAt &&
          this.isSameUtcDay(new Date(existingUserLog.sentAt), today);

        if (!alreadySentUserToday && EMAIL_REGEX.test(user.email)) {
          const userResult = await this.emailService.sendUserPeriodReminder(
            user.email,
            user.name,
            nextPeriodDate,
            confirmUrl,
          );
          await this.notificationsService.recordAttempt({
            userId: user.id,
            periodId: period.id,
            recipientType: 'user',
            recipientEmail: user.email,
            scheduledFor,
            status: userResult.success ? 'sent' : 'failed',
            errorMessage: userResult.success ? null : userResult.error || userResult.message,
          });
        }

        // 2. Optional Partner daily reminder (max 1 per day until confirmed)
        if (user.partnerNotificationsEnabled && user.husbandEmail && EMAIL_REGEX.test(user.husbandEmail)) {
          const existingPartnerLog = await this.notificationsService.findByPeriodAndRecipient(
            period.id,
            'partner',
          );
          const alreadySentPartnerToday =
            existingPartnerLog?.status === 'sent' &&
            existingPartnerLog.sentAt &&
            this.isSameUtcDay(new Date(existingPartnerLog.sentAt), today);

          if (!alreadySentPartnerToday) {
            const partnerResult = await this.emailService.sendPartnerPeriodReminder(
              user.husbandEmail,
              nextPeriodDate,
            );
            await this.notificationsService.recordAttempt({
              userId: user.id,
              periodId: period.id,
              recipientType: 'partner',
              recipientEmail: user.husbandEmail,
              scheduledFor,
              status: partnerResult.success ? 'sent' : 'failed',
              errorMessage: partnerResult.success ? null : partnerResult.error || partnerResult.message,
            });
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Error in sendPeriodReminders: ${message}`);
    }
  }
}
