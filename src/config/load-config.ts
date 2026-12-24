import { z } from 'zod';
import { LOG_LEVELS, type AppConfig } from './app-config';

const integerString = z.string().regex(/^-?\d+$/);

const DEFAULT_ORIGINS = [
  'http://127.0.0.1:3001',
  'http://localhost:3001',
];

const envSchema = z.object({
  PORT: integerString
    .optional()
    .transform((value) => (value === undefined ? 3000 : Number(value)))
    .pipe(z.number().int().min(1).max(65535)),
  DATA_DIR: z.string().optional().default('./data'),
  YOUTUBE_NOTES_MODEL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().optional(),
  YOUTUBE_NOTES_LANGUAGE: z.string().optional(),
  JOB_CONCURRENCY: integerString
    .optional()
    .transform((value) => (value === undefined ? 1 : Number(value)))
    .pipe(z.number().int().min(1)),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional().default('info'),
  AUTH_JWT_SECRET: z.string().min(32),
  AUTH_COOKIE_PATH: z.string().optional().default('/backend'),
  AUTH_COOKIE_SECURE: z.string().optional(),
  AUTH_ALLOWED_ORIGINS: z.string().optional(),
});

function optionalValue(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}

function parseOrigins(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === '') {
    return [...DEFAULT_ORIGINS];
  }
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.parse({
    PORT: env.PORT,
    DATA_DIR: env.DATA_DIR === undefined || env.DATA_DIR === '' ? undefined : env.DATA_DIR,
    YOUTUBE_NOTES_MODEL: optionalValue(env.YOUTUBE_NOTES_MODEL),
    OPENAI_API_KEY: optionalValue(env.OPENAI_API_KEY),
    OPENAI_BASE_URL: optionalValue(env.OPENAI_BASE_URL),
    YOUTUBE_NOTES_LANGUAGE: optionalValue(env.YOUTUBE_NOTES_LANGUAGE),
    JOB_CONCURRENCY: env.JOB_CONCURRENCY,
    LOG_LEVEL: env.LOG_LEVEL === '' ? '' : env.LOG_LEVEL,
    AUTH_JWT_SECRET: optionalValue(env.AUTH_JWT_SECRET) ?? '',
    AUTH_COOKIE_PATH: optionalValue(env.AUTH_COOKIE_PATH),
    AUTH_COOKIE_SECURE: env.AUTH_COOKIE_SECURE,
    AUTH_ALLOWED_ORIGINS: optionalValue(env.AUTH_ALLOWED_ORIGINS),
  });

  return {
    port: parsed.PORT,
    dataDir: parsed.DATA_DIR,
    model: parsed.YOUTUBE_NOTES_MODEL,
    apiKey: parsed.OPENAI_API_KEY,
    openaiBaseUrl: parsed.OPENAI_BASE_URL,
    language: parsed.YOUTUBE_NOTES_LANGUAGE,
    jobConcurrency: parsed.JOB_CONCURRENCY,
    logLevel: parsed.LOG_LEVEL,
    jwtSecret: parsed.AUTH_JWT_SECRET,
    cookiePath: parsed.AUTH_COOKIE_PATH,
    cookieSecure:
      parsed.AUTH_COOKIE_SECURE === 'true' || env.NODE_ENV === 'production',
    allowedOrigins: parseOrigins(parsed.AUTH_ALLOWED_ORIGINS),
  };
}
