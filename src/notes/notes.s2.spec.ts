import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient, LlmMessage } from '../llm/llm-client';
import { NotesService } from './notes.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(
  dataDir: string,
  snippets: Array<{ text: string; start: number; duration: number }>,
): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'transcript.json'),
    JSON.stringify({
      video_id: VIDEO_ID,
      language: 'English',
      language_code: 'en',
      is_generated: false,
      snippets,
    }),
  );
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({
      video_id: VIDEO_ID,
      source_url: WATCH_URL,
      title: 'Intro to Graphs',
      channel: 'MIT OCW',
    }),
  );
}

function topic(title: string, start: number) {
  return {
    title,
    start,
    explanation: `${title} explanation`,
    subtopics: [],
    definitions: [],
    key_concepts: [],
    examples: [],
  };
}

function config(dataDir: string) {
  return {
    port: 3000,
    dataDir,
    model: 'test-model',
    apiKey: 'test-key',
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

describe('NotesService S2', () => {
  it('NOTE-08 merges topics from every chunk', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-08-'));
    seed(dataDir, [
      { text: 'a'.repeat(4000), start: 0, duration: 1 },
      { text: 'b'.repeat(4000), start: 10, duration: 1 },
    ]);
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        const user = messages[1]?.content ?? '';
        if (user.includes('Write a summary')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({
              summary: 'Summary',
              takeaways: ['One'],
            }),
          };
        }
        const start = user.includes('[0]') ? 0 : 10;
        return {
          finish_reason: 'stop',
          content: JSON.stringify({ topics: [topic(`T${start}`, start)] }),
        };
      },
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(true);
  });

  it('NOTE-09 fails the run and writes no pack when a chunk stays invalid', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-09-'));
    seed(dataDir, [
      { text: 'a'.repeat(4000), start: 0, duration: 1 },
      { text: 'b'.repeat(4000), start: 10, duration: 1 },
    ]);
    let calls = 0;
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        calls += 1;
        const user = messages[1]?.content ?? '';
        if (user.includes('[0]')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({ topics: [topic('First', 0)] }),
          };
        }
        return { finish_reason: 'stop', content: 'not-json' };
      },
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(false);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toBe(false);
    expect(calls).toBeGreaterThan(1);
  });

  it('NOTE-10 retries once with the validation error when a reply is invalid', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-10-'));
    seed(dataDir, [{ text: 'Hello', start: 1, duration: 1 }]);
    const seen: string[] = [];
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        seen.push(messages.map((message) => message.content).join('\n'));
        if (seen.length === 1) {
          return { finish_reason: 'stop', content: 'not-json' };
        }
        if (messages[1]?.content?.includes('Write a summary')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({
              summary: 'Summary',
              takeaways: ['One'],
            }),
          };
        }
        return {
          finish_reason: 'stop',
          content: JSON.stringify({ topics: [topic('Hello', 1)] }),
        };
      },
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(true);
    expect(seen[1]).toContain('Your reply was invalid:');
    expect(seen[1]).toContain('Reply again with only the corrected JSON.');
  });

  it('NOTE-11 fails with the invalid study notes message after a bad retry', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-11-'));
    seed(dataDir, [{ text: 'Hello', start: 1, duration: 1 }]);
    const llm: LlmClient = {
      complete: async () => ({ finish_reason: 'stop', content: 'not-json' }),
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(
      `The model returned invalid study notes for video ${VIDEO_ID}`,
    );
  });

  it('NOTE-12 writes no pack that failed validation', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-12-'));
    seed(dataDir, [{ text: 'Hello', start: 1, duration: 1 }]);
    const llm: LlmClient = {
      complete: async () => ({
        finish_reason: 'length',
        content: JSON.stringify({ topics: [topic('Hello', 1)] }),
      }),
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(false);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toBe(false);
  });

  it('NOTE-21 rejects a topic start that is not in that chunk', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-21-'));
    seed(dataDir, [
      { text: 'a'.repeat(4000), start: 0, duration: 1 },
      { text: 'b'.repeat(4000), start: 10, duration: 1 },
    ]);
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        const user = messages[1]?.content ?? '';
        if (user.includes('[0]')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({ topics: [topic('Wrong', 10)] }),
          };
        }
        return {
          finish_reason: 'stop',
          content: JSON.stringify({ topics: [topic('Second', 10)] }),
        };
      },
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(false);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toBe(false);
  });

  it('NOTE-22 treats a chunk reply with zero topics as invalid', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-22-'));
    seed(dataDir, [{ text: 'Hello', start: 1, duration: 1 }]);
    const llm: LlmClient = {
      complete: async () => ({
        finish_reason: 'stop',
        content: JSON.stringify({ topics: [] }),
      }),
    };
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `The model returned invalid study notes for video ${VIDEO_ID}`,
    );
  });
});
