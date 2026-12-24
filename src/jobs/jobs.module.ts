import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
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
    AuthModule,
    StorageModule,
    IngestModule,
    NotesModule,
    RecallModule,
    ExportModule,
  ],
  controllers: [VideosController],
  providers: [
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
        JobsService,
      ],
      useFactory: (
        sqlite: SqliteIndex,
        config: AppConfig,
        ingest: IngestService,
        notes: NotesService,
        recall: RecallService,
        exportService: ExportService,
        store: ArtifactStore,
        jobs: JobsService,
      ) =>
        new JobRunner(
          sqlite,
          config,
          ingest,
          notes,
          recall,
          exportService,
          store,
          jobs,
        ),
    },
  ],
  exports: [JobsService],
})
export class JobsModule {}
