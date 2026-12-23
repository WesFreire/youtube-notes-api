import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { StorageModule } from '../storage/storage.module';
import { DataDirHealthIndicator } from './data-dir.health';
import { HealthController } from './health.controller';
import { SqliteHealthIndicator } from './sqlite.health';

@Module({
  imports: [TerminusModule, StorageModule],
  controllers: [HealthController],
  providers: [DataDirHealthIndicator, SqliteHealthIndicator],
})
export class HealthModule {}
