export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const ACCESS_TTL_SEC = 900;
export const REFRESH_TTL_SEC = 1_209_600;
export const REFRESH_GRACE_MS = 10_000;

export type AppConfig = {
  port: number;
  dataDir: string;
  model: string | undefined;
  apiKey: string | undefined;
  openaiBaseUrl: string | undefined;
  language: string | undefined;
  jobConcurrency: number;
  logLevel: LogLevel;
  jwtSecret: string;
  cookiePath: string;
  cookieSecure: boolean;
  allowedOrigins: string[];
};

export const APP_CONFIG = 'APP_CONFIG';
