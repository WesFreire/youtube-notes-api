import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LLM_CLIENT } from './llm-client';
import { OpenAICompatibleClient } from './openai.adapter';

@Module({
  providers: [
    {
      provide: LLM_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new OpenAICompatibleClient(config),
    },
  ],
  exports: [LLM_CLIENT],
})
export class LlmModule {}
