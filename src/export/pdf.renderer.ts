import PDFDocument from 'pdfkit';
import { formatTime } from '../notes/markdown';
import type { StudyPack } from '../notes/models';
import { fontForCodePoint, fontPath } from './fonts';

type Doc = PDFKit.PDFDocument;

function videoUrl(pack: StudyPack, start: number): string {
  return `https://youtu.be/${pack.video_id}?t=${Math.trunc(start)}`;
}

function writeRuns(
  doc: Doc,
  text: string,
  size: number,
  bold: boolean,
  link?: string,
): void {
  const chars = [...text];
  if (chars.length === 0) {
    doc.text(' ', { continued: false });
    return;
  }
  let current = '';
  let currentFont = fontForCodePoint(chars[0]?.codePointAt(0) ?? 0, bold);
  const flush = (continued: boolean) => {
    doc.font(currentFont).fontSize(size);
    doc.text(current, {
      continued,
      link,
      underline: Boolean(link),
    });
  };
  for (const char of chars) {
    const font = fontForCodePoint(char.codePointAt(0) ?? 0, bold);
    if (font !== currentFont && current.length > 0) {
      flush(true);
      current = '';
      currentFont = font;
    }
    current += char;
  }
  flush(false);
}

function heading(doc: Doc, text: string, size = 13): void {
  doc.moveDown(0.4);
  writeRuns(doc, text, size, true);
  doc.moveDown(0.2);
}

export async function renderPdf(pack: StudyPack): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 51 });
  doc.registerFont('dejavu', fontPath('DejaVuSans.ttf'));
  doc.registerFont('dejavu-bold', fontPath('DejaVuSans-Bold.ttf'));
  doc.registerFont('noto-sc', fontPath('NotoSansSC.ttf'));
  doc.registerFont('noto-kr', fontPath('NotoSansKR.ttf'));
  doc.registerFont('noto-emoji', fontPath('NotoEmoji.ttf'));

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
  });

  writeRuns(doc, pack.title, 16, true);
  writeRuns(doc, pack.source_url, 9, false, pack.source_url);
  heading(doc, 'Summary');
  writeRuns(doc, pack.summary, 11, false);
  heading(doc, 'Key Takeaways');
  for (const takeaway of pack.takeaways) {
    writeRuns(doc, `- ${takeaway}`, 11, false);
  }
  for (const topic of pack.topics) {
    heading(doc, `${topic.title} ${formatTime(topic.start)}`);
    const url = videoUrl(pack, topic.start);
    writeRuns(doc, url, 9, false, url);
    writeRuns(doc, topic.explanation, 11, false);
    for (const sub of topic.subtopics) {
      writeRuns(doc, sub.title, 12, true);
      writeRuns(doc, sub.explanation, 11, false);
    }
    if (topic.definitions.length > 0) {
      writeRuns(doc, 'Definitions', 11, true);
      for (const definition of topic.definitions) {
        writeRuns(
          doc,
          `- ${definition.term}: ${definition.definition}`,
          11,
          false,
        );
      }
    }
    if (topic.key_concepts.length > 0) {
      writeRuns(doc, 'Key concepts', 11, true);
      for (const concept of topic.key_concepts) {
        writeRuns(doc, `- ${concept}`, 11, false);
      }
    }
    if (topic.examples.length > 0) {
      writeRuns(doc, 'Examples', 11, true);
      for (const example of topic.examples) {
        writeRuns(doc, `- ${example}`, 11, false);
      }
    }
  }
  heading(doc, 'Flashcards', 16);
  pack.flashcards.forEach((card, index) => {
    writeRuns(
      doc,
      `${index + 1}. ${card.prompt} ${formatTime(card.start)}`,
      11,
      false,
    );
    const url = videoUrl(pack, card.start);
    writeRuns(doc, url, 9, false, url);
  });
  heading(doc, 'Quiz', 16);
  pack.quizzes.forEach((quiz, index) => {
    writeRuns(
      doc,
      `${index + 1}. ${quiz.stem} ${formatTime(quiz.start)}`,
      11,
      false,
    );
    const url = videoUrl(pack, quiz.start);
    writeRuns(doc, url, 9, false, url);
    quiz.choices.forEach((choice, n) => {
      writeRuns(doc, `- ${String.fromCharCode(65 + n)}. ${choice}`, 11, false);
    });
  });
  heading(doc, 'Answers', 16);
  writeRuns(doc, 'Flashcards', 12, true);
  pack.flashcards.forEach((card, index) => {
    writeRuns(doc, `${index + 1}. ${card.answer}`, 11, false);
  });
  writeRuns(doc, 'Quiz', 12, true);
  pack.quizzes.forEach((quiz, index) => {
    const letter = String.fromCharCode(65 + quiz.correct_index);
    writeRuns(
      doc,
      `${index + 1}. ${letter}. ${quiz.choices[quiz.correct_index] ?? ''} — ${quiz.explanation}`,
      11,
      false,
    );
  });

  doc.end();
  return done;
}
