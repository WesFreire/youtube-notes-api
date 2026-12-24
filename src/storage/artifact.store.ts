import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { USER_ID_PATTERN } from '../auth/ids';
import {
  metadataDocumentSchema,
  transcriptDocumentSchema,
  type MetadataDocument,
  type TranscriptDocument,
} from '../ingest/models';

export type ArtifactStoreFs = {
  writeFile: typeof writeFile;
};

export class ArtifactStore {
  private readonly locks = new Map<string, Promise<void>>();

  constructor(
    private readonly dataDir: string,
    private readonly fsOps: ArtifactStoreFs = { writeFile },
    private readonly rootDataDir: string = dataDir,
  ) {}

  forUser(userId: string): ArtifactStore {
    if (!USER_ID_PATTERN.test(userId)) {
      throw new Error('invalid user id');
    }
    return new ArtifactStore(
      join(this.rootDataDir, 'users', userId),
      this.fsOps,
      this.rootDataDir,
    );
  }

  baseDir(): string {
    return this.dataDir;
  }

  videoDir(videoId: string): string {
    return join(this.dataDir, videoId);
  }

  async withLock<T>(videoId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(videoId) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(
      videoId,
      previous.then(() => current),
    );
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.locks.get(videoId) === current) {
        this.locks.delete(videoId);
      }
    }
  }

  directoryExists(videoId: string): boolean {
    return existsSync(this.videoDir(videoId));
  }

  async readValidIngest(
    videoId: string,
  ): Promise<{ transcript: TranscriptDocument; metadata: MetadataDocument } | null> {
    try {
      const transcript = transcriptDocumentSchema.parse(
        JSON.parse(
          await readFile(join(this.videoDir(videoId), 'transcript.json'), 'utf8'),
        ),
      );
      const metadata = metadataDocumentSchema.parse(
        JSON.parse(
          await readFile(join(this.videoDir(videoId), 'metadata.json'), 'utf8'),
        ),
      );
      if (
        transcript.snippets.some(
          (snippet) =>
            snippet.text === undefined ||
            snippet.start === undefined ||
            snippet.duration === undefined,
        )
      ) {
        return null;
      }
      return { transcript, metadata };
    } catch {
      return null;
    }
  }

  async hasStudyArtifacts(videoId: string): Promise<boolean> {
    try {
      const names = await readdir(this.videoDir(videoId));
      return names.some((name) =>
        ['study_pack.json', 'notes.md', 'recall.md', 'study.pdf'].includes(name),
      );
    } catch {
      return false;
    }
  }

  async publish(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<{ path: string; removedNotes: boolean }> {
    return this.withLock(transcript.video_id, () =>
      this.publishUnlocked(transcript, metadata),
    );
  }

  async publishUnlocked(
    transcript: TranscriptDocument,
    metadata: MetadataDocument,
  ): Promise<{ path: string; removedNotes: boolean }> {
    const videoId = transcript.video_id;
    const target = this.videoDir(videoId);
    const removedNotes = await this.hasStudyArtifacts(videoId);
    const tmp = join(this.dataDir, `.tmp-${videoId}-${process.pid}`);
    const backup = join(this.dataDir, `.bak-${videoId}-${process.pid}`);
    await mkdir(this.dataDir, { recursive: true });
    await rm(tmp, { recursive: true, force: true });
    await rm(backup, { recursive: true, force: true });

    let movedOld = false;
    try {
      await mkdir(tmp, { recursive: true });
      await this.fsOps.writeFile(
        join(tmp, 'transcript.json'),
        `${JSON.stringify(transcript, null, 2)}\n`,
      );
      await this.fsOps.writeFile(
        join(tmp, 'metadata.json'),
        `${JSON.stringify(metadata, null, 2)}\n`,
      );
      if (existsSync(target)) {
        await rename(target, backup);
        movedOld = true;
      }
      await rename(tmp, target);
    } catch (error) {
      await rm(tmp, { recursive: true, force: true });
      if (movedOld) {
        await rm(target, { recursive: true, force: true });
        await rename(backup, target);
      }
      throw error;
    }
    if (movedOld) {
      await rm(backup, { recursive: true, force: true });
    }
    return { path: target, removedNotes };
  }

  async publishNotes(
    pack: { video_id: string },
    markdown: string,
    transcriptBytes: Buffer,
    videoId = pack.video_id,
  ): Promise<{ removedRecall: boolean; removedPdf: boolean }> {
    const directory = this.videoDir(videoId);
    const current = await readFile(join(directory, 'transcript.json'));
    if (!current.equals(transcriptBytes)) {
      throw new Error('Note generation failed');
    }
    const packPath = join(directory, 'study_pack.json');
    const notesPath = join(directory, 'notes.md');
    const recallPath = join(directory, 'recall.md');
    const pdfPath = join(directory, 'study.pdf');
    const previousPack = existsSync(packPath) ? await readFile(packPath) : null;
    const previousNotes = existsSync(notesPath) ? await readFile(notesPath) : null;
    const removedRecall =
      existsSync(recallPath) ||
      (previousPack !== null &&
        (() => {
          try {
            const parsed = JSON.parse(previousPack.toString('utf8')) as {
              flashcards?: unknown[];
              quizzes?: unknown[];
            };
            return (
              (parsed.flashcards?.length ?? 0) > 0 ||
              (parsed.quizzes?.length ?? 0) > 0
            );
          } catch {
            return false;
          }
        })());
    const removedPdf = existsSync(pdfPath);
    const tmpPack = join(directory, `.tmp-study_pack-${process.pid}.json`);
    const tmpNotes = join(directory, `.tmp-notes-${process.pid}.md`);
    const bakRecall = join(directory, `.bak-recall-${process.pid}.md`);
    const bakPdf = join(directory, `.bak-pdf-${process.pid}`);
    let movedRecall = false;
    let movedPdf = false;
    try {
      await this.fsOps.writeFile(tmpPack, `${JSON.stringify(pack, null, 2)}\n`);
      await this.fsOps.writeFile(tmpNotes, markdown);
      await rename(tmpPack, packPath);
      await rename(tmpNotes, notesPath);
      if (existsSync(recallPath)) {
        await rename(recallPath, bakRecall);
        movedRecall = true;
      }
      if (existsSync(pdfPath)) {
        await rename(pdfPath, bakPdf);
        movedPdf = true;
      }
    } catch (error) {
      await rm(tmpPack, { force: true });
      await rm(tmpNotes, { force: true });
      if (previousPack !== null) {
        await this.fsOps.writeFile(packPath, previousPack);
      } else {
        await rm(packPath, { force: true });
      }
      if (previousNotes !== null) {
        await this.fsOps.writeFile(notesPath, previousNotes);
      } else {
        await rm(notesPath, { force: true });
      }
      if (movedRecall) {
        await rename(bakRecall, recallPath);
      }
      if (movedPdf) {
        await rename(bakPdf, pdfPath);
      }
      throw error;
    }
    if (movedRecall) {
      await rm(bakRecall, { force: true });
    }
    if (movedPdf) {
      await rm(bakPdf, { force: true });
    }
    return { removedRecall, removedPdf };
  }

  async rewriteNotesMarkdown(videoId: string, markdown: string): Promise<void> {
    await writeFile(join(this.videoDir(videoId), 'notes.md'), markdown);
  }

  async rewriteRecallMarkdown(videoId: string, markdown: string): Promise<void> {
    await writeFile(join(this.videoDir(videoId), 'recall.md'), markdown);
  }

  async publishRecall(
    videoId: string,
    pack: unknown,
    markdown: string,
    packBytes: Buffer,
  ): Promise<{ removedPdf: boolean }> {
    const directory = this.videoDir(videoId);
    const packPath = join(directory, 'study_pack.json');
    const recallPath = join(directory, 'recall.md');
    const pdfPath = join(directory, 'study.pdf');
    const current = await readFile(packPath);
    if (!current.equals(packBytes)) {
      throw new Error('Recall generation failed');
    }
    const previousPack = current;
    const previousRecall = existsSync(recallPath)
      ? await readFile(recallPath)
      : null;
    const previousPdf = existsSync(pdfPath) ? await readFile(pdfPath) : null;
    const tmpPack = join(directory, `.tmp-recall-pack-${process.pid}.json`);
    const tmpRecall = join(directory, `.tmp-recall-${process.pid}.md`);
    try {
      await this.fsOps.writeFile(tmpPack, `${JSON.stringify(pack, null, 2)}\n`);
      await this.fsOps.writeFile(tmpRecall, markdown);
      await rename(tmpPack, packPath);
      await rename(tmpRecall, recallPath);
      if (previousPdf !== null) {
        await rm(pdfPath, { force: true });
      }
    } catch (error) {
      await rm(tmpPack, { force: true });
      await rm(tmpRecall, { force: true });
      await this.fsOps.writeFile(packPath, previousPack);
      if (previousRecall !== null) {
        await this.fsOps.writeFile(recallPath, previousRecall);
      } else {
        await rm(recallPath, { force: true });
      }
      if (previousPdf !== null) {
        await this.fsOps.writeFile(pdfPath, previousPdf);
      }
      throw error;
    }
    return { removedPdf: previousPdf !== null };
  }

  pdfExists(videoId: string): boolean {
    return existsSync(join(this.videoDir(videoId), 'study.pdf'));
  }

  async publishPdf(
    videoId: string,
    pdfBytes: Buffer,
    packBytes: Buffer,
  ): Promise<void> {
    const directory = this.videoDir(videoId);
    const packPath = join(directory, 'study_pack.json');
    const pdfPath = join(directory, 'study.pdf');
    const current = existsSync(packPath) ? await readFile(packPath) : null;
    if (current === null || !current.equals(packBytes)) {
      throw new Error('PDF export failed');
    }
    const previousPdf = existsSync(pdfPath) ? await readFile(pdfPath) : null;
    const tmpPdf = join(directory, `.tmp-study-${process.pid}.pdf`);
    try {
      await this.fsOps.writeFile(tmpPdf, pdfBytes);
      await rename(tmpPdf, pdfPath);
    } catch (error) {
      await rm(tmpPdf, { force: true });
      if (previousPdf !== null) {
        await this.fsOps.writeFile(pdfPath, previousPdf);
      } else {
        await rm(pdfPath, { force: true });
      }
      throw error;
    }
  }
}
