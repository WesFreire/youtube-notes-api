import type { JobRow, StageName, VideoRow } from '../storage/sqlite';

export type JobView = {
  id: string;
  video_id: string;
  status: JobRow['status'];
  stage: StageName | null;
  progress: { completed_stages: number; total_stages: number };
  refresh: boolean;
  refresh_stage: string | null;
  language: string | null;
  effective_language: string | null;
  error: unknown;
  warnings: string[];
  created_at: string;
  updated_at: string;
};

export type VideoView = {
  video_id: string;
  source_url: string;
  title: string | null;
  channel: string | null;
  language_code: string | null;
  is_generated: boolean | null;
  model: string | null;
  recall_model: string | null;
  status: VideoRow['status'];
  artifacts: {
    transcript: boolean;
    notes: boolean;
    recall: boolean;
    pdf: boolean;
  };
  warnings: string[];
  updated_at: string;
};

export function stageList(refreshStage: string | null): StageName[] {
  if (
    refreshStage === 'ingest' ||
    refreshStage === 'notes' ||
    refreshStage === 'recall' ||
    refreshStage === 'export'
  ) {
    return [refreshStage];
  }
  return ['ingest', 'notes', 'recall', 'export'];
}

export function toJobView(row: JobRow): JobView {
  const completed = JSON.parse(row.completed_stages) as string[];
  return {
    id: row.id,
    video_id: row.video_id,
    status: row.status,
    stage: row.stage,
    progress: {
      completed_stages: completed.length,
      total_stages: stageList(row.refresh_stage).length,
    },
    refresh: row.refresh === 1,
    refresh_stage: row.refresh_stage,
    language: row.language,
    effective_language: row.effective_language,
    error: row.error === null ? null : JSON.parse(row.error),
    warnings: JSON.parse(row.warnings) as string[],
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toVideoView(row: VideoRow): VideoView {
  return {
    video_id: row.video_id,
    source_url: row.source_url,
    title: row.title,
    channel: row.channel,
    language_code: row.language_code,
    is_generated:
      row.is_generated === null ? null : row.is_generated === 1,
    model: row.model,
    recall_model: row.recall_model,
    status: row.status,
    artifacts: {
      transcript: row.artifact_transcript === 1,
      notes: row.artifact_notes === 1,
      recall: row.artifact_recall === 1,
      pdf: row.artifact_pdf === 1,
    },
    warnings: JSON.parse(row.warnings) as string[],
    updated_at: row.updated_at,
  };
}
