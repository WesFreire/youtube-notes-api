export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export type AppConfig = {
  port: number;
  dataDir: string;
  model: string | undefined;
  apiKey: string | undefined;
  openaiBaseUrl: string | undefined;
  language: string | undefined;
  jobConcurrency: number;
  logLevel: LogLevel;
};

export const APP_CONFIG = 'APP_CONFIG';
