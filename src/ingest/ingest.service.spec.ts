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

function makeService(
  dataDir: string,
  captions: CaptionClient = fakeCaptions(),
  metadata: MetadataClient = fakeMetadata(),
  language: string | undefined = undefined,
): IngestService {
  return new IngestService(captions, metadata, new ArtifactStore(dataDir), {
    port: 3000,
    dataDir,
    model: undefined,
    apiKey: undefined,
    openaiBaseUrl: undefined,
    language,
    jobConcurrency: 1,
    logLevel: 'info',
    jwtSecret: 'test-jwt-secret-must-be-32chars!',
    cookiePath: '/backend',
    cookieSecure: false,
    allowedOrigins: ['http://127.0.0.1:3001'],
  });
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

describe('IngestService S2', () => {
  it('ING-06 stores the English track when effective language is unset', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-06-'));
    const captions: CaptionClient = {
      listTracks: async () => [
        { language: 'German', language_code: 'de-DE', is_generated: false },
        { language: 'English', language_code: 'en', is_generated: false },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: languageCode === 'en' ? 'English' : 'German',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [{ text: 'Hello', start: 0, duration: 1 }],
      }),
    };

    await makeService(dataDir, captions).run(WATCH_URL, undefined, false);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { language_code: string };
    expect(transcript.language_code).toBe('en');
  });

  it('ING-07 stores the track whose language_code equals the set effective language', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-07-'));
    const captions: CaptionClient = {
      listTracks: async () => [
        { language: 'English', language_code: 'en', is_generated: false },
        { language: 'German', language_code: 'de-DE', is_generated: false },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: 'German',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [{ text: 'Hallo', start: 0, duration: 1 }],
      }),
    };

    await makeService(dataDir, captions).run(WATCH_URL, 'de-DE', false);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { language_code: string };
    expect(transcript.language_code).toBe('de-DE');
  });

  it('ING-09 stores title and channel from oEmbed', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-09-'));
    await makeService(dataDir).run(WATCH_URL, undefined, false);
    const metadata = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'), 'utf8'),
    ) as { title: string; channel: string };
    expect(metadata.title).toBe('Lecture 4: Dynamic Programming');
    expect(metadata.channel).toBe('MIT OCW');
  });

  it('ING-11 stores the manual track when both manual and generated exist', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-11-'));
    const captions: CaptionClient = {
      listTracks: async () => [
        {
          language: 'English (auto-generated)',
          language_code: 'en',
          is_generated: true,
        },
        { language: 'English', language_code: 'en', is_generated: false },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: isGenerated ? 'English (auto-generated)' : 'English',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [{ text: 'Hello', start: 0, duration: 1 }],
      }),
    };

    await makeService(dataDir, captions).run(WATCH_URL, undefined, false);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { is_generated: boolean; language: string };
    expect(transcript.is_generated).toBe(false);
    expect(transcript.language).toBe('English');
  });

  it('ING-19 stores the video id as title and channel and records the metadata warning', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-19-'));
    const result = await makeService(dataDir, fakeCaptions(), {
      fetch: async () => null,
    }).run(WATCH_URL, undefined, false);

    const metadata = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'), 'utf8'),
    ) as { title: string; channel: string };
    expect(result.ok).toBe(true);
    expect(metadata.title).toBe(VIDEO_ID);
    expect(metadata.channel).toBe(VIDEO_ID);
    expect(result.warnings).toContain(
      `Warning: could not fetch video metadata for ${VIDEO_ID}`,
    );
  });

  it('ING-20 records the auto-generated warning when is_generated is true', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-20-'));
    const captions: CaptionClient = {
      listTracks: async () => [
        {
          language: 'English (auto-generated)',
          language_code: 'en',
          is_generated: true,
        },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: 'English (auto-generated)',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [{ text: 'Hello', start: 0, duration: 1 }],
      }),
    };

    const result = await makeService(dataDir, captions).run(
      WATCH_URL,
      undefined,
      false,
    );
    expect(result.warnings).toContain(
      `Warning: captions for ${VIDEO_ID} are auto-generated`,
    );
  });

  it('ING-23 fails with the language miss message and writes nothing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-23-'));
    const result = await makeService(dataDir).run(WATCH_URL, 'zz', false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `No transcript available for language zz on video ${VIDEO_ID}`,
    );
    expect(() => readdirSync(join(dataDir, VIDEO_ID))).toThrow();
  });

  it('ING-33 uses YOUTUBE_NOTES_LANGUAGE when the call language is unset', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-33-'));
    const captions: CaptionClient = {
      listTracks: async () => [
        { language: 'English', language_code: 'en', is_generated: false },
        { language: 'Japanese', language_code: 'ja', is_generated: false },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: 'Japanese',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [{ text: 'こんにちは', start: 0, duration: 1 }],
      }),
    };

    await makeService(dataDir, captions, fakeMetadata(), 'ja').run(
      WATCH_URL,
      undefined,
      false,
    );
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { language_code: string };
    expect(transcript.language_code).toBe('ja');
  });
});

