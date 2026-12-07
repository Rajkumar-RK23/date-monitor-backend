  import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { PeriodsModule } from './periods/periods.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { EmailModule } from './email/email.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const databaseUrl = config.get<string>('DATABASE_URL');
        const useSsl = config.get<string>('DB_SSL') !== 'false';
        const ssl = useSsl ? { rejectUnauthorized: false } : false;

        if (databaseUrl) {
          return {
            type: 'postgres',
            url: databaseUrl,
            ssl,
            autoLoadEntities: true,
            synchronize: false,
            logging: config.get<string>('NODE_ENV') !== 'production',
          };
        }

        const dbHost = config.get<string>('DB_HOST');
        const dbPort = config.get<string>('DB_PORT') || '5432';
        const dbUser = config.get<string>('DB_USERNAME');
        const dbPassword = config.get<string>('DB_PASSWORD');
        const dbName = config.get<string>('DB_DATABASE') || 'postgres';

        if (!dbHost || !dbUser || !dbPassword) {
          throw new Error(
            'Missing PostgreSQL configuration: set DATABASE_URL or DB_HOST, DB_USERNAME, DB_PASSWORD in environment',
          );
        }

        return {
          type: 'postgres',
          host: dbHost,
          port: parseInt(dbPort, 10),
          username: dbUser,
          password: dbPassword,
          database: dbName,
          ssl,
          autoLoadEntities: true,
          synchronize: false,
          logging: config.get<string>('NODE_ENV') !== 'production',
        };
      },
    }),

    AuthModule,
    UsersModule,
    PeriodsModule,
    SchedulerModule,
    EmailModule,
    NotificationsModule,
  ],
})
export class AppModule {}