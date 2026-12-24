import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient } from '../llm/llm-client';
import {
  LlmAuthRejected,
  LlmFailed,
  LlmRateLimited,
  LlmTimeout,
  LlmUnreachable,
} from '../llm/llm-errors';
import { NotesService } from './notes.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(dataDir: string, withTranscript = true, withMetadata = true): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  if (withTranscript) {
    writeFileSync(
      join(dir, 'transcript.json'),
      JSON.stringify({
        video_id: VIDEO_ID,
        language: 'English',
        language_code: 'en',
        is_generated: false,
        snippets: [{ text: 'Hello', start: 1, duration: 1 }],
      }),
    );
  }
  if (withMetadata) {
    writeFileSync(
      join(dir, 'metadata.json'),
      JSON.stringify({
        video_id: VIDEO_ID,
        source_url: WATCH_URL,
        title: 'Title',
        channel: 'Channel',
      }),
    );
  }
}

function unusedLlm(): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async () => {
      llm.calls += 1;
      throw new Error('LLM should not be called');
    },
  };
  return llm;
}

function config(
  dataDir: string,
  overrides: Partial<{
    model: string | undefined;
    apiKey: string | undefined;
    openaiBaseUrl: string | undefined;
  }> = {},
) {
  return {
    port: 3000,
    dataDir,
    model: 'model' in overrides ? overrides.model : 'test-model',
    apiKey: 'apiKey' in overrides ? overrides.apiKey : 'test-key',
    openaiBaseUrl: overrides.openaiBaseUrl,
    language: undefined,
    jobConcurrency: 1,
    logLevel: 'info' as const,
    jwtSecret: 'test-jwt-secret-must-be-32chars!',
    cookiePath: '/backend',
    cookieSecure: false,
    allowedOrigins: ['http://127.0.0.1:3001'],
  };
}

describe('NotesService S3', () => {
  it('NOTE-13 fails when transcript.json is missing and makes no model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-13-'));
    seed(dataDir, false, true);
    const llm = unusedLlm();
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(
      `No transcript found for video ${VIDEO_ID}; run youtube-notes ingest ${WATCH_URL} first`,
    );
    expect(llm.calls).toBe(0);
  });

  it('NOTE-14 leaves transcript.json and metadata.json byte-for-byte unchanged', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-14-'));
    seed(dataDir);
    const beforeTranscript = readFileSync(
      join(dataDir, VIDEO_ID, 'transcript.json'),
    );
    const beforeMetadata = readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'));
    const llm: LlmClient = {
      complete: async (messages) => {
        if (messages[1]?.content.includes('Write a summary')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({ summary: 'S', takeaways: ['T'] }),
          };
        }
        return {
          finish_reason: 'stop',
          content: JSON.stringify({
            topics: [
              {
                title: 'Hello',
                start: 1,
                explanation: 'Hi',
                subtopics: [],
                definitions: [],
                key_concepts: [],
                examples: [],
              },
            ],
          }),
        };
      },
    };
    await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'))).toEqual(
      beforeTranscript,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'))).toEqual(
      beforeMetadata,
    );
  });

  it('NOTE-15 fails when the model is unset, empty, or whitespace-only', async () => {
    for (const model of [undefined, '', '   ']) {
      const dataDir = mkdtempSync(join(tmpdir(), 'note-15-'));
      seed(dataDir);
      const llm = unusedLlm();
      const result = await new NotesService(
        llm,
        new ArtifactStore(dataDir),
        config(dataDir, { model }),
      ).run(VIDEO_ID, WATCH_URL, false);
      expect(result.error_message).toBe('Set YOUTUBE_NOTES_MODEL to the model name');
      expect(llm.calls).toBe(0);
    }
  });

  it('NOTE-16 fails when a cache miss needs generation and the API key is missing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-16-'));
    seed(dataDir);
    const llm = unusedLlm();
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir, { apiKey: '  ' }),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(
      'Set OPENAI_API_KEY (any value for local servers such as Ollama)',
    );
    expect(llm.calls).toBe(0);
  });

  it.each([
    [new LlmAuthRejected(), 'The model provider rejected the API key'],
    [new LlmUnreachable(), 'Could not reach the model provider'],
    [new LlmTimeout(), 'The model provider timed out'],
    [new LlmRateLimited(), 'The model provider rate-limited the request'],
    [
      new LlmFailed('upstream exploded'),
      'The model provider returned an error: upstream exploded',
    ],
  ] as const)('NOTE-19 maps provider failure to the CLI message', async (error, message) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-19-'));
    seed(dataDir);
    const result = await new NotesService(
      {
        complete: async () => {
          throw error;
        },
      },
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(message);
  });

  it('NOTE-26 fails invalid ingest files and makes no model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-26-'));
    seed(dataDir, true, false);
    const llm = unusedLlm();
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(
      `Stored files for video ${VIDEO_ID} are invalid; run youtube-notes ingest ${WATCH_URL} --force`,
    );
    expect(llm.calls).toBe(0);
  });
});
