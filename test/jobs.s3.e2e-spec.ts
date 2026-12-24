import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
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

async function boot(delayMs = 0): Promise<{
  app: INestApplication;
  dataDir: string;
  token: string;
  userId: string;
}> {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobs-s3-'));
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
    .useValue(fakeCaptions(delayMs))
    .overrideProvider(METADATA_CLIENT)
    .useValue({
      fetch: async () => ({ title: 'Intro to Graphs', channel: 'MIT OCW' }),
    } satisfies MetadataClient)
    .overrideProvider(LLM_CLIENT)
    .useValue(fakeLlm())
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  const authedUser = await createAuthedUser(app);
  return {
    app,
    dataDir,
    token: authedUser.token,
    userId: authedUser.user.id,
  };
}

async function readyVideo(
  app: INestApplication,
  token: string,
): Promise<void> {
  const submitted = await authed(app, token)
    .post('/v1/videos')
    .send({ url: WATCH_URL, refresh: false });
  await waitForJob(app, token, submitted.body.job.id as string);
}

describe('video jobs S3', () => {
  it('JOB-09 returns notes fields and Markdown when notes exist', async () => {
    const { app, token } = await boot();
    await readyVideo(app, token);
    const response = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/notes`,
    );
    expect(response.status).toBe(200);
    expect(response.body.study_pack.title).toBe('Intro to Graphs');
    expect(response.body.markdown).toContain('# Intro to Graphs');
    await app.close();
  });

  it('JOB-10 returns flashcards, quizzes, and Markdown when recall exists', async () => {
    const { app, token } = await boot();
    await readyVideo(app, token);
    const response = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/recall`,
    );
    expect(response.status).toBe(200);
    expect(response.body.flashcards.length).toBeGreaterThan(0);
    expect(response.body.quizzes.length).toBeGreaterThan(0);
    expect(response.body.markdown).toContain('## Answers');
    await app.close();
  });

  it('JOB-11 returns 409 while processing and 404 after a job ends without notes', async () => {
    const { app, token } = await boot(400);
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    const busy = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/notes`,
    );
    expect(busy.status).toBe(409);
    await waitForJob(app, token, submitted.body.job.id as string);
    const missing = await authed(app, token).get(
      '/v1/videos/zzzzzzzzzzz/notes',
    );
    expect(missing.status).toBe(404);
    await app.close();
  });

  it('JOB-14 returns application/pdf starting with %PDF', async () => {
    const { app, token } = await boot();
    await readyVideo(app, token);
    const response = await authed(app, token)
      .get(`/v1/videos/${VIDEO_ID}/pdf`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        res.on('end', () => {
          callback(null, Buffer.concat(chunks));
        });
      });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/pdf');
    expect((response.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    await app.close();
  });

  it('JOB-23 returns 409 for artifact GETs while a job is active', async () => {
    const { app, token } = await boot(400);
    const submitted = await authed(app, token)
      .post('/v1/videos')
      .send({ url: WATCH_URL, refresh: false });
    for (const path of [
      'transcript',
      'notes',
      'recall',
      'pdf',
      'notes.md',
      'recall.md',
    ]) {
      const response = await authed(app, token).get(
        `/v1/videos/${VIDEO_ID}/${path}`,
      );
      expect(response.status).toBe(409);
    }
    await waitForJob(app, token, submitted.body.job.id as string);
    await app.close();
  });

  it('JOB-33 repairs missing notes and recall Markdown from a valid pack', async () => {
    const { app, dataDir, token, userId } = await boot();
    await readyVideo(app, token);
    unlinkSync(join(userArtifactDir(dataDir, userId, VIDEO_ID), 'notes.md'));
    unlinkSync(join(userArtifactDir(dataDir, userId, VIDEO_ID), 'recall.md'));
    const notes = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/notes.md`,
    );
    const recall = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/recall.md`,
    );
    expect(notes.status).toBe(200);
    expect(recall.status).toBe(200);
    expect(
      existsSync(join(userArtifactDir(dataDir, userId, VIDEO_ID), 'notes.md')),
    ).toBe(true);
    expect(
      existsSync(join(userArtifactDir(dataDir, userId, VIDEO_ID), 'recall.md')),
    ).toBe(true);
    expect(notes.text).toContain('# Intro to Graphs');
    await app.close();
  });

  it('JOB-39 returns the published PDF, 422 for an unexportable pack, and 404 when recall is missing', async () => {
    const { app, dataDir, token, userId } = await boot();
    await readyVideo(app, token);
    const ok = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/pdf`,
    );
    expect(ok.status).toBe(200);

    unlinkSync(join(userArtifactDir(dataDir, userId, VIDEO_ID), 'study.pdf'));
    const packPath = join(
      userArtifactDir(dataDir, userId, VIDEO_ID),
      'study_pack.json',
    );
    const pack = JSON.parse(readFileSync(packPath, 'utf8')) as {
      flashcards: unknown[];
      quizzes: unknown[];
    };
    const saved = { ...pack };
    pack.flashcards = [];
    pack.quizzes = [];
    writeFileSync(packPath, `${JSON.stringify(pack, null, 2)}\n`);
    const missingRecall = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/pdf`,
    );
    expect(missingRecall.status).toBe(404);

    writeFileSync(packPath, '{bad');
    const invalid = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/pdf`,
    );
    expect(invalid.status).toBe(422);

    writeFileSync(packPath, `${JSON.stringify(saved, null, 2)}\n`);
    const noPdf = await authed(app, token).get(
      `/v1/videos/${VIDEO_ID}/pdf`,
    );
    expect(noPdf.status).toBe(422);
    await app.close();
  });
});
