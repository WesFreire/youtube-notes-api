import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from './artifact.store';

const transcript = {
  video_id: 'dQw4w9WgXcQ',
  language: 'English',
  language_code: 'en',
  is_generated: false,
  snippets: [{ text: 'Hello', start: 1.36, duration: 1.68 }],
};

const metadata = {
  video_id: 'dQw4w9WgXcQ',
  source_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  title: 'Title',
  channel: 'Channel',
};

describe('ArtifactStore', () => {
  it('ING-02 publishes transcript.json and metadata.json under DATA_DIR/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'store-02-'));
    const store = new ArtifactStore(dataDir);

    await store.publish(transcript, metadata);
    expect(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'transcript.json'), 'utf8'),
    ).toContain('dQw4w9WgXcQ');

    const storedTranscript = JSON.parse(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'transcript.json'), 'utf8'),
    ) as { video_id: string; snippets: unknown[] };
    const storedMetadata = JSON.parse(
      readFileSync(join(dataDir, 'dQw4w9WgXcQ', 'metadata.json'), 'utf8'),
    ) as { source_url: string };
    expect(storedTranscript.video_id).toBe('dQw4w9WgXcQ');
    expect(storedTranscript.snippets).toHaveLength(1);
    expect(storedMetadata.source_url).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
  });

  it('ING-12 restores the previous directory when publish fails after writing starts', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'store-12-'));
    const videoDir = join(dataDir, 'dQw4w9WgXcQ');
    mkdirSync(videoDir);
    writeFileSync(join(videoDir, 'transcript.json'), '{"old":true}\n');
    writeFileSync(join(videoDir, 'metadata.json'), '{"old":true}\n');

    const store = new ArtifactStore(dataDir, {
      writeFile: async () => {
        throw new Error('disk full');
      },
    });

    await expect(store.publish(transcript, metadata)).rejects.toThrow(
      'disk full',
    );
    expect(readFileSync(join(videoDir, 'transcript.json'), 'utf8')).toBe(
      '{"old":true}\n',
    );
    expect(readFileSync(join(videoDir, 'metadata.json'), 'utf8')).toBe(
      '{"old":true}\n',
    );
  });

  it('AUTH-37 stores user artifacts under DATA_DIR/users/<user_id>/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'store-37-'));
    const store = new ArtifactStore(dataDir);
    const userId = 'usr_01J00000000000000000000000';
    await store.forUser(userId).publish(transcript, metadata);
    expect(
      readFileSync(
        join(dataDir, 'users', userId, 'dQw4w9WgXcQ', 'transcript.json'),
        'utf8',
      ),
    ).toContain('dQw4w9WgXcQ');
    expect(store.directoryExists('dQw4w9WgXcQ')).toBe(false);
  });
});
