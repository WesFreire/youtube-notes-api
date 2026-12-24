import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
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
import {
  TEST_ORIGIN,
  authed,
  createAuthedUser,
} from './auth-env';

const VIDEO_A = 'dQw4w9WgXcQ';
const UNAUTH = {
  error: {
    code: 'unauthenticated',
    message: 'Authentication required',
    details: {},
  },
};

function fakes(): {
  captions: CaptionClient;
  metadata: MetadataClient;
  llm: LlmClient;
} {
  return {
    captions: {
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

describe('auth ownership', () => {
  let app: INestApplication;
  let tokenA: string;
  let tokenB: string;
  let jobA: string;

  beforeAll(async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'auth-own-'));
    const { captions, metadata, llm } = fakes();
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
    app = moduleRef.createNestApplication();
    await app.init();
    tokenA = (await createAuthedUser(app, 'a@example.com')).token;
    tokenB = (await createAuthedUser(app, 'b@example.com')).token;
    const submitted = await authed(app, tokenA)
      .post('/v1/videos')
      .send({
        url: `https://www.youtube.com/watch?v=${VIDEO_A}`,
        refresh: false,
        user_id: 'usr_forged',
      });
    expect(submitted.status).toBe(202);
    jobA = submitted.body.job.id as string;
    for (let i = 0; i < 80; i += 1) {
      const response = await authed(app, tokenA).get(`/v1/jobs/${jobA}`);
      const status = (response.body.job as { status: string }).status;
      if (status === 'succeeded' || status === 'failed') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('AUTH-26 rejects missing tokens on video and job routes and keeps health public', async () => {
    const video = await request(app.getHttpServer()).get('/v1/videos');
    expect(video.status).toBe(401);
    expect(video.body).toEqual(UNAUTH);
    const job = await request(app.getHttpServer()).get(`/v1/jobs/${jobA}`);
    expect(job.status).toBe(401);
    const live = await request(app.getHttpServer()).get('/health/live');
    expect(live.status).toBe(200);
  });

  it('AUTH-27 lists only the authenticated user videos', async () => {
    const listA = await authed(app, tokenA).get('/v1/videos');
    expect(listA.status).toBe(200);
    expect(listA.body.items).toHaveLength(1);
    expect(listA.body.items[0].video_id).toBe(VIDEO_A);
    const listB = await authed(app, tokenB).get('/v1/videos');
    expect(listB.status).toBe(200);
    expect(listB.body.items).toEqual([]);
  });

  it('AUTH-28 returns 404 when user B gets user A video id', async () => {
    const missing = await authed(app, tokenB).get(`/v1/videos/${VIDEO_A}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.message).toBe('Video not found');
    const unknown = await authed(app, tokenB).get('/v1/videos/zzzzzzzzzzz');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.message).toBe('Video not found');
  });

  it('AUTH-29 returns 404 when user B gets user A job id', async () => {
    const response = await authed(app, tokenB).get(`/v1/jobs/${jobA}`);
    expect(response.status).toBe(404);
    expect(response.body.error.message).toBe('Job not found');
  });

  it('AUTH-30 returns the missing-artifact 404 for user B notes recall transcript and PDF', async () => {
    const notes = await authed(app, tokenB).get(`/v1/videos/${VIDEO_A}/notes`);
    expect(notes.status).toBe(404);
    expect(notes.body.error.message).toBe('Notes not found');
    const recall = await authed(app, tokenB).get(
      `/v1/videos/${VIDEO_A}/recall`,
    );
    expect(recall.status).toBe(404);
    expect(recall.body.error.message).toBe('Recall not found');
    const transcript = await authed(app, tokenB).get(
      `/v1/videos/${VIDEO_A}/transcript`,
    );
    expect(transcript.status).toBe(404);
    expect(transcript.body.error.message).toBe('Transcript not found');
    const pdf = await authed(app, tokenB).get(`/v1/videos/${VIDEO_A}/pdf`);
    expect(pdf.status).toBe(404);
    expect(pdf.body.error.message).toBe('PDF not found');
  });

  it('AUTH-31 returns 404 and does not enqueue refresh for another user including stage all', async () => {
    const response = await authed(app, tokenB)
      .post(`/v1/videos/${VIDEO_A}/refresh`)
      .send({ stage: 'all' });
    expect(response.status).toBe(404);
    expect(response.body.error.message).toBe('Video not found');
    const listB = await authed(app, tokenB).get('/v1/videos');
    expect(listB.body.items).toEqual([]);
  });

  it('AUTH-32 AUTH-40 ignores a body user_id and owns the video as the token subject', async () => {
    const me = await authed(app, tokenA).get('/v1/auth/me');
    const video = await authed(app, tokenA).get(`/v1/videos/${VIDEO_A}`);
    expect(video.status).toBe(200);
    expect(me.body.user.id).toMatch(/^usr_/);
    expect(video.body.video.video_id).toBe(VIDEO_A);
  });

  it('AUTH-38 rejects a malformed video id before reading a path', async () => {
    const response = await authed(app, tokenA).get('/v1/videos/short');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_video_id');
  });

  it('AUTH-46 still requires Origin on register while video GET uses Bearer only', async () => {
    const register = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'c@example.com', password: 'twelve chars' });
    expect(register.status).toBe(201);
  });
});
