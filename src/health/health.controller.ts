import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { DataDirHealthIndicator } from './data-dir.health';
import { SqliteHealthIndicator } from './sqlite.health';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly dataDir: DataDirHealthIndicator,
    private readonly sqlite: SqliteHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.dataDir.isWritable('data_dir'),
      () => this.sqlite.isOpen('sqlite'),
    ]);
  }
}
