import Database from 'better-sqlite3';
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type VideoStatus = 'processing' | 'ready' | 'failed' | 'incomplete';
export type StageName = 'ingest' | 'notes' | 'recall' | 'export';

export type JobRow = {
  id: string;
  user_id: string | null;
  video_id: string;
  source_url: string;
  status: JobStatus;
  stage: StageName | null;
  completed_stages: string;
  refresh: number;
  language: string | null;
  effective_language: string | null;
  refresh_stage: string | null;
  error: string | null;
  warnings: string;
  created_at: string;
  updated_at: string;
};

export type VideoRow = {
  user_id: string | null;
  video_id: string;
  source_url: string;
  title: string | null;
  channel: string | null;
  language_code: string | null;
  is_generated: number | null;
  model: string | null;
  recall_model: string | null;
  status: VideoStatus;
  artifact_transcript: number;
  artifact_notes: number;
  artifact_recall: number;
  artifact_pdf: number;
  warnings: string;
  updated_at: string;
};

export class SqliteIndex {
  private database: Database.Database | undefined;

  constructor(private readonly dataDir: string) {}

  get db(): Database.Database {
    if (this.database === undefined) {
      const path = join(this.dataDir, 'youtube-notes.sqlite');
      const handle = new Database(path);
      handle.pragma('journal_mode = WAL');
      try {
        this.migrate(handle);
      } catch (error) {
        handle.close();
        throw error;
      }
      this.database = handle;
    }
    return this.database;
  }

  canOpen(): boolean {
    try {
      this.db.prepare('SELECT 1').get();
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    this.database?.close();
    this.database = undefined;
  }

  private migrate(db: Database.Database): void {
    this.backupIfNeeded();
    db.exec(`
      CREATE TABLE IF NOT EXISTS videos (
        video_id TEXT PRIMARY KEY,
        source_url TEXT NOT NULL,
        title TEXT,
        channel TEXT,
        language_code TEXT,
        is_generated INTEGER,
        model TEXT,
        recall_model TEXT,
        status TEXT NOT NULL,
        artifact_transcript INTEGER NOT NULL DEFAULT 0,
        artifact_notes INTEGER NOT NULL DEFAULT 0,
        artifact_recall INTEGER NOT NULL DEFAULT 0,
        artifact_pdf INTEGER NOT NULL DEFAULT 0,
        warnings TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        video_id TEXT NOT NULL,
        source_url TEXT NOT NULL,
        status TEXT NOT NULL,
        stage TEXT,
        completed_stages TEXT NOT NULL DEFAULT '[]',
        refresh INTEGER NOT NULL,
        language TEXT,
        effective_language TEXT,
        refresh_stage TEXT,
        error TEXT,
        warnings TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_active
        ON jobs(video_id) WHERE status IN ('queued', 'running');
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
      CREATE TABLE IF NOT EXISTS session_tokens (
        token_hash TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        rotated_at TEXT,
        grace_until TEXT,
        grace_access_jwt TEXT,
        grace_for_hash TEXT,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );
    `);
    this.addColumnIfMissing(db, 'videos', 'user_id', 'TEXT');
    this.addColumnIfMissing(db, 'jobs', 'user_id', 'TEXT');
    this.addColumnIfMissing(db, 'session_tokens', 'grace_for_hash', 'TEXT');
    this.rebuildOwnership(db);
  }

  private rebuildOwnership(db: Database.Database): void {
    const ready = db
      .prepare(
        `SELECT 1 AS ok FROM sqlite_master WHERE type = 'index' AND name = 'videos_user_video'`,
      )
      .get() as { ok: number } | undefined;
    if (ready !== undefined) {
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE videos_new (
          user_id TEXT,
          video_id TEXT NOT NULL,
          source_url TEXT NOT NULL,
          title TEXT,
          channel TEXT,
          language_code TEXT,
          is_generated INTEGER,
          model TEXT,
          recall_model TEXT,
          status TEXT NOT NULL,
          artifact_transcript INTEGER NOT NULL DEFAULT 0,
          artifact_notes INTEGER NOT NULL DEFAULT 0,
          artifact_recall INTEGER NOT NULL DEFAULT 0,
          artifact_pdf INTEGER NOT NULL DEFAULT 0,
          warnings TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL
        );
      `);
      db.exec(`
        INSERT INTO videos_new (
          user_id, video_id, source_url, title, channel, language_code, is_generated,
          model, recall_model, status, artifact_transcript, artifact_notes,
          artifact_recall, artifact_pdf, warnings, updated_at
        )
        SELECT
          user_id, video_id, source_url, title, channel, language_code, is_generated,
          model, recall_model, status, artifact_transcript, artifact_notes,
          artifact_recall, artifact_pdf, warnings, updated_at
        FROM videos;
      `);
      const videoCounts = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM videos) AS old_n,
            (SELECT COUNT(*) FROM videos_new) AS new_n`,
        )
        .get() as { old_n: number; new_n: number };
      if (videoCounts.old_n !== videoCounts.new_n) {
        throw new Error('videos rebuild count mismatch');
      }
      db.exec(`DROP TABLE videos; ALTER TABLE videos_new RENAME TO videos;`);
      db.exec(`
        CREATE TABLE jobs_new (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          video_id TEXT NOT NULL,
          source_url TEXT NOT NULL,
          status TEXT NOT NULL,
          stage TEXT,
          completed_stages TEXT NOT NULL DEFAULT '[]',
          refresh INTEGER NOT NULL,
          language TEXT,
          effective_language TEXT,
          refresh_stage TEXT,
          error TEXT,
          warnings TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      db.exec(`
        INSERT INTO jobs_new (
          id, user_id, video_id, source_url, status, stage, completed_stages,
          refresh, language, effective_language, refresh_stage, error, warnings,
          created_at, updated_at
        )
        SELECT
          id, user_id, video_id, source_url, status, stage, completed_stages,
          refresh, language, effective_language, refresh_stage, error, warnings,
          created_at, updated_at
        FROM jobs;
      `);
      const jobCounts = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM jobs) AS old_n,
            (SELECT COUNT(*) FROM jobs_new) AS new_n`,
        )
        .get() as { old_n: number; new_n: number };
      if (jobCounts.old_n !== jobCounts.new_n) {
        throw new Error('jobs rebuild count mismatch');
      }
      db.exec(`DROP TABLE jobs; ALTER TABLE jobs_new RENAME TO jobs;`);
      db.exec(`
        CREATE UNIQUE INDEX videos_user_video
          ON videos(user_id, video_id) WHERE user_id IS NOT NULL;
        CREATE UNIQUE INDEX videos_legacy_video
          ON videos(video_id) WHERE user_id IS NULL;
        CREATE UNIQUE INDEX jobs_one_active
          ON jobs(user_id, video_id)
          WHERE status IN ('queued', 'running') AND user_id IS NOT NULL;
      `);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  private addColumnIfMissing(
    db: Database.Database,
    table: string,
    column: string,
    type: string,
  ): void {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
      name: string;
    }>;
    if (cols.some((col) => col.name === column)) {
      return;
    }
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  private backupIfNeeded(): void {
    const main = join(this.dataDir, 'youtube-notes.sqlite');
    const backup = join(this.dataDir, 'youtube-notes.sqlite.pre-auth');
    if (!existsSync(main) || existsSync(backup)) {
      return;
    }
    copyFileSync(main, backup);
    for (const suffix of ['-wal', '-shm']) {
      const extra = `${main}${suffix}`;
      if (existsSync(extra)) {
        copyFileSync(extra, `${backup}${suffix}`);
      }
    }
  }
}
