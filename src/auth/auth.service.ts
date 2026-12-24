import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { SQLITE_INDEX } from '../jobs/jobs.service';
import { SqliteIndex } from '../storage/sqlite';
import { isEmail, normalizeEmail } from './email';
import { createUserId } from './ids';
import { hashPassword } from './password';

export type PublicUser = { id: string; email: string };

@Injectable()
export class AuthService {
  constructor(@Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex) {}

  async register(input: {
    email: unknown;
    password: unknown;
  }): Promise<PublicUser> {
    if (typeof input.email !== 'string') {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { email: 'required string' } },
        },
      });
    }
    if (typeof input.password !== 'string') {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { password: 'required string' } },
        },
      });
    }
    const email = normalizeEmail(input.email);
    if (!isEmail(email)) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { email: 'invalid' } },
        },
      });
    }
    const password = input.password;
    const passwordPoints = Array.from(password).length;
    if (passwordPoints < 12 || passwordPoints > 128) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { password: 'length' } },
        },
      });
    }
    const passwordHash = await hashPassword(password);
    const id = createUserId();
    const now = new Date().toISOString();
    try {
      this.sqlite.db
        .prepare(
          `INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)`,
        )
        .run(id, email, passwordHash, now);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT') {
        throw new ConflictException({
          error: {
            code: 'email_taken',
            message: 'Email already registered',
            details: {},
          },
        });
      }
      throw error;
    }
    return { id, email };
  }
}
