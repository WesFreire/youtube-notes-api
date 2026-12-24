import { Inject, Injectable } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import {
  LLM_CLIENT,
  type LlmClient,
  type LlmMessage,
} from '../llm/llm-client';
import { LlmError } from '../llm/llm-errors';
import { ArtifactStore } from '../storage/artifact.store';
import {
  metadataDocumentSchema,
  transcriptDocumentSchema,
} from '../ingest/models';
import type { Snippet } from '../youtube/caption-client';
import { chunkSnippets } from './chunks';
import { renderMarkdown } from './markdown';
import {
  chunkNotesSchema,
  packSummarySchema,
  studyPackSchema,
  type PackSummary,
  type StudyPack,
  type Topic,
} from './models';
import {
  InvalidReply,
  parseReply,
  retryMessages,
  summaryItems,
  summaryMessages,
  topicsMessages,
} from './prompts';
import { batchItems } from './summary-batch';

export type NotesResult = {
  ok: boolean;
  warnings: string[];
  error_message: string | null;
};

class InvalidStudyNotes extends Error {}

@Injectable()
export class NotesService {
  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    private readonly store: ArtifactStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(
    videoId: string,
    sourceUrl: string,
    refresh: boolean,
    store: ArtifactStore = this.store,
  ): Promise<NotesResult> {
    if (!isPresent(this.config.model)) {
      return fail('Set YOUTUBE_NOTES_MODEL to the model name');
    }
    const directory = store.videoDir(videoId);
    const transcriptPath = join(directory, 'transcript.json');
    if (!existsSync(transcriptPath)) {
      return fail(
        `No transcript found for video ${videoId}; run youtube-notes ingest ${sourceUrl} first`,
      );
    }
    try {
      const transcriptBytes = await readFile(transcriptPath);
      const transcript = transcriptDocumentSchema.parse(
        JSON.parse(transcriptBytes.toString('utf8')),
      );
      const metadata = metadataDocumentSchema.parse(
        JSON.parse(await readFile(join(directory, 'metadata.json'), 'utf8')),
      );
      if (transcript.snippets.length === 0) {
        return fail(
          `Stored files for video ${videoId} are invalid; run youtube-notes ingest ${sourceUrl} --force`,
        );
      }

      const packPath = join(directory, 'study_pack.json');
      if (!refresh && existsSync(packPath)) {
        let pack: StudyPack | null = null;
        try {
          pack = studyPackSchema.parse(
            JSON.parse(await readFile(packPath, 'utf8')),
          );
        } catch {
          pack = null;
        }
        if (pack === null || pack.topics.length === 0) {
          return fail(
            `Study notes for video ${videoId} are invalid; run youtube-notes notes ${sourceUrl} --refresh`,
          );
        }
        const modelMatches = pack.model === this.config.model;
        const languageMatches = pack.language_code === transcript.language_code;
        if (modelMatches && languageMatches) {
          if (!existsSync(join(directory, 'notes.md'))) {
            await store.rewriteNotesMarkdown(
              videoId,
              renderMarkdown(pack),
            );
          }
          return { ok: true, warnings: [], error_message: null };
        }
      }

      if (!isPresent(this.config.apiKey)) {
        return fail(
          'Set OPENAI_API_KEY (any value for local servers such as Ollama)',
        );
      }

      const topics: Topic[] = [];
      for (const chunk of chunkSnippets(transcript.snippets)) {
        const notes = await this.ask(
          topicsMessages(chunk, transcript.language_code),
          (data) => chunkNotesSchema.parse(data),
          (parsed) => checkStarts(parsed.topics, chunk),
        );
        topics.push(...notes.topics);
      }
      topics.sort((a, b) => a.start - b.start);

      const summary = await this.summarize(topics, transcript.language_code);

      const pack: StudyPack = {
        video_id: metadata.video_id,
        title: metadata.title,
        source_url: metadata.source_url,
        language_code: transcript.language_code,
        summary: summary.summary,
        takeaways: summary.takeaways,
        topics,
        flashcards: [],
        quizzes: [],
        model: this.config.model,
      };
      try {
        const published = await store.publishNotes(
          pack,
          renderMarkdown(pack),
          transcriptBytes,
          videoId,
        );
        const warnings: string[] = [];
        if (published.removedRecall) {
          warnings.push(
            `Warning: removed recall items for ${videoId}; run youtube-notes recall ${sourceUrl} to regenerate`,
          );
        }
        if (published.removedPdf) {
          warnings.push(
            `Warning: removed PDF for ${videoId}; run youtube-notes export ${sourceUrl} to regenerate`,
          );
        }
        return { ok: true, warnings, error_message: null };
      } catch (error) {
        if (error instanceof Error && error.message === 'Note generation failed') {
          return fail('Note generation failed');
        }
        return fail('Note generation failed');
      }
    } catch (error) {
      if (error instanceof InvalidStudyNotes) {
        return fail(
          `The model returned invalid study notes for video ${videoId}`,
        );
      }
      if (error instanceof LlmError) {
        return fail(error.mappedMessage);
      }
      return fail(
        `Stored files for video ${videoId} are invalid; run youtube-notes ingest ${sourceUrl} --force`,
      );
    }
  }

  private async summarize(
    topics: Topic[],
    languageCode: string,
  ): Promise<PackSummary> {
    let items: Array<{ title: string; explanation: string } | PackSummary> =
      summaryItems(topics);
    while (true) {
      const batches = batchItems(items);
      const partials: PackSummary[] = [];
      for (const batch of batches) {
        partials.push(
          await this.ask(
            summaryMessages(
              batch as Array<{ title: string; explanation: string }>,
              languageCode,
            ),
            (data) => packSummarySchema.parse(data),
          ),
        );
      }
      if (partials.length === 1) {
        return partials[0] as PackSummary;
      }
      items = partials;
    }
  }

  private async ask<T>(
    messages: LlmMessage[],
    parse: (data: unknown) => T,
    check?: (value: T) => void,
  ): Promise<T> {
    let current = messages;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const reply = await this.llm.complete(current);
      try {
        const parsed = parseReply(reply, parse);
        check?.(parsed);
        return parsed;
      } catch (error) {
        if (!(error instanceof InvalidReply) && !(error instanceof Error)) {
          throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        if (attempt === 1) {
          throw new InvalidStudyNotes();
        }
        current = retryMessages(current, reply, message);
      }
    }
    throw new InvalidStudyNotes();
  }
}

function isPresent(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

function fail(message: string): NotesResult {
  return { ok: false, warnings: [], error_message: message };
}

function checkStarts(topics: Topic[], snippets: Snippet[]): void {
  const starts = new Set(snippets.map((snippet) => snippet.start));
  for (const topic of topics) {
    if (!starts.has(topic.start)) {
      throw new InvalidReply(
        `topic start ${topic.start} is not one of the bracketed values`,
      );
    }
  }
}
