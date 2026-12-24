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
import type { LlmClient } from '../llm/llm-client';
import { NotesService } from './notes.service';
import { batchItems } from './summary-batch';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(dataDir: string): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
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

function pack(overrides: Record<string, unknown> = {}) {
  return {
    video_id: VIDEO_ID,
    title: 'Title',
    source_url: WATCH_URL,
    language_code: 'en',
    summary: 'Summary',
    takeaways: ['One'],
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
    flashcards: [],
    quizzes: [],
    model: 'test-model',
    ...overrides,
  };
}

function generatingLlm(): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async (messages: { content: string }[]) => {
      llm.calls += 1;
      if (messages[1]?.content.includes('Write a summary')) {
        return {
          finish_reason: 'stop',
          content: JSON.stringify({ summary: 'New', takeaways: ['Two'] }),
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
  return llm;
}

function config(dataDir: string, model = 'test-model', apiKey: string | undefined = 'k') {
  return {
    port: 3000,
    dataDir,
    model,
    apiKey,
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

describe('NotesService S4', () => {
  it('NOTE-17 reuses a matching pack, rewrites missing notes.md, and makes no model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-17-'));
    seed(dataDir);
    writeFileSync(
      join(dataDir, VIDEO_ID, 'study_pack.json'),
      JSON.stringify(pack()),
    );
    const llm = generatingLlm();
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir, 'test-model', undefined),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(true);
    expect(llm.calls).toBe(0);
    expect(existsSync(join(dataDir, VIDEO_ID, 'notes.md'))).toBe(true);
  });

  it('NOTE-20 fails an invalid pack and does not regenerate', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-20-'));
    seed(dataDir);
    writeFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), '{"topics":[]}');
    const llm = generatingLlm();
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe(
      `Study notes for video ${VIDEO_ID} are invalid; run youtube-notes notes ${WATCH_URL} --refresh`,
    );
    expect(llm.calls).toBe(0);
  });

  it('NOTE-25 regenerates when pack language differs from the transcript', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-25-'));
    seed(dataDir);
    writeFileSync(
      join(dataDir, VIDEO_ID, 'study_pack.json'),
      JSON.stringify(pack({ language_code: 'ja' })),
    );
    const llm = generatingLlm();
    await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(llm.calls).toBeGreaterThan(0);
    const stored = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { language_code: string };
    expect(stored.language_code).toBe('en');
  });

  it('NOTE-27 regenerates when pack model is missing or differs', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-27-'));
    seed(dataDir);
    writeFileSync(
      join(dataDir, VIDEO_ID, 'study_pack.json'),
      JSON.stringify(pack({ model: 'other-model' })),
    );
    const llm = generatingLlm();
    await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(llm.calls).toBeGreaterThan(0);
  });

  it('NOTE-18 refresh clears recall lists, deletes recall and PDF, and records warnings', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-18-'));
    seed(dataDir);
    writeFileSync(
      join(dataDir, VIDEO_ID, 'study_pack.json'),
      JSON.stringify(
        pack({
          flashcards: [{ prompt: 'Q', answer: 'A', start: 1 }],
          quizzes: [
            {
              stem: 'S',
              choices: ['a', 'b', 'c'],
              correct_index: 0,
              explanation: 'E',
              start: 1,
            },
          ],
        }),
      ),
    );
    writeFileSync(join(dataDir, VIDEO_ID, 'recall.md'), '# recall\n');
    writeFileSync(join(dataDir, VIDEO_ID, 'study.pdf'), 'pdf');
    const result = await new NotesService(
      generatingLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, true);
    const stored = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { flashcards: unknown[]; quizzes: unknown[] };
    expect(stored.flashcards).toEqual([]);
    expect(stored.quizzes).toEqual([]);
    expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
    expect(result.warnings).toEqual([
      `Warning: removed recall items for ${VIDEO_ID}; run youtube-notes recall ${WATCH_URL} to regenerate`,
      `Warning: removed PDF for ${VIDEO_ID}; run youtube-notes export ${WATCH_URL} to regenerate`,
    ]);
  });

  it('NOTE-23 batches summary items at 12000 JSON characters and keeps at least two items', () => {
    const items = [
      { title: 'a', explanation: 'x'.repeat(7000) },
      { title: 'b', explanation: 'y'.repeat(7000) },
      { title: 'c', explanation: 'z' },
    ];
    const batches = batchItems(items);
    expect(batches[0]?.length).toBeGreaterThanOrEqual(2);
    expect(batches.flat()).toEqual(items);
  });

  it('NOTE-29 fails when transcript bytes change before publish', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-29-'));
    seed(dataDir);
    const llm: LlmClient = {
      complete: async (messages) => {
        writeFileSync(
          join(dataDir, VIDEO_ID, 'transcript.json'),
          JSON.stringify({
            video_id: VIDEO_ID,
            language: 'English',
            language_code: 'en',
            is_generated: false,
            snippets: [{ text: 'Changed', start: 1, duration: 1 }],
          }),
        );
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
    const result = await new NotesService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe('Note generation failed');
    expect(existsSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toBe(false);
  });

  it('NOTE-28 restores the previous pack and Markdown when publish fails', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-28-'));
    seed(dataDir);
    const previousPack = `${JSON.stringify(pack(), null, 2)}\n`;
    const previousNotes = '# old\n';
    writeFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), previousPack);
    writeFileSync(join(dataDir, VIDEO_ID, 'notes.md'), previousNotes);
    let writes = 0;
    const store = new ArtifactStore(dataDir, {
      writeFile: async (path, data) => {
        writes += 1;
        if (writes === 2) {
          throw new Error('disk full');
        }
        writeFileSync(String(path), data as string);
      },
    });
    await expect(
      store.publishNotes(
        pack({ summary: 'New' }),
        '# new\n',
        readFileSync(join(dataDir, VIDEO_ID, 'transcript.json')),
      ),
    ).rejects.toThrow('disk full');
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8')).toBe(
      previousPack,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'notes.md'), 'utf8')).toBe(
      previousNotes,
    );
  });

  it('NOTE-03 stores video_id from metadata', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-03-meta-'));
    seed(dataDir);
    writeFileSync(
      join(dataDir, VIDEO_ID, 'metadata.json'),
      JSON.stringify({
        video_id: 'OTHERVIDEO1',
        source_url: WATCH_URL,
        title: 'Title',
        channel: 'Channel',
      }),
    );
    await new NotesService(
      generatingLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    const stored = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { video_id: string };
    expect(stored.video_id).toBe('OTHERVIDEO1');
  });

  it('NOTE-28 maps a publish write failure to Note generation failed', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-28-svc-'));
    seed(dataDir);
    const store = new ArtifactStore(dataDir, {
      writeFile: async () => {
        throw new Error('disk full');
      },
    });
    const result = await new NotesService(
      generatingLlm(),
      store,
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.error_message).toBe('Note generation failed');
  });
});
