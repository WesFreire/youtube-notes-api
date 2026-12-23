import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { SQLITE_INDEX } from '../jobs/jobs.service';
import { ArtifactStore } from './artifact.store';
import { SqliteIndex } from './sqlite';

@Module({
  providers: [
    {
      provide: ArtifactStore,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new ArtifactStore(config.dataDir),
    },
    {
      provide: SQLITE_INDEX,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SqliteIndex(config.dataDir),
    },
  ],
  exports: [ArtifactStore, SQLITE_INDEX],
})
export class StorageModule {}
