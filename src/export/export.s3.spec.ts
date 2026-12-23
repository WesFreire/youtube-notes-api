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
import { ExportService } from './export.service';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function pack(overrides: Record<string, unknown> = {}) {
  return {
    video_id: VIDEO_ID,
    title: 'Intro to Graphs',
    source_url: WATCH_URL,
    language_code: 'en',
    summary: 'Graphs intro.',
    takeaways: ['Use graphs.'],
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
    flashcards: [{ prompt: 'What is a node?', answer: 'A vertex.', start: 1.36 }],
    quizzes: [
      {
        stem: 'What links nodes?',
        choices: ['Edges', 'Cycles', 'Roots'],
        correct_index: 0,
        explanation: 'Edges link nodes.',
        start: 1.36,
      },
    ],
    model: 'test-model',
    recall_model: 'test-model',
    ...overrides,
  };
}

function seed(
  dataDir: string,
  body: Record<string, unknown> | null = pack(),
  extras: Record<string, string> = {},
): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({
      video_id: VIDEO_ID,
      source_url: WATCH_URL,
      title: 'Intro to Graphs',
      channel: 'MIT OCW',
    }),
  );
  if (body !== null) {
    writeFileSync(join(dir, 'study_pack.json'), JSON.stringify(body));
  }
  for (const [name, content] of Object.entries(extras)) {
    writeFileSync(join(dir, name), content);
  }
}

describe('ExportService S3', () => {
  it('PDF-10 keeps the previous PDF when writing fails', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-10-'));
    seed(dataDir, pack(), { 'study.pdf': '%PDF-previous' });
    const store = new ArtifactStore(dataDir, {
      writeFile: async (path, data) => {
        if (String(path).includes('.tmp-study-')) {
          throw new Error('disk full');
        }
        writeFileSync(String(path), data as string);
      },
    });
    const result = await new ExportService(store).run(VIDEO_ID, true);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe('PDF export failed');
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'), 'utf8')).toBe(
      '%PDF-previous',
    );
  });

  it('PDF-11 fails when the pack is missing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-11-'));
    seed(dataDir, null);
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.error_message).toBe(
      `No study notes found for video ${VIDEO_ID}; run youtube-notes notes ${WATCH_URL} first`,
    );
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
  });

  it('PDF-12 fails when flashcards or quizzes are empty', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-12-'));
    seed(dataDir, pack({ flashcards: [], quizzes: [] }));
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.error_message).toBe(
      `No recall items found for video ${VIDEO_ID}; run youtube-notes recall ${WATCH_URL} first`,
    );
  });

  it('PDF-13 reuses an existing PDF without re-reading the pack', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-13-'));
    seed(dataDir, null, { 'study.pdf': '%PDF-cached' });
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.ok).toBe(true);
    expect(readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'), 'utf8')).toBe(
      '%PDF-cached',
    );
  });

  it('PDF-16 fails an invalid pack and writes no PDF', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-16-'));
    seed(dataDir, { video_id: VIDEO_ID, source_url: WATCH_URL, topics: [] });
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.error_message).toBe(
      `Study notes for video ${VIDEO_ID} are invalid; run youtube-notes notes ${WATCH_URL} --force`,
    );
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
  });

  it('PDF-17 fails closed when pack bytes change before publish', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-17-'));
    seed(dataDir);
    const store = new ArtifactStore(dataDir);
    const original = store.publishPdf.bind(store);
    store.publishPdf = async (videoId, pdfBytes, packBytes) => {
      writeFileSync(
        join(dataDir, VIDEO_ID, 'study_pack.json'),
        `${JSON.stringify(pack({ title: 'Changed' }))}\n`,
      );
      return original(videoId, pdfBytes, packBytes);
    };
    const result = await new ExportService(store).run(VIDEO_ID, false);
    expect(result.ok).toBe(false);
    expect(result.error_message).toBe('PDF export failed');
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
  });

  it('PDF-18 replaces study.pdf when refresh is true', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-18-'));
    seed(dataDir, pack(), { 'study.pdf': '%PDF-old' });
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      true,
    );
    expect(result.ok).toBe(true);
    const pdf = readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.toString()).not.toBe('%PDF-old');
  });

  it('PDF-19 maps publish failure to PDF export failed', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-19-'));
    seed(dataDir);
    const store = new ArtifactStore(dataDir, {
      writeFile: async () => {
        throw new Error('disk full');
      },
    });
    const result = await new ExportService(store).run(VIDEO_ID, false);
    expect(result.error_message).toBe('PDF export failed');
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(false);
  });
});
