import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { CaptionClient } from '../youtube/caption-client';
import type { MetadataClient } from '../youtube/metadata-client';
import { IngestService } from './ingest.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function fakeCaptions(): CaptionClient {
  return {
    listTracks: async (videoId) => {
      expect(videoId).toBe(VIDEO_ID);
      return [
        { language: 'English', language_code: 'en', is_generated: false },
      ];
    },
    fetchTrack: async (videoId, languageCode, isGenerated) => {
      expect(videoId).toBe(VIDEO_ID);
      return {
        video_id: videoId,
        language: 'English',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [
          { text: '[♪♪♪]', start: 1.36, duration: 1.68 },
          { text: 'Never gonna give you up', start: 18.64, duration: 3.24 },
        ],
      };
    },
  };
}

function fakeMetadata(): MetadataClient {
  return {
    fetch: async () => ({
      title: 'Lecture 4: Dynamic Programming',
      channel: 'MIT OCW',
    }),
  };
}

function makeService(dataDir: string): IngestService {
  return new IngestService(
    fakeCaptions(),
    fakeMetadata(),
    new ArtifactStore(dataDir),
  );
}

describe('IngestService S1', () => {
  it('ING-02 writes transcript.json and metadata.json under DATA_DIR/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-02-'));
    await makeService(dataDir).run(WATCH_URL, undefined, false);

    const out = join(dataDir, VIDEO_ID);
    expect(readdirSync(out).sort()).toEqual([
      'metadata.json',
      'transcript.json',
    ]);
  });

  it('ING-04 stores the extracted video id in both JSON files matching the directory name', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-04-'));
    await makeService(dataDir).run(`https://youtu.be/${VIDEO_ID}`, undefined, false);

    const out = join(dataDir, VIDEO_ID);
    const transcript = JSON.parse(
      readFileSync(join(out, 'transcript.json'), 'utf8'),
    ) as { video_id: string };
    const metadata = JSON.parse(
      readFileSync(join(out, 'metadata.json'), 'utf8'),
    ) as { video_id: string };
    expect(transcript.video_id).toBe(VIDEO_ID);
    expect(metadata.video_id).toBe(VIDEO_ID);
    expect(out.endsWith(VIDEO_ID)).toBe(true);
  });

  it('ING-05 stores every snippet with text, start, and duration', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-05-'));
    await makeService(dataDir).run(WATCH_URL, undefined, false);

    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as {
      snippets: Array<{ text: string; start: number; duration: number }>;
    };
    expect(transcript.snippets).toEqual([
      { text: '[♪♪♪]', start: 1.36, duration: 1.68 },
      { text: 'Never gonna give you up', start: 18.64, duration: 3.24 },
    ]);
  });

  it('ING-08 stores language, language_code, and is_generated', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-08-'));
    await makeService(dataDir).run(WATCH_URL, undefined, false);

    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as {
      language: string;
      language_code: string;
      is_generated: boolean;
    };
    expect(transcript.language).toBe('English');
    expect(transcript.language_code).toBe('en');
    expect(transcript.is_generated).toBe(false);
  });

  it.each([WATCH_URL, `https://youtu.be/${VIDEO_ID}?si=share123`])(
    'ING-10 stores source_url as the URL submitted: %s',
    async (url) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ing-10-'));
      await makeService(dataDir).run(url, undefined, false);

      const metadata = JSON.parse(
        readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'), 'utf8'),
      ) as { source_url: string };
      expect(metadata.source_url).toBe(url);
    },
  );
});
