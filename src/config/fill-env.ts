import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function parseDotEnv(contents: string): Record<string, string> {
  const parsed: Record<string, string> = {};

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }

    const separator = line.indexOf('=');
    if (separator <= 0) {
      continue;
    }

    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }

  return parsed;
}

export function fillEnvFromDotEnv(
  cwd: string,
  env: NodeJS.ProcessEnv,
): void {
  const filePath = join(cwd, '.env');
  if (!existsSync(filePath)) {
    return;
  }

  const parsed = parseDotEnv(readFileSync(filePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    const current = env[key];
    if (current === undefined || current === '') {
      env[key] = value;
    }
  }
}
