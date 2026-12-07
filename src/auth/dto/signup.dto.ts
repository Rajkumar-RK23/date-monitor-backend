import {
  IsEmail,
  IsString,
  MinLength,
  IsOptional,
  IsDateString,
  IsBoolean,
  Matches,
} from 'class-validator';

const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

export class SignupDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsEmail()
  email: string;

  @IsString()
  @Matches(STRONG_PASSWORD_REGEX, {
    message:
      'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
  })
  password: string;

  @IsOptional()
  @IsEmail()
  husbandEmail?: string;

  @IsOptional()
  @IsBoolean()
  partnerNotificationsEnabled?: boolean;

  @IsOptional()
  @IsDateString()
  startDate?: string;
}
