import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { CaptionClient } from '../youtube/caption-client';
import { RequestBlocked } from '../youtube/caption-errors';
import type { MetadataClient } from '../youtube/metadata-client';
import { IngestService } from './ingest.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function config(dataDir: string, language?: string) {
  return {
    port: 3000,
    dataDir,
    model: undefined,
    apiKey: undefined,
    openaiBaseUrl: undefined,
    language,
    jobConcurrency: 1,
    logLevel: 'info' as const,
    jwtSecret: 'test-jwt-secret-must-be-32chars!',
    cookiePath: '/backend',
    cookieSecure: false,
    allowedOrigins: ['http://127.0.0.1:3001'],
  };
}

function countingCaptions(languageCode = 'en'): CaptionClient & {
  listCalls: number;
  fetchCalls: number;
} {
  const client = {
    listCalls: 0,
    fetchCalls: 0,
    listTracks: async () => {
      client.listCalls += 1;
      return [
        {
          language: languageCode === 'en' ? 'English' : languageCode,
          language_code: languageCode,
          is_generated: false,
        },
        { language: 'German', language_code: 'de-DE', is_generated: false },
      ];
    },
    fetchTrack: async (
      videoId: string,
      code: string,
      isGenerated: boolean,
    ) => {
      client.fetchCalls += 1;
      return {
        video_id: videoId,
        language: code,
        language_code: code,
        is_generated: isGenerated,
        snippets: [{ text: 'Hello', start: 1, duration: 1 }],
      };
    },
  };
  return client;
}

const metadata: MetadataClient = {
  fetch: async () => ({ title: 'Title', channel: 'Channel' }),
};

describe('IngestService cache', () => {
  it('ING-21 reuses a valid cache and makes no caption or oEmbed call', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-21-'));
    const captions = countingCaptions();
    let metadataCalls = 0;
    const service = new IngestService(
      captions,
      {
        fetch: async () => {
          metadataCalls += 1;
          return { title: 'Title', channel: 'Channel' };
        },
      },
      new ArtifactStore(dataDir),
      config(dataDir),
    );

    await service.run(WATCH_URL, undefined, false);
    const second = await service.run(WATCH_URL, undefined, false);

    expect(second.ok).toBe(true);
    expect(captions.listCalls).toBe(1);
    expect(captions.fetchCalls).toBe(1);
    expect(metadataCalls).toBe(1);
  });

  it('ING-22 fails invalid stored files with the refresh message and makes no YouTube call', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-22-'));
    const videoDir = join(dataDir, VIDEO_ID);
    mkdirSync(videoDir);
    writeFileSync(join(videoDir, 'transcript.json'), '{"video_id":"x"}\n');
    writeFileSync(join(videoDir, 'metadata.json'), '{"video_id":"x"}\n');
    const captions = countingCaptions();
    const service = new IngestService(
      captions,
      metadata,
      new ArtifactStore(dataDir),
      config(dataDir),
    );

    const result = await service.run(WATCH_URL, undefined, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `Stored files for video ${VIDEO_ID} are invalid; run youtube-notes ingest ${WATCH_URL} --refresh`,
    );
    expect(captions.listCalls).toBe(0);
    expect(captions.fetchCalls).toBe(0);
  });

  it('ING-28 treats a language mismatch as a cache miss and replaces the directory', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-28-'));
    const captions = countingCaptions();
    const service = new IngestService(
      captions,
      metadata,
      new ArtifactStore(dataDir),
      config(dataDir),
    );

    await service.run(WATCH_URL, 'en', false);
    await service.run(WATCH_URL, 'de-DE', false);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { language_code: string };
    expect(transcript.language_code).toBe('de-DE');
    expect(captions.fetchCalls).toBe(2);
  });

  it('ING-29 treats a valid stored transcript as a cache hit when effective language is unset', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-29-'));
    const captions = countingCaptions('ja');
    const service = new IngestService(
      captions,
      metadata,
      new ArtifactStore(dataDir),
      config(dataDir),
    );

    await service.run(WATCH_URL, 'ja', false);
    const second = await service.run(WATCH_URL, undefined, false);
    expect(second.ok).toBe(true);
    expect(captions.fetchCalls).toBe(1);
    const transcript = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'), 'utf8'),
    ) as { language_code: string };
    expect(transcript.language_code).toBe('ja');
  });

  it('ING-26 records the removed study notes warning when replace drops notes', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-26-'));
    const captions = countingCaptions();
    const service = new IngestService(
      captions,
      metadata,
      new ArtifactStore(dataDir),
      config(dataDir),
    );
    await service.run(WATCH_URL, 'en', false);
    writeFileSync(join(dataDir, VIDEO_ID, 'notes.md'), '# notes\n');

    const result = await service.run(WATCH_URL, 'de-DE', false);
    expect(result.warnings).toContain(
      `Warning: removed study notes for ${VIDEO_ID}; run youtube-notes notes ${WATCH_URL} to regenerate`,
    );
    expect(existsSync(join(dataDir, VIDEO_ID, 'notes.md'))).toBe(false);
  });
});

describe('caption retries', () => {
  it('ING-25 does not retry a blocked caption failure', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-25-'));
    let calls = 0;
    const captions: CaptionClient = {
      listTracks: async () => {
        calls += 1;
        throw new RequestBlocked();
      },
      fetchTrack: async () => {
        throw new RequestBlocked();
      },
    };
    const service = new IngestService(
      captions,
      metadata,
      new ArtifactStore(dataDir),
      config(dataDir),
    );
    const result = await service.run(WATCH_URL, undefined, false);
    expect(result.error_message).toBe(
      'YouTube blocked the transcript request from this network',
    );
    expect(calls).toBe(1);
  });
});
