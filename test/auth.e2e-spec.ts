import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { REFRESH_COOKIE } from '../src/auth/cookies';
import { hashRefreshToken } from '../src/auth/refresh-token';
import { loadConfig } from '../src/config/load-config';
import { SqliteIndex } from '../src/storage/sqlite';
import {
  TEST_JWT_SECRET,
  TEST_ORIGIN,
  TEST_PASSWORD,
  loginRequest,
  refreshCookieValue,
  registerRequest,
  setCookieLines,
  skipAuthThrottle,
} from './auth-env';

const CREDENTIALS_BODY = {
  error: {
    code: 'invalid_credentials',
    message: 'Invalid email or password',
    details: {},
  },
};

const UNAUTH_BODY = {
  error: {
    code: 'unauthenticated',
    message: 'Authentication required',
    details: {},
  },
};

describe('auth sessions', () => {
  let app: INestApplication;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'auth-s2-'));
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: dataDir,
      AUTH_JWT_SECRET: TEST_JWT_SECRET,
    });
    const moduleRef = await skipAuthThrottle(
      Test.createTestingModule({
        imports: [AppModule.forRoot(config)],
      }),
    ).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerAndLogin(email: string) {
    const registered = await registerRequest(app, email);
    expect(registered.status).toBe(201);
    const logged = await loginRequest(app, email);
    expect(logged.status).toBe(200);
    return logged;
  }

  it('AUTH-06 AUTH-16 logs in and omits the refresh token from JSON', async () => {
    const response = await registerAndLogin('login@example.com');
    expect(response.body.user.email).toBe('login@example.com');
    expect(response.body.user.id).toMatch(/^usr_/);
    expect(response.body.token_type).toBe('bearer');
    expect(response.body.expires_in).toBe(900);
    expect(typeof response.body.access_token).toBe('string');
    const cookie = refreshCookieValue(response);
    expect(JSON.stringify(response.body)).not.toContain(cookie);
    expect(response.body.refresh_token).toBeUndefined();
  });

  it('AUTH-15 sets HttpOnly SameSite Lax Path /backend Max-Age 14 days', async () => {
    const response = await loginRequest(app, 'login@example.com');
    const line = setCookieLines(response).find((item) =>
      item.startsWith(`${REFRESH_COOKIE}=`),
    );
    expect(line).toBeDefined();
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toContain('Path=/backend');
    expect(line).toContain('Max-Age=1209600');
    expect(line).not.toMatch(/Secure/i);
  });

  it('AUTH-08 rejects non-string login fields with validation_error', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 1, password: TEST_PASSWORD });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('AUTH-08 AUTH-09 returns 401 for a short wrong password', async () => {
    const response = await loginRequest(app, 'login@example.com', 'short');
    expect(response.status).toBe(401);
    expect(response.body).toEqual(CREDENTIALS_BODY);
    expect(setCookieLines(response)).toEqual([]);
  });

  it('AUTH-09 returns 401 for a wrong password', async () => {
    const response = await loginRequest(
      app,
      'login@example.com',
      'wrong password!!',
    );
    expect(response.status).toBe(401);
    expect(response.body).toEqual(CREDENTIALS_BODY);
    expect(setCookieLines(response)).toEqual([]);
  });

  it('AUTH-10 returns the same 401 for an unknown email', async () => {
    const response = await loginRequest(app, 'nobody@example.com');
    expect(response.status).toBe(401);
    expect(response.body).toEqual(CREDENTIALS_BODY);
    expect(setCookieLines(response)).toEqual([]);
  });

  it('AUTH-13 issues an HS256 JWT whose sub is the user id and lifetime is 900s', async () => {
    const response = await loginRequest(app, 'login@example.com');
    const payload = decodeJwt(response.body.access_token as string);
    expect(payload.sub).toBe(response.body.user.id);
    expect(payload.email).toBeUndefined();
    expect((payload.exp as number) - (payload.iat as number)).toBe(900);
  });

  it('AUTH-17 returns the current user from the database', async () => {
    const logged = await loginRequest(app, 'login@example.com');
    const response = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${logged.body.access_token}`);
    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: logged.body.user.id,
      email: 'login@example.com',
    });
  });

  it('AUTH-18 rejects a missing, malformed, expired, or bad-signature access token', async () => {
    const logged = await loginRequest(app, 'login@example.com');
    const userId = logged.body.user.id as string;
    const missing = await request(app.getHttpServer()).get('/v1/auth/me');
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual(UNAUTH_BODY);
    const malformed = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', 'Bearer not-a-jwt');
    expect(malformed.status).toBe(401);
    expect(malformed.body).toEqual(UNAUTH_BODY);
    expect(JSON.stringify(malformed.body)).not.toContain('not-a-jwt');
    const expired = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${expiredJwt(userId)}`);
    expect(expired.status).toBe(401);
    expect(expired.body).toEqual(UNAUTH_BODY);
    const bad = `${logged.body.access_token as string}x`;
    const invalid = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${bad}`);
    expect(invalid.status).toBe(401);
    expect(invalid.body).toEqual(UNAUTH_BODY);
    expect(JSON.stringify(invalid.body)).not.toContain(bad);
  });

  it('AUTH-14 stores only the SHA-256 of the refresh token', async () => {
    const response = await loginRequest(app, 'login@example.com');
    const raw = refreshCookieValue(response);
    const sqlite = new SqliteIndex(dataDir);
    const rows = sqlite.db
      .prepare('SELECT token_hash FROM session_tokens')
      .all() as Array<{ token_hash: string }>;
    sqlite.close();
    expect(rows.some((row) => row.token_hash === raw)).toBe(false);
    expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.token_hash))).toBe(
      true,
    );
  });

  it('AUTH-19 rotates the refresh cookie and returns a new access token', async () => {
    const logged = await loginRequest(app, 'login@example.com');
    const oldCookie = refreshCookieValue(logged);
    const refreshed = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${oldCookie}`);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.token_type).toBe('bearer');
    expect(refreshed.body.expires_in).toBe(900);
    const next = refreshCookieValue(refreshed);
    expect(next).not.toBe(oldCookie);
    expect(refreshed.body.access_token).not.toBe(logged.body.access_token);
    expect(JSON.stringify(refreshed.body)).not.toContain(next);
  });

  it('AUTH-21 returns the grace access token without Set-Cookie', async () => {
    await registerRequest(app, 'grace@example.com');
    const firstLogin = await loginRequest(app, 'grace@example.com');
    const cookie0 = refreshCookieValue(firstLogin);
    const first = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    expect(first.status).toBe(200);
    const cookie1 = refreshCookieValue(first);
    const grace = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    expect(grace.status).toBe(200);
    expect(grace.body.access_token).toBe(first.body.access_token);
    expect(
      setCookieLines(grace).some((line) => line.startsWith(`${REFRESH_COOKIE}=`)),
    ).toBe(false);
    expect(cookie1).not.toBe(cookie0);
  });

  it('AUTH-21 revokes the session when a rotated token is reused after grace', async () => {
    await registerRequest(app, 'reuse@example.com');
    const logged = await loginRequest(app, 'reuse@example.com');
    const cookie0 = refreshCookieValue(logged);
    const first = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    expect(first.status).toBe(200);
    const cookie1 = refreshCookieValue(first);
    const currentHash = hashRefreshToken(cookie1);
    const sqlite = new SqliteIndex(dataDir);
    sqlite.db
      .prepare(
        `UPDATE session_tokens SET grace_until = '2000-01-01T00:00:00.000Z'
         WHERE token_hash = ?`,
      )
      .run(currentHash);
    sqlite.close();
    const reused = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    expect(reused.status).toBe(401);
    expect(reused.body).toEqual(UNAUTH_BODY);
    const current = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie1}`);
    expect(current.status).toBe(401);
  });

  it('AUTH-21 revokes when an older rotated hash is presented', async () => {
    await registerRequest(app, 'older@example.com');
    const logged = await loginRequest(app, 'older@example.com');
    const cookie0 = refreshCookieValue(logged);
    const first = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    const cookie1 = refreshCookieValue(first);
    const second = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie1}`);
    expect(second.status).toBe(200);
    const cookie2 = refreshCookieValue(second);
    const older = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie0}`);
    expect(older.status).toBe(401);
    const latest = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie2}`);
    expect(latest.status).toBe(401);
  });

  it('AUTH-20 rejects refresh without a cookie or with an unknown token', async () => {
    const missing = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN);
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual(UNAUTH_BODY);
    const unknown = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(UNAUTH_BODY);
  });

  it('AUTH-24 rejects a refresh token older than 14 days from session created_at', async () => {
    await registerRequest(app, 'oldsession@example.com');
    const logged = await loginRequest(app, 'oldsession@example.com');
    const cookie = refreshCookieValue(logged);
    const tokenHash = hashRefreshToken(cookie);
    const sqlite = new SqliteIndex(dataDir);
    sqlite.db
      .prepare(
        `UPDATE sessions SET created_at = '2000-01-01T00:00:00.000Z'
         WHERE id = (SELECT session_id FROM session_tokens WHERE token_hash = ?)`,
      )
      .run(tokenHash);
    sqlite.close();
    const response = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie}`);
    expect(response.status).toBe(401);
    expect(response.body).toEqual(UNAUTH_BODY);
  });

  it('AUTH-22 logs out the current session and still returns 204 without a cookie', async () => {
    await registerRequest(app, 'logout@example.com');
    const logged = await loginRequest(app, 'logout@example.com');
    const cookie = refreshCookieValue(logged);
    const out = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie}`);
    expect(out.status).toBe(204);
    expect(out.text).toBe('');
    const cleared = setCookieLines(out).find((line) =>
      line.startsWith(`${REFRESH_COOKIE}=`),
    );
    expect(cleared).toBeDefined();
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).toContain('Path=/backend');
    expect(cleared).toMatch(/HttpOnly/i);
    const after = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie}`);
    expect(after.status).toBe(401);
    const missing = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Origin', TEST_ORIGIN);
    expect(missing.status).toBe(204);
  });

  it('AUTH-23 revokes every session and rejects logout-all without a token', async () => {
    await registerRequest(app, 'all@example.com');
    const first = await loginRequest(app, 'all@example.com');
    const second = await loginRequest(app, 'all@example.com');
    const cookieA = refreshCookieValue(first);
    const cookieB = refreshCookieValue(second);
    const denied = await request(app.getHttpServer())
      .post('/v1/auth/logout-all')
      .set('Origin', TEST_ORIGIN);
    expect(denied.status).toBe(401);
    expect(denied.body).toEqual(UNAUTH_BODY);
    const stillA = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookieA}`);
    expect(stillA.status).toBe(200);
    const all = await request(app.getHttpServer())
      .post('/v1/auth/logout-all')
      .set('Origin', TEST_ORIGIN)
      .set('Authorization', `Bearer ${first.body.access_token}`);
    expect(all.status).toBe(204);
    const afterA = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${refreshCookieValue(stillA)}`);
    expect(afterA.status).toBe(401);
    const afterB = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookieB}`);
    expect(afterB.status).toBe(401);
  });

  it('AUTH-46 rejects login refresh logout and logout-all from a bad Origin', async () => {
    await registerRequest(app, 'csrf@example.com');
    const logged = await loginRequest(app, 'csrf@example.com');
    const cookie = refreshCookieValue(logged);
    for (const path of [
      '/v1/auth/login',
      '/v1/auth/refresh',
      '/v1/auth/logout',
      '/v1/auth/logout-all',
    ]) {
      const response = await request(app.getHttpServer())
        .post(path)
        .set('Origin', 'http://evil.example')
        .set('Cookie', `${REFRESH_COOKIE}=${cookie}`)
        .set('Authorization', `Bearer ${logged.body.access_token}`)
        .send({ email: 'csrf@example.com', password: TEST_PASSWORD });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('forbidden');
    }
    const still = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${REFRESH_COOKIE}=${cookie}`);
    expect(still.status).toBe(200);
  });

  it('AUTH-46 accepts a Referer when Origin is absent', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('Referer', 'http://127.0.0.1:3001/login')
      .send({ email: 'login@example.com', password: TEST_PASSWORD });
    expect(response.status).toBe(200);
  });
});

describe('auth cookie Secure flag', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'auth-secure-'));
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: dataDir,
      AUTH_JWT_SECRET: TEST_JWT_SECRET,
      AUTH_COOKIE_SECURE: 'true',
    });
    const moduleRef = await skipAuthThrottle(
      Test.createTestingModule({
        imports: [AppModule.forRoot(config)],
      }),
    ).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('AUTH-48 sets Secure when AUTH_COOKIE_SECURE is true', async () => {
    await registerRequest(app, 'secure@example.com');
    const response = await loginRequest(app, 'secure@example.com');
    const line = setCookieLines(response).find((item) =>
      item.startsWith(`${REFRESH_COOKIE}=`),
    );
    expect(line).toMatch(/Secure/i);
  });
});

function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (part === undefined) {
    throw new Error('jwt');
  }
  return JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<
    string,
    unknown
  >;
}

function expiredJwt(sub: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      iat: Math.floor(Date.now() / 1000) - 120,
      exp: Math.floor(Date.now() / 1000) - 60,
    }),
  ).toString('base64url');
  const data = `${header}.${payload}`;
  const sig = createHmac('sha256', TEST_JWT_SECRET)
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}
