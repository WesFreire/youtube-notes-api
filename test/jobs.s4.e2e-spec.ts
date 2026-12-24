import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { authed, createAuthedUser, userArtifactDir } from './auth-env';
import { LlmFailed } from '../src/llm/llm-errors';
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

function fakeCaptions(options: { delayMs?: number; generated?: boolean } = {}): CaptionClient {
  return {
    listTracks: async () => {
      if ((options.delayMs ?? 0) > 0) {
        await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      }
      return [
        {
          language: 'English',
          language_code: 'en',
          is_generated: options.generated === true,
        },
      ];
    },
    fetchTrack: async (videoId) => ({
      video_id: videoId,
      language: 'English',
      language_code: 'en',
      is_generated: options.generated === true,
      snippets: [{ text: 'Graphs are nodes.', start: 1.36, duration: 2 }],
    }),
  };
}

function fakeLlm(
  failAfter = Number.POSITIVE_INFINITY,
  delayMs = 0,
): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async (messages: LlmMessage[]) => {
      llm.calls += 1;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (llm.calls > failAfter) {
        throw new LlmFailed('refresh exploded');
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
  generated?: boolean;
  failAfter?: number;
  llmDelayMs?: number;
} = {}): Promise<{
  app: INestApplication;
  dataDir: string;
  llm: LlmClient & { calls: number };
  token: string;
  userId: string;
}> {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s4-'));
  const llm = fakeLlm(options.failAfter, options.llmDelayMs);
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
    .useValue(fakeCaptions(options))
    .overrideProvider(METADATA_CLIENT)
    .useValue({
      fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
    } satisfies MetadataClient)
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

async function ready(app: INestApplication, token: string): Promise<void> {
  const submitted = await authed(app, token)
    .post('/v1/videos')
    .send({ url: WATCH_URL, refresh: false });
  await waitForJob(app, token, submitted.body.job.id as string);
}

describe('video jobs S4', () => {
  it('JOB-15 regenerates notes and drops recall and PDF', async () => {
    const { app, dataDir, token, userId } = await boot();
    await ready(app, token);
    const refresh = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    expect(refresh.status).toBe(202);
    expect(refresh.body.job.refresh_stage).toBe('notes');
    const job = await waitForJob(app, token, refresh.body.job.id as string);
    expect(job.status).toBe('succeeded');
    const dir = userArtifactDir(dataDir, userId, VIDEO_ID);
    expect(existsSync(join(dir, 'study_pack.json'))).toBe(true);
    expect(existsSync(join(dir, 'recall.md'))).toBe(false);
    expect(existsSync(join(dir, 'study.pdf'))).toBe(false);
    await app.close();
  });

  it('JOB-16 keeps previous artifacts when a refresh job fails', async () => {
    const { app, dataDir, llm, token, userId } = await boot();
    await ready(app, token);
    const dir = userArtifactDir(dataDir, userId, VIDEO_ID);
    const beforePack = readFileSync(join(dir, 'study_pack.json'));
    const beforePdf = readFileSync(join(dir, 'study.pdf'));
    llm.complete = async () => {
      throw new LlmFailed('refresh exploded');
    };
    const refresh = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    const job = await waitForJob(app, token, refresh.body.job.id as string);
    expect(job.status).toBe('failed');
    expect(readFileSync(join(dir, 'study_pack.json'))).toEqual(beforePack);
    expect(readFileSync(join(dir, 'study.pdf'))).toEqual(beforePdf);
    await app.close();
  });

  it('JOB-17 marks the job failed with the CLI error message', async () => {
    const { app, token } = await boot({ failAfter: 0 });
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const job = await waitForJob(app, token, submitted.body.job.id as string);
    expect(job.status).toBe('failed');
    expect((job.error as { message: string }).message).toBe(
      'The model provider returned an error: refresh exploded',
    );
    expect((job.error as { code: string }).code).toBe('notes_failed');
    await app.close();
  });

  it('JOB-18 records the auto-generated captions warning', async () => {
    const { app, token } = await boot({ generated: true });
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const job = await waitForJob(app, token, submitted.body.job.id as string);
    expect(job.status).toBe('succeeded');
    expect(job.warnings).toContain(
      `Warning: captions for ${VIDEO_ID} are auto-generated`,
    );
    const video = await authed(app, token).get(`/v1/videos/${VIDEO_ID}`);
    expect(video.body.video.warnings).toContain(
      `Warning: captions for ${VIDEO_ID} are auto-generated`,
    );
    await app.close();
  });

  it('JOB-19 implements the contract list, transcript, markdown, and refresh paths', async () => {
    const { app, token } = await boot();
    await ready(app, token);
    const list = await authed(app, token).get('/v1/videos');
    const transcript = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/transcript`,
    );
    const notesMd = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/notes.md`,
    );
    const recallMd = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/recall.md`,
    );
    expect(list.status).toBe(200);
    expect(list.body.items[0].video_id).toBe(VIDEO_ID);
    expect(transcript.status).toBe(200);
    expect(transcript.body.transcript.video_id).toBe(VIDEO_ID);
    expect(notesMd.status).toBe(200);
    expect(recallMd.status).toBe(200);
    await app.close();
  });

  it('JOB-21 accepts refresh true and reruns ingest through export', async () => {
    const { app, token } = await boot();
    await ready(app, token);
    const refresh = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    expect(refresh.status).toBe(202);
    expect(refresh.body.job.refresh_stage).toBe('all');
    const job = await waitForJob(app, token, refresh.body.job.id as string);
    expect(job.status).toBe('succeeded');
    await app.close();
  });

  it('JOB-29 leaves the video incomplete after a notes refresh', async () => {
    const { app, token } = await boot();
    await ready(app, token);
    const refresh = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    await waitForJob(app, token, refresh.body.job.id as string);
    const video = await authed(app, token).get(`/v1/videos/${VIDEO_ID}`);
    expect(video.body.video.status).toBe('incomplete');
    expect(video.body.video.artifacts.pdf).toBe(false);
    await app.close();
  });

  it('JOB-31 returns the existing refresh job when stage and language match', async () => {
    const { app, token } = await boot({ llmDelayMs: 400 });
    await ready(app, token);
    const first = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    const second = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    expect(second.status).toBe(202);
    expect(second.body.job.id).toBe(first.body.job.id);
    await waitForJob(app, token, first.body.job.id as string);
    await app.close();
  });

  it('JOB-32 returns 409 when an in-flight refresh stage or language differs', async () => {
    const { app, token } = await boot({ llmDelayMs: 400 });
    await ready(app, token);
    const first = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    const second = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'recall' });
    expect(second.status).toBe(409);
    await waitForJob(app, token, first.body.job.id as string);
    await app.close();
  });
});
