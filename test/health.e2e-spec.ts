import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';

describe('health live', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'plat-02-'));
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: dataDir,
      AUTH_JWT_SECRET: 'test-jwt-secret-must-be-32chars!',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('PLAT-02 returns HTTP 200 and status ok from GET /health/live', async () => {
    const response = await request(app.getHttpServer()).get('/health/live');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
  });
});
