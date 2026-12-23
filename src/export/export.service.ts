import { Injectable } from '@nestjs/common';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { studyPackSchema } from '../notes/models';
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

  async run(videoId: string, refresh: boolean): Promise<ExportResult> {
    void refresh;
    const directory = this.store.videoDir(videoId);
    const pack = studyPackSchema.parse(
      JSON.parse(await readFile(join(directory, 'study_pack.json'), 'utf8')),
    );
    const bytes = await renderPdf(pack);
    const extracted = await extractPdf(bytes);
    if (
      !bytes.subarray(0, 4).equals(Buffer.from('%PDF')) ||
      extracted.pages < 1 ||
      !normalizeWhitespace(extracted.text).includes(
        normalizeWhitespace(pack.title),
      )
    ) {
      return {
        ok: false,
        warnings: [],
        error_message: 'PDF export failed',
      };
    }
    await writeFile(join(directory, 'study.pdf'), bytes);
    return { ok: true, warnings: [], error_message: null };
  }
}
