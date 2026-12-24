import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { resolveEffectiveLanguage } from '../ingest/effective-language';
import { renderMarkdown } from '../notes/markdown';
import { studyPackSchema, type StudyPack } from '../notes/models';
import { renderRecall } from '../recall/markdown';
import {
  metadataDocumentSchema,
  transcriptDocumentSchema,
} from '../ingest/models';
import { ArtifactStore } from '../storage/artifact.store';
import { SqliteIndex, type JobRow, type VideoRow } from '../storage/sqlite';
import { InvalidVideoUrl, parseVideoId } from '../youtube/urls';
import { createJobId } from './ulid';
import { toJobView, toVideoView, type JobView, type VideoView } from './job-view';

export const SQLITE_INDEX = 'SQLITE_INDEX';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export type SubmitResult =
  | { status: 200; body: { video: VideoView } }
  | { status: 202; body: { job: JobView; video_id: string } };

@Injectable()
export class JobsService {
  constructor(
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly store: ArtifactStore,
  ) {}

  submit(
    userId: string,
    input: {
      url: unknown;
      language?: unknown;
      refresh?: unknown;
    },
  ): SubmitResult {
    this.requireReady();
    if (typeof input.url !== 'string') {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { url: 'required string' } },
        },
      });
    }
    if (input.refresh !== undefined && typeof input.refresh !== 'boolean') {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { refresh: 'boolean' } },
        },
      });
    }
    if (
      input.language !== undefined &&
      (typeof input.language !== 'string' || input.language.trim().length === 0)
    ) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { language: 'non-empty string' } },
        },
      });
    }
    const url = input.url;
    const languageInput =
      typeof input.language === 'string' ? input.language : undefined;
    const refreshInput = input.refresh === true;
    let videoId: string;
    try {
      videoId = parseVideoId(url);
    } catch (error) {
      if (error instanceof InvalidVideoUrl) {
        throw new BadRequestException({
          error: {
            code: 'invalid_url',
            message: 'Invalid YouTube video URL',
            details: {},
          },
        });
      }
      throw error;
    }
    const refresh = refreshInput;
    const language =
      typeof languageInput === 'string' && languageInput.trim().length > 0
        ? languageInput
        : null;
    const effective =
      resolveEffectiveLanguage(language ?? undefined, this.config.language) ??
      null;
    this.reconcileVideo(userId, videoId);

    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      const active = this.activeJob(userId, videoId);
      if (active !== null) {
        this.sqlite.db.exec('COMMIT');
        if ((active.effective_language ?? null) === effective) {
          return {
            status: 202,
            body: { job: toJobView(active), video_id: videoId },
          };
        }
        throw new ConflictException({
          error: {
            code: 'conflict',
            message: 'A job for this video is already running with a different language',
            details: {},
          },
        });
      }

      if (!refresh) {
        const cache = this.cacheHit(userId, videoId, effective);
        if (cache !== null) {
          this.sqlite.db.exec('COMMIT');
          return { status: 200, body: { video: cache } };
        }
      }

      const now = new Date().toISOString();
      const jobId = createJobId();
      const refreshStage = refresh ? 'all' : null;
      this.sqlite.db
        .prepare(
          `INSERT INTO videos (
            user_id, video_id, source_url, status, updated_at
          ) VALUES (?, ?, ?, 'processing', ?)
          ON CONFLICT(video_id) DO UPDATE SET
            source_url = excluded.source_url,
            status = 'processing',
            updated_at = excluded.updated_at`,
        )
        .run(userId, videoId, url, now);
      this.sqlite.db
        .prepare(
          `INSERT INTO jobs (
            id, user_id, video_id, source_url, status, stage, completed_stages,
            refresh, language, effective_language, refresh_stage,
            error, warnings, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'queued', NULL, '[]', ?, ?, ?, ?, NULL, '[]', ?, ?)`,
        )
        .run(
          jobId,
          userId,
          videoId,
          url,
          refresh ? 1 : 0,
          language,
          effective,
          refreshStage,
          now,
          now,
        );
      this.sqlite.db.exec('COMMIT');
      const job = this.getJob(userId, jobId);
      if (job === null) {
        throw new Error('job insert failed');
      }
      return { status: 202, body: { job, video_id: videoId } };
    } catch (error) {
      try {
        this.sqlite.db.exec('ROLLBACK');
      } catch {
        // Transaction already closed.
      }
      if (error instanceof ConflictException) {
        throw error;
      }
      const active = this.activeJob(userId, videoId);
      if (active !== null) {
        if ((active.effective_language ?? null) === effective) {
          return {
            status: 202,
            body: { job: toJobView(active), video_id: videoId },
          };
        }
        throw new ConflictException({
          error: {
            code: 'conflict',
            message: 'A job for this video is already running with a different language',
            details: {},
          },
        });
      }
      throw error;
    }
  }

  refresh(
    userId: string,
    input: {
      videoId: string;
      stage?: string;
      language?: string;
    },
  ): { status: 202; body: { job: JobView; video_id: string } } {
    this.requireReady();
    this.requireVideoId(input.videoId);
    if (
      input.language !== undefined &&
      (typeof input.language !== 'string' || input.language.trim().length === 0)
    ) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid request body',
          details: { fields: { language: 'non-empty string' } },
        },
      });
    }
    const stage = input.stage ?? 'all';
    if (!['ingest', 'notes', 'recall', 'export', 'all'].includes(stage)) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid refresh stage',
          details: {},
        },
      });
    }
    const language =
      typeof input.language === 'string' && input.language.trim().length > 0
        ? input.language
        : null;
    const effective =
      resolveEffectiveLanguage(language ?? undefined, this.config.language) ??
      null;
    this.reconcileVideo(userId, input.videoId);
    const existing = this.ownedVideo(userId, input.videoId);
    if (existing === undefined) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Video not found', details: {} },
      });
    }
    if (stage !== 'all' && stage !== 'ingest') {
      this.assertUpstream(input.videoId, stage);
    }

    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      const active = this.activeJob(userId, input.videoId);
      if (active !== null) {
        this.sqlite.db.exec('COMMIT');
        if (
          active.refresh_stage === stage &&
          (active.effective_language ?? null) === effective
        ) {
          return {
            status: 202,
            body: { job: toJobView(active), video_id: input.videoId },
          };
        }
        throw new ConflictException({
          error: {
            code: 'conflict',
            message: 'A different job for this video is already running',
            details: {},
          },
        });
      }
      const now = new Date().toISOString();
      const jobId = createJobId();
      const sourceUrl =
        existing?.source_url ??
        `https://www.youtube.com/watch?v=${input.videoId}`;
      this.sqlite.db
        .prepare(
          `INSERT INTO videos (
            user_id, video_id, source_url, status, updated_at
          ) VALUES (?, ?, ?, 'processing', ?)
          ON CONFLICT(video_id) DO UPDATE SET
            status = 'processing',
            updated_at = excluded.updated_at`,
        )
        .run(userId, input.videoId, sourceUrl, now);
      this.sqlite.db
        .prepare(
          `INSERT INTO jobs (
            id, user_id, video_id, source_url, status, stage, completed_stages,
            refresh, language, effective_language, refresh_stage,
            error, warnings, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'queued', NULL, '[]', 1, ?, ?, ?, NULL, '[]', ?, ?)`,
        )
        .run(
          jobId,
          userId,
          input.videoId,
          sourceUrl,
          language,
          effective,
          stage,
          now,
          now,
        );
      this.sqlite.db.exec('COMMIT');
      const job = this.getJob(userId, jobId);
      if (job === null) {
        throw new Error('job insert failed');
      }
      return { status: 202, body: { job, video_id: input.videoId } };
    } catch (error) {
      try {
        this.sqlite.db.exec('ROLLBACK');
      } catch {
        // Transaction already closed.
      }
      throw error;
    }
  }

  getJob(userId: string, id: string): JobView | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?')
      .get(id, userId) as JobRow | undefined;
    return row === undefined ? null : toJobView(row);
  }

  requireVideoId(videoId: string): void {
    if (!VIDEO_ID.test(videoId)) {
      throw new BadRequestException({
        error: {
          code: 'invalid_video_id',
          message: 'Invalid video id',
          details: {},
        },
      });
    }
  }

  getVideo(
    userId: string,
    videoId: string,
  ): { video: VideoView; job: JobView | null } {
    this.requireVideoId(videoId);
    this.reconcileVideo(userId, videoId);
    const row = this.ownedVideo(userId, videoId);
    if (row === undefined) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Video not found', details: {} },
      });
    }
    const jobRow = this.sqlite.db
      .prepare(
        'SELECT * FROM jobs WHERE user_id = ? AND video_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(userId, videoId) as JobRow | undefined;
    return {
      video: toVideoView(row),
      job: jobRow === undefined ? null : toJobView(jobRow),
    };
  }

  listVideos(
    userId: string,
    limitRaw?: string,
    offsetRaw?: string,
  ): {
    items: VideoView[];
    limit: number;
    offset: number;
    total: number;
  } {
    const limit = limitRaw === undefined ? 20 : Number(limitRaw);
    const offset = offsetRaw === undefined ? 0 : Number(offsetRaw);
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new BadRequestException({
        error: {
          code: 'validation_error',
          message: 'Invalid query parameters',
          details: { fields: { limit, offset } },
        },
      });
    }
    this.reconcileAll(userId);
    const total = (
      this.sqlite.db
        .prepare('SELECT COUNT(*) AS n FROM videos WHERE user_id = ?')
        .get(userId) as {
        n: number;
      }
    ).n;
    const rows = this.sqlite.db
      .prepare(
        'SELECT * FROM videos WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?',
      )
      .all(userId, limit, offset) as VideoRow[];
    return {
      items: rows.map(toVideoView),
      limit,
      offset,
      total,
    };
  }

  hasActiveJob(userId: string, videoId: string): boolean {
    return this.activeJob(userId, videoId) !== null;
  }

  getTranscript(userId: string, videoId: string): {
    transcript: unknown;
    metadata: unknown;
  } {
    this.requireIdle(userId, videoId, 'Transcript not found');
    const dir = this.store.videoDir(videoId);
    const transcriptPath = join(dir, 'transcript.json');
    const metadataPath = join(dir, 'metadata.json');
    if (!existsSync(transcriptPath) || !existsSync(metadataPath)) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Transcript not found', details: {} },
      });
    }
    try {
      return {
        transcript: transcriptDocumentSchema.parse(
          JSON.parse(readFileSync(transcriptPath, 'utf8')),
        ),
        metadata: metadataDocumentSchema.parse(
          JSON.parse(readFileSync(metadataPath, 'utf8')),
        ),
      };
    } catch {
      throw new UnprocessableEntityException({
        error: {
          code: 'invalid_artifact',
          message: `Stored files for video ${videoId} are invalid; run youtube-notes ingest https://www.youtube.com/watch?v=${videoId} --force`,
          details: {},
        },
      });
    }
  }

  getNotes(userId: string, videoId: string): { study_pack: StudyPack; markdown: string } {
    this.requireIdle(userId, videoId, 'Notes not found');
    const pack = this.readPack(videoId, true);
    const markdown = this.readOrRepairMarkdown(videoId, 'notes.md', () =>
      renderMarkdown(pack),
    );
    return { study_pack: pack, markdown };
  }

  getNotesMarkdown(userId: string, videoId: string): string {
    this.requireIdle(userId, videoId, 'Notes not found');
    const pack = this.readPack(videoId, true);
    return this.readOrRepairMarkdown(videoId, 'notes.md', () =>
      renderMarkdown(pack),
    );
  }

  getRecall(userId: string, videoId: string): {
    flashcards: StudyPack['flashcards'];
    quizzes: StudyPack['quizzes'];
    recall_model: string | undefined;
    markdown: string;
  } {
    this.requireIdle(userId, videoId, 'Recall not found');
    const pack = this.readPack(videoId, false);
    if (pack.flashcards.length === 0 || pack.quizzes.length === 0) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Recall not found', details: {} },
      });
    }
    const markdown = this.readOrRepairMarkdown(videoId, 'recall.md', () =>
      renderRecall(pack),
    );
    return {
      flashcards: pack.flashcards,
      quizzes: pack.quizzes,
      recall_model: pack.recall_model,
      markdown,
    };
  }

  getRecallMarkdown(userId: string, videoId: string): string {
    this.requireIdle(userId, videoId, 'Recall not found');
    const pack = this.readPack(videoId, false);
    if (pack.flashcards.length === 0 || pack.quizzes.length === 0) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'Recall not found', details: {} },
      });
    }
    return this.readOrRepairMarkdown(videoId, 'recall.md', () =>
      renderRecall(pack),
    );
  }

  getPdf(userId: string, videoId: string): Buffer {
    this.requireIdle(userId, videoId, 'PDF not found');
    const pdfPath = join(this.store.videoDir(videoId), 'study.pdf');
    if (existsSync(pdfPath)) {
      return readFileSync(pdfPath);
    }
    const packPath = join(this.store.videoDir(videoId), 'study_pack.json');
    if (!existsSync(packPath)) {
      throw new NotFoundException({
        error: { code: 'not_found', message: 'PDF not found', details: {} },
      });
    }
    try {
      const pack = studyPackSchema.parse(
        JSON.parse(readFileSync(packPath, 'utf8')),
      );
      if (pack.flashcards.length === 0 || pack.quizzes.length === 0) {
        throw new NotFoundException({
          error: { code: 'not_found', message: 'PDF not found', details: {} },
        });
      }
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      throw new UnprocessableEntityException({
        error: {
          code: 'invalid_artifact',
          message: 'PDF export failed',
          details: {},
        },
      });
    }
    throw new UnprocessableEntityException({
      error: {
        code: 'invalid_artifact',
        message: 'PDF export failed',
        details: {},
      },
    });
  }

  private assertUpstream(videoId: string, stage: string): void {
    const dir = this.store.videoDir(videoId);
    if (stage === 'notes') {
      const transcriptPath = join(dir, 'transcript.json');
      const metadataPath = join(dir, 'metadata.json');
      if (!existsSync(transcriptPath) || !existsSync(metadataPath)) {
        throw new UnprocessableEntityException({
          error: {
            code: 'missing_transcript',
            message: `No transcript found for video ${videoId}; run youtube-notes ingest https://www.youtube.com/watch?v=${videoId} first`,
            details: {},
          },
        });
      }
      try {
        transcriptDocumentSchema.parse(
          JSON.parse(readFileSync(transcriptPath, 'utf8')),
        );
        metadataDocumentSchema.parse(
          JSON.parse(readFileSync(metadataPath, 'utf8')),
        );
      } catch {
        throw new UnprocessableEntityException({
          error: {
            code: 'invalid_artifact',
            message: `Stored files for video ${videoId} are invalid; run youtube-notes ingest https://www.youtube.com/watch?v=${videoId} --force`,
            details: {},
          },
        });
      }
    }
    if (stage === 'recall' || stage === 'export') {
      const packPath = join(dir, 'study_pack.json');
      if (!existsSync(packPath)) {
        throw new UnprocessableEntityException({
          error: {
            code: 'missing_pack',
            message: `No study notes found for video ${videoId}; run youtube-notes notes https://www.youtube.com/watch?v=${videoId} first`,
            details: {},
          },
        });
      }
      try {
        const pack = studyPackSchema.parse(
          JSON.parse(readFileSync(packPath, 'utf8')),
        );
        if (pack.topics.length === 0) {
          throw new Error('zero topics');
        }
      } catch {
        throw new UnprocessableEntityException({
          error: {
            code: 'invalid_artifact',
            message: `Study notes for video ${videoId} are invalid; run youtube-notes notes https://www.youtube.com/watch?v=${videoId} --refresh`,
            details: {},
          },
        });
      }
    }
  }

  private requireIdle(
    userId: string,
    videoId: string,
    missing: string,
  ): void {
    this.requireVideoId(videoId);
    this.reconcileVideo(userId, videoId);
    if (this.ownedVideo(userId, videoId) === undefined) {
      throw new NotFoundException({
        error: { code: 'not_found', message: missing, details: {} },
      });
    }
    if (this.activeJob(userId, videoId) !== null) {
      throw new ConflictException({
        error: {
          code: 'conflict',
          message: 'Artifacts are unavailable while a job is running',
          details: {},
        },
      });
    }
  }

  private readPack(videoId: string, notesOnly: boolean): StudyPack {
    const packPath = join(this.store.videoDir(videoId), 'study_pack.json');
    if (!existsSync(packPath)) {
      throw new NotFoundException({
        error: {
          code: 'not_found',
          message: notesOnly ? 'Notes not found' : 'Recall not found',
          details: {},
        },
      });
    }
    try {
      return studyPackSchema.parse(
        JSON.parse(readFileSync(packPath, 'utf8')),
      );
    } catch {
      throw new UnprocessableEntityException({
        error: {
          code: 'invalid_artifact',
          message: `Study notes for video ${videoId} are invalid; run youtube-notes notes https://www.youtube.com/watch?v=${videoId} --refresh`,
          details: {},
        },
      });
    }
  }

  private readOrRepairMarkdown(
    videoId: string,
    name: 'notes.md' | 'recall.md',
    render: () => string,
  ): string {
    const path = join(this.store.videoDir(videoId), name);
    if (existsSync(path)) {
      return readFileSync(path, 'utf8');
    }
    const markdown = render();
    writeFileSync(path, markdown);
    return markdown;
  }

  private ownedVideo(userId: string, videoId: string): VideoRow | undefined {
    return this.sqlite.db
      .prepare('SELECT * FROM videos WHERE user_id = ? AND video_id = ?')
      .get(userId, videoId) as VideoRow | undefined;
  }

  private activeJobAny(videoId: string): JobRow | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT * FROM jobs WHERE video_id = ? AND status IN ('queued', 'running') LIMIT 1`,
      )
      .get(videoId) as JobRow | undefined;
    return row ?? null;
  }

  private activeJob(userId: string, videoId: string): JobRow | null {
    const row = this.sqlite.db
      .prepare(
        `SELECT * FROM jobs WHERE user_id = ? AND video_id = ? AND status IN ('queued', 'running') LIMIT 1`,
      )
      .get(userId, videoId) as JobRow | undefined;
    return row ?? null;
  }

  private cacheHit(
    userId: string,
    videoId: string,
    effective: string | null,
  ): VideoView | null {
    const row = this.ownedVideo(userId, videoId);
    if (row === undefined || row.status !== 'ready') {
      return null;
    }
    const files = this.readCacheFiles(videoId);
    if (files === null) {
      return null;
    }
    const languageOk =
      effective === null || files.language_code === effective;
    const modelOk =
      files.model === this.config.model &&
      files.recall_model === this.config.model;
    if (!languageOk || !modelOk) {
      return null;
    }
    return toVideoView(row);
  }

  private readCacheFiles(videoId: string): {
    language_code: string;
    model: string | undefined;
    recall_model: string | undefined;
  } | null {
    const dir = this.store.videoDir(videoId);
    try {
      const transcript = JSON.parse(
        readFileSync(join(dir, 'transcript.json'), 'utf8'),
      ) as { language_code?: string };
      const pack = studyPackSchema.parse(
        JSON.parse(readFileSync(join(dir, 'study_pack.json'), 'utf8')),
      );
      if (
        !existsSync(join(dir, 'recall.md')) ||
        !existsSync(join(dir, 'study.pdf')) ||
        typeof transcript.language_code !== 'string'
      ) {
        return null;
      }
      return {
        language_code: transcript.language_code,
        model: pack.model,
        recall_model: pack.recall_model,
      };
    } catch {
      return null;
    }
  }

  reconcileAll(userId?: string): void {
    // SPEC_DEVIATION: HTTP list/get still scans DATA_DIR/<video_id>/ leftovers
    // and may attach NULL-owner rows to the authenticated user.
    // Reason: S3 keeps the global path layout so JOB-08/JOB-26 still restore
    // from disk. AUTH-39 and AUTH-42 stop this in S4.
    const ids = new Set<string>();
    if (userId !== undefined && existsSync(this.config.dataDir)) {
      for (const name of readdirSync(this.config.dataDir)) {
        if (VIDEO_ID.test(name)) {
          ids.add(name);
        }
      }
    }
    const rows =
      userId === undefined
        ? (this.sqlite.db
            .prepare('SELECT video_id FROM videos')
            .all() as Array<{ video_id: string }>)
        : (this.sqlite.db
            .prepare('SELECT video_id FROM videos WHERE user_id = ?')
            .all(userId) as Array<{ video_id: string }>);
    for (const row of rows) {
      ids.add(row.video_id);
    }
    for (const id of ids) {
      this.reconcileVideo(userId, id);
    }
  }

  reconcileVideo(userId: string | undefined, videoId: string): void {
    const dir = this.store.videoDir(videoId);
    const active =
      userId === undefined
        ? this.activeJobAny(videoId)
        : this.activeJob(userId, videoId);
    const hasDir = existsSync(dir);
    const ownerId = userId ?? active?.user_id ?? null;
    if (!hasDir && active !== null) {
      const now = new Date().toISOString();
      this.sqlite.db
        .prepare(
          `INSERT INTO videos (user_id, video_id, source_url, status, updated_at)
           VALUES (?, ?, ?, 'processing', ?)
           ON CONFLICT(video_id) DO UPDATE SET status = 'processing', updated_at = excluded.updated_at`,
        )
        .run(ownerId, videoId, active.source_url, now);
      return;
    }
    if (!hasDir) {
      if (userId === undefined) {
        this.sqlite.db
          .prepare('DELETE FROM videos WHERE video_id = ?')
          .run(videoId);
      } else {
        this.sqlite.db
          .prepare('DELETE FROM videos WHERE video_id = ? AND user_id = ?')
          .run(videoId, userId);
      }
      return;
    }
    const flags = {
      transcript: existsSync(join(dir, 'transcript.json')) ? 1 : 0,
      notes: existsSync(join(dir, 'study_pack.json')) ? 1 : 0,
      recall: existsSync(join(dir, 'recall.md')) ? 1 : 0,
      pdf: existsSync(join(dir, 'study.pdf')) ? 1 : 0,
    };
    const meta = this.readMeta(videoId);
    const latest =
      userId === undefined
        ? (this.sqlite.db
            .prepare(
              'SELECT * FROM jobs WHERE video_id = ? ORDER BY created_at DESC LIMIT 1',
            )
            .get(videoId) as JobRow | undefined)
        : (this.sqlite.db
            .prepare(
              'SELECT * FROM jobs WHERE user_id = ? AND video_id = ? ORDER BY created_at DESC LIMIT 1',
            )
            .get(userId, videoId) as JobRow | undefined);
    let existing =
      userId === undefined
        ? (this.sqlite.db
            .prepare('SELECT * FROM videos WHERE video_id = ?')
            .get(videoId) as VideoRow | undefined)
        : this.ownedVideo(userId, videoId);
    if (userId !== undefined) {
      const anyRow = this.sqlite.db
        .prepare('SELECT * FROM videos WHERE video_id = ?')
        .get(videoId) as VideoRow | undefined;
      if (anyRow !== undefined && anyRow.user_id !== null && anyRow.user_id !== userId) {
        return;
      }
      if (anyRow !== undefined && anyRow.user_id === null) {
        this.sqlite.db
          .prepare(
            'UPDATE videos SET user_id = ? WHERE video_id = ? AND user_id IS NULL',
          )
          .run(userId, videoId);
        existing = this.ownedVideo(userId, videoId);
      }
    }
    const ready =
      flags.transcript === 1 &&
      flags.notes === 1 &&
      flags.recall === 1 &&
      flags.pdf === 1 &&
      this.readCacheFiles(videoId) !== null;
    const status =
      active !== null
        ? 'processing'
        : ready
          ? 'ready'
          : latest?.status === 'failed'
            ? 'failed'
            : 'incomplete';
    const sourceUrl =
      existing?.source_url ??
      meta.source_url ??
      `https://www.youtube.com/watch?v=${videoId}`;
    const unchanged =
      existing !== undefined &&
      existing.source_url === sourceUrl &&
      existing.title === meta.title &&
      existing.channel === meta.channel &&
      existing.language_code === meta.language_code &&
      existing.is_generated === meta.is_generated &&
      existing.model === meta.model &&
      existing.recall_model === meta.recall_model &&
      existing.status === status &&
      existing.artifact_transcript === flags.transcript &&
      existing.artifact_notes === flags.notes &&
      existing.artifact_recall === flags.recall &&
      existing.artifact_pdf === flags.pdf;
    if (unchanged) {
      return;
    }
    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `INSERT INTO videos (
          user_id, video_id, source_url, title, channel, language_code, is_generated,
          model, recall_model, status, artifact_transcript, artifact_notes,
          artifact_recall, artifact_pdf, warnings, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(video_id) DO UPDATE SET
          source_url = excluded.source_url,
          title = excluded.title,
          channel = excluded.channel,
          language_code = excluded.language_code,
          is_generated = excluded.is_generated,
          model = excluded.model,
          recall_model = excluded.recall_model,
          status = excluded.status,
          artifact_transcript = excluded.artifact_transcript,
          artifact_notes = excluded.artifact_notes,
          artifact_recall = excluded.artifact_recall,
          artifact_pdf = excluded.artifact_pdf,
          updated_at = excluded.updated_at`,
      )
      .run(
        ownerId ?? latest?.user_id ?? null,
        videoId,
        sourceUrl,
        meta.title,
        meta.channel,
        meta.language_code,
        meta.is_generated,
        meta.model,
        meta.recall_model,
        status,
        flags.transcript,
        flags.notes,
        flags.recall,
        flags.pdf,
        existing?.warnings ?? '[]',
        now,
      );
  }

  private requireReady(): void {
    if (!this.sqlite.canOpen()) {
      throw new ServiceUnavailableException({
        error: {
          code: 'not_ready',
          message: 'Process cannot accept jobs',
          details: {},
        },
      });
    }
  }

  private readMeta(videoId: string): {
    source_url: string | null;
    title: string | null;
    channel: string | null;
    language_code: string | null;
    is_generated: number | null;
    model: string | null;
    recall_model: string | null;
  } {
    const dir = this.store.videoDir(videoId);
    let source_url: string | null = null;
    let title: string | null = null;
    let channel: string | null = null;
    let language_code: string | null = null;
    let is_generated: number | null = null;
    let model: string | null = null;
    let recall_model: string | null = null;
    try {
      const metadata = JSON.parse(
        readFileSync(join(dir, 'metadata.json'), 'utf8'),
      ) as { source_url?: string; title?: string; channel?: string };
      source_url = metadata.source_url ?? null;
      title = metadata.title ?? null;
      channel = metadata.channel ?? null;
    } catch {
      // Keep nulls.
    }
    try {
      const transcript = JSON.parse(
        readFileSync(join(dir, 'transcript.json'), 'utf8'),
      ) as { language_code?: string; is_generated?: boolean };
      language_code = transcript.language_code ?? null;
      is_generated =
        transcript.is_generated === undefined
          ? null
          : transcript.is_generated
            ? 1
            : 0;
    } catch {
      // Keep nulls.
    }
    try {
      const pack = JSON.parse(
        readFileSync(join(dir, 'study_pack.json'), 'utf8'),
      ) as { model?: string; recall_model?: string };
      model = pack.model ?? null;
      recall_model = pack.recall_model ?? null;
    } catch {
      // Keep nulls.
    }
    return {
      source_url,
      title,
      channel,
      language_code,
      is_generated,
      model,
      recall_model,
    };
  }
}
