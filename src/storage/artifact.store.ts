import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type {
  MetadataDocument,
  TranscriptDocument,
} from '../ingest/models';

export type ArtifactStoreFs = {
  writeFile: typeof writeFile;
};

export class ArtifactStore {
  private readonly locks = new Map<string, Promise<void>>();

  constructor(
    private readonly dataDir: string,
    private readonly fsOps: ArtifactStoreFs = { writeFile },
  ) {}

  videoDir(videoId: string): string {
    return join(this.dataDir, videoId);
  }

  async withLock<T>(videoId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(videoId) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(
      videoId,
      previous.then(() => current),
    );
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.locks.get(videoId) === current) {
        this.locks.delete(videoId);
      }
    }
  }

  async publish(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<string> {
    return this.withLock(transcript.video_id, () =>
      this.publishUnlocked(transcript, metadata),
    );
  }

  private async publishUnlocked(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<string> {
    const videoId = transcript.video_id;
    const target = this.videoDir(videoId);
    const tmp = join(this.dataDir, `.tmp-${videoId}-${process.pid}`);
    const backup = join(this.dataDir, `.bak-${videoId}-${process.pid}`);
    await mkdir(this.dataDir, { recursive: true });
    await rm(tmp, { recursive: true, force: true });
    await rm(backup, { recursive: true, force: true });

    let movedOld = false;
    try {
      await mkdir(tmp, { recursive: true });
      await this.fsOps.writeFile(
        join(tmp, 'transcript.json'),
        `${JSON.stringify(transcript, null, 2)}\n`,
      );
      await this.fsOps.writeFile(
        join(tmp, 'metadata.json'),
        `${JSON.stringify(metadata, null, 2)}\n`,
      );
      if (existsSync(target)) {
        await rename(target, backup);
        movedOld = true;
      }
      await rename(tmp, target);
    } catch (error) {
      await rm(tmp, { recursive: true, force: true });
      if (movedOld) {
        await rm(target, { recursive: true, force: true });
        await rename(backup, target);
      }
      throw error;
    }
    if (movedOld) {
      await rm(backup, { recursive: true, force: true });
    }
    return target;
  }
}
