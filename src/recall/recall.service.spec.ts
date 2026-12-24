import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient } from '../llm/llm-client';
import { RecallService } from './recall.service';
import { renderRecall } from './markdown';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(dataDir: string): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'study_pack.json'),
    JSON.stringify({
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
      flashcards: [],
      quizzes: [],
      model: 'test-model',
    }),
  );
}

function fakeLlm(): LlmClient {
  return {
    complete: async () => ({
      finish_reason: 'stop',
      content: JSON.stringify({
        flashcards: [
          { prompt: 'What is a node?', answer: 'A vertex.', start: 1.36 },
        ],
        quizzes: [
          {
            stem: 'What links nodes?',
            choices: ['Edges', 'Cycles', 'Roots'],
            correct_index: 0,
            explanation: 'Edges link nodes.',
            start: 1.36,
          },
        ],
      }),
    }),
  };
}

function config(dataDir: string) {
  return {
    port: 3000,
    dataDir,
    model: 'test-model',
    apiKey: 'k',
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

describe('RecallService S1', () => {
  it('RECALL-01 reads study_pack.json from DATA_DIR/<video_id>/', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-01-'));
    seed(dataDir);
    const result = await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
  });

  it('RECALL-02 writes the pack and recall.md', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-02-'));
    seed(dataDir);
    await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'recall.md'), 'utf8')).toContain(
      '## Flashcards',
    );
    expect(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ).toContain('What is a node?');
  });

  it('RECALL-03 keeps notes fields and stores non-empty recall lists', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-03-'));
    seed(dataDir);
    await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as {
      video_id: string;
      title: string;
      summary: string;
      model: string;
      flashcards: unknown[];
      quizzes: unknown[];
    };
    expect(pack.video_id).toBe(VIDEO_ID);
    expect(pack.title).toBe('Intro to Graphs');
    expect(pack.summary).toBe('Graphs intro.');
    expect(pack.model).toBe('test-model');
    expect(pack.flashcards.length).toBeGreaterThan(0);
    expect(pack.quizzes.length).toBeGreaterThan(0);
  });

  it('RECALL-04 accepts a quiz only with unique choices and a valid index', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-04-'));
    seed(dataDir);
    await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as {
      quizzes: Array<{ choices: string[]; correct_index: number }>;
    };
    expect(pack.quizzes[0]?.choices.length).toBeGreaterThanOrEqual(3);
    expect(pack.quizzes[0]?.correct_index).toBe(0);
  });

  it('RECALL-05 stores card and quiz starts that equal a topic start', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-05-'));
    seed(dataDir);
    await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as {
      flashcards: Array<{ start: number }>;
      quizzes: Array<{ start: number }>;
    };
    expect(pack.flashcards[0]?.start).toBe(1.36);
    expect(pack.quizzes[0]?.start).toBe(1.36);
  });

  it('RECALL-08 renders questions first and answers later', () => {
    const markdown = renderRecall({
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
      flashcards: [
        { prompt: 'What is a node?', answer: 'A vertex.', start: 1.36 },
      ],
      quizzes: [
        {
          stem: 'What links nodes?',
          choices: ['Edges', 'Cycles', 'Roots'],
          correct_index: 0,
          explanation: 'Edges link nodes.',
          start: 1.36,
        },
      ],
      model: 'test-model',
    });
    const questions = markdown.split('## Answers')[0] ?? '';
    expect(questions).toContain('## Flashcards');
    expect(questions).toContain('What is a node?');
    expect(questions).not.toContain('A vertex.');
    expect(markdown).toContain('## Answers');
    expect(markdown).toContain('A vertex.');
    expect(markdown).toContain(`https://youtu.be/${VIDEO_ID}?t=1`);
  });

  it('RECALL-19 stores flashcards with non-blank prompt and answer', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-19-'));
    seed(dataDir);
    await new RecallService(
      fakeLlm(),
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    const pack = JSON.parse(
      readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
    ) as { flashcards: Array<{ prompt: string; answer: string }> };
    expect(pack.flashcards[0]?.prompt.trim().length).toBeGreaterThan(0);
    expect(pack.flashcards[0]?.answer.trim().length).toBeGreaterThan(0);
  });
});
