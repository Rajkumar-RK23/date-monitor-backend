import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { SentMessageInfo } from 'nodemailer/lib/stream-transport';

export interface EmailSendResult {
  success: boolean;
  message: string;
  messageId?: string | null;
  error?: string;
}

@Injectable()
export class EmailService {
  private transporter: nodemailer.Transporter | null = null;
  private readonly logger = new Logger(EmailService.name);
  private emailEnabled = false;

  constructor() {
    const emailService = process.env.EMAIL_SERVICE;
    const emailHost = process.env.EMAIL_HOST || 'sandbox.smtp.mailtrap.io';
    const emailPort = parseInt(process.env.EMAIL_PORT || '2525', 10);
    const emailUser = process.env.EMAIL_USER;
    const emailPassword = process.env.EMAIL_PASSWORD;

    if (
      !emailUser ||
      !emailPassword ||
      emailUser === 'your-mailtrap-username' ||
      emailPassword === 'your-mailtrap-password'
    ) {
      this.logger.warn(
        'EMAIL CREDENTIALS NOT CONFIGURED - RUNNING IN DEV LOG MODE (set EMAIL_USER and EMAIL_PASSWORD in .env to send live emails).',
      );
      this.emailEnabled = false;
      this.transporter = null;
      return;
    }

    const transportConfig: nodemailer.TransportOptions & Record<string, unknown> =
      emailService
        ? {
            service: emailService,
            auth: { user: emailUser, pass: emailPassword },
          }
        : {
            host: emailHost,
            port: emailPort,
            secure: emailPort === 465,
            requireTLS: emailPort === 587 || emailPort === 2525,
            auth: { user: emailUser, pass: emailPassword },
          };

    this.transporter = nodemailer.createTransport(transportConfig as nodemailer.TransportOptions);

    this.transporter.verify((error, success) => {
      if (error) {
        this.logger.error(`Email transporter verification failed: ${error.message}`);
        this.emailEnabled = false;
      } else if (success) {
        this.logger.log('Email transporter connected and ready to send emails');
        this.emailEnabled = true;
      }
    });
  }

  private getFrontendUrl(): string {
    return process.env.FRONTEND_URL || 'http://localhost:4201/login';
  }

  private getFromAddress(): string {
    return process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@period-monitor.local';
  }

  private formatDate(date: Date | string): string {
    return new Date(date).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  private wrapEmailTemplate(title: string, bodyHtml: string, ctaLabel: string, ctaUrl: string): string {
    return `
      <div style="font-family: 'Plus Jakarta Sans', 'Segoe UI', sans-serif; max-width: 580px; margin: 0 auto; background: #fcf9f6; border-radius: 16px; overflow: hidden; border: 1px solid #efe9f7;">
        <div style="background: linear-gradient(135deg, #d97b8c 0%, #9b7bb8 100%); padding: 28px 24px; text-align: center;">
          <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 600;">${title}</h1>
        </div>
        <div style="padding: 28px 26px; color: #2e1a36; line-height: 1.65; font-size: 15px;">
          ${bodyHtml}
          <div style="text-align: center; margin: 26px 0 12px;">
            <a href="${ctaUrl}" style="background: linear-gradient(135deg, #d97b8c 0%, #9b7bb8 100%); color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 999px; display: inline-block; font-weight: 600; font-size: 14px;">
              ${ctaLabel}
            </a>
          </div>
        </div>
        <div style="padding: 16px 24px; background: #f7f1f5; text-align: center; color: #7a6680; font-size: 12px;">
          Sent with care by Date Monitor
        </div>
      </div>
    `;
  }

  async sendUserPeriodReminder(
    userEmail: string,
    userName: string | null,
    nextPeriodDate: Date | string,
    confirmUrl?: string,
  ): Promise<EmailSendResult> {
    const formattedDate = this.formatDate(nextPeriodDate);
    const greeting = userName ? `Hi ${userName},` : 'Hi,';
    const subject = 'Your period is approaching ❤️';
    const confirmBlock = confirmUrl
      ? `
        <div style="margin: 22px 0 8px; padding: 16px; background: #fff4f6; border: 1px solid #f5cfd6; border-radius: 12px; text-align: center;">
          <p style="margin: 0 0 12px; font-size: 14px; color: #593368; font-weight: 600;">
            Has your period started?
          </p>
          <a href="${confirmUrl}" style="background: #2e1a36; color: #ffffff; padding: 10px 22px; text-decoration: none; border-radius: 999px; display: inline-block; font-weight: 600; font-size: 13px;">
            Yes, my period started today ✓
          </a>
          <p style="margin: 10px 0 0; font-size: 12px; color: #7a6680;">
            Clicking this logs today automatically and pauses daily reminders for this cycle.
          </p>
        </div>
      `
      : '';

    const html = this.wrapEmailTemplate(
      subject,
      `
        <p style="margin: 0 0 14px;">${greeting}</p>
        <p style="margin: 0 0 14px;">
          Your next period is expected in approximately <strong>4 days</strong> (around <strong>${formattedDate}</strong>).
        </p>
        <p style="margin: 0;">
          Take care of yourself, stay comfortable and make sure you have everything you need.
        </p>
        ${confirmBlock}
      `,
      'Open Date Monitor',
      this.getFrontendUrl(),
    );

    return this.dispatchEmail(userEmail, subject, html);
  }

  async sendPartnerPeriodReminder(
    partnerEmail: string,
    nextPeriodDate: Date | string,
  ): Promise<EmailSendResult> {
    const formattedDate = this.formatDate(nextPeriodDate);
    const subject = 'A little reminder to take care ❤️';
    const html = this.wrapEmailTemplate(
      subject,
      `
        <p style="margin: 0 0 14px;">Hi,</p>
        <p style="margin: 0 0 14px;">
          Your partner's next period is expected in approximately <strong>4 days</strong> (around <strong>${formattedDate}</strong>).
        </p>
        <p style="margin: 0;">
          This might be a good time to check in, offer some extra care and make sure she feels comfortable.
        </p>
      `,
      'Visit Portal',
      this.getFrontendUrl(),
    );

    return this.dispatchEmail(partnerEmail, subject, html);
  }

  async sendPasswordResetEmail(
    userEmail: string,
    userName: string | null,
    resetToken: string,
  ): Promise<EmailSendResult> {
    const baseUrl = this.getFrontendUrl().replace(/\/login\/?$/, '');
    const resetUrl = `${baseUrl}/login?resetToken=${encodeURIComponent(resetToken)}`;
    const greeting = userName ? `Hi ${userName},` : 'Hi,';
    const subject = 'Reset your Date Monitor password';
    const html = this.wrapEmailTemplate(
      subject,
      `
        <p style="margin: 0 0 14px;">${greeting}</p>
        <p style="margin: 0 0 14px;">
          We received a request to reset your password. Use the button below or copy this reset token:
        </p>
        <p style="background: #efe9f7; padding: 10px 14px; border-radius: 8px; font-family: monospace; font-size: 13px; word-break: break-all;">
          ${resetToken}
        </p>
        <p style="margin: 14px 0 0; font-size: 13px; color: #6e5a75;">
          This token expires in 1 hour. If you didn't request this, you can safely ignore this email.
        </p>
      `,
      'Reset Password',
      resetUrl,
    );

    return this.dispatchEmail(
      userEmail,
      subject,
      html,
      `Reset URL: ${resetUrl} | Token: ${resetToken}`,
    );
  }

  isConfigured(): boolean {
    return Boolean(this.transporter);
  }

  private async dispatchEmail(
    to: string,
    subject: string,
    html: string,
    devNote?: string,
  ): Promise<EmailSendResult> {
    if (!this.transporter) {
      this.logger.log(
        `[DEV EMAIL] To=${to} | Subject="${subject}"${devNote ? ' | ' + devNote : ''}`,
      );
      return {
        success: true,
        message: 'Logged in dev mode (SMTP credentials not configured)',
        messageId: `dev-${Date.now()}`,
      };
    }

    try {
      const info: SentMessageInfo = await this.transporter.sendMail({
        from: this.getFromAddress(),
        to,
        subject,
        html,
      });

      this.logger.log(`Email sent to ${to} (ID: ${info.messageId})`);
      return {
        success: true,
        message: 'Email sent successfully',
        messageId: info.messageId,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown SMTP error';
      this.logger.error(`Failed to send email to ${to}: ${errorMessage}`);
      return {
        success: false,
        message: 'Failed to send email',
        error: errorMessage,
      };
    }
  }
}
