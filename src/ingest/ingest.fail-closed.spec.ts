import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { CaptionClient } from '../youtube/caption-client';
import {
  AgeRestricted,
  IngestFailed,
  NoTranscript,
  RequestBlocked,
  TranscriptsDisabled,
  VideoUnavailable,
} from '../youtube/caption-errors';
import type { MetadataClient } from '../youtube/metadata-client';
import { IngestService } from './ingest.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function metadata(): MetadataClient {
  return {
    fetch: async () => ({ title: 'Title', channel: 'Channel' }),
  };
}

function config(dataDir: string) {
  return {
    port: 3000,
    dataDir,
    model: undefined,
    apiKey: undefined,
    openaiBaseUrl: undefined,
    language: undefined,
    jobConcurrency: 1,
    logLevel: 'info' as const,
    jwtSecret: 'test-jwt-secret-must-be-32chars!',
    cookiePath: '/backend',
    cookieSecure: false,
    allowedOrigins: ['http://127.0.0.1:3001'],
  };
}

function service(
  dataDir: string,
  captions: CaptionClient,
): IngestService {
  return new IngestService(
    captions,
    metadata(),
    new ArtifactStore(dataDir),
    config(dataDir),
  );
}

function throwingCaptions(error: Error): CaptionClient {
  return {
    listTracks: async () => {
      throw error;
    },
    fetchTrack: async () => {
      throw error;
    },
  };
}

describe('IngestService fail closed', () => {
  it('ING-13 fails invalid URLs with Invalid YouTube video URL and writes nothing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-13-'));
    let listed = false;
    const result = await service(dataDir, {
      listTracks: async () => {
        listed = true;
        return [];
      },
      fetchTrack: async () => {
        throw new Error('should not fetch');
      },
    }).run('https://vimeo.com/123456789', undefined, false);

    expect(result.ok).toBe(false);
    expect(result.error_message).toBe('Invalid YouTube video URL');
    expect(listed).toBe(false);
    expect(readdirSync(dataDir)).toEqual([]);
  });

  it('ING-03 fails empty snippets and writes no success directory', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ing-03-'));
    const result = await service(dataDir, {
      listTracks: async () => [
        { language: 'English', language_code: 'en', is_generated: false },
      ],
      fetchTrack: async (videoId, languageCode, isGenerated) => ({
        video_id: videoId,
        language: 'English',
        language_code: languageCode,
        is_generated: isGenerated,
        snippets: [],
      }),
    }).run(WATCH_URL, undefined, false);

    expect(result.error_message).toBe(
      `No transcript available for video ${VIDEO_ID}`,
    );
    expect(existsSync(join(dataDir, VIDEO_ID))).toBe(false);
  });

  it.each([
    [
      'ING-14',
      new NoTranscript(),
      `No transcript available for video ${VIDEO_ID}`,
    ],
    [
      'ING-15',
      new RequestBlocked(),
      'YouTube blocked the transcript request from this network',
    ],
    ['ING-16', new VideoUnavailable(), `Video ${VIDEO_ID} is unavailable`],
    [
      'ING-17',
      new TranscriptsDisabled(),
      `Transcripts are disabled for video ${VIDEO_ID}`,
    ],
    [
      'ING-18',
      new AgeRestricted(),
      `Video ${VIDEO_ID} is age-restricted and transcripts cannot be fetched`,
    ],
    ['ING-30', new IngestFailed(), 'Ingest failed'],
  ] as const)(
    '%s maps caption failure to the spec message and writes nothing',
    async (_id, error, message) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ing-fail-'));
      const result = await service(dataDir, throwingCaptions(error)).run(
        WATCH_URL,
        undefined,
        false,
      );
      expect(result.ok).toBe(false);
      expect(result.error_message).toBe(message);
      expect(existsSync(join(dataDir, VIDEO_ID))).toBe(false);
    },
  );
});
