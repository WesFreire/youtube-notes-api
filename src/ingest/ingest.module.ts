import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { StorageModule } from '../storage/storage.module';
import { ArtifactStore } from '../storage/artifact.store';
import { YoutubeModule } from '../youtube/youtube.module';
import { CAPTION_CLIENT, type CaptionClient } from '../youtube/caption-client';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../youtube/metadata-client';
import { IngestService } from './ingest.service';

@Module({
  imports: [YoutubeModule, StorageModule],
  providers: [
    {
      provide: IngestService,
      inject: [CAPTION_CLIENT, METADATA_CLIENT, ArtifactStore, APP_CONFIG],
      useFactory: (
        captions: CaptionClient,
        metadata: MetadataClient,
        store: ArtifactStore,
        config: AppConfig,
      ) => new IngestService(captions, metadata, store, config),
    },
  ],
  exports: [IngestService],
})
export class IngestModule {}
