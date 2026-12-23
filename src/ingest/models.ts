import { z } from 'zod';

export const snippetSchema = z.object({
  text: z.string(),
  start: z.number(),
  duration: z.number(),
});

export const transcriptDocumentSchema = z.object({
  video_id: z.string(),
  language: z.string(),
  language_code: z.string(),
  is_generated: z.boolean(),
  snippets: z.array(snippetSchema),
});

export const metadataDocumentSchema = z.object({
  video_id: z.string(),
  source_url: z.string(),
  title: z.string(),
  channel: z.string(),
});

export type TranscriptDocument = z.infer<typeof transcriptDocumentSchema>;
export type MetadataDocument = z.infer<typeof metadataDocumentSchema>;
