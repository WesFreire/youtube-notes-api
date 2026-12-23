import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { SQLITE_INDEX } from '../jobs/jobs.service';
import { SqliteIndex } from '../storage/sqlite';

@Injectable()
export class SqliteHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
  ) {}

  isOpen(key: string) {
    const indicator = this.healthIndicatorService.check(key);
    return this.sqlite.canOpen() ? indicator.up() : indicator.down();
  }
}
