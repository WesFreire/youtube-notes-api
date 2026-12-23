import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fillEnvFromDotEnv } from './fill-env';
import { loadConfig } from './load-config';

describe('config', () => {
  it('PLAT-01 defaults PORT to 3000 when unset', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
  });

  it('PLAT-01 accepts PORT integers from 1 through 65535', () => {
    expect(loadConfig({ PORT: '1' }).port).toBe(1);
    expect(loadConfig({ PORT: '65535' }).port).toBe(65535);
    expect(loadConfig({ PORT: '3000' }).port).toBe(3000);
  });

  it('PLAT-04 defaults DATA_DIR, JOB_CONCURRENCY, and LOG_LEVEL when unset', () => {
    const config = loadConfig({});
    expect(config.dataDir).toBe('./data');
    expect(config.jobConcurrency).toBe(1);
    expect(config.logLevel).toBe('info');
  });

  it('PLAT-04 rejects invalid PORT values', () => {
    expect(() => loadConfig({ PORT: '0' })).toThrow();
    expect(() => loadConfig({ PORT: '65536' })).toThrow();
    expect(() => loadConfig({ PORT: 'abc' })).toThrow();
    expect(() => loadConfig({ PORT: '3000.5' })).toThrow();
    expect(() => loadConfig({ PORT: '' })).toThrow();
  });

  it('PLAT-04 rejects invalid JOB_CONCURRENCY values', () => {
    expect(() => loadConfig({ JOB_CONCURRENCY: '0' })).toThrow();
    expect(() => loadConfig({ JOB_CONCURRENCY: '-1' })).toThrow();
    expect(() => loadConfig({ JOB_CONCURRENCY: '1.5' })).toThrow();
    expect(() => loadConfig({ JOB_CONCURRENCY: 'abc' })).toThrow();
  });

  it('PLAT-04 rejects invalid LOG_LEVEL values', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow();
    expect(() => loadConfig({ LOG_LEVEL: 'INFO' })).toThrow();
    expect(() => loadConfig({ LOG_LEVEL: '' })).toThrow();
  });

  it('PLAT-04 accepts valid JOB_CONCURRENCY and LOG_LEVEL values', () => {
    expect(loadConfig({ JOB_CONCURRENCY: '2' }).jobConcurrency).toBe(2);
    expect(loadConfig({ LOG_LEVEL: 'fatal' }).logLevel).toBe('fatal');
    expect(loadConfig({ LOG_LEVEL: 'error' }).logLevel).toBe('error');
    expect(loadConfig({ LOG_LEVEL: 'warn' }).logLevel).toBe('warn');
    expect(loadConfig({ LOG_LEVEL: 'info' }).logLevel).toBe('info');
    expect(loadConfig({ LOG_LEVEL: 'debug' }).logLevel).toBe('debug');
    expect(loadConfig({ LOG_LEVEL: 'trace' }).logLevel).toBe('trace');
  });

  it('PLAT-07 reads every configured variable after load', () => {
    const config = loadConfig({
      PORT: '3456',
      DATA_DIR: '/tmp/notes-data',
      YOUTUBE_NOTES_MODEL: 'gpt-test',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_BASE_URL: 'http://localhost:11434/v1',
      YOUTUBE_NOTES_LANGUAGE: 'pt',
      JOB_CONCURRENCY: '3',
      LOG_LEVEL: 'debug',
    });

    expect(config).toEqual({
      port: 3456,
      dataDir: '/tmp/notes-data',
      model: 'gpt-test',
      apiKey: 'sk-test',
      openaiBaseUrl: 'http://localhost:11434/v1',
      language: 'pt',
      jobConcurrency: 3,
      logLevel: 'debug',
    });
  });

  it('PLAT-07 leaves optional model settings unset when absent', () => {
    const config = loadConfig({});
    expect(config.model).toBeUndefined();
    expect(config.apiKey).toBeUndefined();
    expect(config.openaiBaseUrl).toBeUndefined();
    expect(config.language).toBeUndefined();
  });

  it('PLAT-11 fills unset and empty process values from .env and keeps a non-empty process value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plat-11-'));
    writeFileSync(
      join(dir, '.env'),
      [
        'PORT=4111',
        'DATA_DIR=/from-dotenv',
        'YOUTUBE_NOTES_MODEL=from-file',
        'OPENAI_API_KEY=file-key',
        'OPENAI_BASE_URL=http://from-file',
        'YOUTUBE_NOTES_LANGUAGE=es',
        'JOB_CONCURRENCY=4',
        'LOG_LEVEL=warn',
      ].join('\n'),
    );

    const env: NodeJS.ProcessEnv = {
      PORT: '4222',
      DATA_DIR: '',
      YOUTUBE_NOTES_MODEL: 'from-process',
    };

    fillEnvFromDotEnv(dir, env);
    const config = loadConfig(env);

    expect(config.port).toBe(4222);
    expect(config.dataDir).toBe('/from-dotenv');
    expect(config.model).toBe('from-process');
    expect(config.apiKey).toBe('file-key');
    expect(config.openaiBaseUrl).toBe('http://from-file');
    expect(config.language).toBe('es');
    expect(config.jobConcurrency).toBe(4);
    expect(config.logLevel).toBe('warn');
  });

  it('PLAT-12 loads configuration when model and API key are unset', () => {
    const config = loadConfig({
      PORT: '3000',
      DATA_DIR: './data',
    });
    expect(config.model).toBeUndefined();
    expect(config.apiKey).toBeUndefined();
    expect(config.port).toBe(3000);
  });
});
