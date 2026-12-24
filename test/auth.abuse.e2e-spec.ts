import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { setupSwagger } from '../src/swagger';
import {
  TEST_JWT_SECRET,
  TEST_ORIGIN,
  TEST_PASSWORD,
  loginRequest,
  registerRequest,
} from './auth-env';

const RATE_LIMITED = {
  error: {
    code: 'rate_limited',
    message: 'Too many requests',
    details: {},
  },
};

async function boot(): Promise<INestApplication> {
  const config = loadConfig({
    PORT: '3000',
    DATA_DIR: mkdtempSync(join(tmpdir(), 'auth-abuse-')),
    AUTH_JWT_SECRET: TEST_JWT_SECRET,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  const app = moduleRef.createNestApplication();
  setupSwagger(app);
  await app.init();
  return app;
}

describe('auth abuse protection', () => {
  it('AUTH-49 returns 429 after more than 5 register attempts from one IP', async () => {
    const app = await boot();
    let last = await registerRequest(app, 'r0@example.com');
    for (let i = 1; i <= 5; i += 1) {
      last = await registerRequest(app, `r${i}@example.com`);
    }
    expect(last.status).toBe(429);
    expect(last.body).toEqual(RATE_LIMITED);
    await app.close();
  });

  it('AUTH-50 AUTH-52 returns 429 after more than 10 login attempts without Redis', async () => {
    const app = await boot();
    await registerRequest(app, 'login-limit@example.com');
    let last = await loginRequest(app, 'login-limit@example.com', 'wrong password');
    for (let i = 0; i < 10; i += 1) {
      last = await loginRequest(app, 'login-limit@example.com', 'wrong password');
    }
    expect(last.status).toBe(429);
    expect(last.body).toEqual(RATE_LIMITED);
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '../package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.redis).toBeUndefined();
    expect(pkg.dependencies.ioredis).toBeUndefined();
    await app.close();
  });

  it('AUTH-51 returns 429 after more than 30 refresh attempts from one IP', async () => {
    const app = await boot();
    await registerRequest(app, 'refresh-limit@example.com');
    const logged = await loginRequest(app, 'refresh-limit@example.com');
    const cookie = `${logged.headers['set-cookie']}`;
    let last = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookie);
    for (let i = 0; i < 30; i += 1) {
      last = await request(app.getHttpServer())
        .post('/v1/auth/refresh')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', `ytn_refresh=missing`);
    }
    expect(last.status).toBe(429);
    expect(last.body).toEqual(RATE_LIMITED);
    await app.close();
  });

  it('AUTH-55 redacts password and tokens from access logs', async () => {
    const chunks: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      chunks.push(String(chunk));
      return original(chunk, ...(rest as []));
    }) as typeof process.stdout.write;
    const app = await boot();
    try {
      const secret = 'unique-password-redact-zz';
      await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: 'redact@example.com', password: secret });
      const text = chunks.join('');
      expect(text).not.toContain(secret);
      expect(text).not.toContain(TEST_PASSWORD);
    } finally {
      process.stdout.write = original;
      await app.close();
    }
  });

  it('AUTH-56 documents auth routes, bearer auth, and the refresh cookie', async () => {
    const app = await boot();
    const response = await request(app.getHttpServer()).get('/docs-json');
    expect(response.status).toBe(200);
    const paths = response.body.paths as Record<string, unknown>;
    expect(paths['/v1/auth/register']).toBeDefined();
    expect(paths['/v1/auth/login']).toBeDefined();
    expect(paths['/v1/auth/refresh']).toBeDefined();
    expect(paths['/v1/auth/logout']).toBeDefined();
    expect(paths['/v1/auth/logout-all']).toBeDefined();
    expect(paths['/v1/auth/me']).toBeDefined();
    const refresh = JSON.stringify(paths['/v1/auth/refresh']);
    expect(refresh).toMatch(/ytn_refresh/);
    expect(refresh).toMatch(/Set-Cookie/i);
    const schemes = response.body.components?.securitySchemes as Record<
      string,
      { type?: string }
    >;
    expect(schemes.bearer).toBeDefined();
    const videos = JSON.stringify(paths['/v1/videos']);
    expect(videos).toMatch(/bearer/i);
    await app.close();
  });

  it('AUTH-58 returns a fixed envelope for malformed JSON and omits the raw body', async () => {
    const app = await boot();
    const raw = '{"password":hunter2secret}';
    const response = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('Origin', TEST_ORIGIN)
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'validation_error',
        message: 'Invalid request body',
        details: {},
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('hunter2secret');
    expect(JSON.stringify(response.body)).not.toMatch(/unexpected token/i);
    await app.close();
  });
});
