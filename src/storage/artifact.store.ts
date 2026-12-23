import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  MetadataDocument,
  TranscriptDocument,
} from '../ingest/models';

export class ArtifactStore {
  constructor(private readonly dataDir: string) {}

  videoDir(videoId: string): string {
    return join(this.dataDir, videoId);
  }

  async publish(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<string> {
    const directory = this.videoDir(transcript.video_id);
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'transcript.json'),
      `${JSON.stringify(transcript, null, 2)}\n`,
    );
    await writeFile(
      join(directory, 'metadata.json'),
      `${JSON.stringify(metadata, null, 2)}\n`,
    );
    return directory;
  }
}
