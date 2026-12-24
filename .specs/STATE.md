# STATE

## Decisions

### AD-001
- **Decision**: The backend is a TypeScript NestJS monolith with no Python runtime, Python packages, or calls into the CLI.
- **Reason**: User required a full TypeScript reimplementation that runs without the Python CLI.
- **Trade-off**: Domain rules are reimplemented rather than wrapped.
- **Scope**: Entire youtube-notes-api repository.
- **Date**: 2026-12-23
- **Status**: active

### AD-002
- **Decision**: `POST /v1/videos` runs the full pipeline through PDF; stage refresh is `POST /v1/videos/{video_id}/refresh`.
- **Reason**: User chose "Yes: full pipeline on submit, plus POST .../refresh for stages (Recommended)".
- **Trade-off**: Submit does more work than a single CLI command.
- **Scope**: video-jobs and all domain stages.
- **Date**: 2026-12-23
- **Status**: active

### AD-003
- **Decision**: Artifacts are CLI-named files under `DATA_DIR`; SQLite holds the video index and jobs. No Redis or PostgreSQL in v1.
- **Reason**: User chose "Yes: files plus SQLite index, no Redis or Postgres (Recommended)".
- **Trade-off**: Two stores to reconcile after a crash.
- **Scope**: storage, jobs, listing.
- **Date**: 2026-12-23
- **Status**: active

### AD-004
- **Decision**: HTTP JSON and stored documents use the CLI snake_case field names.
- **Reason**: User chose "Yes: snake_case to match CLI contracts (Recommended)".
- **Trade-off**: Nest examples usually use camelCase.
- **Scope**: API contract and artifact schemas.
- **Date**: 2026-12-23
- **Status**: active

### AD-005
- **Decision**: v1 has no authentication.
- **Reason**: User chose "Yes: no auth in v1 (Recommended)".
- **Trade-off**: The operator must not expose the service publicly without a later auth feature.
- **Scope**: all HTTP routes.
- **Date**: 2026-12-23
- **Status**: superseded by AD-015

### AD-006
- **Decision**: The caption adapter lists tracks, selects with the CLI `select_track` rule, then fetches the track that matches both `language_code` and `is_generated`. It does not use `fetchTranscript({ lang })` as the selector. Track URLs come from InnerTube player JSON captured through `playerFetch`. The hook clones the player `Response`, parses the clone, and returns the original `Response` with an unread body so the library can still call `json()`. If INGEST-SPIKE shows that clone path or selected-track download fails, switch to `youtubei.js` before ingest coding.
- **Reason**: Cold review C1 and second review SR-05. `listLanguages` omits `baseUrl`. `fetchTranscript` returns the first track with that language code. `playerFetch` replaces the HTTP call; the library then reads the body itself and does not return player JSON.
- **Trade-off**: The adapter uses a library hook and a response clone instead of the one-line public fetch helper.
- **Scope**: transcript-ingest caption adapter and INGEST-SPIKE.
- **Date**: 2026-12-23
- **Status**: active

### AD-007
- **Decision**: Age-restricted detection uses the captured player JSON. The video is age-restricted only when `playabilityStatus.status` is `LOGIN_REQUIRED` and `playabilityStatus.reason` is exactly `This video may be inappropriate for some users.` That is the predicate in `youtube-transcript-api` 1.2.6, the CLI library. `youtube-transcript-plus` 2.0.5 and that Python library both call InnerTube as `ANDROID` `20.10.38`. ING-18 keeps the CLI age-restricted message. INGEST-SPIKE on 2026-12-23 recorded that live ANDROID payload on `tJbzMqJGH4k`, `GxCN_AKYtts`, `4sZuN0xXWLc`, and `bzamlt6rbPM`. If a later payload differs, is `OK` with captions, has a missing `reason`, or uses a localized reason, stop and ask. Do not map those cases to age-restricted or to unavailable without a later user decision.
- **Reason**: Cold review C2 and second review SR-07. The TypeScript library has no age-restricted error class and types only `playabilityStatus.status`.
- **Trade-off**: ING-18 stays blocked on spike evidence. Reason matching is English and exact, matching the CLI library.
- **Scope**: transcript-ingest error mapping and INGEST-SPIKE.
- **Date**: 2026-12-23
- **Status**: active

### AD-008
- **Decision**: Effective language is the request `language` when that value is a non-empty string, else `YOUTUBE_NOTES_LANGUAGE` when that variable is a non-empty string, else unset. Cache identity, ingest selection, ingest cache, duplicate submit, and refresh identity all use effective language. An unset effective language reuses any valid stored language and selects `en`, then `en-*`, then the first track. A set effective language is an exact `language_code` match. An in-flight job is reused only when the new request's effective language equals the job's stored effective language, including both unset. A different effective language returns 409. Jobs persist both the submitted `language` field and the resolved `effective_language`. A model or `recall_model` mismatch is a cache miss.
- **Reason**: Cold review H1 and H9, second review SR-01 and SR-02.
- **Trade-off**: HTTP cache hits are stricter than a bare video-id lookup. Omitted `language` and `language: "en"` are different when `YOUTUBE_NOTES_LANGUAGE` is unset, because unset selection can fall back to `en-*`.
- **Scope**: ingest cache, notes cache, recall cache, POST `/v1/videos`, POST refresh.
- **Date**: 2026-12-23
- **Status**: active

### AD-009
- **Decision**: Each job stores `completed_stage_names`, an ordered JSON array of stage names already published by that job. SQLite `completed_stages` stores that same array. Public `progress.completed_stages` is the integer length of that array. Public `progress.total_stages` is the length of that job's stage list. `refresh_stage` `null` or `all` uses `ingest`, `notes`, `recall`, `export`. A single `refresh_stage` uses only that stage. On boot, `running` jobs become `queued` and resume at the first name in that job's stage list not in `completed_stage_names`. After a successful file publish, the runner writes the artifact flags and appends the stage name in one SQLite transaction before the next stage starts. A stage that already published in this job is not refreshed again.
- **Reason**: Cold review H2 and second review SR-03 and SR-13.
- **Trade-off**: Job rows carry stage checkpoints separate from the public progress count.
- **Scope**: video-jobs runner, SQLite jobs table, and Job API schema.
- **Date**: 2026-12-23
- **Status**: active

### AD-010
- **Decision**: SQLite lives at `DATA_DIR/youtube-notes.sqlite`. The artifact directory is the source of file truth for artifact flags and stored metadata. Boot, list, and GET-by-id reconcile the index from directories. WHILE a job for that video is `queued` or `running`, reconcile updates artifact flags from files and keeps video `status` `processing`. After the job ends, `ready` requires transcript, notes, recall, and PDF to exist and validate. A directory missing while a job is active keeps a processing video row. A directory missing with no active job deletes the video row.
- **Reason**: Cold review H3 and second review SR-04.
- **Trade-off**: Reads may repair the index. Clients cannot treat a processing video as `ready` even if the previous four files still validate.
- **Scope**: storage, listing, video status.
- **Date**: 2026-12-23
- **Status**: active

### AD-011
- **Decision**: Boot requires a creatable `DATA_DIR` and valid types for set process settings. `YOUTUBE_NOTES_MODEL` and `OPENAI_API_KEY` are not required to listen. `.env` in the working directory fills unset or empty process values; a non-empty process value wins. Generation checks model and key later, matching NOTE-15 and NOTE-16.
- **Reason**: Cold review H4.
- **Trade-off**: A process can be healthy before a model key is configured.
- **Scope**: platform config and later generation stages.
- **Date**: 2026-12-23
- **Status**: active

### AD-012
- **Decision**: WHILE a job for a video is `queued` or `running`, GET transcript, notes, recall, PDF, and Markdown for that video return 409. GET video still returns 200 with `status` `processing`. After the job ends, GET serves the last published artifacts.
- **Reason**: Cold review H7. Serving mixed generations during refresh is ambiguous.
- **Trade-off**: Clients cannot read the previous generation while a refresh job is active.
- **Scope**: video-jobs GET artifact routes.
- **Date**: 2026-12-23
- **Status**: active

### AD-013
- **Decision**: Platform `GET /health/ready` checks that `DATA_DIR` is writable. After video-jobs lands, ready also checks that SQLite opens, and returns 503 if it cannot.
- **Reason**: Cold review H8. SQLite does not exist in the platform feature.
- **Trade-off**: Ready semantics tighten when jobs land.
- **Scope**: platform health, then video-jobs health.
- **Date**: 2026-12-23
- **Status**: active

### AD-014
- **Decision**: Caption XML is not a source of `video_id`. Stored ingest `video_id` is the parsed URL id. After the adapter captures player JSON, if `videoDetails.videoId` is present and differs from the parsed id, ingest fails with `Ingest failed` and writes nothing. If `videoDetails.videoId` is absent, ingest does not fail for that reason alone.
- **Reason**: Second review SR-06. The CLI compared `FetchedTranscript.video_id`. The Node adapter downloads caption XML, which has no video id. Player JSON `videoDetails.videoId` is the available source.
- **Trade-off**: A missing `videoDetails.videoId` cannot prove a mismatch.
- **Scope**: transcript-ingest adapter and ING-30.
- **Date**: 2026-12-23
- **Status**: active

### AD-015
- **Decision**: The API requires authentication. Email/password accounts, HS256 access JWTs, hashed rotating refresh cookies, and per-user video/job/artifact ownership. Health and Swagger stay public. Unowned pre-auth rows stay on disk with `user_id` NULL and are never served.
- **Reason**: User approved the authentication spec on 2026-12-24: "Approve the spec including these defaults (Recommended)". Q1 per-user copies; Q2 hide legacy; Q3 open registration; Q4 15 min / 14 day.
- **Trade-off**: Two users submitting the same YouTube URL each pay YouTube and LLM cost. Existing JOB tests must send a Bearer token. `AUTH_JWT_SECRET` is required to listen.
- **Scope**: all HTTP routes except `/health/*` and `/docs*`; SQLite `videos` and `jobs`; `DATA_DIR/users/<user_id>/<video_id>/`.
- **Date**: 2026-12-24
- **Status**: active

## Testing

> Commands do not exist until the platform feature creates them. Confirmed with tasks approval 2026-12-23.

| Code layer | Test type | Depth | Location | Command |
| --- | --- | --- | --- | --- |
| Domain services, parsers, renderers, validators | unit | 1:1 to criteria; every listed edge case | `src/**/*.spec.ts` | `npm test` |
| HTTP controllers | integration | happy, edge, error | `test/*.e2e-spec.ts` | `npm test` |
| Adapters | unit | map library results to domain types | `src/**/*.adapter.spec.ts` | `npm test` |
| Config | unit | boot success and refusal | `src/config/*.spec.ts` | `npm test` |
| Live YouTube | live | opt-in | `test/live.e2e-spec.ts` | `YOUTUBE_NOTES_LIVE=1 npm test -- --testPathPattern=live` |
| Live LLM | none in default suite | fakes only | - | - |

Each test name starts with its requirement ID.

## Handoff

- **Feature**: auth
- **Phase / Slice**: Execute S2 complete; next S3
- **Completed**: platform; transcript-ingest; study-notes; recall; pdf-export; video-jobs; auth S1; auth S2
- **In-progress**: auth S3 JWT guards and ownership
- **Next step**: implement S3
- **Blockers**: none
- **Uncommitted files**: none after S2 commit
- **Branch**: main
