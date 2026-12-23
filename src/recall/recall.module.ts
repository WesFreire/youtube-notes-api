import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LlmModule } from '../llm/llm.module';
import { LLM_CLIENT, type LlmClient } from '../llm/llm-client';
import { ArtifactStore } from '../storage/artifact.store';
import { StorageModule } from '../storage/storage.module';
import { RecallService } from './recall.service';

@Module({
  imports: [LlmModule, StorageModule],
  providers: [
    {
      provide: RecallService,
      inject: [LLM_CLIENT, ArtifactStore, APP_CONFIG],
      useFactory: (llm: LlmClient, store: ArtifactStore, config: AppConfig) =>
        new RecallService(llm, store, config),
    },
  ],
  exports: [RecallService],
})
export class RecallModule {}
