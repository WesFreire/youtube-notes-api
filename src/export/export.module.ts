import { Module } from '@nestjs/common';
import { ArtifactStore } from '../storage/artifact.store';
import { StorageModule } from '../storage/storage.module';
import { ExportService } from './export.service';

@Module({
  imports: [StorageModule],
  providers: [
    {
      provide: ExportService,
      inject: [ArtifactStore],
      useFactory: (store: ArtifactStore) => new ExportService(store),
    },
  ],
  exports: [ExportService],
})
export class ExportModule {}
