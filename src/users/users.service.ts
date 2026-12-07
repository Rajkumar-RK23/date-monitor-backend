import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async findById(id: number): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  async getProfile(id: number) {
    const user = await this.findById(id);

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      husbandEmail: user.husbandEmail,
      partnerNotificationsEnabled: user.partnerNotificationsEnabled,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async updateProfile(id: number, dto: UpdateProfileDto) {
    const user = await this.findById(id);

    if (dto.email && dto.email.trim().toLowerCase() !== user.email) {
      const existing = await this.findByEmail(dto.email.trim().toLowerCase());
      if (existing && existing.id !== id) {
        throw new BadRequestException('Email is already in use');
      }
      user.email = dto.email.trim().toLowerCase();
    }

    if (dto.name !== undefined) {
      user.name = dto.name.trim();
    }

    if (dto.husbandEmail !== undefined) {
      user.husbandEmail = dto.husbandEmail ? dto.husbandEmail.trim().toLowerCase() : null;
    }

    if (dto.partnerNotificationsEnabled !== undefined) {
      user.partnerNotificationsEnabled = Boolean(
        dto.partnerNotificationsEnabled && user.husbandEmail,
      );
    }

    await this.usersRepository.save(user);
    return this.getProfile(id);
  }
}
