# Video Jobs Specification

**Approved**: 2026-12-23 - user: "approve specs"

## Problem Statement

Domain stages exist as services, but a client needs HTTP to submit a video, poll progress, list results, download artifacts, and refresh. LLM work cannot run inside the request.

## Goals

- [ ] Accept a URL and run the pipeline as a background job
- [ ] Expose status, notes, recall, and PDF
- [ ] Make duplicate submit and cache hits safe
- [ ] Resume interrupted jobs at the first incomplete stage
- [ ] Keep SQLite and artifact directories consistent

## Out of Scope

| Feature | Reason |
| --- | --- |
| Authentication and multi-tenancy | Q7 |
| Websockets | Polling is enough for v1 |
| Playlists | CLI out of scope |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Run two pipelines for the same video at once | JOB-06 |
| N2 | Generate notes inside the POST request thread as the success path | JOB-02 |
| N3 | Return a PDF that export did not accept as readable | JOB-14 |
| N4 | Destroy previous artifacts when a refresh job fails | JOB-16 |
| N5 | Re-run a stage this job already published after a crash | JOB-24 |
| N6 | Report video `ready` while a job for that video is queued or running | JOB-25 |

## External behavior

None - this feature calls domain services; those services own YouTube and LLM behavior.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 pipeline: "Yes: full pipeline on submit, plus POST .../refresh for stages (Recommended)" - JOB-01, JOB-04, JOB-15
- Q2 cache hit: "Yes: 200 with the existing video, no new job (Recommended)" - JOB-05
- Q3 JSON: "Yes: snake_case to match CLI contracts (Recommended)" - JOB-19
- Q4 storage: "Yes: files plus SQLite index, no Redis or Postgres (Recommended)" - JOB-04, JOB-08
- Q5 PDF: "Yes: pipeline includes PDF export (Recommended)" - JOB-04, JOB-14
- Q7 auth: "Yes: no auth in v1 (Recommended)" - Out of Scope authentication
- Cold review H1: "Resolve every High finding (H1–H9)." - JOB-05, JOB-06, JOB-21, JOB-27, JOB-28; AD-008
- Cold review H2: "Resolve every High finding (H1–H9)." - JOB-20, JOB-24; AD-009
- Cold review H3: "Resolve every High finding (H1–H9)." - JOB-08, JOB-25, JOB-26; AD-010
- Cold review H7: "Resolve every High finding (H1–H9)." - JOB-11, JOB-15, JOB-22, JOB-23, JOB-29; AD-012
- Cold review H8: "Resolve every High finding (H1–H9)." - JOB-30; AD-013
- Cold review H9: "Resolve every High finding (H1–H9)." - JOB-05, JOB-27; AD-008
- Second review SR-02: "Resolve all seven new High findings" - JOB-06, JOB-22, JOB-31, JOB-32; AD-008
- Second review SR-03: "Resolve all seven new High findings" - JOB-03, JOB-24, JOB-36; AD-009
- Second review SR-04: "Resolve all seven new High findings" - JOB-25, JOB-38; AD-010
- Cold design review: "Apply all proposed spec corrections and I will re-approve the specs" - JOB-03, JOB-11, JOB-24, JOB-39, JOB-40; AD-009
- Spec re-approval: "approve specs" - JOB-03, JOB-11, JOB-24, JOB-39, JOB-40; AD-009

## User Stories

### P1: Submit and poll a video job ⭐ MVP

**User Story**: As an API client, I want to submit a YouTube URL and poll until study materials are ready.

**Why P1**: This is the backend replacement for the CLI workflow.

**Acceptance Criteria**:

1. **JOB-01** WHEN a client posts a valid URL to `/v1/videos` with `refresh` false and no matching cache THEN the system SHALL return HTTP 202 and a job id
2. **JOB-02** WHEN a job is accepted THEN the system SHALL return 202 before ingest, notes, recall, or export finish
3. **JOB-03** WHILE a job is `running` the system SHALL expose `status`, `stage`, and `progress` on `GET /v1/jobs/{id}`, with `progress.completed_stages` as an integer count and `progress.total_stages` as the length of that job's stage list
4. **JOB-04** WHEN the pipeline succeeds THEN the job SHALL be `succeeded` and `GET /v1/videos/{video_id}` SHALL show artifact flags true for transcript, notes, recall, and pdf
5. **JOB-05** WHEN a client posts `/v1/videos` with `refresh` false, the video is `ready`, stored `language_code` matches the effective language or the effective language is unset, pack `model` equals `YOUTUBE_NOTES_MODEL`, and `recall_model` equals `YOUTUBE_NOTES_MODEL` THEN the system SHALL return HTTP 200 and the video resource and SHALL start no new job
6. **JOB-06** WHEN a client posts a video that already has a `queued` or `running` job and the request effective language equals that job's stored effective language, including both unset, THEN the system SHALL return HTTP 202 with that existing job and SHALL NOT start a second pipeline
7. **JOB-07** IF the URL is invalid THEN `POST /v1/videos` SHALL return HTTP 400 with `Invalid YouTube video URL`
8. **JOB-08** WHEN a client lists videos THEN the system SHALL reconcile artifact directories with the SQLite index and SHALL return paginated video resources newest first
9. **JOB-09** WHEN notes exist and no job for that video is `queued` or `running` THEN `GET /v1/videos/{video_id}/notes` SHALL return the pack notes fields and Markdown
10. **JOB-10** WHEN recall exists and no job for that video is `queued` or `running` THEN `GET /v1/videos/{video_id}/recall` SHALL return flashcards, quizzes, and Markdown
11. **JOB-11** WHILE a job for a video is `queued` or `running`, WHEN a client requests notes or recall THEN the system SHALL return HTTP 409. After that job ends, missing notes or recall SHALL return HTTP 404
12. **JOB-12** IF a video id is unknown THEN GET video routes SHALL return HTTP 404
13. **JOB-13** IF `video_id` is not 11 characters of `[A-Za-z0-9_-]` THEN the system SHALL return HTTP 400
14. **JOB-14** WHEN a PDF exists and no job for that video is `queued` or `running` THEN `GET /v1/videos/{video_id}/pdf` SHALL return `application/pdf` whose body starts with `%PDF`
15. **JOB-15** WHEN a client posts `/v1/videos/{video_id}/refresh` with `stage` `notes` THEN the system SHALL enqueue a job that regenerates notes and drops recall and PDF
16. **JOB-16** IF a refresh job fails THEN the system SHALL leave previously published artifacts in place
17. **JOB-17** IF a pipeline stage fails THEN the job SHALL be `failed` with the CLI error message for that failure
18. **JOB-18** WHEN ingest stores auto-generated captions THEN the job and video warnings SHALL include `Warning: captions for <video_id> are auto-generated`
19. **JOB-19** The system SHALL implement every path, status code, and schema in `.specs/backend/api-contract.md`
20. **JOB-20** WHEN the process starts THEN the system SHALL requeue jobs left `running` by a previous crash
21. **JOB-21** WHEN a client posts `/v1/videos` with `refresh` true THEN the system SHALL return HTTP 202 and enqueue a job that refreshes ingest through export
22. **JOB-22** IF a client posts a video that already has a `queued` or `running` job and the request effective language differs from that job's stored effective language THEN the system SHALL return HTTP 409 and SHALL NOT start a second pipeline
23. **JOB-23** WHILE a job for a video is `queued` or `running` the system SHALL return HTTP 409 for GET transcript, notes, recall, PDF, `notes.md`, and `recall.md` of that video
24. **JOB-24** WHEN a requeued job resumes THEN the system SHALL start at the first name in that job's stage list not listed in `completed_stage_names` and SHALL NOT refresh a stage already completed by that job. `refresh_stage` `null` or `all` SHALL use the stage list `ingest`, `notes`, `recall`, `export`. A single `refresh_stage` SHALL use only that stage
25. **JOB-25** WHEN the process starts, or a client lists or gets a video THEN the system SHALL treat the artifact directory as file truth for artifact flags, SHALL upsert or delete the SQLite video row from that directory, WHILE a job for that video is `queued` or `running` SHALL keep video `status` `processing`, and after that job ends SHALL mark `ready` only when transcript, notes, recall, and PDF exist and validate
26. **JOB-26** IF a crash occurs after artifact publish and before the SQLite update THEN the next list or GET SHALL restore the video row from the directory
27. **JOB-27** WHEN a client posts `/v1/videos` with `refresh` false and a set effective language that differs from the stored `language_code` THEN the system SHALL return HTTP 202 and enqueue a job
28. **JOB-28** WHEN a client posts `/v1/videos` with `refresh` false and pack `model` or `recall_model` differs from `YOUTUBE_NOTES_MODEL` THEN the system SHALL return HTTP 202 and enqueue a job
29. **JOB-29** WHEN a refresh job succeeds for `stage` `notes`, `recall`, or `export` THEN the video `status` SHALL be `incomplete` until every required artifact exists and validates
30. **JOB-30** IF SQLite cannot open THEN `GET /health/ready` SHALL return HTTP 503
31. **JOB-31** WHEN a client posts `/v1/videos/{video_id}/refresh` while a job is `queued` or `running` and the request has the same `refresh_stage` and effective language as that job THEN the system SHALL return HTTP 202 with that existing job
32. **JOB-32** IF a client posts `/v1/videos/{video_id}/refresh` while a job is `queued` or `running` and the `refresh_stage` or effective language differs THEN the system SHALL return HTTP 409
33. **JOB-33** WHEN GET notes or recall finds a valid pack and missing Markdown, and no job for that video is active THEN the system SHALL render Markdown from the pack, store it, and return it
34. **JOB-34** WHEN a client posts `/v1/videos` with `refresh` false for a video whose status is `failed` or `incomplete` THEN the system SHALL return HTTP 202 and enqueue a job that skips stages whose cache keys still match and reruns the first stage whose cache key does not match; IF stored files required by a skipped stage are invalid THEN that stage SHALL fail closed with the CLI invalid-file message
35. **JOB-35** WHEN a stage publish succeeds THEN the system SHALL write that video's artifact flags and append the stage name to `completed_stage_names` in one SQLite transaction before the next stage starts
36. **JOB-36** The system SHALL persist `completed_stage_names` as an ordered JSON array of stage names and SHALL serialize `progress.completed_stages` as the integer length of that array
37. **JOB-37** WHEN a job is created THEN the system SHALL store `refresh_stage` as `all` for `POST /v1/videos` with `refresh` true, `null` for `POST /v1/videos` with `refresh` false, and the requested stage for `POST /v1/videos/{video_id}/refresh`
38. **JOB-38** IF reconcile finds no artifact directory and a job for that video is `queued` or `running` THEN the system SHALL keep a video row with status `processing`; IF reconcile finds no artifact directory and no active job THEN the system SHALL delete the video row
39. **JOB-39** WHEN GET pdf finds `study.pdf` and no job for that video is active THEN the system SHALL return that file; IF `study.pdf` is missing, the pack is present, and the pack cannot be exported THEN GET pdf SHALL return HTTP 422; IF `study.pdf` is missing and the pack or recall is missing THEN GET pdf SHALL return HTTP 404
40. **JOB-40** WHEN `POST /v1/videos` or `POST /v1/videos/{video_id}/refresh` accepts a job THEN the system SHALL upsert a `processing` video row with the submitted `source_url` before returning 202, and JOB-38 SHALL keep that row while the job is active

**Independent Test**: With fake YouTube and LLM adapters, POST a URL, poll until `succeeded`, GET notes, recall, and PDF, POST again and receive 200.

---

## Sources

- `.specs/backend/api-contract.md`
- `.specs/backend/architecture.md` job lifecycle
- User request endpoints list, 2026-12-23
- `.specs/backend/cold-review.md` H1, H2, H3, H7, H8, H9
- AD-008, AD-009, AD-010, AD-012, AD-013
- `.specs/backend/second-review.md` SR-02, SR-03, SR-04, SR-08, SR-09, SR-13, SR-14
