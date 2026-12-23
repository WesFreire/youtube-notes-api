import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

@Injectable()
export class DataDirHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  isWritable(key: string) {
    const indicator = this.healthIndicatorService.check(key);
    try {
      const probe = join(
        this.config.dataDir,
        `.ready-probe-${process.pid}-${Date.now()}`,
      );
      writeFileSync(probe, 'ok');
      unlinkSync(probe);
      return indicator.up();
    } catch {
      return indicator.down();
    }
  }
}
