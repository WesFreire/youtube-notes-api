import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { signAccessToken } from '../src/auth/jwt';
import { TEST_JWT_SECRET, authed, createAuthedUser } from './auth-env';
import { LLM_CLIENT, type LlmClient, type LlmMessage } from '../src/llm/llm-client';
import {
  CAPTION_CLIENT,
  type CaptionClient,
} from '../src/youtube/caption-client';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../src/youtube/metadata-client';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function fakeCaptions(delayMs = 0): CaptionClient & { lists: number } {
  const client = {
    lists: 0,
    listTracks: async () => {
      client.lists += 1;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      return [{ language: 'English', language_code: 'en', is_generated: false }];
    },
    fetchTrack: async (videoId: string) => ({
      video_id: videoId,
      language: 'English',
      language_code: 'en',
      is_generated: false,
      snippets: [{ text: 'Graphs are nodes.', start: 1.36, duration: 2 }],
    }),
  };
  return client;
}

function fakeLlm(): LlmClient {
  return {
    complete: async (messages: LlmMessage[]) => {
      const user = messages[1]?.content ?? '';
      if (user.includes('Write a summary') || user.includes('summary')) {
        return {
          finish_reason: 'stop',
          content: JSON.stringify({
            summary: 'Graphs intro.',
            takeaways: ['Use graphs.'],
          }),
        };
      }
      if (
        user.includes('flashcards') ||
        user.includes('Flashcards') ||
        user.includes('quiz')
      ) {
        return {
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
        };
      }
      return {
        finish_reason: 'stop',
        content: JSON.stringify({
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
        }),
      };
    },
  };
}

async function waitForJob(app: INestApplication, token: string, jobId: string): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    const response = await authed(app, token).get(`/v1/jobs/${jobId}`);
    const status = (response.body.job as { status: string }).status;
    if (status === 'succeeded' || status === 'failed') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job did not finish');
}

async function boot(
  dataDir: string,
  captions = fakeCaptions(),
): Promise<{ app: INestApplication; token: string; userId: string }> {
  const config = loadConfig({
    PORT: '3000',
    DATA_DIR: dataDir,
      AUTH_JWT_SECRET: 'test-jwt-secret-must-be-32chars!',
    YOUTUBE_NOTES_MODEL: 'test-model',
    OPENAI_API_KEY: 'k',
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  })
    .overrideProvider(CAPTION_CLIENT)
    .useValue(captions)
    .overrideProvider(METADATA_CLIENT)
    .useValue({
      fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
    } satisfies MetadataClient)
    .overrideProvider(LLM_CLIENT)
    .useValue(fakeLlm())
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  let token: string;
  let userId: string;
  try {
    const authedUser = await createAuthedUser(app);
    token = authedUser.token;
    userId = authedUser.user.id;
  } catch {
    token = signAccessToken('usr_unavailable', TEST_JWT_SECRET);
    userId = 'usr_unavailable';
  }
  return { app, token, userId };
}

describe('video jobs S5', () => {
  it('JOB-20 requeues a job left running by a previous crash', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-20-'));
    const { app: first, token } = await boot(dataDir);
    const submitted = await authed(first, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(first, token, submitted.body.job.id as string);
    await first.close();
    const db = new Database(join(dataDir, 'youtube-notes.sqlite'));
    db.prepare(`UPDATE jobs SET status = 'running' WHERE id = ?`).run(
      submitted.body.job.id,
    );
    db.close();
    const { app: second, token: token2 } = await boot(dataDir);
    await waitForJob(second, token2, submitted.body.job.id as string);
    const job = await authed(second, token).get(
      `/v1/jobs/${submitted.body.job.id}`,
    );
    expect(['queued', 'running', 'succeeded']).toContain(job.body.job.status);
    await second.close();
  });

  it('JOB-24 resumes at the first incomplete stage and does not refresh a completed stage', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-24-'));
    const captions = fakeCaptions();
    const { app: first, token } = await boot(dataDir, captions);
    const submitted = await authed(first, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(first, token, submitted.body.job.id as string);
    await first.close();
    const listsAfterFirst = captions.lists;
    const db = new Database(join(dataDir, 'youtube-notes.sqlite'));
    db.prepare(
      `UPDATE jobs SET status = 'running', completed_stages = ?, stage = 'recall' WHERE id = ?`,
    ).run(JSON.stringify(['ingest', 'notes']), submitted.body.job.id);
    db.close();
    const resumedCaptions = fakeCaptions();
    const { app: second, token: token2 } = await boot(dataDir, resumedCaptions);
    await waitForJob(second, token2, submitted.body.job.id as string);
    expect(resumedCaptions.lists).toBe(0);
    expect(listsAfterFirst).toBeGreaterThan(0);
    await second.close();
  });

  it('JOB-25 keeps a video processing while a job is active and ready only after artifacts validate', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-25-'));
    const { app, token } = await boot(dataDir, fakeCaptions(400));
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const during = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}`,
    );
    expect(during.body.video.status).toBe('processing');
    await waitForJob(app, token, submitted.body.job.id as string);
    const after = await authed(app, token).get(`/v1/videos/${VIDEO_ID}`);
    expect(after.body.video.status).toBe('ready');
    await app.close();
  });

  it('JOB-26 restores a video row from the artifact directory after a crash', async () => {
    const sourceDir = mkdtempSync(join(tmpdir(), 'jobs-s5-26-src-'));
    const { app: first, token } = await boot(sourceDir);
    const submitted = await authed(first, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(first, token, submitted.body.job.id as string);
    await first.close();
    const db = new Database(join(sourceDir, 'youtube-notes.sqlite'));
    db.prepare('DELETE FROM videos').run();
    db.close();
    const { app: second, token: token2 } = await boot(sourceDir);
    const video = await authed(second, token2).get(
      `/v1/videos/${VIDEO_ID}`,
    );
    expect(video.status).toBe(200);
    expect(video.body.video.artifacts.pdf).toBe(true);
    await second.close();
  });

  it('JOB-30 returns 503 from ready when SQLite cannot open', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-30-'));
    mkdirSync(join(dataDir, 'youtube-notes.sqlite'));
    const { app, token } = await boot(dataDir);
    const response = await authed(app, token).get('/health/ready');
    expect(response.status).toBe(503);
    await app.close();
  });

  it('JOB-35 writes artifact flags and completed stage names together', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-35-'));
    const { app, token } = await boot(dataDir);
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, submitted.body.job.id as string);
    const db = new Database(join(dataDir, 'youtube-notes.sqlite'));
    const job = db
      .prepare('SELECT completed_stages FROM jobs WHERE id = ?')
      .get(submitted.body.job.id) as { completed_stages: string };
    const video = db
      .prepare(
        'SELECT artifact_transcript, artifact_notes, artifact_recall, artifact_pdf FROM videos WHERE video_id = ?',
      )
      .get(VIDEO_ID) as {
      artifact_transcript: number;
      artifact_notes: number;
      artifact_recall: number;
      artifact_pdf: number;
    };
    db.close();
    expect(JSON.parse(job.completed_stages)).toEqual([
      'ingest',
      'notes',
      'recall',
      'export',
    ]);
    expect(video).toEqual({
      artifact_transcript: 1,
      artifact_notes: 1,
      artifact_recall: 1,
      artifact_pdf: 1,
    });
    await app.close();
  });

  it('JOB-38 keeps a processing row without a directory while a job is active and deletes it otherwise', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s5-38-'));
    const { app, token } = await boot(dataDir, fakeCaptions(500));
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const during = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}`,
    );
    expect(during.status).toBe(200);
    expect(during.body.video.status).toBe('processing');
    await waitForJob(app, token, submitted.body.job.id as string);
    await app.close();

    const emptyDir = mkdtempSync(join(tmpdir(), 'jobs-s5-38-empty-'));
    const { app: dbApp, token: emptyToken } = await boot(emptyDir);
    const db = new Database(join(emptyDir, 'youtube-notes.sqlite'));
    db.prepare(
      `INSERT INTO videos (video_id, source_url, status, updated_at) VALUES (?, ?, 'incomplete', ?)`,
    ).run('ccccccccccc', WATCH_URL, new Date().toISOString());
    db.close();
    const missing = await authed(dbApp, emptyToken).get(
      '/v1/videos/ccccccccccc',
    );
    expect(missing.status).toBe(404);
    await dbApp.close();
  });
});
