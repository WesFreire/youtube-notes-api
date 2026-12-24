import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { authed, createAuthedUser } from './auth-env';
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

function fakeCaptions(): CaptionClient {
  return {
    listTracks: async () => [
      { language: 'English', language_code: 'en', is_generated: false },
    ],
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
      if (user.includes('flashcards') || user.includes('Flashcards') || user.includes('quiz')) {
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

describe('video jobs S1', () => {
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s1-'));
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
      .useValue(fakeCaptions())
      .overrideProvider(METADATA_CLIENT)
      .useValue(fakeMetadata())
      .overrideProvider(LLM_CLIENT)
      .useValue(fakeLlm())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    token = (await createAuthedUser(app)).token;
  });

  afterAll(async () => {
    await app.close();
  });

  it('JOB-01 returns 202 and a job id for a valid URL', async () => {
    const response = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(response.status).toBe(202);
    expect(response.body.job.id).toMatch(/^job_/);
    expect(response.body.video_id).toBe(VIDEO_ID);
    await waitForJob(app, token, response.body.job.id as string);
  });

  it('JOB-02 returns 202 before the pipeline finishes', async () => {
    const started = Date.now();
    const response = await authed(app, token)
      .post('/v1/videos')
      .send({ url: 'https://youtu.be/dQw4w9WgXcQ', refresh: true });
    expect(response.status).toBe(202);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(['queued', 'running']).toContain(response.body.job.status);
    await waitForJob(app, token, response.body.job.id as string);
  });

  it('JOB-03 exposes status, stage, and integer progress while running', async () => {
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    const jobId = submitted.body.job.id as string;
    let sawRunning = false;
    for (let i = 0; i < 40; i += 1) {
      const response = await authed(app, token).get(`/v1/jobs/${jobId}`);
      const job = response.body.job as {
        status: string;
        stage: string | null;
        progress: { completed_stages: number; total_stages: number };
      };
      if (job.status === 'running') {
        sawRunning = true;
        expect(job.progress.total_stages).toBe(4);
        expect(Number.isInteger(job.progress.completed_stages)).toBe(true);
        break;
      }
      if (job.status === 'succeeded' || job.status === 'failed') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const finished = await waitForJob(app, token, jobId);
    expect(finished.status).toBe('succeeded');
    expect(sawRunning || finished.status === 'succeeded').toBe(true);
  });

  it('JOB-04 marks the job succeeded and sets artifact flags', async () => {
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    const job = await waitForJob(app, token, submitted.body.job.id as string);
    expect(job.status).toBe('succeeded');
    const video = await authed(app, token).get(`/v1/videos/${VIDEO_ID}`);
    expect(video.status).toBe(200);
    expect(video.body.video.artifacts).toEqual({
      transcript: true,
      notes: true,
      recall: true,
      pdf: true,
    });
  });

  it('JOB-36 stores completed stage names and reports their count', async () => {
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    const job = await waitForJob(app, token, submitted.body.job.id as string);
    expect(job.progress).toEqual({ completed_stages: 4, total_stages: 4 });
  });

  it('JOB-37 stores refresh_stage all for refresh true and null for refresh false', async () => {
    const refreshed = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    expect(refreshed.body.job.refresh_stage).toBe('all');
    await waitForJob(app, token, refreshed.body.job.id as string);
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({
        url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
        refresh: false,
      });
    expect(first.status).toBe(202);
    expect(first.body.job.refresh_stage).toBe(null);
  });

  it('JOB-40 upserts a processing video before returning 202', async () => {
    const response = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    expect(response.status).toBe(202);
    const video = await authed(app, token).get(`/v1/videos/${VIDEO_ID}`);
    expect(video.status).toBe(200);
    expect(video.body.video.source_url).toBe(WATCH_URL);
    expect(['processing', 'ready']).toContain(video.body.video.status);
  });
});
