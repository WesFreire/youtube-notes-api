import Database from 'better-sqlite3';
import { join } from 'node:path';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type VideoStatus = 'processing' | 'ready' | 'failed' | 'incomplete';
export type StageName = 'ingest' | 'notes' | 'recall' | 'export';

export type JobRow = {
  id: string;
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
      this.database = new Database(join(this.dataDir, 'youtube-notes.sqlite'));
      this.database.pragma('journal_mode = WAL');
      this.migrate(this.database);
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
    `);
  }
}
