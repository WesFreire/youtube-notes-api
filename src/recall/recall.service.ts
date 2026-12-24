import { Inject, Injectable } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LLM_CLIENT, type LlmClient, type LlmMessage } from '../llm/llm-client';
import { LlmError } from '../llm/llm-errors';
import { ArtifactStore } from '../storage/artifact.store';
import { studyPackSchema, type StudyPack, type Topic } from '../notes/models';
import { InvalidReply, parseReply, retryMessages } from '../notes/prompts';
import { batchTopics } from './batches';
import { renderRecall } from './markdown';
import {
  checkBatch,
  recallBatchSchema,
  recallMessages,
  type RecallBatch,
} from './prompts';

export type RecallResult = {
  ok: boolean;
  warnings: string[];
  error_message: string | null;
};

class InvalidRecallItems extends Error {}

@Injectable()
export class RecallService {
  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    private readonly store: ArtifactStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(
    videoId: string,
    refresh: boolean,
    store: ArtifactStore = this.store,
  ): Promise<RecallResult> {
    return store.withLock(videoId, () =>
      this.runUnlocked(videoId, refresh, store),
    );
  }

  private async runUnlocked(
    videoId: string,
    refresh: boolean,
    store: ArtifactStore,
  ): Promise<RecallResult> {
    if (!isPresent(this.config.model)) {
      return fail('Set YOUTUBE_NOTES_MODEL to the model name');
    }
    const directory = store.videoDir(videoId);
    const packPath = join(directory, 'study_pack.json');
    if (!existsSync(packPath)) {
      const url = await this.storedUrl(videoId, store);
      return fail(
        `No study notes found for video ${videoId}; run youtube-notes notes ${url} first`,
      );
    }
    let packBytes: Buffer;
    let pack: StudyPack;
    try {
      packBytes = await readFile(packPath);
      pack = studyPackSchema.parse(JSON.parse(packBytes.toString('utf8')));
      if (pack.topics.length === 0) {
        throw new Error('zero topics');
      }
    } catch {
      const url = await this.storedUrl(videoId, store, packPath);
      return fail(
        `Study notes for video ${videoId} are invalid; run youtube-notes notes ${url} --refresh`,
      );
    }

    const cacheHit =
      !refresh &&
      pack.flashcards.length > 0 &&
      pack.quizzes.length > 0 &&
      pack.recall_model === this.config.model;
    if (cacheHit) {
      if (!existsSync(join(directory, 'recall.md'))) {
        await store.rewriteRecallMarkdown(videoId, renderRecall(pack));
      }
      return { ok: true, warnings: [], error_message: null };
    }
    if (!isPresent(this.config.apiKey)) {
      return fail(
        'Set OPENAI_API_KEY (any value for local servers such as Ollama)',
      );
    }

    try {
      const flashcards: StudyPack['flashcards'] = [];
      const quizzes: StudyPack['quizzes'] = [];
      for (const topics of batchTopics(pack.topics)) {
        const batch = await this.ask(topics, pack.language_code);
        flashcards.push(...batch.flashcards);
        quizzes.push(...batch.quizzes);
      }
      flashcards.sort((a, b) => a.start - b.start);
      quizzes.sort((a, b) => a.start - b.start);
      checkBatch({ flashcards, quizzes }, pack.topics);
      const next: StudyPack = {
        ...pack,
        flashcards,
        quizzes,
        recall_model: this.config.model,
      };
      const published = await store.publishRecall(
        videoId,
        next,
        renderRecall(next),
        packBytes,
      );
      const warnings: string[] = [];
      if (published.removedPdf) {
        warnings.push(
          `Warning: removed PDF for ${videoId}; run youtube-notes export ${pack.source_url} to regenerate`,
        );
      }
      return { ok: true, warnings, error_message: null };
    } catch (error) {
      if (error instanceof InvalidRecallItems) {
        return fail(
          `The model returned invalid recall items for video ${videoId}`,
        );
      }
      if (error instanceof LlmError) {
        return fail(error.mappedMessage);
      }
      return fail('Recall generation failed');
    }
  }

  private async ask(topics: Topic[], languageCode: string): Promise<RecallBatch> {
    let messages: LlmMessage[] = recallMessages(topics, languageCode);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const reply = await this.llm.complete(messages);
      try {
        const batch = parseReply(reply, (data) => recallBatchSchema.parse(data));
        checkBatch(batch, topics);
        return batch;
      } catch (error) {
        if (error instanceof LlmError) {
          throw error;
        }
        const message =
          error instanceof InvalidReply || error instanceof Error
            ? error.message
            : String(error);
        if (attempt === 1) {
          throw new InvalidRecallItems();
        }
        const lastReply = reply;
        messages = retryMessages(messages, lastReply, message);
      }
    }
    throw new InvalidRecallItems();
  }

  private async storedUrl(
    videoId: string,
    store: ArtifactStore,
    packPath?: string,
  ): Promise<string> {
    if (packPath !== undefined && existsSync(packPath)) {
      try {
        const parsed = JSON.parse(await readFile(packPath, 'utf8')) as {
          source_url?: unknown;
        };
        if (typeof parsed.source_url === 'string' && parsed.source_url.trim()) {
          return parsed.source_url;
        }
      } catch {
        // Fall through to metadata.
      }
    }
    const metadataPath = join(store.videoDir(videoId), 'metadata.json');
    if (existsSync(metadataPath)) {
      try {
        const parsed = JSON.parse(await readFile(metadataPath, 'utf8')) as {
          source_url?: unknown;
        };
        if (typeof parsed.source_url === 'string' && parsed.source_url.trim()) {
          return parsed.source_url;
        }
      } catch {
        // Fall through.
      }
    }
    return `https://www.youtube.com/watch?v=${videoId}`;
  }
}

function isPresent(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

function fail(message: string): RecallResult {
  return { ok: false, warnings: [], error_message: message };
}
