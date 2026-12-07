import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { User } from '../users/entities/user.entity';
import { SignupDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { Period } from '../periods/entities/period.entity';
import { EmailService } from '../email/email.service';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Period)
    private readonly periodsRepository: Repository<Period>,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
  ) {}

  private sanitizeUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      husbandEmail: user.husbandEmail,
      partnerNotificationsEnabled: user.partnerNotificationsEnabled,
    };
  }

  async signup(signupDto: SignupDto) {
    const {
      name,
      email,
      password,
      husbandEmail,
      partnerNotificationsEnabled,
      startDate,
    } = signupDto;

    const existingUser = await this.usersRepository.findOne({
      where: { email },
    });

    if (existingUser) {
      throw new BadRequestException('Email already registered');
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const normalizedHusbandEmail = husbandEmail?.trim() || null;

    const user = this.usersRepository.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: hashedPassword,
      husbandEmail: normalizedHusbandEmail,
      partnerNotificationsEnabled: Boolean(
        partnerNotificationsEnabled && normalizedHusbandEmail,
      ),
      startDate: startDate ? new Date(startDate) : null,
    });

    await this.usersRepository.save(user);

    if (startDate) {
      const s = new Date(startDate);
      const next = new Date(s);
      next.setDate(next.getDate() + 28);
      const reminder = new Date(next);
      reminder.setDate(reminder.getDate() - 4);

      const period = this.periodsRepository.create({
        userId: user.id,
        startDate: s,
        nextPeriodDate: next,
        reminderDate: reminder,
        isNotified: false,
        confirmToken: randomBytes(24).toString('hex'),
      });

      await this.periodsRepository.save(period);
    }

    const token = this.jwtService.sign({ id: user.id, email: user.email });

    return {
      message: 'User created successfully',
      access_token: token,
      user: this.sanitizeUser(user),
    };
  }

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;
    const user = await this.usersRepository.findOne({
      where: { email: email.trim().toLowerCase() },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const token = this.jwtService.sign({ id: user.id, email: user.email });

    return {
      message: 'Login successful',
      access_token: token,
      user: this.sanitizeUser(user),
    };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.usersRepository.findOne({ where: { email } });

    if (user) {
      const resetToken = randomBytes(24).toString('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await this.usersRepository.update(user.id, {
        resetPasswordToken: resetToken,
        resetPasswordExpiresAt: expiresAt,
      });

      await this.emailService.sendPasswordResetEmail(
        user.email,
        user.name,
        resetToken,
      );
    }

    return {
      message: this.emailService.isConfigured()
        ? 'If an account with that email exists, password reset instructions have been sent.'
        : 'SMTP is not configured yet in backend .env. Check the backend console for the reset link/token, or add Gmail/Mailtrap credentials to .env.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const user = await this.usersRepository.findOne({
      where: { resetPasswordToken: dto.token.trim() },
    });

    if (
      !user ||
      !user.resetPasswordExpiresAt ||
      user.resetPasswordExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Reset token is invalid or has expired');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.usersRepository.update(user.id, {
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpiresAt: null,
    });

    return {
      message: 'Password reset successfully. You can now log in.',
    };
  }

  async changePassword(userId: number, changePasswordDto: ChangePasswordDto) {
    const { currentPassword, newPassword } = changePasswordDto;
    const user = await this.usersRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new BadRequestException('User not found');
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );

    if (!isPasswordValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await this.usersRepository.update(userId, {
      password: hashedPassword,
    });

    return {
      message: 'Password changed successfully',
    };
  }

  async validateUser(id: number, email: string) {
    const user = await this.usersRepository.findOne({ where: { id, email } });
    return user || null;
  }
}
