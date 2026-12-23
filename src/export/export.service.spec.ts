import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import { ExportService } from './export.service';
import { extractPdf, normalizeWhitespace } from './pdf.extract';

const VIDEO_ID = 'dQw4w9WgXcQ';
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

function seed(dataDir: string): void {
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
      topics: [
        {
          title: 'Graphs',
          start: 1.36,
          explanation: 'Graphs are nodes and edges.',
          subtopics: [{ title: 'Edges', explanation: 'Edges link nodes.' }],
          definitions: [{ term: 'Node', definition: 'A vertex.' }],
          key_concepts: ['adjacency'],
          examples: ['A road map.'],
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
}

describe('ExportService S1', () => {
  it('PDF-01 reads study_pack.json when the run is not a cache hit', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-01-'));
    seed(dataDir);
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.ok).toBe(true);
  });

  it('PDF-02 writes DATA_DIR/<video_id>/study.pdf', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-02-'));
    seed(dataDir);
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    const pdf = readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('PDF-03 writes an A4 PDF', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-03-'));
    seed(dataDir);
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    const extracted = await extractPdf(
      readFileSync(join(dataDir, VIDEO_ID, 'study.pdf')),
    );
    expect(extracted.width).toBeCloseTo(595.28, 0);
    expect(extracted.height).toBeCloseTo(841.89, 0);
  });

  it('PDF-04 writes a readable PDF whose text includes the pack title', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-04-'));
    seed(dataDir);
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    const pdf = readFileSync(join(dataDir, VIDEO_ID, 'study.pdf'));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    const extracted = await extractPdf(pdf);
    expect(extracted.pages).toBeGreaterThanOrEqual(1);
    expect(normalizeWhitespace(extracted.text)).toContain(
      normalizeWhitespace('Intro to Graphs'),
    );
  });

  it('PDF-05 includes stored pack fields in extractable text', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-05-'));
    seed(dataDir);
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    const text = normalizeWhitespace(
      (await extractPdf(readFileSync(join(dataDir, VIDEO_ID, 'study.pdf')))).text,
    );
    for (const value of [
      'Intro to Graphs',
      WATCH_URL,
      'Graphs intro.',
      'Use graphs.',
      'Graphs',
      'Graphs are nodes and edges.',
      'Edges',
      'Edges link nodes.',
      'Node',
      'A vertex.',
      'adjacency',
      'A road map.',
      'What is a node?',
      'What links nodes?',
      'Edges',
      'A vertex.',
      'Edges link nodes.',
    ]) {
      expect(text).toContain(normalizeWhitespace(value));
    }
  });

  it('PDF-05 keeps stored CJK punctuation in extractable text', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-05-cjk-'));
    const dir = join(dataDir, VIDEO_ID);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'study_pack.json'),
      JSON.stringify({
        video_id: VIDEO_ID,
        title: '关于图的讲座',
        source_url: WATCH_URL,
        language_code: 'zh',
        summary: '图论摘要。',
        takeaways: ['使用图。'],
        topics: [
          {
            title: '图',
            start: 1.36,
            explanation: '节点和边。',
            subtopics: [],
            definitions: [],
            key_concepts: [],
            examples: [],
          },
        ],
        flashcards: [
          { prompt: '什么是图？', answer: '节点和边。', start: 1.36 },
        ],
        quizzes: [
          {
            stem: 'グラフとは？',
            choices: ['点と線', '円', '木'],
            correct_index: 0,
            explanation: '正解です。',
            start: 1.36,
          },
        ],
        model: 'test-model',
        recall_model: 'test-model',
      }),
    );
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    const text = normalizeWhitespace(
      (await extractPdf(readFileSync(join(dataDir, VIDEO_ID, 'study.pdf')))).text,
    );
    expect(text).toContain('节点和边。');
    expect(text).toContain('什么是图？');
    expect(text).toContain('グラフとは？');
  });
});
