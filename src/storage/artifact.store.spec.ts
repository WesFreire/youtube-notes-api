import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from './artifact.store';

describe('ArtifactStore', () => {
  it('ING-02 publishes transcript.json and metadata.json under DATA_DIR/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'store-02-'));
    const store = new ArtifactStore(dataDir);

    await store.publish(
      {
        video_id: 'dQw4w9WgXcQ',
        language: 'English',
        language_code: 'en',
        is_generated: false,
        snippets: [{ text: 'Hello', start: 1.36, duration: 1.68 }],
      },
      {
        video_id: 'dQw4w9WgXcQ',
        source_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        title: 'Title',
        channel: 'Channel',
      },
    );

    const transcript = JSON.parse(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'transcript.json'), 'utf8'),
    ) as { video_id: string; snippets: unknown[] };
    const metadata = JSON.parse(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'metadata.json'), 'utf8'),
    ) as { source_url: string };
    expect(transcript.video_id).toBe('dQw4w9WgXcQ');
    expect(transcript.snippets).toHaveLength(1);
    expect(metadata.source_url).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
  });
});
