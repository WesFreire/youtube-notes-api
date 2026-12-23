import type { LlmMessage } from '../llm/llm-client';
import type { Topic } from '../notes/models';
import { flashcardSchema, quizItemSchema } from '../notes/models';
import { InvalidReply } from '../notes/prompts';
import { z } from 'zod';

export const recallBatchSchema = z
  .object({
    flashcards: z.array(flashcardSchema).min(1),
    quizzes: z.array(quizItemSchema).min(1),
  })
  .superRefine((batch, ctx) => {
    for (const quiz of batch.quizzes) {
      const stripped = quiz.choices.map((choice) => choice.trim());
      if (new Set(stripped).size !== stripped.length) {
        ctx.addIssue({
          code: 'custom',
          message: 'choices must be unique',
        });
      }
      if (
        !Number.isInteger(quiz.correct_index) ||
        quiz.correct_index < 0 ||
        quiz.correct_index >= quiz.choices.length
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'correct_index out of range',
        });
      }
    }
  });

const RECALL_SHAPE =
  '{"flashcards": [{"prompt": str, "answer": str, "start": number}], ' +
  '"quizzes": [{"stem": str, "choices": [str], "correct_index": int, ' +
  '"explanation": str, "start": number}]}';

export type RecallBatch = z.infer<typeof recallBatchSchema>;

export function checkBatch(batch: RecallBatch, topics: Topic[]): void {
  const starts = new Set(topics.map((topic) => topic.start));
  for (const card of batch.flashcards) {
    if (!starts.has(card.start)) {
      throw new InvalidReply(
        `flashcard has start ${card.start}, which is not a topic start`,
      );
    }
  }
  for (const quiz of batch.quizzes) {
    if (!starts.has(quiz.start)) {
      throw new InvalidReply(
        `quiz item has start ${quiz.start}, which is not a topic start`,
      );
    }
  }
  for (const topic of topics) {
    if (!batch.flashcards.some((card) => card.start === topic.start)) {
      throw new InvalidReply(`topic ${topic.title} has no flashcard`);
    }
    if (!batch.quizzes.some((quiz) => quiz.start === topic.start)) {
      throw new InvalidReply(`topic ${topic.title} has no quiz item`);
    }
  }
}

export function recallMessages(
  topics: Topic[],
  languageCode: string,
): LlmMessage[] {
  return [
    {
      role: 'system',
      content:
        'You turn study notes into flashcards and multiple-choice quizzes. ' +
        `Reply with only JSON of this shape: ${RECALL_SHAPE}. ` +
        `Write every field in the language with code \`${languageCode}\`.`,
    },
    {
      role: 'user',
      content:
        'Write flashcards and quiz items for these topics. Each item `start` ' +
        'must be copied exactly from the `start` of the topic it tests. ' +
        'Give every topic at least one flashcard and at least one quiz item. ' +
        'Each quiz item needs at least three different choices and the ' +
        '0-based index of the one correct choice.\n\n' +
        JSON.stringify(topics, null, 2),
    },
  ];
}
