import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient, LlmReply } from '../llm/llm-client';
import { NotesService } from './notes.service';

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
      snippets: [
        { text: 'Graphs are nodes.', start: 1.36, duration: 2 },
        { text: 'Trees have no cycles.', start: 75, duration: 3 },
      ],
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

function fakeLlm(): LlmClient {
  const replies: LlmReply[] = [
    {
      finish_reason: 'stop',
      content: JSON.stringify({
        topics: [
          {
            title: 'Graphs',
            start: 1.36,
            explanation: 'Graphs are nodes and edges.',
            subtopics: [{ title: 'Edges', explanation: 'Edges link nodes.' }],
            definitions: [{ term: 'Node', definition: 'A vertex.' }],
            key_concepts: ['adjacency'],
            examples: ['road maps'],
          },
          {
            title: 'Trees',
            start: 75,
            explanation: 'Trees have no cycles.',
            subtopics: [],
            definitions: [],
            key_concepts: [],
            examples: [],
          },
        ],
      }),
    },
    {
      finish_reason: 'stop',
      content: JSON.stringify({
        summary: 'Graphs intro.',
        takeaways: ['Use graphs.'],
      }),
    },
  ];
  return {
    complete: async () => {
      const next = replies.shift();
      if (next === undefined) {
        throw new Error('unexpected LLM call');
      }
      return next;
    },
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

describe('NotesService S1', () => {
  it('NOTE-01 reads transcript.json and metadata.json for a video with valid ingest files', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-01-'));
    seed(dataDir);
    const result = await new NotesService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(result.ok).toBe(true);
  });

  it('NOTE-02 writes study_pack.json and notes.md under DATA_DIR/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-02-'));
    seed(dataDir);
    await new NotesService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8')).toContain(
      VIDEO_ID,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'notes.md'), 'utf8')).toContain(
      '# Intro to Graphs',
    );
  });

  it('NOTE-03 stores the required pack fields and empty recall lists', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-03-'));
    seed(dataDir);
    await new NotesService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as {
      video_id: string;
      title: string;
      source_url: string;
      language_code: string;
      summary: string;
      takeaways: string[];
      topics: unknown[];
      model: string;
      flashcards: unknown[];
      quizzes: unknown[];
    };
    expect(pack.video_id).toBe(VIDEO_ID);
    expect(pack.title).toBe('Intro to Graphs');
    expect(pack.source_url).toBe(WATCH_URL);
    expect(pack.language_code).toBe('en');
    expect(pack.summary.trim().length).toBeGreaterThan(0);
    expect(pack.takeaways.length).toBeGreaterThan(0);
    expect(pack.topics.length).toBeGreaterThan(0);
    expect(pack.model).toBe('test-model');
    expect(pack.flashcards).toEqual([]);
    expect(pack.quizzes).toEqual([]);
  });

  it('NOTE-04 stores topics in ascending start order', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-04-'));
    seed(dataDir);
    await new NotesService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { topics: Array<{ start: number }> };
    expect(pack.topics.map((topic) => topic.start)).toEqual([1.36, 75]);
  });

  it('NOTE-05 accepts a topic start only when it equals a snippet start', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'note-05-'));
    seed(dataDir);
    await new NotesService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, WATCH_URL, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { topics: Array<{ start: number }> };
    const starts = new Set([1.36, 75]);
    expect(pack.topics.every((topic) => starts.has(topic.start))).toBe(true);
  });
});
