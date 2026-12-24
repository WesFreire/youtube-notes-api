import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config/load-config';
import { signAccessToken } from '../src/auth/jwt';
import {
  TEST_JWT_SECRET,
  authed,
  createAuthedUser,
  userArtifactDir,
} from './auth-env';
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

async function boot(dataDir?: string): Promise<{
  app: INestApplication;
  dataDir: string;
  llm: LlmClient;
  token: string;
  userId: string;
}> {
  const dir = dataDir ?? mkdtempSync(join(tmpdir(), 'jobs-ver-'));
  const llm = fakeLlm();
  const config = loadConfig({
    PORT: '3000',
    DATA_DIR: dir,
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
    .useValue({
      fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
    } satisfies MetadataClient)
    .overrideProvider(LLM_CLIENT)
    .useValue(llm)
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
  return { app, dataDir: dir, llm, token, userId };
}

describe('video jobs verifier fixes', () => {
  it('JOB-08 keeps newest-first order after list reconcile', async () => {
    const { app, token } = await boot();
    const first = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, first.body.job.id as string);
    const second = await authed(app, token)
      .post('/v1/videos')
      .send({
        url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb',
        refresh: false,
      });
    await waitForJob(app, token, second.body.job.id as string);
    const listed = await authed(app, token).get('/v1/videos');
    expect(listed.body.items[0].video_id).toBe('bbbbbbbbbbb');
    expect(listed.body.items[0].updated_at > listed.body.items[1].updated_at).toBe(
      true,
    );
    await app.close();
  });

  it('JOB-19 returns 503 when SQLite cannot open on submit', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'jobs-ver-503-'));
    mkdirSync(join(dataDir, 'youtube-notes.sqlite'));
    const { app, token } = await boot(dataDir);
    const response = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('not_ready');
    await app.close();
  });

  it('JOB-19 rejects a non-boolean refresh and an empty language', async () => {
    const { app, token } = await boot();
    const refresh = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: 'true' });
    const language = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, language: '', refresh: false });
    expect(refresh.status).toBe(400);
    expect(refresh.body.error.code).toBe('validation_error');
    expect(language.status).toBe(400);
    expect(language.body.error.code).toBe('validation_error');
    await app.close();
  });

  it('JOB-19 returns 422 when notes refresh finds an invalid transcript', async () => {
    const { app, dataDir, token, userId } = await boot();
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, submitted.body.job.id as string);
    writeFileSync(
      join(userArtifactDir(dataDir, userId, VIDEO_ID), 'transcript.json'),
      '{not-json',
    );
    const refresh = await authed(app, token)
      .post(`/v1/videos/${VIDEO_ID}/refresh`)
      .send({ stage: 'notes' });
    expect(refresh.status).toBe(422);
    await app.close();
  });

  it('JOB-16 restores previous artifacts when a full refresh fails', async () => {
    const { app, dataDir, llm, token, userId } = await boot();
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    await waitForJob(app, token, submitted.body.job.id as string);
    const dir = userArtifactDir(dataDir, userId, VIDEO_ID);
    const beforePack = readFileSync(join(dir, 'study_pack.json'));
    const beforePdf = readFileSync(join(dir, 'study.pdf'));
    llm.complete = async () => {
      throw new LlmFailed('refresh exploded');
    };
    const refresh = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: true });
    await waitForJob(app, token, refresh.body.job.id as string);
    expect(existsSync(join(dir, 'study_pack.json'))).toBe(true);
    expect(existsSync(join(dir, 'study.pdf'))).toBe(true);
    expect(readFileSync(join(dir, 'study_pack.json'))).toEqual(beforePack);
    expect(readFileSync(join(dir, 'study.pdf'))).toEqual(beforePdf);
    await app.close();
  });
});
