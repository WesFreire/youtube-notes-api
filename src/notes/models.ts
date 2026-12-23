import { z } from 'zod';

const nonBlank = z.string().refine((value) => value.trim().length > 0);

export const subtopicSchema = z.object({
  title: nonBlank,
  explanation: nonBlank,
});

export const definitionSchema = z.object({
  term: nonBlank,
  definition: nonBlank,
});

export const topicSchema = z.object({
  title: nonBlank,
  start: z.number().gte(0),
  explanation: nonBlank,
  subtopics: z.array(subtopicSchema),
  definitions: z.array(definitionSchema),
  key_concepts: z.array(nonBlank),
  examples: z.array(nonBlank),
});

export const chunkNotesSchema = z.object({
  topics: z.array(topicSchema).min(1),
});

export const packSummarySchema = z.object({
  summary: nonBlank,
  takeaways: z.array(nonBlank).min(1),
});

export const flashcardSchema = z.object({
  prompt: nonBlank,
  answer: nonBlank,
  start: z.number().gte(0),
});

export const quizItemSchema = z
  .object({
    stem: nonBlank,
    choices: z.array(nonBlank).min(3),
    correct_index: z.number().int(),
    explanation: nonBlank,
    start: z.number().gte(0),
  })
  .superRefine((quiz, ctx) => {
    const stripped = quiz.choices.map((choice) => choice.trim());
    if (new Set(stripped).size !== stripped.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'choices must be unique',
      });
    }
    if (
      quiz.correct_index < 0 ||
      quiz.correct_index >= quiz.choices.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'correct_index out of range',
      });
    }
  });

export const studyPackSchema = z.object({
  video_id: z.string(),
  title: z.string(),
  source_url: z.string(),
  language_code: z.string(),
  summary: nonBlank,
  takeaways: z.array(nonBlank).min(1),
  topics: z.array(topicSchema).min(1),
  flashcards: z.array(flashcardSchema).default([]),
  quizzes: z.array(quizItemSchema).default([]),
  model: z.string().optional(),
  recall_model: z.string().optional(),
});

export type Topic = z.infer<typeof topicSchema>;
export type StudyPack = z.infer<typeof studyPackSchema>;
export type PackSummary = z.infer<typeof packSummarySchema>;
