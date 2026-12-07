import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { Period } from './entities/period.entity';
import { CreatePeriodDto } from './dto/create-period.dto';
import { UpdatePeriodDto } from './dto/update-period.dto';

const DEFAULT_CYCLE_LENGTH_DAYS = 28;
const MIN_CYCLE_LENGTH_DAYS = 20;
const MAX_CYCLE_LENGTH_DAYS = 45;
const REMINDER_ADVANCE_DAYS = 4;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export type CyclePhase = 'menstrual' | 'follicular' | 'ovulation' | 'luteal';

export interface CycleInsights {
  averageCycleLength: number;
  averagePeriodDuration: number;
  shortestCycle: number | null;
  longestCycle: number | null;
  totalTracked: number;
  isEstimatedDefault: boolean;
  regularityLabel: 'Regular' | 'Slightly Irregular' | 'Irregular' | 'Insufficient Data';
  currentCycleDay: number | null;
  currentPhase: CyclePhase | null;
  nextExpectedPeriod: string | null;
  daysUntilNextPeriod: number | null;
  estimatedOvulationDate: string | null;
  fertileWindowStart: string | null;
  fertileWindowEnd: string | null;
  lastPeriodStart: string | null;
}

@Injectable()
export class PeriodsService {
  private readonly logger = new Logger(PeriodsService.name);

  constructor(
    @InjectRepository(Period)
    private readonly periodsRepository: Repository<Period>,
  ) {}

  private toUtcMidnight(dateInput: Date | string): Date {
    const d = new Date(dateInput);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  private addDays(date: Date, days: number): Date {
    const next = new Date(date.getTime());
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  private diffDays(later: Date, earlier: Date): number {
    return Math.round((later.getTime() - earlier.getTime()) / MS_PER_DAY);
  }

  private formatIsoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private calculateHistoricalCycleLengths(sortedAscPeriods: Period[]): number[] {
    const lengths: number[] = [];
    for (let i = 1; i < sortedAscPeriods.length; i++) {
      const prevStart = this.toUtcMidnight(sortedAscPeriods[i - 1].startDate);
      const currStart = this.toUtcMidnight(sortedAscPeriods[i].startDate);
      const diff = this.diffDays(currStart, prevStart);
      if (diff >= MIN_CYCLE_LENGTH_DAYS && diff <= MAX_CYCLE_LENGTH_DAYS) {
        lengths.push(diff);
      }
    }
    return lengths;
  }

  private calculateAverageCycleLengthFromPeriods(periods: Period[]): {
    averageCycleLength: number;
    cycleLengths: number[];
    isEstimatedDefault: boolean;
  } {
    const sortedAsc = [...periods].sort(
      (a, b) =>
        this.toUtcMidnight(a.startDate).getTime() -
        this.toUtcMidnight(b.startDate).getTime(),
    );
    const cycleLengths = this.calculateHistoricalCycleLengths(sortedAsc);
    if (cycleLengths.length === 0) {
      return {
        averageCycleLength: DEFAULT_CYCLE_LENGTH_DAYS,
        cycleLengths: [],
        isEstimatedDefault: true,
      };
    }

    const avg = Math.round(
      cycleLengths.reduce((sum, val) => sum + val, 0) / cycleLengths.length,
    );
    return {
      averageCycleLength: avg,
      cycleLengths,
      isEstimatedDefault: false,
    };
  }

  private validateDatesAndOverlap(
    startDate: Date,
    endDate: Date | null,
    existingPeriods: Period[],
    ignorePeriodId?: number,
  ): void {
    if (endDate && endDate.getTime() < startDate.getTime()) {
      throw new BadRequestException('End date cannot be earlier than start date.');
    }

    if (endDate && this.diffDays(endDate, startDate) > 20) {
      throw new BadRequestException(
        'Period duration cannot exceed 20 days. Please verify your dates.',
      );
    }

    for (const existing of existingPeriods) {
      if (ignorePeriodId && existing.id === ignorePeriodId) continue;

      const existingStart = this.toUtcMidnight(existing.startDate);
      const existingEnd = existing.endDate
        ? this.toUtcMidnight(existing.endDate)
        : existingStart;
      const candidateEnd = endDate ?? startDate;

      const overlaps =
        startDate.getTime() <= existingEnd.getTime() &&
        candidateEnd.getTime() >= existingStart.getTime();

      if (overlaps) {
        throw new BadRequestException(
          `This date range overlaps with an existing period starting on ${this.formatIsoDate(existingStart)}.`,
        );
      }
    }
  }

  async createPeriod(userId: number, createPeriodDto: CreatePeriodDto): Promise<Period> {
    const parsedStart = this.toUtcMidnight(createPeriodDto.startDate);
    const parsedEnd = createPeriodDto.endDate
      ? this.toUtcMidnight(createPeriodDto.endDate)
      : null;

    const existingPeriods = await this.getPeriodsByUserId(userId);
    this.validateDatesAndOverlap(parsedStart, parsedEnd, existingPeriods);

    // Close the latest active unnotified period if it started before this new period
    const latestActive = existingPeriods.find((p) => !p.isNotified);
    if (latestActive && this.toUtcMidnight(latestActive.startDate).getTime() < parsedStart.getTime()) {
      await this.periodsRepository.update(latestActive.id, {
        isNotified: true,
        confirmToken: null,
      });
    }

    const simulatedHistory = [
      ...existingPeriods,
      { startDate: parsedStart } as Period,
    ];
    const { averageCycleLength } = this.calculateAverageCycleLengthFromPeriods(simulatedHistory);

    const nextPeriodDate = this.addDays(parsedStart, averageCycleLength);
    const reminderDate = this.addDays(nextPeriodDate, -REMINDER_ADVANCE_DAYS);

    const period = this.periodsRepository.create({
      user: { id: userId },
      userId,
      startDate: parsedStart,
      endDate: parsedEnd,
      nextPeriodDate,
      reminderDate,
      isNotified: false,
      confirmToken: randomBytes(24).toString('hex'),
    });

    const saved = await this.periodsRepository.save(period);
    this.logger.log(
      `Created period ${saved.id} (cycle=${averageCycleLength}d, next=${this.formatIsoDate(nextPeriodDate)}, reminder=${this.formatIsoDate(reminderDate)})`,
    );
    return saved;
  }

  async updatePeriod(
    id: number,
    userId: number,
    updatePeriodDto: UpdatePeriodDto,
  ): Promise<Period> {
    const period = await this.getPeriodById(id, userId);
    if (!period) {
      throw new NotFoundException('Period record not found');
    }

    const nextStart = updatePeriodDto.startDate
      ? this.toUtcMidnight(updatePeriodDto.startDate)
      : this.toUtcMidnight(period.startDate);

    let nextEnd: Date | null = period.endDate
      ? this.toUtcMidnight(period.endDate)
      : null;
    if (updatePeriodDto.endDate === null || updatePeriodDto.endDate === '') {
      nextEnd = null;
    } else if (updatePeriodDto.endDate !== undefined) {
      nextEnd = this.toUtcMidnight(updatePeriodDto.endDate);
    }

    const existingPeriods = await this.getPeriodsByUserId(userId);
    this.validateDatesAndOverlap(nextStart, nextEnd, existingPeriods, id);

    const updatedPeriodsList = existingPeriods.map((p) =>
      p.id === id ? { ...p, startDate: nextStart, endDate: nextEnd } : p,
    );
    const { averageCycleLength } = this.calculateAverageCycleLengthFromPeriods(updatedPeriodsList);

    const recalculatedNext = this.addDays(nextStart, averageCycleLength);
    const recalculatedReminder = this.addDays(recalculatedNext, -REMINDER_ADVANCE_DAYS);

    const today = this.toUtcMidnight(new Date());
    const dateChanged =
      this.toUtcMidnight(period.startDate).getTime() !== nextStart.getTime();

    period.startDate = nextStart;
    period.endDate = nextEnd;
    period.nextPeriodDate = recalculatedNext;
    period.reminderDate = recalculatedReminder;
    if (dateChanged && recalculatedReminder.getTime() >= today.getTime()) {
      period.isNotified = false;
    }

    return this.periodsRepository.save(period);
  }

  async deletePeriod(id: number, userId: number): Promise<void> {
    const period = await this.getPeriodById(id, userId);
    if (!period) {
      throw new NotFoundException('Period record not found');
    }
    await this.periodsRepository.delete({ id, userId });
  }

  async getPeriodsByUserId(userId: number): Promise<Period[]> {
    return this.periodsRepository.find({
      where: { userId },
      order: { startDate: 'DESC', createdAt: 'DESC' },
    });
  }

  async getPeriodById(id: number, userId: number): Promise<Period | null> {
    return this.periodsRepository.findOne({
      where: { id, userId },
    });
  }

  async getCycleInsights(userId: number): Promise<CycleInsights> {
    const periods = await this.getPeriodsByUserId(userId);
    if (periods.length === 0) {
      return {
        averageCycleLength: DEFAULT_CYCLE_LENGTH_DAYS,
        averagePeriodDuration: 5,
        shortestCycle: null,
        longestCycle: null,
        totalTracked: 0,
        isEstimatedDefault: true,
        regularityLabel: 'Insufficient Data',
        currentCycleDay: null,
        currentPhase: null,
        nextExpectedPeriod: null,
        daysUntilNextPeriod: null,
        estimatedOvulationDate: null,
        fertileWindowStart: null,
        fertileWindowEnd: null,
        lastPeriodStart: null,
      };
    }

    const { averageCycleLength, cycleLengths, isEstimatedDefault } =
      this.calculateAverageCycleLengthFromPeriods(periods);

    const durations = periods
      .filter((p) => Boolean(p.endDate))
      .map((p) => {
        const start = this.toUtcMidnight(p.startDate);
        const end = this.toUtcMidnight(p.endDate!);
        return Math.max(1, this.diffDays(end, start) + 1);
      });

    const averagePeriodDuration =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 5;

    const shortestCycle =
      cycleLengths.length > 0 ? Math.min(...cycleLengths) : null;
    const longestCycle =
      cycleLengths.length > 0 ? Math.max(...cycleLengths) : null;

    let regularityLabel: CycleInsights['regularityLabel'] = 'Insufficient Data';
    if (cycleLengths.length >= 2 && shortestCycle !== null && longestCycle !== null) {
      const spread = longestCycle - shortestCycle;
      if (spread <= 3) regularityLabel = 'Regular';
      else if (spread <= 7) regularityLabel = 'Slightly Irregular';
      else regularityLabel = 'Irregular';
    } else if (cycleLengths.length === 1) {
      regularityLabel = 'Regular';
    }

    const latest = periods[0];
    const lastStart = this.toUtcMidnight(latest.startDate);
    const nextExpected = this.addDays(lastStart, averageCycleLength);
    const today = this.toUtcMidnight(new Date());
    const daysUntilNextPeriod = this.diffDays(nextExpected, today);
    const currentCycleDay = Math.max(1, this.diffDays(today, lastStart) + 1);

    // Ovulation typically occurs ~14 days before next expected period
    const ovulationOffset = Math.max(10, averageCycleLength - 14);
    const estimatedOvulation = this.addDays(lastStart, ovulationOffset);
    const fertileStart = this.addDays(estimatedOvulation, -5);
    const fertileEnd = this.addDays(estimatedOvulation, 1);

    let currentPhase: CyclePhase = 'luteal';
    const menstrualEndDay = averagePeriodDuration;
    if (currentCycleDay <= menstrualEndDay) {
      currentPhase = 'menstrual';
    } else if (currentCycleDay < ovulationOffset - 1) {
      currentPhase = 'follicular';
    } else if (currentCycleDay <= ovulationOffset + 1) {
      currentPhase = 'ovulation';
    } else {
      currentPhase = 'luteal';
    }

    return {
      averageCycleLength,
      averagePeriodDuration,
      shortestCycle,
      longestCycle,
      totalTracked: periods.length,
      isEstimatedDefault,
      regularityLabel,
      currentCycleDay,
      currentPhase,
      nextExpectedPeriod: this.formatIsoDate(nextExpected),
      daysUntilNextPeriod,
      estimatedOvulationDate: this.formatIsoDate(estimatedOvulation),
      fertileWindowStart: this.formatIsoDate(fertileStart),
      fertileWindowEnd: this.formatIsoDate(fertileEnd),
      lastPeriodStart: this.formatIsoDate(lastStart),
    };
  }

  async markAsNotified(periodId: number): Promise<void> {
    await this.periodsRepository.update(periodId, { isNotified: true });
  }

  async ensureConfirmToken(periodId: number): Promise<string> {
    const period = await this.periodsRepository.findOne({ where: { id: periodId } });
    if (!period) {
      throw new NotFoundException('Period record not found');
    }
    if (period.confirmToken) {
      return period.confirmToken;
    }
    const token = randomBytes(24).toString('hex');
    await this.periodsRepository.update(periodId, { confirmToken: token });
    return token;
  }

  async confirmPeriodFromEmail(token: string): Promise<{
    startDate: string;
    nextPeriodDate: string;
  }> {
    if (!token) {
      throw new BadRequestException('Confirmation token is required.');
    }

    const period = await this.periodsRepository.findOne({
      where: { confirmToken: token.trim() },
    });

    if (!period || period.isNotified) {
      throw new NotFoundException(
        'This cycle has already been confirmed or the link has expired.',
      );
    }

    const today = this.toUtcMidnight(new Date());
    const todayIso = this.formatIsoDate(today);

    await this.periodsRepository.update(period.id, {
      isNotified: true,
      confirmToken: null,
    });

    const existingPeriods = await this.getPeriodsByUserId(period.userId);
    const alreadyLoggedRecently = existingPeriods.find((p) => {
      if (p.id === period.id) return false;
      const diff = Math.abs(this.diffDays(today, this.toUtcMidnight(p.startDate)));
      return diff < 14;
    });

    if (!alreadyLoggedRecently) {
      const created = await this.createPeriod(period.userId, {
        startDate: todayIso,
      });
      return {
        startDate: todayIso,
        nextPeriodDate: this.formatIsoDate(this.toUtcMidnight(created.nextPeriodDate)),
      };
    }

    return {
      startDate: this.formatIsoDate(this.toUtcMidnight(alreadyLoggedRecently.startDate)),
      nextPeriodDate: this.formatIsoDate(
        this.toUtcMidnight(alreadyLoggedRecently.nextPeriodDate),
      ),
    };
  }

  async getAllPeriodsForNotification(): Promise<Period[]> {
    const today = this.toUtcMidnight(new Date());

    return this.periodsRepository
      .createQueryBuilder('period')
      .where('period.reminderDate <= :today', { today })
      .andWhere('period.isNotified = :isNotified', { isNotified: false })
      .leftJoinAndSelect('period.user', 'user')
      .orderBy('period.reminderDate', 'ASC')
      .getMany();
  }
}
