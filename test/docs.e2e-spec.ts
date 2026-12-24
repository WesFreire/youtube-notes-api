import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { setupSwagger } from '../src/swagger';

describe('openapi docs', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'plat-03-'));
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: dataDir,
      AUTH_JWT_SECRET: 'test-jwt-secret-must-be-32chars!',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
    }).compile();

    app = moduleRef.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('PLAT-03 returns the Swagger UI from GET /docs', async () => {
    const response = await request(app.getHttpServer()).get('/docs');
    expect(response.status).toBe(200);
    expect(response.text).toMatch(/swagger/i);
  });

  it('PLAT-03 returns the OpenAPI document from GET /docs-json', async () => {
    const response = await request(app.getHttpServer()).get('/docs-json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toMatch(/^3\./);
    expect(response.body.paths['/health/live']).toBeDefined();
  });
});
