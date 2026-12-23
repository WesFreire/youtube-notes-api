# REST API contract

Base path: `/v1`. JSON uses the CLI snake_case field names. Errors use one envelope. OpenAPI is served at `/docs`. No authentication in this version.

Requirement ids live in the feature specs. This file is the HTTP shape those specs point at.

---

## Error envelope

Every 4xx and 5xx JSON response:

```json
{
  "error": {
    "code": "invalid_url",
    "message": "Invalid YouTube video URL",
    "details": {}
  }
}
```

`code` is a stable machine token. `message` reuses the CLI stderr text when the failure is the same business failure. `details` is an object, empty when unused. Validation failures use `code: "validation_error"` and `details.fields`.

PDF download errors still use this JSON envelope, not a PDF body.

| `code` | When |
| --- | --- |
| `validation_error` | Request body or query failed validation |
| `invalid_url` | URL is not a supported YouTube video URL |
| `invalid_video_id` | Path `video_id` is malformed |
| `not_found` | Unknown video, job, or artifact |
| `conflict` | In-flight language conflict, conflicting refresh, or artifact GET while a job is active |
| `not_ready` | Process cannot accept jobs |
| `invalid_artifact` | Stored files or pack are invalid |
| `no_transcript` | No captions for the selected language rule, or empty transcript |
| `language_not_found` | Effective language matches no track |
| `blocked` | YouTube blocked the transcript request |
| `unavailable` | Video is unavailable |
| `transcripts_disabled` | Transcripts are disabled |
| `age_restricted` | ING-32 age-restricted predicate matched |
| `ingest_failed` | Other ingest failure, including ING-30 and ING-36 |
| `missing_transcript` | Notes ran with no transcript |
| `model_unset` | `YOUTUBE_NOTES_MODEL` is unset |
| `api_key_unset` | Generation cache miss and `OPENAI_API_KEY` is unset |
| `invalid_notes` | Model returned invalid study notes |
| `notes_failed` | Other notes failure |
| `missing_pack` | Recall or export ran with no pack |
| `invalid_recall` | Model returned invalid recall items |
| `recall_failed` | Other recall failure |
| `missing_recall` | Export ran with empty flashcards or quizzes |
| `export_failed` | Other PDF export failure |
| `internal_error` | Unhandled request error |

---

## Shared schemas

### VideoUrl

String. Must satisfy the CLI URL rules in `analysis.md` section 3. Bare ids are rejected.

### StudyPack

The `study_pack.json` object in `analysis.md` section 8.

### TranscriptDocument / MetadataDocument

The ingest JSON objects in `analysis.md` section 8.

### Job

```json
{
  "id": "job_01HZXK3Q8V9Y2N4M6P7R8S9T0",
  "video_id": "dQw4w9WgXcQ",
  "status": "queued",
  "stage": null,
  "progress": { "completed_stages": 0, "total_stages": 4 },
  "refresh": false,
  "refresh_stage": null,
  "language": null,
  "effective_language": null,
  "error": null,
  "warnings": [],
  "created_at": "2026-12-23T12:00:00.000Z",
  "updated_at": "2026-12-23T12:00:00.000Z"
}
```

`id` is `job_` plus a ULID.
`status`: `queued` | `running` | `succeeded` | `failed`.
`stage`: `ingest` | `notes` | `recall` | `export` | `null`.
`progress.completed_stages` is an integer count of stages this job has published. `progress.total_stages` is the length of that job's stage list.
The runner checkpoint is `completed_stage_names`, an ordered array of those stage names. That array is stored in SQLite `jobs.completed_stages` and is not a second public progress field.
`refresh_stage`: `ingest` | `notes` | `recall` | `export` | `all` | `null`.
On `failed`, `error` is the error envelope's `error` object.
`language` is the submitted language field, or `null` when omitted.
`effective_language` is the resolved language used for cache identity and duplicate detection, or `null` when unset.

Effective language is request `language` when that value is a non-empty string, else `YOUTUBE_NOTES_LANGUAGE` when that variable is a non-empty string, else unset. Cache identity, duplicate submit, ingest selection, and refresh identity all use this rule.

### Video

```json
{
  "video_id": "dQw4w9WgXcQ",
  "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "title": "Intro to Graphs",
  "channel": "CS Lectures",
  "language_code": "en",
  "is_generated": false,
  "model": "gemini-3.5-flash-lite",
  "recall_model": "gemini-3.5-flash-lite",
  "status": "ready",
  "artifacts": {
    "transcript": true,
    "notes": true,
    "recall": true,
    "pdf": true
  },
  "warnings": [],
  "updated_at": "2026-12-23T12:00:00.000Z"
}
```

`status`: `processing` | `ready` | `failed` | `incomplete`.
`ready` means transcript, notes, recall, and PDF all exist and validate, and no job for that video is `queued` or `running`.
WHILE a job for that video is `queued` or `running`, video `status` is `processing`, even if the previous four artifacts still validate.
Reconcile uses the artifact directory as file truth for artifact flags. An active job wins over file-derived `ready`.

---

## Endpoints

### `POST /v1/videos`

Submit a video for the full pipeline: ingest, notes, recall, export.

Request:

```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "language": "en",
  "refresh": false
}
```

| Field | Rules |
| --- | --- |
| `url` | required, VideoUrl |
| `language` | optional, non-empty string; exact caption `language_code` |
| `refresh` | optional boolean, default `false` |

Responses:

| Status | When | Body |
| --- | --- | --- |
| `202` | Job accepted; cache miss; language mismatch; model mismatch; `refresh` true; failed or incomplete resubmit; or an in-flight job with the same effective language | `{ "job": Job, "video_id": "..." }` |
| `200` | Cache hit: video `ready`, stored language matches effective language or effective language is unset, pack `model` and `recall_model` equal `YOUTUBE_NOTES_MODEL`, `refresh` is false | `{ "video": Video }` |
| `400` | Invalid body or URL | error envelope |
| `409` | An in-flight job exists for this video and the request effective language differs | error envelope |
| `503` | Process cannot accept jobs (not ready) | error envelope |

Validation runs before any YouTube or LLM call. Missing model fails later inside the job if generation is required, and the job ends `failed` with the CLI model message. Submit itself does not require the API key.

### `GET /v1/videos`

List processed videos, newest `updated_at` first. Reconcile artifact directories with SQLite before listing.

Query: `limit` integer 1..100 default 20; `offset` integer >= 0 default 0.

`200`:

```json
{
  "items": [Video],
  "limit": 20,
  "offset": 0,
  "total": 1
}
```

`400` if query params fail validation.

### `GET /v1/videos/{video_id}`

`video_id` must match `^[A-Za-z0-9_-]{11}$`. Reconcile that video from its artifact directory before responding.

| Status | When |
| --- | --- |
| `200` | Video row or artifact directory exists after reconcile |
| `400` | Malformed id |
| `404` | Unknown video |

Body: `{ "video": Video, "job": Job | null }`. `job` is the latest job for that video.

### `GET /v1/jobs/{job_id}`

| Status | When |
| --- | --- |
| `200` | Job exists |
| `404` | Unknown job |

Body: `{ "job": Job }`.

### `GET /v1/videos/{video_id}/transcript`

`200` `{ "transcript": TranscriptDocument, "metadata": MetadataDocument }`
`404` if the video or transcript is missing
`409` if a job for that video is `queued` or `running`
`422` if stored files are invalid

### `GET /v1/videos/{video_id}/notes`

Returns the study pack notes fields and Markdown.

`200`:

```json
{
  "study_pack": { "...notes fields including topics, summary, takeaways, model..." },
  "markdown": "# Intro to Graphs\n..."
}
```

`flashcards` and `quizzes` may be present on `study_pack` when recall has run. Clients that want recall use the recall endpoint.

`404` missing notes. `409` if a job for that video is `queued` or `running`, or notes are not ready while processing. `422` invalid pack.

### `GET /v1/videos/{video_id}/notes.md`

`200` `text/markdown; charset=utf-8` body is `notes.md`. Same 404/409/422 rules. If the pack exists, Markdown is missing, and no job for that video is active, the server renders Markdown from the pack and stores it, matching the CLI cache-hit repair.

### `GET /v1/videos/{video_id}/recall`

`200`:

```json
{
  "flashcards": [],
  "quizzes": [],
  "recall_model": "...",
  "markdown": "# ..."
}
```

`404` if recall has not been generated. `409` / `422` as above.

### `GET /v1/videos/{video_id}/recall.md`

`200` Markdown. Same repair rule as notes Markdown.

### `GET /v1/videos/{video_id}/pdf`

`200` `application/pdf`, `Content-Disposition: attachment; filename="study.pdf"`.
`409` if a job for that video is `queued` or `running`.
WHILE no job is active: return the published `study.pdf` when that file exists, matching PDF-13, even if the pack would now fail export. If the PDF is missing and the pack cannot be exported, return `422`. If the PDF is missing and the pack or recall is missing, return `404`.

### `POST /v1/videos/{video_id}/refresh`

Regenerate one stage or the rest of the pipeline.

```json
{
  "stage": "notes",
  "language": "en"
}
```

`stage`: `ingest` | `notes` | `recall` | `export` | `all`. Default `all`.

Behavior matches CLI refresh:

- `ingest`: re-fetch captions, replace transcript, drop notes, recall, PDF.
- `notes`: regenerate notes, drop recall and PDF.
- `recall`: regenerate recall, drop PDF.
- `export`: rewrite PDF from the saved pack.
- `all`: ingest through export.

After a successful stage refresh that leaves a required artifact missing, video `status` is `incomplete` until every required artifact exists and validates.

| Status | When |
| --- | --- |
| `202` | Refresh job accepted, or an identical refresh job is already queued/running |
| `400` | Bad stage, language, or id |
| `404` | Unknown video, except `stage=all` which may create it |
| `409` | A different refresh is running for this video |
| `422` | Upstream artifacts missing or invalid for the requested stage |

Identical refresh means the same `video_id`, the same `refresh_stage`, and the same effective language, including both unset. `POST /v1/videos` with `refresh` true stores `refresh_stage` `all`. `POST /v1/videos` with `refresh` false stores `refresh_stage` `null`. Any other in-flight refresh or pipeline job for that video returns `409`.

### `GET /health/live`

`200` `{ "status": "ok" }`. No dependency checks.

### `GET /health/ready`

Platform: `200` when `DATA_DIR` is writable. `503` otherwise.
After video-jobs: `200` when `DATA_DIR` is writable and SQLite opens. `503` otherwise.
Terminus payload is acceptable if it still includes `status`.

### `GET /docs` and `GET /docs-json`

Swagger UI and OpenAPI document. Not versioned under `/v1`.

---

## Job lifecycle rules

1. `POST /v1/videos` creates a `queued` job unless the cache-hit `200` path applies.
2. The runner sets `running` and advances `stage`. After each successful file publish it writes artifact flags and appends that stage name to `completed_stage_names` in one SQLite transaction, then starts the next stage.
3. Each successful stage publishes artifacts before the next stage starts.
4. A stage failure sets `failed`, stores the error, and leaves previously published artifacts from earlier successful stages. A failed notes stage after a successful ingest keeps the transcript.
5. Full success sets `succeeded` and video `status=ready`.
6. Auto-generated captions and oEmbed fallback append CLI warning strings to `job.warnings` and `video.warnings`.
7. Clients poll `GET /v1/jobs/{id}` or `GET /v1/videos/{video_id}`. No websocket in this version.
8. On boot, `running` jobs become `queued` and resume at the first pipeline stage not in `completed_stage_names`. Public `progress.completed_stages` remains the integer length of that array.

---

## Mapping from CLI commands

| CLI | API |
| --- | --- |
| `ingest` | pipeline stage `ingest`, also `GET .../transcript` |
| `notes` | pipeline stage `notes`, `GET .../notes` |
| `recall` | pipeline stage `recall`, `GET .../recall` |
| `export` | pipeline stage `export`, `GET .../pdf` |
| re-run without `--refresh` | `POST /v1/videos` with `refresh: false` |
| `--refresh` / `--force` | `refresh: true` or `POST .../refresh` |
| `--language` | `language` field |
| stdout path | resource URLs on the video object |

The API does not print filesystem paths. Artifact bytes and JSON replace CLI stdout.

---

## Status code summary

| Code | Use |
| --- | --- |
| 200 | Read success, cache-hit submit, health |
| 202 | Job accepted |
| 400 | Validation, invalid URL, malformed id |
| 404 | Unknown video, job, or artifact |
| 409 | Artifact read while a job is active, conflicting language, or conflicting refresh |
| 422 | Stored artifact invalid |
| 500 | Unexpected failure |
| 503 | Not ready |
