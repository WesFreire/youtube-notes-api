# Specification revision report

**Date:** 2026-12-23  
**Source review:** `.specs/backend/cold-review.md`  
**Scope:** Critical C1, C2 and High H1–H9  
**Implementation:** none. No NestJS project, no dependency install, no CLI change, no commit.

The architectural direction is unchanged: NestJS + TypeScript, no Python, SQLite + filesystem, in-process job runner, no Redis or PostgreSQL, no authentication in v1.

---

## Finding resolutions

### C1. Public caption fetch cannot select the manual track

- **Resolution:** AD-006. The adapter lists tracks, applies CLI `select_track`, then fetches the track matching both `language_code` and `is_generated`. Track URLs come from InnerTube player JSON captured through `playerFetch`. `fetchTranscript({ lang })` is not the selector. INGEST-SPIKE now records `en` track order, the public fetch result, player `baseUrl`/`kind`, and separate downloads of the manual and generated `en` tracks. If that path fails, switch to `youtubei.js` before ingest coding.
- **Documents modified:** `STATE.md`, `architecture.md`, `risks.md`, `implementation-plan.md`, `transcript-ingest/spec.md`, `transcript-ingest/design.md`, `transcript-ingest/tasks.md`
- **Criteria / tasks:** ING-11, ING-27, ING-31; ingest S1–S2; spike check C2
- **Remaining uncertainty:** Live proof that `playerFetch` exposes usable track URLs is still the spike. That evidence is not invented here.

### C2. Age-restricted failures have no library error type

- **Resolution:** AD-007. ING-18 keeps the CLI message. Detection reads `playabilityStatus` from player JSON captured through `playerFetch`. The spike records status, reason, and messages. If age-restricted cannot be distinguished from unavailable, stop and ask. Mapping to unavailable is not approved.
- **Documents modified:** `STATE.md`, `architecture.md`, `risks.md`, `implementation-plan.md`, `transcript-ingest/spec.md`, `transcript-ingest/design.md`, `transcript-ingest/tasks.md`
- **Criteria / tasks:** ING-18, ING-32; ingest S3; spike check C2
- **Remaining uncertainty:** The exact YouTube age-gate payload is unrecorded until the spike.

### H1. Cache-hit and duplicate-submit rules omit language and model

- **Resolution:** AD-008. Cache hit requires a ready video, matching effective language or unset effective language, pack `model`, and `recall_model`. A language or model mismatch enqueues a job. An in-flight job is reused only when the submitted `language` field matches; a different language returns 409.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `video-jobs/spec.md`, `video-jobs/design.md`, `video-jobs/tasks.md`, `study-notes/spec.md`, `recall/spec.md`
- **Criteria / tasks:** JOB-05, JOB-06, JOB-22, JOB-27, JOB-28; NOTE-25, NOTE-27; RECALL-21; jobs S2
- **Remaining uncertainty:** none for the rule itself.

### H2. Crash recovery does not define resume vs restart

- **Resolution:** AD-009. Jobs store `completed_stages`. Boot requeues `running` jobs and resumes at the first stage not in that list. A stage this job already published is not refreshed again.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `video-jobs/spec.md`, `video-jobs/design.md`, `video-jobs/tasks.md`
- **Criteria / tasks:** JOB-20, JOB-24; jobs S5
- **Remaining uncertainty:** none.

### H3. SQLite and filesystem reconciliation is named, not specified

- **Resolution:** AD-010. Database file is `DATA_DIR/youtube-notes.sqlite`. `videos` and `jobs` columns are named in the jobs design. Directory is file truth. Boot, list, and GET-by-id reconcile. `ready` requires all four artifacts to exist and validate. A crash between file publish and index update is repaired on the next list or GET.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `risks.md`, `video-jobs/spec.md`, `video-jobs/design.md`, `video-jobs/tasks.md`
- **Criteria / tasks:** JOB-08, JOB-25, JOB-26; jobs S5
- **Remaining uncertainty:** none for the reconcile rule. WAL remains optional.

### H4. Platform boot requirements contradict generation-time config

- **Resolution:** AD-011. Boot requires a creatable `DATA_DIR` and valid `PORT`, `JOB_CONCURRENCY`, and `LOG_LEVEL`. Model and API key are not required to listen. `.env` fills unset or empty process values; a non-empty process value wins. Generation still fails later with NOTE-15 and NOTE-16.
- **Documents modified:** `STATE.md`, `architecture.md`, `platform/spec.md`, `platform/design.md`, `platform/tasks.md`, `implementation-plan.md`
- **Criteria / tasks:** PLAT-04, PLAT-07, PLAT-11, PLAT-12; platform S1
- **Remaining uncertainty:** none.

### H5. Chunk-local topic timestamps and summary staging are missing

- **Resolution:** Notes now require chunk-local topic starts, at least one topic per chunk, summary staging at 12000 with re-summarize of partials, and the field-level Markdown layout from `analysis.md` section 6.
- **Documents modified:** `study-notes/spec.md`, `study-notes/design.md`, `study-notes/tasks.md`, `implementation-plan.md`
- **Criteria / tasks:** NOTE-07, NOTE-21, NOTE-22, NOTE-23, NOTE-24; notes S1, S2, S4
- **Remaining uncertainty:** none.

### H6. Recall and PDF specs omit invalid-pack and flashcard-shape rules

- **Resolution:** Flashcards require non-empty `prompt` and `answer`. Recall and PDF fail closed on an invalid pack or zero topics, with the CLI messages. NOTE-20 now quotes the invalid-pack message.
- **Documents modified:** `recall/spec.md`, `recall/design.md`, `recall/tasks.md`, `pdf-export/spec.md`, `pdf-export/design.md`, `pdf-export/tasks.md`, `study-notes/spec.md`
- **Criteria / tasks:** RECALL-19, RECALL-20; PDF-16; NOTE-20; recall S1/S3; export S3
- **Remaining uncertainty:** none.

### H7. Refresh, stale reads, and video status are underspecified

- **Resolution:** AD-012. WHILE a job for a video is queued or running, artifact GET returns 409. POST `/v1/videos` with `refresh: true` enqueues a full refresh. Identical refresh is same video, stage, and submitted language. A different in-flight refresh returns 409. After a stage refresh that drops later artifacts, video status is `incomplete` until all required artifacts validate. CLI error and warning strings that were shortened are restored.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `video-jobs/spec.md`, `video-jobs/design.md`, `video-jobs/tasks.md`, `transcript-ingest/spec.md`, `study-notes/spec.md`, `recall/spec.md`, `pdf-export/spec.md`
- **Criteria / tasks:** JOB-11, JOB-15, JOB-21, JOB-23, JOB-29, JOB-31, JOB-32; ING-22, ING-26; NOTE-13, NOTE-18; RECALL-11, RECALL-14; PDF-11, PDF-12; jobs S3–S4
- **Remaining uncertainty:** none for the chosen 409 rule.

### H8. Health readiness changes after platform, but platform tests freeze the first version

- **Resolution:** AD-013. Platform ready checks `DATA_DIR` writable. After video-jobs, ready also fails with 503 if SQLite cannot open.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `platform/spec.md`, `platform/design.md`, `video-jobs/spec.md`, `video-jobs/design.md`, `video-jobs/tasks.md`, `implementation-plan.md`
- **Criteria / tasks:** PLAT-05, PLAT-06; JOB-30; jobs S5
- **Remaining uncertainty:** none.

### H9. Ingest cache omits language mismatch and omitted-language reuse

- **Resolution:** Valid cache is a hit when the requested language is absent or equals stored `language_code`. A different requested language is a miss that replaces the directory and drops later artifacts. `YOUTUBE_NOTES_LANGUAGE` counts as a requested language when the call omits `language`. HTTP cache identity uses the same effective-language rule.
- **Documents modified:** `STATE.md`, `architecture.md`, `api-contract.md`, `transcript-ingest/spec.md`, `transcript-ingest/design.md`, `transcript-ingest/tasks.md`, `video-jobs/spec.md`
- **Criteria / tasks:** ING-21, ING-28, ING-29, ING-33; JOB-05, JOB-27; ingest S4; jobs S2
- **Remaining uncertainty:** none.

---

## Consistency checks

| Topic | Where it now agrees |
| --- | --- |
| Track fetch | AD-006, architecture captions, ingest design, ING-27, ING-31, spike steps 2–5 |
| Age-restricted | AD-007, ING-18, ING-32, risks spike step 7 |
| Cache identity | AD-008, JOB-05, ING-21/28/29, NOTE-17/25/27, RECALL-13/21, API POST `/v1/videos` |
| Duplicate submit | JOB-06, JOB-22, API 202/409 |
| Resume stage | AD-009, JOB-24, architecture recovery |
| SQLite file and reconcile | AD-010, jobs design schema, JOB-25, JOB-26 |
| Boot config | AD-011, PLAT-04, PLAT-11, PLAT-12, architecture Configuration |
| Stale reads | AD-012, JOB-23, API artifact GET 409 |
| Ready checks | AD-013, PLAT-05, JOB-30, API `/health/ready` |
| CLI messages | Domain specs and JOB-17; analysis section 10 remains the source |

Medium and Low findings were not in this revision's required scope, except where a High fix needed them: stale Handoff and risks assumptions, CLI message restoration, Markdown repair on GET, and parsed video id for adapters.

---

## Validation results

`validate_spec.py` from `/Users/wes/.grok/skills/tlc-spec-driven/scripts/`:

| Feature | Result |
| --- | --- |
| platform | 0 errors, 0 warnings |
| transcript-ingest | 0 errors, 1 warning: open questions remain because INGEST-SPIKE still blocks |
| study-notes | 0 errors, 0 warnings |
| recall | 0 errors, 0 warnings |
| pdf-export | 0 errors, 0 warnings |
| video-jobs | 0 errors, 0 warnings |

`validate_tasks.py`:

| Feature | Result |
| --- | --- |
| platform | 0 errors, 1 warning: design review not run |
| transcript-ingest | 0 errors, 1 warning: design review not run |
| study-notes | 0 errors, 1 warning: design review not run |
| recall | 0 errors, 1 warning: design review not run |
| pdf-export | 0 errors, 1 warning: design review not run |
| video-jobs | 0 errors, 1 warning: design review not run |

Those task warnings are expected. Specs are still Draft, and per-feature TLC `review.md` files have not been written. No new validation errors were introduced.

---

## Ready for another independent review?

**Yes, for specification review. No, for implementation.**

C1, C2, and H1–H9 now have documented resolutions, criteria, and tasks. A second independent review can judge whether those resolutions are complete and consistent.

Implementation must still wait for:

1. That independent review.
2. User approval of each spec and tasks file.
3. INGEST-SPIKE sandbox evidence for selected-track fetch and age-restricted `playabilityStatus`.
4. Per-feature TLC design reviews before Execute.
