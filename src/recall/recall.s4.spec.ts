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
import { RecallService } from './recall.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function cachedPack(overrides: Record<string, unknown> = {}) {
  return {
    video_id: VIDEO_ID,
    title: 'Intro to Graphs',
    source_url: WATCH_URL,
    language_code: 'en',
    summary: 'Graphs intro.',
    takeaways: ['Use graphs.'],
    topics: [
      {
        title: 'Graphs',
        start: 1.36,
        explanation: 'Graphs are nodes and edges.',
        subtopics: [],
        definitions: [],
        key_concepts: [],
        examples: [],
      },
    ],
    flashcards: [{ prompt: 'Cached?', answer: 'Yes.', start: 1.36 }],
    quizzes: [
      {
        stem: 'Cached quiz?',
        choices: ['A', 'B', 'C'],
        correct_index: 0,
        explanation: 'Yes.',
        start: 1.36,
      },
    ],
    model: 'notes-model',
    recall_model: 'test-model',
    ...overrides,
  };
}

function seed(
  dataDir: string,
  pack: Record<string, unknown>,
  extras: Record<string, string> = {},
): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'study_pack.json'), `${JSON.stringify(pack, null, 2)}\n`);
  for (const [name, body] of Object.entries(extras)) {
    writeFileSync(join(dir, name), body);
  }
}

function generatedReply() {
  return {
    finish_reason: 'stop',
    content: JSON.stringify({
      flashcards: [{ prompt: 'New card?', answer: 'New.', start: 1.36 }],
      quizzes: [
        {
          stem: 'New quiz?',
          choices: ['A', 'B', 'C'],
          correct_index: 1,
          explanation: 'New.',
          start: 1.36,
        },
      ],
    }),
  };
}

function countingLlm(): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async () => {
      llm.calls += 1;
      return generatedReply();
    },
  };
  return llm;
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
  }> = {},
) {
  return {
    port: 3000,
    dataDir,
    model: 'model' in overrides ? overrides.model : 'test-model',
    apiKey: 'apiKey' in overrides ? overrides.apiKey : 'k',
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

describe('RecallService S4', () => {
  it('RECALL-13 reuses matching recall lists and rewrites missing recall.md', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-13-'));
    seed(dataDir, cachedPack());
    const llm = unusedLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
    expect(llm.calls).toBe(0);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'recall.md'), 'utf8')).toContain(
      'Cached?',
    );
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { flashcards: Array<{ prompt: string }> };
    expect(pack.flashcards[0]?.prompt).toBe('Cached?');
  });

  it('RECALL-14 removes study.pdf and records the export warning', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-14-'));
    seed(
      dataDir,
      cachedPack({ flashcards: [], quizzes: [], recall_model: undefined }),
      { 'study.pdf': '%PDF-fake' },
    );
    const result = await new RecallService(
      countingLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
    expect(result.warnings).toContain(
      `Warning: removed PDF for ${VIDEO_ID}; run youtube-notes export ${WATCH_URL} to regenerate`,
    );
  });

  it.each([
    ['missing recall_model', { recall_model: undefined }],
    ['different recall_model', { recall_model: 'other-model' }],
    ['empty flashcards', { flashcards: [] }],
    ['empty quizzes', { quizzes: [] }],
  ] as const)(
    'RECALL-21 regenerates when %s and refresh is false',
    async (_label, overrides) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'recall-21-'));
      seed(dataDir, cachedPack(overrides), { 'recall.md': 'old\n' });
      const llm = countingLlm();
      const result = await new RecallService(
        llm,
        new ArtifactStore(dataDir),
        config(dataDir),
      ).run(VIDEO_ID, false);
      expect(result.ok).toBe(true);
      expect(llm.calls).toBe(1);
      const pack = JSON.parse(
        readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
      ) as { flashcards: Array<{ prompt: string }>; recall_model: string };
      expect(pack.flashcards[0]?.prompt).toBe('New card?');
      expect(pack.recall_model).toBe('test-model');
    },
  );

  it('RECALL-23 fails when the model is unset before a cache hit or model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-23-'));
    seed(dataDir, cachedPack(), { 'recall.md': 'cached\n' });
    const llm = unusedLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir, { model: '  ' }),
    ).run(VIDEO_ID, false);
    expect(result.error_message).toBe('Set YOUTUBE_NOTES_MODEL to the model name');
    expect(llm.calls).toBe(0);
  });

  it('RECALL-24 requires the key on a cache miss and skips it on a cache hit', async () => {
    const missDir = mkdtempSync(join(tmpdir(), 'recall-24-miss-'));
    seed(
      missDir,
      cachedPack({ flashcards: [], quizzes: [], recall_model: undefined }),
    );
    const missLlm = unusedLlm();
    const miss = await new RecallService(
      missLlm,
      new ArtifactStore(missDir),
      config(missDir, { apiKey: '' }),
    ).run(VIDEO_ID, false);
    expect(miss.error_message).toBe(
      'Set OPENAI_API_KEY (any value for local servers such as Ollama)',
    );
    expect(missLlm.calls).toBe(0);

    const hitDir = mkdtempSync(join(tmpdir(), 'recall-24-hit-'));
    seed(hitDir, cachedPack(), { 'recall.md': 'cached\n' });
    const hitLlm = unusedLlm();
    const hit = await new RecallService(
      hitLlm,
      new ArtifactStore(hitDir),
      config(hitDir, { apiKey: '  ' }),
    ).run(VIDEO_ID, false);
    expect(hit.ok).toBe(true);
    expect(hitLlm.calls).toBe(0);
  });

  it('RECALL-20 rejects a stored quiz whose correct_index is out of range', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-20-index-'));
    seed(
      dataDir,
      cachedPack({
        quizzes: [
          {
            stem: 'Cached quiz?',
            choices: ['A', 'B', 'C'],
            correct_index: 99,
            explanation: 'Yes.',
            start: 1.36,
          },
        ],
      }),
    );
    const llm = unusedLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `Study notes for video ${VIDEO_ID} are invalid; run youtube-notes notes ${WATCH_URL} --refresh`,
    );
    expect(llm.calls).toBe(0);
    expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
  });

  it('RECALL-26 regenerates when refresh is true even if cache keys match', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-26-'));
    seed(dataDir, cachedPack(), { 'recall.md': 'cached\n' });
    const llm = countingLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, true);
    expect(result.ok).toBe(true);
    expect(llm.calls).toBe(1);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { flashcards: Array<{ prompt: string }> };
    expect(pack.flashcards[0]?.prompt).toBe('New card?');
  });
});
