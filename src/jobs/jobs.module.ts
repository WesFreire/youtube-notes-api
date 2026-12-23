import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { ExportModule } from '../export/export.module';
import { ExportService } from '../export/export.service';
import { IngestModule } from '../ingest/ingest.module';
import { IngestService } from '../ingest/ingest.service';
import { NotesModule } from '../notes/notes.module';
import { NotesService } from '../notes/notes.service';
import { RecallModule } from '../recall/recall.module';
import { RecallService } from '../recall/recall.service';
import { ArtifactStore } from '../storage/artifact.store';
import { SqliteIndex } from '../storage/sqlite';
import { StorageModule } from '../storage/storage.module';
import { VideosController } from '../videos/videos.controller';
import { JobRunner } from './job.runner';
import { JobsService, SQLITE_INDEX } from './jobs.service';

@Module({
  imports: [
    StorageModule,
    IngestModule,
    NotesModule,
    RecallModule,
    ExportModule,
  ],
  controllers: [VideosController],
  providers: [
    {
      provide: SQLITE_INDEX,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SqliteIndex(config.dataDir),
    },
    {
      provide: JobsService,
      inject: [SQLITE_INDEX, APP_CONFIG, ArtifactStore],
      useFactory: (
        sqlite: SqliteIndex,
        config: AppConfig,
        store: ArtifactStore,
      ) => new JobsService(sqlite, config, store),
    },
    {
      provide: JobRunner,
      inject: [
        SQLITE_INDEX,
        APP_CONFIG,
        IngestService,
        NotesService,
        RecallService,
        ExportService,
        ArtifactStore,
      ],
      useFactory: (
        sqlite: SqliteIndex,
        config: AppConfig,
        ingest: IngestService,
        notes: NotesService,
        recall: RecallService,
        exportService: ExportService,
        store: ArtifactStore,
      ) =>
        new JobRunner(
          sqlite,
          config,
          ingest,
          notes,
          recall,
          exportService,
          store,
        ),
    },
  ],
  exports: [JobsService, SQLITE_INDEX],
})
export class JobsModule {}
