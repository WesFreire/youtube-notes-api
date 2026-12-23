import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { ArtifactStore } from './artifact.store';

@Module({
  providers: [
    {
      provide: ArtifactStore,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new ArtifactStore(config.dataDir),
    },
  ],
  exports: [ArtifactStore],
})
export class StorageModule {}
