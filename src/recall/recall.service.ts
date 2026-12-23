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

  async run(videoId: string, refresh: boolean): Promise<RecallResult> {
    void refresh;
    return this.store.withLock(videoId, () => this.runUnlocked(videoId));
  }

  private async runUnlocked(videoId: string): Promise<RecallResult> {
    const directory = this.store.videoDir(videoId);
    const packPath = join(directory, 'study_pack.json');
    if (!existsSync(packPath)) {
      const url = await this.storedUrl(videoId);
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
      const url = await this.storedUrl(videoId, packPath);
      return fail(
        `Study notes for video ${videoId} are invalid; run youtube-notes notes ${url} --refresh`,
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
      await this.store.publishRecall(
        videoId,
        next,
        renderRecall(next),
        packBytes,
      );
      return { ok: true, warnings: [], error_message: null };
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

  private async storedUrl(videoId: string, packPath?: string): Promise<string> {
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
    const metadataPath = join(this.store.videoDir(videoId), 'metadata.json');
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

function fail(message: string): RecallResult {
  return { ok: false, warnings: [], error_message: message };
}
