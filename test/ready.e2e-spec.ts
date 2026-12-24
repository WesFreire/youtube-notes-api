import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';

const ROOT = join(__dirname, '..');

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function waitForLive(port: number, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health/live`);
      if (response.ok) {
        return;
      }
      lastError = new Error(`status ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('live check did not succeed');
}

describe('health ready', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'plat-05-'));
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

  it('PLAT-05 returns HTTP 200 from GET /health/ready when DATA_DIR is writable', async () => {
    const response = await request(app.getHttpServer()).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
  });
});

describe('health ready process', () => {
  beforeAll(() => {
    execSync('npm run build', {
      cwd: ROOT,
      stdio: 'pipe',
    });
  });

  it('PLAT-06 returns HTTP 503 from GET /health/ready when DATA_DIR is not writable', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-06-'));
    const dataDir = mkdtempSync(join(cwd, 'data-'));
    chmodSync(dataDir, 0o555);
    const port = await getFreePort();
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.PORT;
    delete env.DATA_DIR;
    delete env.YOUTUBE_NOTES_MODEL;
    delete env.OPENAI_API_KEY;
    env.PORT = String(port);
    env.DATA_DIR = dataDir;
    env.AUTH_JWT_SECRET = 'test-jwt-secret-must-be-32chars!';

    const child: ChildProcess = spawn(
      process.execPath,
      [join(ROOT, 'dist/main.js')],
      { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    try {
      await waitForLive(port);
      const response = await fetch(`http://127.0.0.1:${port}/health/ready`);
      expect(response.status).toBe(503);
    } finally {
      child.kill('SIGTERM');
      chmodSync(dataDir, 0o755);
    }
  });
});
