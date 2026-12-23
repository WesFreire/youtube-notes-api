import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import { ExportService } from './export.service';
import { extractPdf, normalizeWhitespace } from './pdf.extract';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(dataDir: string, title: string, withMarkdown: boolean): void {
  const dir = join(dataDir, VIDEO_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'study_pack.json'),
    JSON.stringify({
      video_id: VIDEO_ID,
      title,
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
      model: 'test-model',
      recall_model: 'test-model',
    }),
  );
  if (withMarkdown) {
    writeFileSync(join(dir, 'notes.md'), '# Notes\n');
    writeFileSync(join(dir, 'recall.md'), '# Recall\n');
  }
}

describe('ExportService S4', () => {
  it.each([
    ['CJK', '量子力学 入門'],
    ['Hangul', '그래프 이론'],
    ['kana', 'グラフ理論'],
    ['emoji', 'Intro to AI 🤖 lecture'],
  ] as const)(
    'PDF-14 keeps a readable PDF when the title contains %s',
    async (_label, title) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'pdf-14-'));
      seed(dataDir, title, true);
      const result = await new ExportService(new ArtifactStore(dataDir)).run(
        VIDEO_ID,
        false,
      );
      expect(result.ok).toBe(true);
      const pdf = readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'));
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
      const extracted = await extractPdf(pdf);
      expect(extracted.pages).toBeGreaterThanOrEqual(1);
      expect(normalizeWhitespace(extracted.text)).toContain(
        normalizeWhitespace(title),
      );
    },
  );

  it('PDF-15 succeeds when Markdown files are missing', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-15-'));
    seed(dataDir, 'Intro to Graphs', false);
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.ok).toBe(true);
    expect(existsSync(join(dataDir, VIDEO_ID, 'study.pdf'))).toBe(true);
    expect(existsSync(join(dataDir, VIDEO_ID, 'notes.md'))).toBe(false);
    expect(existsSync(join(dataDir, VIDEO_ID, 'recall.md'))).toBe(false);
  });
});
