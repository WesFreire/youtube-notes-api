import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { LLM_CLIENT, type LlmClient, type LlmMessage } from '../src/llm/llm-client';
import {
  CAPTION_CLIENT,
  type CaptionClient,
} from '../src/youtube/caption-client';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../src/youtube/metadata-client';
import { SqliteIndex } from '../src/storage/sqlite';
import {
  authed,
  createAuthedUser,
  userArtifactDir,
} from './auth-env';

const VIDEO_A = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_A}`;
const LEGACY_ID = 'Yocja_N5s1I';

function fakes(delayMs = 0): {
  captions: CaptionClient;
  metadata: MetadataClient;
  llm: LlmClient;
} {
  return {
    captions: {
      listTracks: async () => {
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        return [
          { language: 'English', language_code: 'en', is_generated: false },
        ];
      },
      fetchTrack: async (videoId) => ({
        video_id: videoId,
        language: 'English',
        language_code: 'en',
        is_generated: false,
        snippets: [{ text: 'Graphs are nodes.', start: 1.36, duration: 2 }],
      }),
    },
    metadata: {
      fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
    },
    llm: {
      complete: async (messages: LlmMessage[]) => {
        const user = messages[1]?.content ?? '';
        if (user.includes('summary')) {
          return {
            finish_reason: 'stop',
            content: JSON.stringify({
              summary: 'Graphs intro.',
              takeaways: ['Use graphs.'],
            }),
          };
        }
        if (user.includes('flashcards') || user.includes('quiz')) {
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
    },
  };
}

async function waitForJob(
  app: INestApplication,
  token: string,
  jobId: string,
): Promise<string> {
  for (let i = 0; i < 80; i += 1) {
    const response = await authed(app, token).get(`/v1/jobs/${jobId}`);
    const status = (response.body.job as { status: string }).status;
    if (status === 'succeeded' || status === 'failed') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job did not finish');
}

async function boot(options: {
  dataDir?: string;
  delayMs?: number;
} = {}): Promise<{
  app: INestApplication;
  dataDir: string;
}> {
  const dataDir =
    options.dataDir ?? mkdtempSync(join(tmpdir(), 'auth-iso-'));
  const { captions, metadata, llm } = fakes(options.delayMs ?? 0);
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
    .useValue(metadata)
    .overrideProvider(LLM_CLIENT)
    .useValue(llm)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, dataDir };
}

describe('auth isolation', () => {
  it('AUTH-33 AUTH-37 AUTH-57 write owned artifacts and keep jobs.user_id', async () => {
    const { app, dataDir } = await boot();
    const user = await createAuthedUser(app, 'owner@example.com');
    const submitted = await authed(app, user.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(submitted.status).toBe(202);
    const status = await waitForJob(app, user.token, submitted.body.job.id as string);
    expect(status).toBe('succeeded');
    const dir = userArtifactDir(dataDir, user.user.id, VIDEO_A);
    expect(existsSync(join(dir, 'study.pdf'))).toBe(true);
    expect(existsSync(join(dataDir, VIDEO_A, 'study.pdf'))).toBe(false);
    const notes = await authed(app, user.token).get(
      `/v1/videos/${VIDEO_A}/notes`,
    );
    const recall = await authed(app, user.token).get(
      `/v1/videos/${VIDEO_A}/recall`,
    );
    const pdf = await authed(app, user.token).get(`/v1/videos/${VIDEO_A}/pdf`);
    expect(notes.status).toBe(200);
    expect(recall.status).toBe(200);
    expect(pdf.status).toBe(200);
    const sqlite = new SqliteIndex(dataDir);
    const job = sqlite.db
      .prepare('SELECT user_id FROM jobs WHERE id = ?')
      .get(submitted.body.job.id as string) as { user_id: string };
    expect(job.user_id).toBe(user.user.id);
    sqlite.close();
    await app.close();
  });

  it('AUTH-34 returns a cache hit for the same user and AUTH-35 starts a separate job for another user', async () => {
    const { app, dataDir } = await boot();
    const userA = await createAuthedUser(app, 'cache-a@example.com');
    const userB = await createAuthedUser(app, 'cache-b@example.com');
    const first = await authed(app, userA.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, userA.token, first.body.job.id as string);
    const hit = await authed(app, userA.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(hit.status).toBe(200);
    expect(hit.body.video.video_id).toBe(VIDEO_A);
    const other = await authed(app, userB.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(other.status).toBe(202);
    expect(other.body.job.id).not.toBe(first.body.job.id);
    const status = await waitForJob(
      app,
      userB.token,
      other.body.job.id as string,
    );
    expect(status).toBe('succeeded');
    expect(
      existsSync(join(userArtifactDir(dataDir, userA.user.id, VIDEO_A), 'study.pdf')),
    ).toBe(true);
    expect(
      existsSync(join(userArtifactDir(dataDir, userB.user.id, VIDEO_A), 'study.pdf')),
    ).toBe(true);
    const notesB = await authed(app, userB.token).get(
      `/v1/videos/${VIDEO_A}/notes`,
    );
    expect(notesB.status).toBe(200);
    await app.close();
  });

  it('AUTH-36 lets user B run the same YouTube id while user A is processing', async () => {
    const { app } = await boot({ delayMs: 400 });
    const userA = await createAuthedUser(app, 'run-a@example.com');
    const userB = await createAuthedUser(app, 'run-b@example.com');
    const first = await authed(app, userA.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(first.status).toBe(202);
    const second = await authed(app, userB.token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(second.status).toBe(202);
    expect(second.body.job.id).not.toBe(first.body.job.id);
    expect(await waitForJob(app, userA.token, first.body.job.id as string)).toBe(
      'succeeded',
    );
    expect(
      await waitForJob(app, userB.token, second.body.job.id as string),
    ).toBe('succeeded');
    await app.close();
  });

  it('AUTH-39 does not attach leftover DATA_DIR/<video_id>/ directories', async () => {
    const { app, dataDir } = await boot();
    const user = await createAuthedUser(app, 'leftover@example.com');
    mkdirSync(join(dataDir, 'bbbbbbbbbbb'), { recursive: true });
    writeFileSync(
      join(dataDir, 'bbbbbbbbbbb', 'transcript.json'),
      JSON.stringify({
        video_id: 'bbbbbbbbbbb',
        language: 'English',
        language_code: 'en',
        is_generated: false,
        snippets: [{ text: 'Hi', start: 0, duration: 1 }],
      }),
    );
    const listed = await authed(app, user.token).get('/v1/videos');
    expect(listed.status).toBe(200);
    expect(listed.body.items).toEqual([]);
    const missing = await authed(app, user.token).get(
      '/v1/videos/bbbbbbbbbbb',
    );
    expect(missing.status).toBe(404);
    await app.close();
  });

  it('AUTH-42 AUTH-43 hide legacy NULL rows and do not assign them on register', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'auth-legacy-'));
    const sqlite = new SqliteIndex(dataDir);
    sqlite.db
      .prepare(
        `INSERT INTO videos (user_id, video_id, source_url, status, updated_at)
         VALUES (NULL, ?, ?, 'ready', ?)`,
      )
      .run(
        LEGACY_ID,
        `https://www.youtube.com/watch?v=${LEGACY_ID}`,
        new Date().toISOString(),
      );
    sqlite.db
      .prepare(
        `INSERT INTO jobs (
          id, user_id, video_id, source_url, status, stage, completed_stages,
          refresh, language, effective_language, refresh_stage, error, warnings,
          created_at, updated_at
        ) VALUES ('job_legacy', NULL, ?, ?, 'succeeded', NULL, '[]', 0, NULL, NULL, NULL, NULL, '[]', ?, ?)`,
      )
      .run(
        LEGACY_ID,
        `https://www.youtube.com/watch?v=${LEGACY_ID}`,
        new Date().toISOString(),
        new Date().toISOString(),
      );
    sqlite.close();
    mkdirSync(join(dataDir, LEGACY_ID), { recursive: true });
    writeFileSync(join(dataDir, LEGACY_ID, 'study.pdf'), 'legacy');
    const { app } = await boot({ dataDir });
    const user = await createAuthedUser(app, 'first@example.com');
    const listed = await authed(app, user.token).get('/v1/videos');
    expect(listed.body.items).toEqual([]);
    const video = await authed(app, user.token).get(`/v1/videos/${LEGACY_ID}`);
    expect(video.status).toBe(404);
    const job = await authed(app, user.token).get('/v1/jobs/job_legacy');
    expect(job.status).toBe(404);
    const pdf = await authed(app, user.token).get(`/v1/videos/${LEGACY_ID}/pdf`);
    expect(pdf.status).toBe(404);
    expect(existsSync(join(dataDir, LEGACY_ID, 'study.pdf'))).toBe(true);
    const after = new SqliteIndex(dataDir);
    const row = after.db
      .prepare('SELECT user_id FROM videos WHERE video_id = ?')
      .get(LEGACY_ID) as { user_id: string | null };
    expect(row.user_id).toBeNull();
    after.close();
    await app.close();
  });
});
