import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Param,
  Body,
  Query,
  Res,
  UseGuards,
  Request,
  ValidationPipe,
  ParseIntPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { PeriodsService } from './periods.service';
import { CreatePeriodDto } from './dto/create-period.dto';
import { UpdatePeriodDto } from './dto/update-period.dto';
import { JwtGuard } from '../auth/guards/jwt.guard';

@Controller('periods')
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}

  @Get('confirm-from-email')
  async confirmFromEmail(
    @Query('token') token: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:4201/login';

    try {
      const result = await this.periodsService.confirmPeriodFromEmail(token);
      res.status(200).type('html').send(`
        <!doctype html>
        <html>
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>Period Logged — Date Monitor</title>
          </head>
          <body style="margin:0; font-family:'Segoe UI',sans-serif; background:#fcf9f6; color:#2e1a36; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:20px;">
            <div style="max-width:460px; width:100%; background:#ffffff; border-radius:24px; padding:34px 28px; text-align:center; box-shadow:0 12px 32px rgba(46,26,54,0.08); border:1px solid #efe9f7;">
              <div style="font-size:40px; margin-bottom:10px;">🌸</div>
              <h1 style="margin:0 0 10px; font-size:22px;">Got it! Cycle Logged</h1>
              <p style="margin:0 0 18px; color:#6f5b76; font-size:15px; line-height:1.6;">
                We recorded your period start date as <strong>${result.startDate}</strong> and paused daily reminders for this cycle.
                Your next expected date is around <strong>${result.nextPeriodDate}</strong>.
              </p>
              <a href="${frontendUrl}" style="display:inline-block; background:linear-gradient(135deg,#d97b8c,#8c6bb1); color:#ffffff; text-decoration:none; padding:12px 26px; border-radius:999px; font-weight:600; font-size:14px;">
                Open Date Monitor
              </a>
            </div>
          </body>
        </html>
      `);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'This confirmation link is invalid or already used.';
      res.status(404).type('html').send(`
        <!doctype html>
        <html>
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>Confirmation Link — Date Monitor</title>
          </head>
          <body style="margin:0; font-family:'Segoe UI',sans-serif; background:#fcf9f6; color:#2e1a36; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:20px;">
            <div style="max-width:460px; width:100%; background:#ffffff; border-radius:24px; padding:34px 28px; text-align:center; box-shadow:0 12px 32px rgba(46,26,54,0.08); border:1px solid #efe9f7;">
              <div style="font-size:36px; margin-bottom:10px;">💜</div>
              <h1 style="margin:0 0 10px; font-size:20px;">Link Already Used or Expired</h1>
              <p style="margin:0 0 18px; color:#6f5b76; font-size:14px; line-height:1.6;">${message}</p>
              <a href="${frontendUrl}" style="display:inline-block; background:linear-gradient(135deg,#d97b8c,#8c6bb1); color:#ffffff; text-decoration:none; padding:12px 26px; border-radius:999px; font-weight:600; font-size:14px;">
                Open Date Monitor
              </a>
            </div>
          </body>
        </html>
      `);
    }
  }

  @Post()
  @UseGuards(JwtGuard)
  async createPeriod(
    @Request() req,
    @Body(ValidationPipe) createPeriodDto: CreatePeriodDto,
  ) {
    const period = await this.periodsService.createPeriod(
      req.user.id,
      createPeriodDto,
    );

    return {
      message: 'Period created successfully',
      data: period,
    };
  }

  @Get()
  @UseGuards(JwtGuard)
  async getPeriods(@Request() req) {
    const periods = await this.periodsService.getPeriodsByUserId(req.user.id);

    return {
      message: 'Periods retrieved successfully',
      data: periods,
    };
  }

  @Get('insights')
  @UseGuards(JwtGuard)
  async getInsights(@Request() req) {
    const insights = await this.periodsService.getCycleInsights(req.user.id);

    return {
      message: 'Cycle insights calculated successfully',
      data: insights,
    };
  }

  @Put(':id')
  @UseGuards(JwtGuard)
  async updatePeriod(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body(ValidationPipe) updatePeriodDto: UpdatePeriodDto,
  ) {
    const period = await this.periodsService.updatePeriod(
      id,
      req.user.id,
      updatePeriodDto,
    );

    return {
      message: 'Period updated successfully',
      data: period,
    };
  }

  @Delete(':id')
  @UseGuards(JwtGuard)
  async deletePeriod(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.periodsService.deletePeriod(id, req.user.id);

    return {
      message: 'Period deleted successfully',
    };
  }
}
