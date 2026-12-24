import {
  Controller,
  Get,
  HttpException,
  INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';

@Controller('boom')
class BoomController {
  @Get()
  boom(): never {
    throw new Error('secret stack details');
  }

  @Get('http')
  httpBoom(): never {
    throw new HttpException(
      { stack: 'SECRET PROBE STACK', message: 'sensitive detail' },
      500,
    );
  }
}

describe('error envelope', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'plat-08-'));
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: dataDir,
      AUTH_JWT_SECRET: 'test-jwt-secret-must-be-32chars!',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
      controllers: [BoomController],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('PLAT-08 returns HTTP 500 with the internal_error envelope and no stack trace', async () => {
    const response = await request(app.getHttpServer()).get('/boom');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
        details: {},
      },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/secret stack details/);
    expect(JSON.stringify(response.body)).not.toMatch(/stack/i);
    expect(response.body.stack).toBeUndefined();
  });

  it('PLAT-08 returns the internal_error envelope for an HTTP 500 exception and omits a supplied stack', async () => {
    const response = await request(app.getHttpServer()).get('/boom/http');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
        details: {},
      },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/SECRET PROBE STACK/);
    expect(JSON.stringify(response.body)).not.toMatch(/sensitive detail/);
  });
});
