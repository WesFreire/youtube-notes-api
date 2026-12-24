import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { StorageModule } from '../storage/storage.module';
import { AUTH_THROTTLERS } from './throttle';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt.auth.guard';
import { OriginGuard } from './origin.guard';

@Module({
  imports: [StorageModule, ThrottlerModule.forRoot({ throttlers: AUTH_THROTTLERS })],
  controllers: [AuthController],
  providers: [AuthService, OriginGuard, JwtAuthGuard],
  exports: [AuthService, JwtAuthGuard],
})
export class AuthModule {}
