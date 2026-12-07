import { IsDateString, IsOptional } from 'class-validator';

export class CreatePeriodDto {
  @IsDateString()
  startDate: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}
