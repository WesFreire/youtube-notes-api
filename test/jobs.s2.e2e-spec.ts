import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { authed, createAuthedUser, userArtifactDir } from './auth-env';
import { LLM_CLIENT, type LlmClient, type LlmMessage } from '../src/llm/llm-client';
import {
  CAPTION_CLIENT,
  type CaptionClient,
} from '../src/youtube/caption-client';
import {
  METADATA_CLIENT,
  type MetadataClient,
} from '../src/youtube/metadata-client';
import { LlmFailed } from '../src/llm/llm-errors';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function fakeCaptions(delayMs = 0): CaptionClient {
  return {
    listTracks: async () => {
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      return [{ language: 'English', language_code: 'en', is_generated: false }];
    },
    fetchTrack: async (videoId) => ({
      video_id: videoId,
      language: 'English',
      language_code: 'en',
      is_generated: false,
      snippets: [{ text: 'Graphs are nodes.', start: 1.36, duration: 2 }],
    }),
  };
}

function fakeMetadata(): MetadataClient {
  return {
    fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
  };
}

function fakeLlm(failOnce = false): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async (messages: LlmMessage[]) => {
      llm.calls += 1;
      if (failOnce && llm.calls === 1) {
        throw new LlmFailed('boom');
      }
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
  return llm;
}

async function waitForJob(
  app: INestApplication,
  token: string,
  jobId: string,
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 80; i += 1) {
    const response = await authed(app, token).get(`/v1/jobs/${jobId}`);
    const job = response.body.job as { status: string };
    if (job.status === 'succeeded' || job.status === 'failed') {
      return response.body.job as Record<string, unknown>;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job did not finish');
}

async function boot(options: {
  delayMs?: number;
  failOnce?: boolean;
  model?: string;
} = {}): Promise<{
  app: INestApplication;
  dataDir: string;
  llm: LlmClient & { calls: number };
  token: string;
  userId: string;
}> {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s2-'));
  const llm = fakeLlm(options.failOnce === true);
  const config = loadConfig({
    PORT: '3000',
    DATA_DIR: dataDir,
      AUTH_JWT_SECRET: 'test-jwt-secret-must-be-32chars!',
    YOUTUBE_NOTES_MODEL: options.model ?? 'test-model',
    OPENAI_API_KEY: 'k',
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  })
    .overrideProvider(CAPTION_CLIENT)
    .useValue(fakeCaptions(options.delayMs ?? 0))
    .overrideProvider(METADATA_CLIENT)
    .useValue(fakeMetadata())
    .overrideProvider(LLM_CLIENT)
    .useValue(llm)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  const authedUser = await createAuthedUser(app);
  return {
    app,
    dataDir,
    llm,
    token: authedUser.token,
    userId: authedUser.user.id,
  };
}

describe('video jobs S2', () => {
  it('JOB-05 returns 200 and the ready video on a cache hit', async () => {
    const { app, llm, token } = await boot();
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, first.body.job.id as string);
    const calls = llm.calls;
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(second.status).toBe(200);
    expect(second.body.video.video_id).toBe(VIDEO_ID);
    expect(second.body.video.status).toBe('ready');
    expect(second.body.job).toBeUndefined();
    expect(llm.calls).toBe(calls);
    await app.close();
  });

  it('JOB-06 returns the existing job when the same language is already in flight', async () => {
    const { app, token } = await boot({ delayMs: 400 });
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(second.status).toBe(202);
    expect(second.body.job.id).toBe(first.body.job.id);
    await waitForJob(app, token, first.body.job.id as string);
    await app.close();
  });

  it('JOB-07 rejects an invalid URL with 400', async () => {
    const { app, token } = await boot();
    const response = await authed(app, token)
      .post('/v1/videos')
      .send({ url: 'https://example.com/watch?v=nope' });
    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe('Invalid YouTube video URL');
    await app.close();
  });

  it('JOB-08 lists reconciled videos newest first', async () => {
    const { app, dataDir, token, userId } = await boot();
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, first.body.job.id as string);
    mkdirSync(join(dataDir, 'users', userId, 'bbbbbbbbbbb'), { recursive: true });
    writeFileSync(
      join(dataDir, 'users', userId, 'bbbbbbbbbbb', 'transcript.json'),
      JSON.stringify({
        video_id: 'bbbbbbbbbbb',
        language: 'English',
        language_code: 'en',
        is_generated: false,
        snippets: [{ text: 'Hi', start: 0, duration: 1 }],
      }),
    );
    const listed = await authed(app, token).get('/v1/videos?limit=20&offset=0');
    expect(listed.status).toBe(200);
    expect(listed.body.total).toBeGreaterThanOrEqual(2);
    expect(listed.body.items[0].updated_at > listed.body.items[1].updated_at).toBe(
      true,
    );
    expect(listed.body.items[0].video_id).toBe('bbbbbbbbbbb');
    expect(
      listed.body.items.some(
        (item: { video_id: string }) => item.video_id === 'bbbbbbbbbbb',
      ),
    ).toBe(true);
    await app.close();
  });

  it('JOB-12 returns 404 for an unknown video id', async () => {
    const { app, token } = await boot();
    const response = await authed(app, token).get(
      '/v1/videos/zzzzzzzzzzz',
    );
    expect(response.status).toBe(404);
    await app.close();
  });

  it('JOB-13 returns 400 for a malformed video id', async () => {
    const { app, token } = await boot();
    const response = await authed(app, token).get('/v1/videos/short');
    expect(response.status).toBe(400);
    await app.close();
  });

  it('JOB-22 returns 409 when an in-flight job has a different language', async () => {
    const { app, token } = await boot({ delayMs: 400 });
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, language: 'en', refresh: false });
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, language: 'pt', refresh: false });
    expect(second.status).toBe(409);
    await waitForJob(app, token, first.body.job.id as string);
    await app.close();
  });

  it('JOB-27 enqueues a job when the set language differs from the stored language', async () => {
    const { app, token } = await boot();
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, first.body.job.id as string);
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, language: 'pt', refresh: false });
    expect(second.status).toBe(202);
    expect(second.body.job.id).not.toBe(first.body.job.id);
    await app.close();
  });

  it('JOB-28 enqueues a job when the pack model differs from YOUTUBE_NOTES_MODEL', async () => {
    const { app, dataDir, token, userId } = await boot();
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, first.body.job.id as string);
    const packPath = join(userArtifactDir(dataDir, userId, VIDEO_ID), 'study_pack.json');
    const pack = JSON.parse(readFileSync(packPath, 'utf8')) as {
      model: string;
      recall_model: string;
    };
    pack.model = 'other-model';
    pack.recall_model = 'other-model';
    writeFileSync(packPath, `${JSON.stringify(pack, null, 2)}\n`);
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(second.status).toBe(202);
    await app.close();
  });

  it('JOB-34 resubmits a failed video and skips stages whose cache still matches', async () => {
    const { app, dataDir, llm, token, userId } = await boot({ failOnce: true });
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const failed = await waitForJob(app, token, first.body.job.id as string);
    expect(failed.status).toBe('failed');
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(second.status).toBe(202);
    const done = await waitForJob(app, token, second.body.job.id as string);
    expect(done.status).toBe('succeeded');
    expect(llm.calls).toBeGreaterThan(1);
    writeFileSync(
      join(userArtifactDir(dataDir, userId, VIDEO_ID), 'transcript.json'),
      '{bad',
    );
    const third = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, language: 'pt', refresh: false });
    expect(third.status).toBe(202);
    const invalid = await waitForJob(app, token, third.body.job.id as string);
    expect(invalid.status).toBe('failed');
    expect(String((invalid.error as { message?: string }).message)).toContain(
      'Stored files for video',
    );
    await app.close();
  });
});
