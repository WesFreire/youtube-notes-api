import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import type { LlmClient, LlmMessage } from '../llm/llm-client';
import {
  LlmAuthRejected,
  LlmFailed,
  LlmRateLimited,
  LlmTimeout,
  LlmUnreachable,
} from '../llm/llm-errors';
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

function validReply(start = 1.36) {
  return {
    finish_reason: 'stop',
    content: JSON.stringify({
      flashcards: [{ prompt: 'What is a node?', answer: 'A vertex.', start }],
      quizzes: [
        {
          stem: 'What links nodes?',
          choices: ['Edges', 'Cycles', 'Roots'],
          correct_index: 0,
          explanation: 'Edges link nodes.',
          start,
        },
      ],
    }),
  };
}

function seedPack(
  dataDir: string,
  topics: Topic[] = [topic('Graphs', 1.36)],
  extras: Record<string, string> = {},
): void {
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
      topics,
      flashcards: [],
      quizzes: [],
      model: 'test-model',
    }),
  );
  for (const [name, body] of Object.entries(extras)) {
    writeFileSync(join(dir, name), body);
  }
}

function unusedLlm(): LlmClient & { calls: number } {
  const llm = {
    calls: 0,
    complete: async () => {
      llm.calls += 1;
      throw new Error('LLM should not be called');
    },
  };
  return llm;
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

describe('RecallService S3', () => {
  it('RECALL-09 retries once with the validation error', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-09-'));
    seedPack(dataDir);
    const seen: string[] = [];
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        seen.push(messages.map((message) => message.content).join('\n'));
        if (seen.length === 1) {
          return { finish_reason: 'stop', content: 'not-json' };
        }
        return validReply();
      },
    };
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain('Your reply was invalid:');
    expect(seen[1]).toContain('not-json');
  });

  it('RECALL-10 fails after a second invalid reply and writes no new recall output', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-10-'));
    seedPack(dataDir);
    const before = readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'));
    const llm: LlmClient = {
      complete: async () => ({ finish_reason: 'length', content: '{}' }),
    };
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `The model returned invalid recall items for video ${VIDEO_ID}`,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toEqual(
      before,
    );
    expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
  });

  it('RECALL-11 fails when the pack is missing and makes no model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-11-'));
    mkdirSync(join(dataDir, VIDEO_ID), { recursive: true });
    writeFileSync(
      join(dataDir, VIDEO_ID, 'metadata.json'),
      JSON.stringify({
        video_id: VIDEO_ID,
        source_url: WATCH_URL,
        title: 'Intro to Graphs',
        channel: 'MIT OCW',
      }),
    );
    const llm = unusedLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.error_message).toBe(
      `No study notes found for video ${VIDEO_ID}; run youtube-notes notes ${WATCH_URL} first`,
    );
    expect(llm.calls).toBe(0);
  });

  it('RECALL-12 leaves transcript, metadata, and notes Markdown unchanged', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-12-'));
    seedPack(dataDir, [topic('Graphs', 1.36)], {
      'transcript.json': '{"video_id":"dQw4w9WgXcQ"}\n',
      'metadata.json': `{"source_url":"${WATCH_URL}"}\n`,
      'notes.md': '# Notes\n',
    });
    const before = {
      transcript: readFileSync(join(dataDir, VIDEO_ID, 'transcript.json')),
      metadata: readFileSync(join(dataDir, VIDEO_ID, 'metadata.json')),
      notes: readFileSync(join(dataDir, VIDEO_ID, 'notes.md')),
    };
    await new RecallService(
      { complete: async () => validReply() },
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'transcript.json'))).toEqual(
      before.transcript,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'metadata.json'))).toEqual(
      before.metadata,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'notes.md'))).toEqual(
      before.notes,
    );
  });

  it('RECALL-16 fails when a later batch stays invalid and writes nothing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-16-'));
    seedPack(dataDir, [
      topic('Graphs', 1.36, 'g'.repeat(7000)),
      topic('Trees', 30.5, 't'.repeat(7000)),
    ]);
    const before = readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'));
    let calls = 0;
    const llm: LlmClient = {
      complete: async (messages: LlmMessage[]) => {
        calls += 1;
        const user = messages[1]?.content ?? '';
        if (user.includes('"title": "Graphs"')) {
          return validReply(1.36);
        }
        return { finish_reason: 'stop', content: 'not-json' };
      },
    };
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe(
      `The model returned invalid recall items for video ${VIDEO_ID}`,
    );
    expect(calls).toBeGreaterThan(2);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toEqual(
      before,
    );
    expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
  });

  it('RECALL-20 fails an invalid pack and makes no model request', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-20-'));
    mkdirSync(join(dataDir, VIDEO_ID), { recursive: true });
    writeFileSync(
      join(dataDir, VIDEO_ID, 'study_pack.json'),
      JSON.stringify({
        video_id: VIDEO_ID,
        source_url: WATCH_URL,
        topics: [],
      }),
    );
    const llm = unusedLlm();
    const result = await new RecallService(
      llm,
      new ArtifactStore(dataDir),
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.error_message).toBe(
      `Study notes for video ${VIDEO_ID} are invalid; run youtube-notes notes ${WATCH_URL} --refresh`,
    );
    expect(llm.calls).toBe(0);
  });

  it('RECALL-22 restores the previous pack and recall.md after a failed write', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'recall-22-'));
    seedPack(dataDir, [topic('Graphs', 1.36)], {
      'recall.md': 'previous recall\n',
    });
    const beforePack = readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'));
    const beforeRecall = readFileSync(join(dataDir, VIDEO_ID, 'recall.md'));
    const store = new ArtifactStore(dataDir, {
      writeFile: async (path, data) => {
        if (String(path).includes('.tmp-recall-') && String(path).endsWith('.md')) {
          throw new Error('disk full');
        }
        writeFileSync(String(path), data as string);
      },
    });
    const result = await new RecallService(
      { complete: async () => validReply() },
      store,
      config(dataDir),
    ).run(VIDEO_ID, false);
    expect(result.ok).toBe(false);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toEqual(
      beforePack,
    );
    expect(readFileSync(join(dataDir, VIDEO_ID, 'recall.md'))).toEqual(
      beforeRecall,
    );
  });

  it.each([
    [new LlmAuthRejected(), 'The model provider rejected the API key'],
    [new LlmUnreachable(), 'Could not reach the model provider'],
    [new LlmTimeout(), 'The model provider timed out'],
    [new LlmRateLimited(), 'The model provider rate-limited the request'],
    [
      new LlmFailed('upstream exploded'),
      'The model provider returned an error: upstream exploded',
    ],
  ] as const)(
    'RECALL-25 maps provider failure to the CLI message',
    async (error, message) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'recall-25-'));
      seedPack(dataDir);
      const before = readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'));
      const result = await new RecallService(
        {
          complete: async () => {
            throw error;
          },
        },
        new ArtifactStore(dataDir),
        config(dataDir),
      ).run(VIDEO_ID, false);
      expect(result.error_message).toBe(message);
      expect(readFileSync(join(dataDir, VIDEO_ID, 'study_pack.json'))).toEqual(
        before,
      );
      expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
    },
  );
});
