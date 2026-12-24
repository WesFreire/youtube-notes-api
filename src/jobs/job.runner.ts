import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { ExportService } from '../export/export.service';
import { IngestService } from '../ingest/ingest.service';
import { NotesService } from '../notes/notes.service';
import { RecallService } from '../recall/recall.service';
import { ArtifactStore } from '../storage/artifact.store';
import { SqliteIndex, type JobRow, type StageName } from '../storage/sqlite';
import { errorCodeForMessage } from './error-code';
import { JobsService, SQLITE_INDEX } from './jobs.service';
import { stageList } from './job-view';

@Injectable()
export class JobRunner implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private active = 0;
  private stopped = false;

  constructor(
    @Inject(SQLITE_INDEX) private readonly sqlite: SqliteIndex,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly ingest: IngestService,
    private readonly notes: NotesService,
    private readonly recall: RecallService,
    private readonly exportService: ExportService,
    private readonly store: ArtifactStore,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.recover();
    this.timer = setInterval(() => {
      void this.tick();
    }, 25);
  }

  recover(): void {
    if (!this.sqlite.canOpen()) {
      return;
    }
    this.cleanupTemps();
    this.sqlite.db
      .prepare(
        `UPDATE jobs SET status = 'queued', updated_at = ? WHERE status = 'running' AND user_id IS NOT NULL`,
      )
      .run(new Date().toISOString());
    this.jobs.reconcileAll();
  }

  private cleanupTemps(): void {
    if (!existsSync(this.config.dataDir)) {
      return;
    }
    this.cleanTempNames(this.config.dataDir);
    const usersRoot = join(this.config.dataDir, 'users');
    if (!existsSync(usersRoot)) {
      return;
    }
    for (const userName of readdirSync(usersRoot)) {
      const userDir = join(usersRoot, userName);
      this.cleanTempNames(userDir);
      try {
        for (const videoName of readdirSync(userDir)) {
          this.cleanTempNames(join(userDir, videoName));
        }
      } catch {
        // Skip unreadable user prefixes.
      }
    }
  }

  private cleanTempNames(dir: string): void {
    if (!existsSync(dir)) {
      return;
    }
    try {
      for (const name of readdirSync(dir)) {
        if (name.startsWith('.tmp-') || name.startsWith('.bak-')) {
          rmSync(join(dir, name), { recursive: true, force: true });
        }
      }
    } catch {
      // Skip unreadable entries.
    }
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
    }
  }

  private async tick(): Promise<void> {
    if (this.stopped || this.active >= this.config.jobConcurrency) {
      return;
    }
    if (!this.sqlite.canOpen()) {
      return;
    }
    let job: JobRow | null = null;
    try {
      job = this.claim();
    } catch {
      return;
    }
    if (job === null) {
      return;
    }
    this.active += 1;
    try {
      await this.runJob(job);
    } finally {
      this.active -= 1;
    }
  }

  private claim(): JobRow | null {
    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.sqlite.db
        .prepare(
          `SELECT * FROM jobs WHERE status = 'queued' AND user_id IS NOT NULL ORDER BY created_at ASC LIMIT 1`,
        )
        .get() as JobRow | undefined;
      if (row === undefined) {
        this.sqlite.db.exec('COMMIT');
        return null;
      }
      const now = new Date().toISOString();
      this.sqlite.db
        .prepare(
          `UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?`,
        )
        .run(now, row.id);
      this.sqlite.db.exec('COMMIT');
      return { ...row, status: 'running', updated_at: now };
    } catch (error) {
      this.sqlite.db.exec('ROLLBACK');
      throw error;
    }
  }

  private scopedStore(job: JobRow): ArtifactStore {
    if (job.user_id === null) {
      throw new Error('unowned job');
    }
    return this.store.forUser(job.user_id);
  }

  private async runJob(job: JobRow): Promise<void> {
    const store = this.scopedStore(job);
    const stages = stageList(job.refresh_stage);
    const completed = JSON.parse(job.completed_stages) as StageName[];
    const warnings: string[] = JSON.parse(job.warnings) as string[];
    const snapshot = this.snapshotIfRefresh(job, store);
    let currentStage: StageName | null = null;
    try {
      for (const stage of stages) {
        if (completed.includes(stage)) {
          continue;
        }
        currentStage = stage;
        this.setStage(job.id, stage);
        const refresh =
          job.refresh === 1 ||
          job.refresh_stage === 'ingest' ||
          job.refresh_stage === 'notes' ||
          job.refresh_stage === 'recall' ||
          job.refresh_stage === 'export' ||
          job.refresh_stage === 'all';
        if (stage === 'ingest') {
          const result = await this.ingest.run(
            job.source_url,
            job.effective_language ?? undefined,
            refresh,
            store,
          );
          if (!result.ok) {
            throw new Error(result.error_message ?? 'Ingest failed');
          }
          warnings.push(...result.warnings);
        } else if (stage === 'notes') {
          const result = await this.notes.run(
            job.video_id,
            job.source_url,
            refresh,
            store,
          );
          if (!result.ok) {
            throw new Error(result.error_message ?? 'Note generation failed');
          }
          warnings.push(...result.warnings);
        } else if (stage === 'recall') {
          const result = await this.recall.run(job.video_id, refresh, store);
          if (!result.ok) {
            throw new Error(
              result.error_message ?? 'Recall generation failed',
            );
          }
          warnings.push(...result.warnings);
        } else {
          const result = await this.exportService.run(
            job.video_id,
            refresh,
            job.source_url,
            store,
          );
          if (!result.ok) {
            throw new Error(result.error_message ?? 'PDF export failed');
          }
        }
        completed.push(stage);
        this.checkpoint(job, completed, warnings, store);
      }
      this.finish(job, 'succeeded', warnings, null, store);
      this.dropSnapshot(snapshot);
    } catch (error) {
      this.restoreSnapshot(job.video_id, snapshot, store);
      const message = error instanceof Error ? error.message : String(error);
      this.finish(job, 'failed', warnings, {
        code: errorCodeForMessage(message, currentStage),
        message,
        details: {},
      }, store);
    }
  }

  private snapshotIfRefresh(job: JobRow, store: ArtifactStore): string | null {
    if (job.refresh !== 1) {
      return null;
    }
    const dir = store.videoDir(job.video_id);
    if (!existsSync(dir)) {
      return null;
    }
    const snapshot = join(store.baseDir(), `.bak-${job.video_id}-${job.id}`);
    cpSync(dir, snapshot, { recursive: true });
    return snapshot;
  }

  private restoreSnapshot(
    videoId: string,
    snapshot: string | null,
    store: ArtifactStore,
  ): void {
    if (snapshot === null || !existsSync(snapshot)) {
      return;
    }
    const dir = store.videoDir(videoId);
    rmSync(dir, { recursive: true, force: true });
    cpSync(snapshot, dir, { recursive: true });
    rmSync(snapshot, { recursive: true, force: true });
  }

  private dropSnapshot(snapshot: string | null): void {
    if (snapshot !== null) {
      rmSync(snapshot, { recursive: true, force: true });
    }
  }

  private setStage(jobId: string, stage: StageName): void {
    this.sqlite.db
      .prepare(`UPDATE jobs SET stage = ?, updated_at = ? WHERE id = ?`)
      .run(stage, new Date().toISOString(), jobId);
  }

  private checkpoint(
    job: JobRow,
    completed: StageName[],
    warnings: string[],
    store: ArtifactStore,
  ): void {
    const flags = this.artifactFlags(job.video_id, store);
    const now = new Date().toISOString();
    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      this.sqlite.db
        .prepare(
          `UPDATE jobs SET completed_stages = ?, warnings = ?, updated_at = ? WHERE id = ?`,
        )
        .run(JSON.stringify(completed), JSON.stringify(warnings), now, job.id);
      this.sqlite.db
        .prepare(
          `UPDATE videos SET
            artifact_transcript = ?, artifact_notes = ?, artifact_recall = ?, artifact_pdf = ?,
            warnings = ?, updated_at = ?
           WHERE user_id = ? AND video_id = ?`,
        )
        .run(
          flags.transcript,
          flags.notes,
          flags.recall,
          flags.pdf,
          JSON.stringify(warnings),
          now,
          job.user_id,
          job.video_id,
        );
      this.sqlite.db.exec('COMMIT');
    } catch (error) {
      this.sqlite.db.exec('ROLLBACK');
      throw error;
    }
  }

  private finish(
    job: JobRow,
    status: 'succeeded' | 'failed',
    warnings: string[],
    error: { code: string; message: string; details: Record<string, never> } | null,
    store: ArtifactStore,
  ): void {
    const flags = this.artifactFlags(job.video_id, store);
    const meta = this.readMeta(job.video_id, store);
    const now = new Date().toISOString();
    const videoStatus =
      status === 'succeeded' &&
      flags.transcript &&
      flags.notes &&
      flags.recall &&
      flags.pdf
        ? 'ready'
        : status === 'failed'
          ? 'failed'
          : 'incomplete';
    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      this.sqlite.db
        .prepare(
          `UPDATE jobs SET status = ?, stage = NULL, warnings = ?, error = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          status,
          JSON.stringify(warnings),
          error === null ? null : JSON.stringify(error),
          now,
          job.id,
        );
      this.sqlite.db
        .prepare(
          `UPDATE videos SET
            title = ?, channel = ?, language_code = ?, is_generated = ?,
            model = ?, recall_model = ?, status = ?,
            artifact_transcript = ?, artifact_notes = ?, artifact_recall = ?, artifact_pdf = ?,
            warnings = ?, updated_at = ?
           WHERE user_id = ? AND video_id = ?`,
        )
        .run(
          meta.title,
          meta.channel,
          meta.language_code,
          meta.is_generated,
          meta.model,
          meta.recall_model,
          videoStatus,
          flags.transcript,
          flags.notes,
          flags.recall,
          flags.pdf,
          JSON.stringify(warnings),
          now,
          job.user_id,
          job.video_id,
        );
      this.sqlite.db.exec('COMMIT');
    } catch (err) {
      this.sqlite.db.exec('ROLLBACK');
      throw err;
    }
  }

  private artifactFlags(
    videoId: string,
    store: ArtifactStore,
  ): {
    transcript: number;
    notes: number;
    recall: number;
    pdf: number;
  } {
    const dir = store.videoDir(videoId);
    return {
      transcript: existsSync(join(dir, 'transcript.json')) ? 1 : 0,
      notes: existsSync(join(dir, 'study_pack.json')) ? 1 : 0,
      recall: existsSync(join(dir, 'recall.md')) ? 1 : 0,
      pdf: existsSync(join(dir, 'study.pdf')) ? 1 : 0,
    };
  }

  private readMeta(
    videoId: string,
    store: ArtifactStore,
  ): {
    title: string | null;
    channel: string | null;
    language_code: string | null;
    is_generated: number | null;
    model: string | null;
    recall_model: string | null;
  } {
    const dir = store.videoDir(videoId);
    let title: string | null = null;
    let channel: string | null = null;
    let language_code: string | null = null;
    let is_generated: number | null = null;
    let model: string | null = null;
    let recall_model: string | null = null;
    try {
      const metadata = JSON.parse(
        readFileSync(join(dir, 'metadata.json'), 'utf8'),
      ) as { title?: string; channel?: string };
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
      title,
      channel,
      language_code,
      is_generated,
      model,
      recall_model,
    };
  }
}
