import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { SQLITE_INDEX } from '../jobs/jobs.service';
import { SqliteIndex } from '../storage/sqlite';
import { unauthenticated } from './auth.errors';
import type { PublicUser } from './auth.types';
import { verifyAccessToken } from './jwt';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: PublicUser }>();
    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw unauthenticated();
    }
    const token = header.slice('Bearer '.length).trim();
    if (token.length === 0) {
      throw unauthenticated();
    }
    if (!this.sqlite.canOpen()) {
      throw new ServiceUnavailableException({
        error: {
          code: 'not_ready',
          message: 'Process cannot accept jobs',
          details: {},
        },
      });
    }
    const sub = verifyAccessToken(token, this.config.jwtSecret);
    if (sub === null) {
      throw unauthenticated();
    }
    const row = this.sqlite.db
      .prepare('SELECT id, email FROM users WHERE id = ?')
      .get(sub) as { id: string; email: string } | undefined;
    if (row === undefined) {
      throw unauthenticated();
    }
    request.user = { id: row.id, email: row.email };
    return true;
  }
}
