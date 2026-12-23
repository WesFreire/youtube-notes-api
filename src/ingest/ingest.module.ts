import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { YoutubeModule } from '../youtube/youtube.module';
import { IngestService } from './ingest.service';

@Module({
  imports: [YoutubeModule, StorageModule],
  providers: [IngestService],
  exports: [IngestService],
})
export class IngestModule {}
