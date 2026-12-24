import type { INestApplication } from '@nestjs/common';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { join } from 'node:path';
import request from 'supertest';
import { parseCookieHeader, REFRESH_COOKIE } from '../src/auth/cookies';

export const TEST_JWT_SECRET = 'test-jwt-secret-must-be-32chars!';

export function userArtifactDir(
  dataDir: string,
  userId: string,
  videoId: string,
): string {
  return join(dataDir, 'users', userId, videoId);
}
export const TEST_ORIGIN = 'http://127.0.0.1:3001';
export const TEST_PASSWORD = 'twelve chars';

export function skipAuthThrottle(builder: TestingModuleBuilder): TestingModuleBuilder {
  return builder.overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true });
}

export function registerRequest(
  app: INestApplication,
  email: string,
  password = TEST_PASSWORD,
) {
  return request(app.getHttpServer())
    .post('/v1/auth/register')
    .set('Origin', TEST_ORIGIN)
    .send({ email, password });
}

export async function createAuthedUser(
  app: INestApplication,
  email = 'jobs@example.com',
): Promise<{ token: string; user: { id: string; email: string } }> {
  const logged = await loginRequest(app, email);
  if (logged.status === 200) {
    return {
      token: logged.body.access_token as string,
      user: logged.body.user as { id: string; email: string },
    };
  }
  const registered = await registerRequest(app, email);
  if (registered.status !== 201 && registered.status !== 409) {
    throw new Error(`register failed ${registered.status}`);
  }
  const after = await loginRequest(app, email);
  if (after.status !== 200) {
    throw new Error(`login failed ${after.status}`);
  }
  return {
    token: after.body.access_token as string,
    user: after.body.user as { id: string; email: string },
  };
}

export function authed(app: INestApplication, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) =>
      request(app.getHttpServer()).get(url).set(headers),
    post: (url: string) =>
      request(app.getHttpServer()).post(url).set(headers),
  };
}

export function loginRequest(
  app: INestApplication,
  email: string,
  password = TEST_PASSWORD,
) {
  return request(app.getHttpServer())
    .post('/v1/auth/login')
    .set('Origin', TEST_ORIGIN)
    .send({ email, password });
}

export function setCookieLines(response: { headers: { [key: string]: unknown } }): string[] {
  const raw = response.headers['set-cookie'];
  if (raw === undefined) {
    return [];
  }
  return Array.isArray(raw) ? raw.map(String) : [String(raw)];
}

export function refreshCookieValue(response: {
  headers: { [key: string]: unknown };
}): string {
  const line = setCookieLines(response).find((item) =>
    item.startsWith(`${REFRESH_COOKIE}=`),
  );
  if (line === undefined) {
    throw new Error('missing refresh cookie');
  }
  const value = parseCookieHeader(line)[REFRESH_COOKIE];
  if (value === undefined || value === '') {
    throw new Error('empty refresh cookie');
  }
  return value;
}
