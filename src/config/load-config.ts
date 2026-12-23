import { z } from 'zod';
import { LOG_LEVELS, type AppConfig } from './app-config';

const integerString = z.string().regex(/^-?\d+$/);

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
});

function optionalValue(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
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
  };
}
