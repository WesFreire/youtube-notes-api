import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { SqliteIndex } from '../src/storage/sqlite';
import { TEST_JWT_SECRET, TEST_ORIGIN, skipAuthThrottle } from './auth-env';

describe('auth register', () => {
  let app: INestApplication;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'auth-reg-'));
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

  it('AUTH-01 creates a user and omits secrets', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'Ada@Example.com', password: 'twelve chars' });
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe('ada@example.com');
    expect(response.body.user.id).toMatch(/^usr_/);
    expect(response.body.user.password).toBeUndefined();
    expect(response.body.user.password_hash).toBeUndefined();
    expect(response.body.access_token).toBeUndefined();
    expect(response.body.user).not.toHaveProperty('refresh');
    const sqlite = new SqliteIndex(dataDir);
    const row = sqlite.db
      .prepare('SELECT email, password_hash FROM users WHERE email = ?')
      .get('ada@example.com') as { email: string; password_hash: string };
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(row.password_hash).not.toContain('twelve chars');
    sqlite.close();
  });

  it('AUTH-03 rejects a duplicate normalized email', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'dup@example.com', password: 'twelve chars' });
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'DUP@example.com', password: 'twelve chars' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('email_taken');
    expect(response.body.error.message).toBe('Email already registered');
  });

  it('AUTH-04 rejects an invalid email', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'not-an-email', password: 'twelve chars' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('AUTH-05 rejects a short password', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'short@example.com', password: 'elevenchar' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('AUTH-41 and AUTH-44 leave a pre-existing video row and files', async () => {
    const sqlite = new SqliteIndex(dataDir);
    sqlite.db
      .prepare(
        `INSERT INTO videos (video_id, source_url, status, updated_at)
         VALUES ('dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'ready', ?)`,
      )
      .run(new Date().toISOString());
    const before = sqlite.db
      .prepare('SELECT user_id FROM videos WHERE video_id = ?')
      .get('dQw4w9WgXcQ') as { user_id: string | null };
    expect(before.user_id).toBeNull();
    sqlite.close();
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'legacy@example.com', password: 'twelve chars' });
    const after = new SqliteIndex(dataDir);
    const row = after.db
      .prepare('SELECT user_id FROM videos WHERE video_id = ?')
      .get('dQw4w9WgXcQ') as { user_id: string | null };
    expect(row.user_id).toBeNull();
    after.close();
  });

  it('AUTH-47 rejects register without Origin', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: 'noorigin@example.com', password: 'twelve chars' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
  });
});
