import { Inject, Injectable } from '@nestjs/common';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { LLM_CLIENT, type LlmClient } from '../llm/llm-client';
import { ArtifactStore } from '../storage/artifact.store';
import { studyPackSchema, type StudyPack } from '../notes/models';
import { parseReply } from '../notes/prompts';
import { batchTopics } from './batches';
import { renderRecall } from './markdown';
import { checkBatch, recallBatchSchema, recallMessages } from './prompts';

export type RecallResult = {
  ok: boolean;
  warnings: string[];
  error_message: string | null;
};

@Injectable()
export class RecallService {
  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    private readonly store: ArtifactStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(videoId: string, refresh: boolean): Promise<RecallResult> {
    void refresh;
    const directory = this.store.videoDir(videoId);
    const pack = studyPackSchema.parse(
      JSON.parse(await readFile(join(directory, 'study_pack.json'), 'utf8')),
    );
    const flashcards: StudyPack['flashcards'] = [];
    const quizzes: StudyPack['quizzes'] = [];
    for (const topics of batchTopics(pack.topics)) {
      const reply = await this.llm.complete(
        recallMessages(topics, pack.language_code),
      );
      const batch = parseReply(reply, (data) => recallBatchSchema.parse(data));
      checkBatch(batch, topics);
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
    await writeFile(
      join(directory, 'study_pack.json'),
      `${JSON.stringify(next, null, 2)}\n`,
    );
    await writeFile(join(directory, 'recall.md'), renderRecall(next));
    return { ok: true, warnings: [], error_message: null };
  }
}
