import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { resolveEffectiveLanguage } from '../ingest/effective-language';
import { parseVideoId } from '../youtube/urls';
import { SqliteIndex, type JobRow, type VideoRow } from '../storage/sqlite';
import { createJobId } from './ulid';
import { toJobView, toVideoView, type JobView, type VideoView } from './job-view';

export const SQLITE_INDEX = 'SQLITE_INDEX';

@Injectable()
export class JobsService {
  constructor(
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  submit(input: {
    url: string;
    language?: string;
    refresh?: boolean;
  }): { status: 202; body: { job: JobView; video_id: string } } {
    const videoId = parseVideoId(input.url);
    const refresh = input.refresh === true;
    const language =
      typeof input.language === 'string' && input.language.trim().length > 0
        ? input.language
        : null;
    const effective = resolveEffectiveLanguage(
      language ?? undefined,
      this.config.language,
    );
    const now = new Date().toISOString();
    const jobId = createJobId();
    const refreshStage = refresh ? 'all' : null;
    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      this.sqlite.db
        .prepare(
          `INSERT INTO videos (
            video_id, source_url, status, updated_at
          ) VALUES (?, ?, 'processing', ?)
          ON CONFLICT(video_id) DO UPDATE SET
            source_url = excluded.source_url,
            status = 'processing',
            updated_at = excluded.updated_at`,
        )
        .run(videoId, input.url, now);
      this.sqlite.db
        .prepare(
          `INSERT INTO jobs (
            id, video_id, source_url, status, stage, completed_stages,
            refresh, language, effective_language, refresh_stage,
            error, warnings, created_at, updated_at
          ) VALUES (?, ?, ?, 'queued', NULL, '[]', ?, ?, ?, ?, NULL, '[]', ?, ?)`,
        )
        .run(
          jobId,
          videoId,
          input.url,
          refresh ? 1 : 0,
          language,
          effective ?? null,
          refreshStage,
          now,
          now,
        );
      this.sqlite.db.exec('COMMIT');
    } catch (error) {
      this.sqlite.db.exec('ROLLBACK');
      throw error;
    }
    const job = this.getJob(jobId);
    if (job === null) {
      throw new Error('job insert failed');
    }
    return { status: 202, body: { job, video_id: videoId } };
  }

  getJob(id: string): JobView | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM jobs WHERE id = ?')
      .get(id) as JobRow | undefined;
    return row === undefined ? null : toJobView(row);
  }

  getVideo(videoId: string): { video: VideoView; job: JobView | null } | null {
    const row = this.sqlite.db
      .prepare('SELECT * FROM videos WHERE video_id = ?')
      .get(videoId) as VideoRow | undefined;
    if (row === undefined) {
      return null;
    }
    const jobRow = this.sqlite.db
      .prepare(
        'SELECT * FROM jobs WHERE video_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(videoId) as JobRow | undefined;
    return {
      video: toVideoView(row),
      job: jobRow === undefined ? null : toJobView(jobRow),
    };
  }
}
