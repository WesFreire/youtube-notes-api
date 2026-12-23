# Final specification revision report

**Date:** 2026-12-23  
**Source review:** `.specs/backend/second-review.md`  
**Scope:** SR-01 through SR-18, plus remaining partials C1, C2, H1, and H9  
**Implementation:** none. No NestJS project, no dependency install, no CLI change, no commit.

Architecture is unchanged: NestJS + TypeScript, no Python, SQLite + filesystem, in-process job runner, no Redis or PostgreSQL, no authentication in v1.

---

## High findings

### SR-01. Default language versus `YOUTUBE_NOTES_LANGUAGE`

- **Resolution:** AD-008 and ING-33 define one effective-language rule: request `language` if non-empty, else `YOUTUBE_NOTES_LANGUAGE` if non-empty, else unset. ING-06 applies only when effective language is unset. ING-07 applies when it is set.
- **Documents:** `STATE.md`, `architecture.md`, `api-contract.md`, ingest spec/design/tasks

### SR-02. Duplicate submit used the raw language field

- **Resolution:** JOB-06, JOB-22, JOB-31, and JOB-32 compare effective language, including both unset. Jobs persist submitted `language` and resolved `effective_language`.
- **Documents:** `STATE.md`, `architecture.md`, `api-contract.md`, jobs spec/design/tasks

### SR-03. `completed_stages` count versus name list

- **Resolution:** AD-009. Checkpoint is `completed_stage_names`. SQLite `jobs.completed_stages` stores that array. Public `progress.completed_stages` is the integer length. JOB-24 resumes from the name list. JOB-36 requires both serializations.
- **Documents:** `STATE.md`, `architecture.md`, `api-contract.md`, jobs spec/design/tasks

### SR-04. Reconcile could mark a video ready during processing

- **Resolution:** AD-010 and JOB-25. WHILE a job is queued or running, reconcile updates artifact flags and keeps status `processing`. JOB-38 covers a missing directory during an active job.
- **Documents:** `STATE.md`, `architecture.md`, `api-contract.md`, jobs spec/design/tasks

### SR-05. `playerFetch` body consumption

- **Resolution:** AD-006 and ING-34. The hook clones the Response, parses the clone, and returns the original unread body. `listLanguages` is the public call that triggers the player POST. Live proof remains INGEST-SPIKE.
- **Documents:** `STATE.md`, `architecture.md`, `risks.md`, ingest spec/design/tasks

### SR-06. Caption `video_id` unavailable from XML

- **Resolution:** AD-014 and ING-30. Caption XML is not a video-id source. Stored id is the parsed URL id. If `videoDetails.videoId` is present and differs, ingest fails with `Ingest failed`. If that field is absent, ingest does not fail for that reason alone.
- **Documents:** `STATE.md`, ingest spec/design/tasks

### SR-07. Age-restriction predicate

- **Resolution:** AD-007 and ING-32. Age-restricted only when `playabilityStatus.status` is `LOGIN_REQUIRED` and `reason` is exactly `This video may be inappropriate for some users.` That is the `youtube-transcript-api` 1.2.6 predicate. Both that library and `youtube-transcript-plus` 2.0.5 use ANDROID `20.10.38`. Limitations are listed in the ingest spec. Live ANDROID payload remains an implementation blocker.
- **Documents:** `STATE.md`, `architecture.md`, `risks.md`, ingest spec/design/tasks

---

## Previously partial findings

| ID | Status after this revision |
| --- | --- |
| C1 | Specified: cloned `playerFetch`, captured `captionTracks`, selected-track URL download. Live proof still INGEST-SPIKE. |
| C2 | Specified: ING-32 exact predicate and documented non-matches. Live ANDROID payload still INGEST-SPIKE. |
| H1 | Cache hit and duplicate submit both use effective language. |
| H9 | ING-06, ING-21, ING-28, ING-29, and ING-33 now use the same effective-language rule. |

---

## Medium and Low findings

| ID | Resolution |
| --- | --- |
| SR-08 | GET pdf returns an existing file when no job is active. 422 only when the PDF is missing and the pack cannot be exported. PDF-13 does not re-read the pack. |
| SR-09 | JOB-34: failed or incomplete resubmit skips stages whose cache keys still match. |
| SR-10 | Slice gates now name Jest path prefixes such as `src/youtube src/ingest src/storage`. |
| SR-11 | API contract enumerates error `code` values. |
| SR-12 | Tokens `CAPTION_CLIENT`, `METADATA_CLIENT`, and `LLM_CLIENT`. |
| SR-13 | JOB-35 writes artifact flags and the stage checkpoint in one SQLite transaction. |
| SR-14 | JOB-37 stores `refresh_stage`. Identical refresh compares `refresh_stage` and effective language. |
| SR-15 | NOTE-24 now includes escaping, subtopics, definitions, concepts, examples, and whitespace rules. |
| SR-16 | Ingest design maps library error classes and player playability fields. |
| SR-17 | `pdfjs-dist`, `job_` plus ULID, `/docs-json` in PLAT-03, font license files named. |
| SR-18 | PLAT-07 applies `.env` fill before reading process environment. |

---

## Remaining implementation blockers

These cannot be closed without runtime evidence or a user decision:

1. User approval of each spec and tasks file is not written.
2. INGEST-SPIKE has not been run. These External behavior rows stay `assumed`:
   - cloned `playerFetch` still lets `listLanguages` succeed and exposes live player JSON
   - selected manual and generated track URLs download
   - live ANDROID age-restricted `playabilityStatus` matches ING-32
   - 429 and recaptcha HTML map to blocked
3. If the spike ANDROID age-restricted payload is `OK` with captions, missing `reason`, localized, or otherwise different from ING-32, stop and ask. Do not invent a replacement predicate.
4. Per-feature TLC design reviews have not been run. `validate_tasks.py` still warns that review did not run.

---

## Validation

`validate_spec.py`:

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
| all six features | 0 errors, 1 warning: design review not run |

---

## Ready for approval?

**Yes, for user approval of the corrected specifications.** The High contradictions from the second review now have one rule each, with criteria and tasks.

**No, for implementation.** Execute still waits on user approval, INGEST-SPIKE before ingest coding, and per-feature design reviews.
