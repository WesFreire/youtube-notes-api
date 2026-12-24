import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const IMAGE = 'youtube-notes-api-plat-09';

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

async function waitForLive(port: number, timeoutMs = 30000): Promise<Response> {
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
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('live check did not succeed');
}

describe('docker image', () => {
  it('PLAT-09 serves GET /health/live with a writable DATA_DIR volume', async () => {
    execSync(`docker build -t ${IMAGE} .`, {
      cwd: ROOT,
      stdio: 'pipe',
    });

    const dataDir = mkdtempSync(join(tmpdir(), 'plat-09-'));
    const port = await getFreePort();
    const container = `plat-09-${port}`;

    try {
      execSync(
        [
          'docker run -d',
          `--name ${container}`,
          `-p ${port}:3000`,
          `-v ${dataDir}:/data`,
          `-e PORT=3000`,
          `-e DATA_DIR=/data`,
          `-e AUTH_JWT_SECRET=test-jwt-secret-must-be-32chars!`,
          IMAGE,
        ].join(' '),
        { stdio: 'pipe' },
      );

      const response = await waitForLive(port);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { status: string };
      expect(body.status).toBe('ok');
    } finally {
      try {
        execSync(`docker rm -f ${container}`, { stdio: 'pipe' });
      } catch {
        // The container may not have started.
      }
    }
  }, 180000);
});
