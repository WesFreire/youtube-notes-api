import { Inject, Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LLM_CLIENT, type LlmClient } from '../llm/llm-client';
import { ArtifactStore } from '../storage/artifact.store';
import {
  metadataDocumentSchema,
  transcriptDocumentSchema,
} from '../ingest/models';
import { renderMarkdown } from './markdown';
import {
  chunkNotesSchema,
  packSummarySchema,
  type StudyPack,
  type Topic,
} from './models';
import {
  InvalidReply,
  parseReply,
  summaryItems,
  summaryMessages,
  topicsMessages,
} from './prompts';

export type NotesResult = {
  ok: boolean;
  warnings: string[];
  error_message: string | null;
};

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
  ): Promise<NotesResult> {
    void sourceUrl;
    void refresh;
    const transcript = transcriptDocumentSchema.parse(
      JSON.parse(
        await readFile(join(this.store.videoDir(videoId), 'transcript.json'), 'utf8'),
      ),
    );
    const metadata = metadataDocumentSchema.parse(
      JSON.parse(
        await readFile(join(this.store.videoDir(videoId), 'metadata.json'), 'utf8'),
      ),
    );

    const topicsReply = await this.llm.complete(
      topicsMessages(transcript.snippets, transcript.language_code),
    );
    const chunk = parseReply(topicsReply, (data) => chunkNotesSchema.parse(data));
    const starts = new Set(transcript.snippets.map((snippet) => snippet.start));
    for (const topic of chunk.topics) {
      if (!starts.has(topic.start)) {
        throw new InvalidReply('topic start does not match a snippet start');
      }
    }
    const topics = [...chunk.topics].sort((a, b) => a.start - b.start);

    const summaryReply = await this.llm.complete(
      summaryMessages(summaryItems(topics), transcript.language_code),
    );
    const summary = parseReply(summaryReply, (data) =>
      packSummarySchema.parse(data),
    );

    const pack: StudyPack = {
      video_id: videoId,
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
    await this.store.publishNotes(pack, renderMarkdown(pack));
    return { ok: true, warnings: [], error_message: null };
  }
}

export function sortTopics(topics: Topic[]): Topic[] {
  return [...topics].sort((a, b) => a.start - b.start);
}
