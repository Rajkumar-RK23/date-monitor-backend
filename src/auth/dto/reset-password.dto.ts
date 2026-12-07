import { IsString, Matches } from 'class-validator';

const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

export class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @Matches(STRONG_PASSWORD_REGEX, {
    message:
      'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
  })
  newPassword: string;
}
