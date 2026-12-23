import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LlmModule } from '../llm/llm.module';
import { LLM_CLIENT, type LlmClient } from '../llm/llm-client';
import { ArtifactStore } from '../storage/artifact.store';
import { StorageModule } from '../storage/storage.module';
import { NotesService } from './notes.service';

@Module({
  imports: [LlmModule, StorageModule],
  providers: [
    {
      provide: NotesService,
      inject: [LLM_CLIENT, ArtifactStore, APP_CONFIG],
      useFactory: (llm: LlmClient, store: ArtifactStore, config: AppConfig) =>
        new NotesService(llm, store, config),
    },
  ],
  exports: [NotesService],
})
export class NotesModule {}
