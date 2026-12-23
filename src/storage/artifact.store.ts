import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  metadataDocumentSchema,
  transcriptDocumentSchema,
  type MetadataDocument,
  type TranscriptDocument,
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

  directoryExists(videoId: string): boolean {
    return existsSync(this.videoDir(videoId));
  }

  async readValidIngest(
    videoId: string,
  ): Promise<{ transcript: TranscriptDocument; metadata: MetadataDocument } | null> {
    try {
      const transcript = transcriptDocumentSchema.parse(
        JSON.parse(
          await readFile(join(this.videoDir(videoId), 'transcript.json'), 'utf8'),
        ),
      );
      const metadata = metadataDocumentSchema.parse(
        JSON.parse(
          await readFile(join(this.videoDir(videoId), 'metadata.json'), 'utf8'),
        ),
      );
      if (
        transcript.snippets.some(
          (snippet) =>
            snippet.text === undefined ||
            snippet.start === undefined ||
            snippet.duration === undefined,
        )
      ) {
        return null;
      }
      return { transcript, metadata };
    } catch {
      return null;
    }
  }

  async hasStudyArtifacts(videoId: string): Promise<boolean> {
    try {
      const names = await readdir(this.videoDir(videoId));
      return names.some((name) =>
        ['study_pack.json', 'notes.md', 'recall.md', 'study.pdf'].includes(name),
      );
    } catch {
      return false;
    }
  }

  async publish(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<{ path: string; removedNotes: boolean }> {
    return this.withLock(transcript.video_id, () =>
      this.publishUnlocked(transcript, metadata),
    );
  }

  async publishUnlocked(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<{ path: string; removedNotes: boolean }> {
    const videoId = transcript.video_id;
    const target = this.videoDir(videoId);
    const removedNotes = await this.hasStudyArtifacts(videoId);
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
    return { path: target, removedNotes };
  }

  async publishNotes(
    pack: { video_id: string },
    markdown: string,
  ): Promise<void> {
    const directory = this.videoDir(pack.video_id);
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'study_pack.json'),
      `${JSON.stringify(pack, null, 2)}\n`,
    );
    await writeFile(join(directory, 'notes.md'), markdown);
  }
}
