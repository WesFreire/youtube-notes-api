import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArtifactStore } from '../storage/artifact.store';
import { ExportService } from './export.service';
import { extractPdf, normalizeWhitespace } from './pdf.extract';
import { ExportModule } from './export.module';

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
          subtopics: [],
          definitions: [],
          key_concepts: [],
          examples: [],
        },
        {
          title: 'Later',
          start: 3661,
          explanation: 'After one hour.',
          subtopics: [],
          definitions: [],
          key_concepts: [],
          examples: [],
        },
      ],
      flashcards: [
        { prompt: 'What is a node?', answer: 'A secret vertex.', start: 1.36 },
      ],
      quizzes: [
        {
          stem: 'What links nodes?',
          choices: ['Edges', 'Cycles', 'Roots'],
          correct_index: 0,
          explanation: 'Because edges connect them.',
          start: 3661,
        },
      ],
      model: 'test-model',
      recall_model: 'test-model',
    }),
  );
  writeFileSync(join(dir, 'transcript.json'), '{"keep":true}\n');
  writeFileSync(join(dir, 'metadata.json'), '{"keep":true}\n');
  writeFileSync(join(dir, 'notes.md'), '# Notes\n');
  writeFileSync(join(dir, 'recall.md'), '# Recall\n');
}

async function exportedText(dataDir: string): Promise<string> {
  await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
  return normalizeWhitespace(
    (await extractPdf(readFileSync(join(dataDir, VIDEO_ID, 'study.pdf')))).text,
  );
}

describe('ExportService S2', () => {
  it('PDF-06 keeps answers out of question sections', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-06-'));
    seed(dataDir);
    const text = await exportedText(dataDir);
    const questions = text.split('Answers')[0] ?? '';
    expect(questions).toContain('What is a node?');
    expect(questions).toContain('What links nodes?');
    expect(questions).not.toContain('A secret vertex.');
    expect(questions).not.toContain('Because edges connect them.');
    expect(text).toContain('A secret vertex.');
    expect(text).toContain('A. Edges');
    expect(text).toContain('Because edges connect them.');
  });

  it('PDF-07 writes CLI timestamps and youtu.be links', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-07-'));
    seed(dataDir);
    const text = await exportedText(dataDir);
    expect(text).toContain('0:01');
    expect(text).toContain('1:01:01');
    expect(text).toContain(`https://youtu.be/${VIDEO_ID}?t=1`);
    expect(text).toContain(`https://youtu.be/${VIDEO_ID}?t=3661`);
  });

  it('PDF-08 leaves pack, ingest files, and Markdown unchanged', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-08-'));
    seed(dataDir);
    const names = [
      'study_pack.json',
      'transcript.json',
      'metadata.json',
      'notes.md',
      'recall.md',
    ];
    const before = Object.fromEntries(
      names.map((name) => [
        name,
        readFileSync(join(dataDir, VIDEO_ID, name)),
      ]),
    );
    await new ExportService(new ArtifactStore(dataDir)).run(VIDEO_ID, false);
    for (const name of names) {
      expect(readFileSync(join(dataDir, VIDEO_ID, name))).toEqual(before[name]);
    }
  });

  it('PDF-09 makes no model request during export', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'pdf-09-'));
    seed(dataDir);
    const moduleImports = Reflect.getMetadata('imports', ExportModule) as unknown[];
    expect(
      moduleImports.some((entry) =>
        String((entry as { name?: string }).name ?? entry).includes('Llm'),
      ),
    ).toBe(false);
    const result = await new ExportService(new ArtifactStore(dataDir)).run(
      VIDEO_ID,
      false,
    );
    expect(result.ok).toBe(true);
  });
});
