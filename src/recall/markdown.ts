import { formatTime } from '../notes/markdown';
import type { StudyPack } from '../notes/models';

function collapse(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ');
}

function question(text: string): string {
  return collapse(text)
    .replaceAll('\\', '\\\\')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]');
}

function link(pack: StudyPack, start: number): string {
  return `[${formatTime(start)}](https://youtu.be/${pack.video_id}?t=${Math.trunc(start)})`;
}

export function renderRecall(pack: StudyPack): string {
  const blocks = [
    `# ${collapse(pack.title)}`,
    `[${pack.source_url}](${pack.source_url})`,
    '## Flashcards',
    pack.flashcards
      .map((card, index) => `${index + 1}. ${question(card.prompt)} ${link(pack, card.start)}`)
      .join('\n'),
    '## Quiz',
  ];
  pack.quizzes.forEach((quiz, index) => {
    const choices = quiz.choices
      .map((choice, n) => `- ${String.fromCharCode(65 + n)}. ${collapse(choice)}`)
      .join('\n');
    blocks.push(
      `${index + 1}. ${question(quiz.stem)} ${link(pack, quiz.start)}\n\n${choices}`,
    );
  });
  blocks.push('## Answers');
  blocks.push(
    `### Flashcards\n\n${pack.flashcards
      .map((card, index) => `${index + 1}. ${collapse(card.answer)}`)
      .join('\n')}`,
  );
  blocks.push(
    `### Quiz\n\n${pack.quizzes
      .map((quiz, index) => {
        const letter = String.fromCharCode(65 + quiz.correct_index);
        return `${index + 1}. ${letter}. ${collapse(quiz.choices[quiz.correct_index] ?? '')} — ${collapse(quiz.explanation)}`;
      })
      .join('\n')}`,
  );
  return `${blocks.join('\n\n')}\n`;
}
