import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient, LlmMessage } from '../llm/llm-client';
import type { Topic } from '../notes/models';
import { RecallService } from './recall.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function topic(
  title: string,
  start: number,
  explanation = `${title} explanation`,
): Topic {
  return {
    title,
    start,
    explanation,
    subtopics: [],
    definitions: [],
    key_concepts: [],
    examples: [],
  };
}

function card(prompt: string, start: number) {
  return { prompt, answer: `${prompt} answer`, start };
}

function quiz(stem: string, start: number) {
  return {
    stem,
    choices: ['A1', 'B1', 'C1'],
    correct_index: 0,
    explanation: `${stem} because`,
    start,
  };
}

function seed(
  dataDir: string,
  topics: Topic[],
  languageCode = 'en',
): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'study_pack.json'),
    JSON.stringify({
      video_id: VIDEO_ID,
      title: 'Intro to Graphs',
      source_url: WATCH_URL,
      language_code: languageCode,
      summary: 'Graphs intro.',
      takeaways: ['Use graphs.'],
      topics,
      flashcards: [],
      quizzes: [],
      model: 'test-model',
    }),
  );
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

function readPack(dataDir: string) {
  return JSON.parse(
    readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'), 'utf8'),
  ) as {
    flashcards: Array<{ prompt: string; start: number }>;
    quizzes: Array<{ stem: string; start: number }>;
    recall_model?: string;
    language_code: string;
  };
}

describe('RecallService S2', () => {
  it('RECALL-06 covers every topic with a flashcard and a quiz item', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-06-'));
    const topics = [topic('Graphs', 1.36), topic('Trees', 30.5)];
    seed(dataDir, topics);
    const llm: LlmClient = {
      complete: async () => ({
        finish_reason: 'stop',
        content: JSON.stringify({
          flashcards: [card('Graph?', 1.36), card('Tree?', 30.5)],
          quizzes: [quiz('Graph q', 1.36), quiz('Tree q', 30.5)],
        }),
      }),
    };
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
    const pack = readPack(dataDir);
    for (const item of topics) {
      expect(pack.flashcards.some((entry) => entry.start === item.start)).toBe(
        true,
      );
      expect(pack.quizzes.some((entry) => entry.start === item.start)).toBe(true);
    }
  });

  it('RECALL-07 stores cards and quizzes in ascending start order', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-07-'));
    seed(dataDir, [topic('Graphs', 1.36), topic('Trees', 30.5)]);
    const llm: LlmClient = {
      complete: async () => ({
        finish_reason: 'stop',
        content: JSON.stringify({
          flashcards: [card('Tree?', 30.5), card('Graph?', 1.36)],
          quizzes: [quiz('Tree q', 30.5), quiz('Graph q', 1.36)],
        }),
      }),
    };
    await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    const pack = readPack(dataDir);
    expect(pack.flashcards.map((entry) => entry.start)).toEqual([1.36, 30.5]);
    expect(pack.quizzes.map((entry) => entry.start)).toEqual([1.36, 30.5]);
  });

  it('RECALL-15 batches long topic JSON and merges items in pack order', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-15-'));
    const topics = [
      topic('Graphs', 1.36, 'g'.repeat(7000)),
      topic('Trees', 30.5, 't'.repeat(7000)),
    ];
    seed(dataDir, topics);
    const seen: string[] = [];
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        const user = messages[1]?.content ?? '';
        seen.push(user);
        const start = user.includes('"start": 1.36') ? 1.36 : 30.5;
        const title = start === 1.36 ? 'Graph' : 'Tree';
        return {
          finish_reason: 'stop',
          content: JSON.stringify({
            flashcards: [card(`${title}?`, start)],
            quizzes: [quiz(`${title} q`, start)],
          }),
        };
      },
    };
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
    expect(seen.length).toBe(2);
    expect(seen[0]).toContain('"title": "Graphs"');
    expect(seen[0]).not.toContain('"title": "Trees"');
    expect(seen[1]).toContain('"title": "Trees"');
    const pack = readPack(dataDir);
    expect(pack.flashcards.map((entry) => entry.prompt)).toEqual([
      'Graph?',
      'Tree?',
    ]);
    expect(pack.quizzes.map((entry) => entry.stem)).toEqual([
      'Graph q',
      'Tree q',
    ]);
  });

  it('RECALL-17 instructs the pack language_code', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-17-'));
    seed(dataDir, [topic('Graphs', 1.36)], 'pt');
    let system = '';
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        system = messages[0]?.content ?? '';
        return {
          finish_reason: 'stop',
          content: JSON.stringify({
            flashcards: [card('O que e um no?', 1.36)],
            quizzes: [quiz('O que liga nos?', 1.36)],
          }),
        };
      },
    };
    await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(system).toContain(
      'Write every field in the language with code `pt`.',
    );
  });

  it('RECALL-18 stores recall_model as the model used for that run', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-18-'));
    seed(dataDir, [topic('Graphs', 1.36)]);
    const llm: LlmClient = {
      complete: async () => ({
        finish_reason: 'stop',
        content: JSON.stringify({
          flashcards: [card('Graph?', 1.36)],
          quizzes: [quiz('Graph q', 1.36)],
        }),
      }),
    };
    await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(readPack(dataDir).recall_model).toBe('test-model');
  });
});
