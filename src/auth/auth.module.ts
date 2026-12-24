import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt.auth.guard';
import { OriginGuard } from './origin.guard';

@Module({
  imports: [StorageModule],
  controllers: [AuthController],
  providers: [AuthService, OriginGuard, JwtAuthGuard],
  exports: [AuthService, JwtAuthGuard],
})
export class AuthModule {}
