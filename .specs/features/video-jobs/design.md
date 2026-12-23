# Video Jobs Design

**Spec**: `.specs/features/video-jobs/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

`VideosController` validates HTTP input and calls `JobsService`. `JobsService` writes a SQLite job row and returns. `JobRunner` claims jobs, runs the stage list for that job, and updates progress. GET routes read ArtifactStore and the index after reconciliation.

```mermaid
sequenceDiagram
  participant C as Client
  participant API as VideosController
  participant J as JobsService
  participant R as JobRunner
  C->>API: POST /v1/videos
  API->>J: submit
  J-->>C: 202
  R->>R: job stage list
  C->>API: GET /v1/jobs/:id
```

## Components

### JobsService
- **Location**: `src/jobs/jobs.service.ts`
- Effective language: request `language` if non-empty, else `YOUTUBE_NOTES_LANGUAGE` if non-empty, else unset.
- Persist submitted `language` (`null` when omitted), resolved `effective_language` (`null` when unset), and submitted `source_url`.
- Active-job check and insert share one `BEGIN IMMEDIATE` transaction. A unique-constraint loser returns the JOB-06/JOB-22 or JOB-31/JOB-32 response.
- Cache-hit 200 applies only when `refresh` is false, the video is `ready`, no job for that video is `queued` or `running`, stored language matches effective language or effective language is unset, and `model` and `recall_model` equal `YOUTUBE_NOTES_MODEL`.
- Pipeline in-flight 202 when the request effective language equals the active job's stored effective language, including both unset; 409 when it differs.
- Refresh in-flight 202 only when `refresh_stage` and effective language both match the active job; otherwise 409.
- Unique active job per video_id.
- `POST /v1/videos` with `refresh` false stores `refresh_stage` `null`. The same path with `refresh` true stores `refresh_stage` `all`.
- `POST /v1/videos/{video_id}/refresh` defaults `stage` to `all`, stores that value as `refresh_stage`, returns 404 for an unknown video except `stage=all`, and returns 422 when upstream artifacts are missing or invalid.
- POST upserts a `processing` video row with the submitted `source_url` before returning 202.
- Failed or incomplete resubmit with `refresh` false skips stages whose cache keys still match. A skipped stage with invalid required files fails the job with that stage's CLI invalid-file message and does not regenerate.

### JobRunner
- **Location**: `src/jobs/job.runner.ts`
- SQLite is the only queue. Claim with `BEGIN IMMEDIATE`. Claim sets `running`.
- Concurrency from JOB_CONCURRENCY.
- Stage list:
  - `refresh_stage` `null` or `all`: `ingest`, `notes`, `recall`, `export`.
  - `refresh_stage` `ingest`: `ingest` only, with refresh true. Drops notes, recall, and PDF.
  - `refresh_stage` `notes`: `notes` only, with refresh true. Drops recall and PDF.
  - `refresh_stage` `recall`: `recall` only, with refresh true. Drops PDF.
  - `refresh_stage` `export`: `export` only, with refresh true.
- Each stage updates `stage`. After each successful file publish, write artifact flags and append that stage name to `completed_stage_names` in one SQLite transaction, then start the next stage.
- Public progress uses `completed_stages` as the integer length of `completed_stage_names`, and `total_stages` as the length of that job's stage list.
- Success sets `succeeded`. Failure sets `failed` and stores the CLI envelope `error`.
- Copy ingest warnings onto the job and video.
- On boot, delete partial temp files, requeue `running` jobs, and resume at the first name in that job's stage list not in `completed_stage_names`.
- Refresh applies only to stages not yet completed by this job.
- A skipped stage with invalid required files fails closed with the CLI invalid-file message.

### VideosController
- **Location**: `src/videos/videos.controller.ts`
- Paths from api-contract.md.
- Artifact GET returns 409 while a job for that video is queued or running.
- GET notes or recall: valid pack, missing Markdown, no active job, render, store, return.
- GET pdf returns the published file when it exists and no job is active. 422 applies only when the PDF is missing, the pack is present, and the pack cannot be exported. 404 applies when the PDF is missing and the pack or recall is missing.

### SqliteIndex
- **Location**: `src/storage/sqlite.ts`
- File: `DATA_DIR/youtube-notes.sqlite`
- `videos`: `video_id` PK, `source_url`, `title`, `channel`, `language_code`, `is_generated`, `model`, `recall_model`, `status`, `artifact_transcript`, `artifact_notes`, `artifact_recall`, `artifact_pdf`, `warnings`, `updated_at`
- `jobs`: `id` PK, `video_id`, `source_url`, `status`, `stage`, `completed_stages`, `refresh`, `language`, `effective_language`, `refresh_stage`, `error`, `warnings`, `created_at`, `updated_at`
- `jobs.completed_stages` stores the JSON array `completed_stage_names`. The column name stays `completed_stages`. The API count is derived.
- Job ids are `job_` plus a ULID.
- Unique partial index: one `queued` or `running` job per `video_id`

### Reconciliation precedence

On boot, list, and GET-by-id:

1. Artifact directory is file truth for artifact flags and stored metadata.
2. If a job for that video is `queued` or `running`, write those flags and set video `status` to `processing`, even when all four artifacts still validate.
3. If no artifact directory exists and a job is active, keep or create a video row with status `processing`, artifact flags false, and `source_url` from the job.
4. If no artifact directory exists and no job is active, delete the video row.
5. If no job is active and transcript, notes, recall, and PDF exist and validate, status is `ready`.
6. If no job is active and the latest job is `failed`, status is `failed`.
7. If no job is active and some required artifact is missing or invalid, status is `incomplete`.
8. SQLite status is overwritten by this derived status. A stale SQLite `ready` never wins over an active job.

### Health
- After this feature, ready checks `DATA_DIR` writable and SQLite open.
- Ready returns 503 when SQLite cannot open.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Unique partial index plus immediate transaction: one queued/running job per video_id |
| N2 | POST only enqueues; runner does the work |
| N3 | PDF route streams only a file export already published |
| N4 | Stages publish atomically; failure does not delete previous files |
| N5 | Resume skips stages already in `completed_stage_names`; checkpoint writes with the artifact flags |
| N6 | Reconcile forces `processing` while a job is queued or running |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Crash between file publish and SQLite update | JobRunner | Stale index | Reconcile from directory on boot, list, and GET |
| Refresh re-run after crash | JobRunner | Dropped later artifacts | `completed_stage_names` checkpoint in the same SQLite transaction as artifact flags |
| Previous four files still valid during refresh | SqliteIndex | False `ready` | Active job keeps status `processing` |
| Concurrent POST | JobsService | Two jobs for one video | Immediate transaction and unique index |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Queue | SQLite jobs table, in-process runner | No Redis |
| Resume | First incomplete name in that job's stage list | AD-009 plus single-stage refresh |
| Public progress | Integer `progress.completed_stages` | Existing Job schema |
| Duplicate identity | Stored `effective_language` and `refresh_stage` | AD-008 |
| Stale reads | 409 while job queued or running | AD-012 |
| Database file | `DATA_DIR/youtube-notes.sqlite` | AD-010 |
| Job id | `job_` plus ULID | Stable unique id |
