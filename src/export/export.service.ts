import { Injectable } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { studyPackSchema, type StudyPack } from '../notes/models';
import { ArtifactStore } from '../storage/artifact.store';
import { extractPdf, normalizeWhitespace } from './pdf.extract';
import { renderPdf } from './pdf.renderer';

export type ExportResult = {
  ok: boolean;
  warnings: string[];
  error_message: string | null;
};

@Injectable()
export class ExportService {
  constructor(private readonly store: ArtifactStore) {}

  async run(
    videoId: string,
    refresh: boolean,
    sourceUrl?: string,
    store: ArtifactStore = this.store,
  ): Promise<ExportResult> {
    return store.withLock(videoId, () =>
      this.runUnlocked(videoId, refresh, sourceUrl, store),
    );
  }

  private async runUnlocked(
    videoId: string,
    refresh: boolean,
    sourceUrl: string | undefined,
    store: ArtifactStore,
  ): Promise<ExportResult> {
    if (!refresh && store.pdfExists(videoId)) {
      return { ok: true, warnings: [], error_message: null };
    }
    const directory = store.videoDir(videoId);
    const packPath = join(directory, 'study_pack.json');
    const url = sourceUrl ?? (await this.knownUrl(videoId, store));
    if (!existsSync(packPath)) {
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
      return fail(
        `Study notes for video ${videoId} are invalid; run youtube-notes notes ${url} --force`,
      );
    }
    if (pack.flashcards.length === 0 || pack.quizzes.length === 0) {
      return fail(
        `No recall items found for video ${videoId}; run youtube-notes recall ${pack.source_url} first`,
      );
    }
    try {
      const bytes = await renderPdf(pack);
      const extracted = await extractPdf(bytes);
      if (
        !bytes.subarray(0, 4).equals(Buffer.from('%PDF')) ||
        extracted.pages < 1 ||
        !normalizeWhitespace(extracted.text).includes(
          normalizeWhitespace(pack.title),
        )
      ) {
        return fail('PDF export failed');
      }
      await store.publishPdf(videoId, bytes, packBytes);
      return { ok: true, warnings: [], error_message: null };
    } catch {
      return fail('PDF export failed');
    }
  }

  private async knownUrl(
    videoId: string,
    store: ArtifactStore,
  ): Promise<string> {
    const packPath = join(store.videoDir(videoId), 'study_pack.json');
    if (existsSync(packPath)) {
      try {
        const parsed = JSON.parse(await readFile(packPath, 'utf8')) as {
          source_url?: unknown;
        };
        if (typeof parsed.source_url === 'string' && parsed.source_url.trim()) {
          return parsed.source_url;
        }
      } catch {
        // Fall through.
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

function fail(message: string): ExportResult {
  return { ok: false, warnings: [], error_message: message };
}
