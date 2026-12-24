import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  APP_CONFIG,
  REFRESH_GRACE_MS,
  REFRESH_TTL_SEC,
  type AppConfig,
} from '../config/app-config';
import { SQLITE_INDEX } from '../jobs/jobs.service';
import { SqliteIndex } from '../storage/sqlite';
import {
  invalidCredentials,
  unauthenticated,
  validationError,
} from './auth.errors';
import type {
  PublicUser,
  RefreshResult,
  SessionLogin,
} from './auth.types';
import { isEmail, normalizeEmail } from './email';
import { createSessionId, createUserId } from './ids';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from './password';
import { signAccessToken } from './jwt';
import { createRefreshToken, hashRefreshToken } from './refresh-token';

type UserRow = { id: string; email: string; password_hash: string };
type SessionRow = { id: string; user_id: string; created_at: string };
type TokenRow = {
  token_hash: string;
  session_id: string;
  rotated_at: string | null;
  grace_until: string | null;
  grace_access_jwt: string | null;
  grace_for_hash: string | null;
};

@Injectable()
export class AuthService {
  constructor(
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register(input: {
    email: unknown;
    password: unknown;
  }): Promise<PublicUser> {
    if (typeof input.email !== 'string') {
      throw validationError({ email: 'required string' });
    }
    if (typeof input.password !== 'string') {
      throw validationError({ password: 'required string' });
    }
    const email = normalizeEmail(input.email);
    if (!isEmail(email)) {
      throw validationError({ email: 'invalid' });
    }
    const passwordPoints = Array.from(input.password).length;
    if (passwordPoints < 12 || passwordPoints > 128) {
      throw validationError({ password: 'length' });
    }
    const passwordHash = await hashPassword(input.password);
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

  async login(input: {
    email: unknown;
    password: unknown;
  }): Promise<SessionLogin> {
    if (typeof input.email !== 'string' || typeof input.password !== 'string') {
      const fields: Record<string, string> = {};
      if (typeof input.email !== 'string') {
        fields.email = 'required string';
      }
      if (typeof input.password !== 'string') {
        fields.password = 'required string';
      }
      throw validationError(fields);
    }
    const email = normalizeEmail(input.email);
    const user = this.sqlite.db
      .prepare(
        'SELECT id, email, password_hash FROM users WHERE email = ?',
      )
      .get(email) as UserRow | undefined;
    if (user === undefined) {
      await verifyPassword(DUMMY_PASSWORD_HASH, input.password);
      throw invalidCredentials();
    }
    const ok = await verifyPassword(user.password_hash, input.password);
    if (!ok) {
      throw invalidCredentials();
    }
    return this.createSession({ id: user.id, email: user.email });
  }

  refresh(rawToken: string | undefined): RefreshResult {
    if (rawToken === undefined) {
      throw unauthenticated();
    }
    const presentedHash = hashRefreshToken(rawToken);
    if (presentedHash === null) {
      throw unauthenticated();
    }
    const txn = this.sqlite.db.transaction(() =>
      this.refreshInTransaction(presentedHash),
    );
    const result = txn.immediate();
    if (result === 'unauthenticated') {
      throw unauthenticated();
    }
    return result;
  }

  logout(rawToken: string | undefined): void {
    if (rawToken === undefined) {
      return;
    }
    const hash = hashRefreshToken(rawToken);
    if (hash === null) {
      return;
    }
    const token = this.sqlite.db
      .prepare('SELECT session_id FROM session_tokens WHERE token_hash = ?')
      .get(hash) as { session_id: string } | undefined;
    if (token === undefined) {
      return;
    }
    this.revokeSession(token.session_id);
  }

  logoutAll(userId: string): void {
    const sessions = this.sqlite.db
      .prepare('SELECT id FROM sessions WHERE user_id = ?')
      .all(userId) as Array<{ id: string }>;
    for (const session of sessions) {
      this.revokeSession(session.id);
    }
  }

  me(userId: string): PublicUser {
    const row = this.sqlite.db
      .prepare('SELECT id, email FROM users WHERE id = ?')
      .get(userId) as PublicUser | undefined;
    if (row === undefined) {
      throw unauthenticated();
    }
    return row;
  }

  private createSession(user: PublicUser): SessionLogin {
    const sessionId = createSessionId();
    const now = new Date().toISOString();
    const refresh = createRefreshToken();
    const access_token = this.signAccess(user.id);
    this.sqlite.db
      .prepare(
        `INSERT INTO sessions (id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?)`,
      )
      .run(sessionId, user.id, now, now);
    this.sqlite.db
      .prepare(
        `INSERT INTO session_tokens (token_hash, session_id, rotated_at, grace_until, grace_access_jwt, grace_for_hash)
         VALUES (?, ?, NULL, NULL, NULL, NULL)`,
      )
      .run(refresh.hash, sessionId);
    return { user, access_token, rawRefresh: refresh.raw };
  }

  private refreshInTransaction(
    presentedHash: string,
  ): RefreshResult | 'unauthenticated' {
    const presented = this.sqlite.db
      .prepare(
        `SELECT token_hash, session_id, rotated_at, grace_until, grace_access_jwt, grace_for_hash
         FROM session_tokens WHERE token_hash = ?`,
      )
      .get(presentedHash) as TokenRow | undefined;
    if (presented === undefined) {
      return 'unauthenticated';
    }
    const session = this.sqlite.db
      .prepare('SELECT id, user_id, created_at FROM sessions WHERE id = ?')
      .get(presented.session_id) as SessionRow | undefined;
    if (session === undefined) {
      return 'unauthenticated';
    }
    const ageMs = Date.now() - Date.parse(session.created_at);
    if (!Number.isFinite(ageMs) || ageMs > REFRESH_TTL_SEC * 1000) {
      this.revokeSession(session.id);
      return 'unauthenticated';
    }
    const user = this.sqlite.db
      .prepare('SELECT id, email FROM users WHERE id = ?')
      .get(session.user_id) as PublicUser | undefined;
    if (user === undefined) {
      return 'unauthenticated';
    }
    const now = Date.now();
    if (presented.rotated_at === null) {
      return this.rotateCurrent(session, user, presented, now);
    }
    const current = this.sqlite.db
      .prepare(
        `SELECT token_hash, session_id, rotated_at, grace_until, grace_access_jwt, grace_for_hash
         FROM session_tokens WHERE session_id = ? AND rotated_at IS NULL`,
      )
      .get(session.id) as TokenRow | undefined;
    const inGrace =
      current !== undefined &&
      current.grace_until !== null &&
      now <= Date.parse(current.grace_until) &&
      current.grace_for_hash === presented.token_hash &&
      typeof current.grace_access_jwt === 'string';
    if (inGrace && current.grace_access_jwt !== null) {
      return {
        rotate: false,
        user,
        access_token: current.grace_access_jwt,
      };
    }
    this.revokeSession(session.id);
    return 'unauthenticated';
  }

  private rotateCurrent(
    session: SessionRow,
    user: PublicUser,
    current: TokenRow,
    now: number,
  ): RefreshResult {
    const refresh = createRefreshToken();
    const access_token = this.signAccess(user.id);
    const rotatedAt = new Date(now).toISOString();
    const graceUntil = new Date(now + REFRESH_GRACE_MS).toISOString();
    this.sqlite.db
      .prepare(
        `UPDATE session_tokens SET rotated_at = ? WHERE token_hash = ?`,
      )
      .run(rotatedAt, current.token_hash);
    this.sqlite.db
      .prepare(
        `INSERT INTO session_tokens (token_hash, session_id, rotated_at, grace_until, grace_access_jwt, grace_for_hash)
         VALUES (?, ?, NULL, ?, ?, ?)`,
      )
      .run(
        refresh.hash,
        session.id,
        graceUntil,
        access_token,
        current.token_hash,
      );
    this.sqlite.db
      .prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`)
      .run(rotatedAt, session.id);
    return { rotate: true, user, access_token, rawRefresh: refresh.raw };
  }

  private revokeSession(sessionId: string): void {
    this.sqlite.db
      .prepare('DELETE FROM session_tokens WHERE session_id = ?')
      .run(sessionId);
    this.sqlite.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
  }

  private signAccess(userId: string): string {
    return signAccessToken(userId, this.config.jwtSecret);
  }
}
