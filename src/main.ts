import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ensureDataDir } from './config/ensure-data-dir';
import { fillEnvFromDotEnv } from './config/fill-env';
import { loadConfig } from './config/load-config';
import { setupSwagger } from './swagger';

async function bootstrap(): Promise<void> {
  fillEnvFromDotEnv(process.cwd(), process.env);

  let config;
  try {
    config = loadConfig(process.env);
    ensureDataDir(config.dataDir);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule.forRoot(config), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  setupSwagger(app);
  await app.listen(config.port, '0.0.0.0');
}

void bootstrap();
