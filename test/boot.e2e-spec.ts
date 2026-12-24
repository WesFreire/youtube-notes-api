import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const TEST_JWT_SECRET = 'test-jwt-secret-must-be-32chars!';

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

function isolatedEnv(
  overrides: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    'PORT',
    'DATA_DIR',
    'YOUTUBE_NOTES_MODEL',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'YOUTUBE_NOTES_LANGUAGE',
    'JOB_CONCURRENCY',
    'LOG_LEVEL',
    'AUTH_JWT_SECRET',
    'AUTH_COOKIE_PATH',
    'AUTH_COOKIE_SECURE',
    'AUTH_ALLOWED_ORIGINS',
  ]) {
    delete env[key];
  }
  env.AUTH_JWT_SECRET = TEST_JWT_SECRET;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}

function startApp(
  cwd: string,
  env: NodeJS.ProcessEnv,
): ChildProcess {
  return spawn(process.execPath, [join(ROOT, 'dist/main.js')], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForExit(
  child: ChildProcess,
  timeoutMs = 8000,
): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('process did not exit'));
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

async function waitForLive(port: number, timeoutMs = 8000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health/live`);
      if (response.ok) {
        return response;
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

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return;
  }
  child.kill('SIGTERM');
  await waitForExit(child, 5000).catch(() => {
    child.kill('SIGKILL');
  });
}

describe('process boot', () => {
  beforeAll(() => {
    execSync('npm run build', {
      cwd: ROOT,
      stdio: 'pipe',
    });
  });

  it('PLAT-01 listens on PORT when configuration is valid', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-01-'));
    const port = await getFreePort();
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(port),
        DATA_DIR: join(cwd, 'data'),
      }),
    );

    try {
      const response = await waitForLive(port);
      expect(response.status).toBe(200);
    } finally {
      await stop(child);
    }
  });

  it('PLAT-01 listens on default port 3000 when PORT is unset', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-01-default-'));
    const child = startApp(
      cwd,
      isolatedEnv({
        DATA_DIR: join(cwd, 'data'),
      }),
    );

    try {
      const response = await waitForLive(3000);
      expect(response.status).toBe(200);
    } finally {
      await stop(child);
    }
  });

  it('PLAT-04 refuses to listen and exits non-zero when PORT is invalid', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-04-port-'));
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: 'abc',
        DATA_DIR: join(cwd, 'data'),
      }),
    );
    const code = await waitForExit(child);
    expect(code).not.toBe(0);
    expect(code).not.toBeNull();
  });

  it('PLAT-04 refuses to listen and exits non-zero when JOB_CONCURRENCY is invalid', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-04-conc-'));
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(await getFreePort()),
        DATA_DIR: join(cwd, 'data'),
        JOB_CONCURRENCY: '0',
      }),
    );
    const code = await waitForExit(child);
    expect(code).not.toBe(0);
  });

  it('PLAT-04 refuses to listen and exits non-zero when LOG_LEVEL is invalid', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-04-log-'));
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(await getFreePort()),
        DATA_DIR: join(cwd, 'data'),
        LOG_LEVEL: 'verbose',
      }),
    );
    const code = await waitForExit(child);
    expect(code).not.toBe(0);
  });

  it('PLAT-04 refuses to listen and exits non-zero when DATA_DIR cannot be created', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-04-dir-'));
    const blocker = join(cwd, 'not-a-directory');
    writeFileSync(blocker, 'blocked');
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(await getFreePort()),
        DATA_DIR: join(blocker, 'nested'),
      }),
    );
    const code = await waitForExit(child);
    expect(code).not.toBe(0);
  });

  it('PLAT-04 creates a missing DATA_DIR including parents and then listens', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-04-create-'));
    const port = await getFreePort();
    const dataDir = join(cwd, 'missing', 'nested');
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(port),
        DATA_DIR: dataDir,
      }),
    );

    try {
      const response = await waitForLive(port);
      expect(response.status).toBe(200);
    } finally {
      await stop(child);
    }
  });

  it('PLAT-11 fills PORT from .env when the process value is unset', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-11-boot-'));
    const port = await getFreePort();
    writeFileSync(join(cwd, '.env'), `PORT=${port}\nDATA_DIR=${join(cwd, 'data')}\n`);
    const child = startApp(cwd, isolatedEnv({}));

    try {
      const response = await waitForLive(port);
      expect(response.status).toBe(200);
    } finally {
      await stop(child);
    }
  });

  it('AUTH-53 refuses to listen when AUTH_JWT_SECRET is unset', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'auth-53-'));
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(await getFreePort()),
        DATA_DIR: join(cwd, 'data'),
        AUTH_JWT_SECRET: undefined,
      }),
    );
    const code = await waitForExit(child);
    expect(code).not.toBe(0);
  });

  it('PLAT-12 listens when YOUTUBE_NOTES_MODEL and OPENAI_API_KEY are unset', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'plat-12-'));
    const port = await getFreePort();
    const child = startApp(
      cwd,
      isolatedEnv({
        PORT: String(port),
        DATA_DIR: join(cwd, 'data'),
        YOUTUBE_NOTES_MODEL: undefined,
        OPENAI_API_KEY: undefined,
      }),
    );

    try {
      const response = await waitForLive(port);
      expect(response.status).toBe(200);
    } finally {
      await stop(child);
    }
  });
});
