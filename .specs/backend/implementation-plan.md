# Implementation plan

This plan follows TLC Spec-Driven Development: Specify, Design, Tasks, Execute. Execute does not start until each feature's `spec.md` and `tasks.md` carry `**Approved**:` in the user's words.

Do not implement from this file alone. The feature specs hold criteria. Designs hold mechanisms. Tasks hold slices.

Python CLI under `youtube-notes/` stays read-only. No Python dependency.

---

## Phase order

| Phase | Feature | Depends on | Objective |
| --- | --- | --- | --- |
| 0 | Approval and ingest spike | this plan, cold-review revisions | Approve specs; run INGEST-SPIKE; record External behavior |
| 1 | `platform` | Phase 0 platform approval | NestJS app, config, health, OpenAPI, Docker, test harness |
| 2 | `transcript-ingest` | platform; successful INGEST-SPIKE | URL parse, selected-track captions, metadata, artifact persist, ingest cache |
| 3 | `study-notes` | transcript-ingest | LLM notes, chunk-local timestamps, summary staging, Markdown, notes cache |
| 4 | `recall` | study-notes | Flashcards, quizzes, recall Markdown, recall cache |
| 5 | `pdf-export` | recall | A4 PDF with CJK/emoji fonts |
| 6 | `video-jobs` | pdf-export | REST submit/list/get/download/refresh, job lifecycle, SQLite reconcile, ready SQLite ping |

`video-jobs` is last because the thinnest HTTP path still needs artifacts to retrieve. Domain features are callable from tests before REST exists.

Each feature is Large: `spec.md`, `design.md`, cold review, `tasks.md`, then Execute slice by slice.

---

## Phase 0 — Approval and spike

**Objective.** Approve the revised specs and prove the caption library.

**Scope.** Spike notes in ingest `## External behavior`. No Nest application yet.

**Non-goals.** Scaffolding, package.json, implementation.

**Dependencies.** User availability. Cold review and second-review corrections are already written.

**Acceptance criteria.**

- Specs approved in the user's words.
- Every spec `Confirmed? n` row resolved.
- INGEST-SPIKE recorded as `sandbox` or a library change approved.
- Selected manual and generated track URLs can be downloaded separately.
- Cloned `playerFetch` capture is recorded, and `listLanguages` still succeeds.
- Age-restricted ANDROID `playabilityStatus` matches ING-32, or ING-18 is revised after a user decision.

**Done when.** `validate_spec.py` can be run after approval; ingest External behavior has no `assumed` row.

---

## Phase 1 — platform

**Objective.** A bootable NestJS service with config, health, Swagger, logging, Docker, and Jest.

**Scope.** App module, env schema, `.env` fill, `/health/live`, `/health/ready` for `DATA_DIR`, `/docs`, error envelope filter, pino, Dockerfile, npm scripts `test`, `lint`, `build`.

**Non-goals.** Video routes, YouTube, LLM, PDF, SQLite.

**Dependencies.** Phase 0 approval of platform spec.

**Expected files.** `package.json`, `src/main.ts`, `src/app.module.ts`, `src/config/*`, `src/health/*`, `src/common/errors/*`, `test/*`, `Dockerfile`, `.env.example`.

**Technical decisions.** Node 22, NestJS 11, Zod, nestjs-zod, Terminus, pino. See `architecture.md`. Boot does not require model or API key (AD-011).

**Acceptance criteria.** Platform spec `PLAT-*`.

**Tests.** Health integration tests; config rejection tests; boot without model key; `.env` fill; OpenAPI document includes health paths.

**Verification.** `npm test`; `npx tsc --noEmit`; `npm run lint`; `docker build`.

**Done when.** Process listens; live returns 200; ready returns 200 with a writable temp `DATA_DIR`; invalid env refuses boot; missing model key still listens; Swagger UI loads.

---

## Phase 2 — transcript-ingest

**Objective.** Turn a URL into stored transcript and metadata with CLI selection, selected-track fetch, and cache rules.

**Scope.** Parser, caption adapter with player JSON track URLs, oEmbed adapter, ingest service, filesystem publish, ingest cache including omitted language and language mismatch, retries, warnings.

**Non-goals.** Notes, REST video routes, jobs.

**Dependencies.** platform; successful INGEST-SPIKE.

**Expected files.** `src/youtube/*`, `src/ingest/*`, `src/storage/*`.

**Acceptance criteria.** Ingest spec `ING-*`.

**Tests.** Unit tests with fake caption and metadata clients; adapter mapping tests for manual vs generated fetch; one opt-in live ingest.

**Verification.** `npm test -- src/youtube src/ingest src/storage`.

**Done when.** Fixture URL writes `transcript.json` and `metadata.json`; invalid URL writes nothing; cache hit makes no fake YouTube call; a language mismatch replaces the transcript; the adapter fetches the selected manual track when both `en` tracks exist.

---

## Phase 3 — study-notes

**Objective.** Generate a validated study pack and `notes.md` from a stored transcript.

**Scope.** Chunking, chunk-local timestamps, prompts, LLM port, reply validation, summary staging, notes cache, Markdown renderer.

**Non-goals.** Recall, PDF, REST.

**Dependencies.** transcript-ingest, LlmModule from this feature or platform.

**Acceptance criteria.** Notes spec `NOTE-*`.

**Tests.** Fake LLM; invalid reply retry; chunk-local start rejection; chunk failure writes nothing; cache hit skips LLM.

**Verification.** `npm test -- src/notes src/llm`.

**Done when.** Fixture transcript yields a pack whose topic starts match snippets in their chunks and Markdown matches NOTE layout rules.

---

## Phase 4 — recall

**Objective.** Add flashcards and quizzes to the pack and write `recall.md`.

**Scope.** Batching, recall prompts, flashcard prompt/answer validation, coverage checks, invalid pack handling, recall cache, Markdown.

**Non-goals.** PDF, REST.

**Dependencies.** study-notes.

**Acceptance criteria.** Recall spec `RECALL-*`.

**Tests.** Fake LLM; per-topic coverage; blank flashcard rejection; invalid pack failure; answer separation in Markdown.

**Verification.** `npm test -- src/recall`.

**Done when.** Every topic has a card and a quiz; question sections contain no answers.

---

## Phase 5 — pdf-export

**Objective.** Write a readable A4 `study.pdf` from a complete pack.

**Scope.** PDF renderer, fonts, readability check, invalid pack handling, export cache, invalidation when notes or recall refresh.

**Non-goals.** REST download (video-jobs).

**Dependencies.** recall.

**Acceptance criteria.** PDF spec `PDF-*`.

**Tests.** Extracted text includes title, timestamps, questions, later answers; CJK and emoji titles; invalid pack fails; cache hit leaves bytes unchanged.

**Verification.** `npm test -- src/export`.

**Done when.** Fixture pack with recall exports; missing recall fails; invalid pack fails; CJK title succeeds.

---

## Phase 6 — video-jobs

**Objective.** Expose the pipeline and artifacts over REST with job status.

**Scope.** All endpoints in `api-contract.md`, job runner, SQLite index at `DATA_DIR/youtube-notes.sqlite`, cache identity, duplicate submit, refresh, progress, crash resume, reconcile, SQLite ready ping.

**Non-goals.** Auth, websockets, playlists.

**Dependencies.** platform through pdf-export.

**Acceptance criteria.** Jobs spec `JOB-*`.

**Tests.** HTTP integration: submit 202, poll to succeeded, GET notes/recall/pdf; cache-hit 200; language mismatch 202; in-flight effective-language conflict 409; omitted language and `YOUTUBE_NOTES_LANGUAGE` resolve to the same effective language; artifact GET 409 while processing; GET video stays `processing` during refresh even if old files still validate; invalid URL 400; refresh invalidation; restart resume from `completed_stage_names`; list after crash between file publish and index update.

**Verification.** `npm test -- src/jobs src/videos test`; full `npm test`.

**Done when.** A fake-backed pipeline produces downloadable PDF through HTTP only.

---

## TLC artifacts per feature

```
.specs/features/<feature>/spec.md
.specs/features/<feature>/design.md
.specs/features/<feature>/tasks.md
```

`context.md` is written only after discuss answers. `review.md` is written by the cold reviewer after design, before tasks approval. `proofs.md` and `verification.md` appear during Execute.

Feature specs are approved. Designs and tasks files list slices so the implementation agent can see order; tasks are not approved and must be re-validated after cold review.

---

## Execute rules for the later agent

1. Read the TLC skill and the feature files.
2. Run `validate_spec.py` and stop for spec approval.
3. Cold-review design; write tasks; `validate_tasks.py`; stop for tasks approval.
4. `validate_tasks.py --execute`; one slice, one commit.
5. After the last slice: `check_proofs.py`, Verifier, `validate_verification.py`.

Do not start Execute in this planning task.
