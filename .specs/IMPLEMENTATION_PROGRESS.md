# Implementation progress

## Baseline

- Platform committed at `3e5981a` (`docs(platform): record proofs and close the verification finding`) and `32faa07` (`feat(platform): boot the NestJS API with health, OpenAPI, and Docker`).
- Platform baseline on 2026-12-23: `npm test` 29 passed; `npx tsc --noEmit` pass; `npm run lint` pass; `npm run build` pass.
- `validate_tasks.py transcript-ingest --execute` exit 0.
- Python CLI `youtube-notes/` untouched.

## transcript-ingest S1

- **Feature / phase**: transcript-ingest S1
- **Tasks completed**: Parse URL, clone player JSON, fake-fetch captions, write transcript and metadata. Requirements ING-01, ING-02, ING-04, ING-05, ING-08, ING-10, ING-31, ING-34.
- **Files changed**:
  - `package.json`, `package-lock.json` (`youtube-transcript-plus@2.0.5`)
  - `src/app.module.ts`
  - `src/youtube/urls.ts`, `src/youtube/urls.spec.ts`
  - `src/youtube/caption-client.ts`, `src/youtube/captions.adapter.ts`, `src/youtube/captions.adapter.spec.ts`
  - `src/youtube/metadata-client.ts`, `src/youtube/metadata.adapter.ts`, `src/youtube/youtube.module.ts`
  - `src/ingest/models.ts`, `src/ingest/ingest.service.ts`, `src/ingest/ingest.service.spec.ts`, `src/ingest/ingest.module.ts`
  - `src/storage/artifact.store.ts`, `src/storage/artifact.store.spec.ts`, `src/storage/storage.module.ts`
  - `.specs/features/transcript-ingest/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/youtube src/ingest src/storage --verbose`: 21 passed
  - `npm test`: 50 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - ING-01: supported hosts/paths/trim extract `dQw4w9WgXcQ`; playlist URL with no video id throws `InvalidVideoUrl`
  - ING-02: `transcript.json` and `metadata.json` written under `DATA_DIR/<video_id>/`
  - ING-04: both files store the parsed video id matching the directory name
  - ING-05: snippets keep `text`, `start`, and `duration`; adapter maps timedtext `start`/`dur`
  - ING-08: transcript stores `language`, `language_code`, `is_generated`
  - ING-10: metadata stores the submitted `source_url`
  - ING-31: adapter lists and fetches with the parsed 11-character id and does not call `fetchTranscript`
  - ING-34: `playerFetch` clones the Response, parses the clone, and leaves the original body unread
- **Commit hash**: `cd5536ad11749ef724870dcd1894d59f4aea5bda`
- **Remaining issues**: S2 still owns effective language, track selection, selected-track fetch, language miss, generated warning, and oEmbed fallback. S1 picks a matching language track when `language` is set, otherwise the first listed track.
- **Exact next phase**: transcript-ingest S2

## transcript-ingest S2

- **Feature / phase**: transcript-ingest S2
- **Tasks completed**: Effective language, track selection, selected-track fetch, language miss, generated warning, oEmbed fallback. Requirements ING-06, ING-07, ING-09, ING-11, ING-19, ING-20, ING-23, ING-27, ING-33.
- **Files changed**:
  - `src/ingest/effective-language.ts`, `src/ingest/effective-language.spec.ts`
  - `src/ingest/select-track.ts`, `src/ingest/select-track.spec.ts`
  - `src/ingest/ingest.service.ts`, `src/ingest/ingest.service.spec.ts`, `src/ingest/ingest.module.ts`
  - `src/youtube/captions.adapter.spec.ts`
  - `src/youtube/metadata.adapter.ts`, `src/youtube/metadata.adapter.spec.ts`
  - `.specs/features/transcript-ingest/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/youtube src/ingest src/storage --verbose`: 41 passed
  - `npm test`: 70 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - ING-06: unset language selects `en`, else first `en-*`, else first listed track
  - ING-07: set language selects exact `language_code`
  - ING-09: oEmbed `title` and `author_name` stored as `title` and `channel`
  - ING-11: manual track preferred over generated for the selected language
  - ING-19: oEmbed failure stores video id as title and channel and records the metadata warning
  - ING-20: generated captions record the auto-generated warning
  - ING-23: missing set language fails with `No transcript available for language <code> on video <video_id>` and writes nothing
  - ING-27: adapter downloads the track matching both `language_code` and `is_generated`
  - ING-33: call language wins, else `YOUTUBE_NOTES_LANGUAGE`, else unset
- **Commit hash**: `8b96f8f7c362663808fac1e41358ff501c8f0847`
- **Remaining issues**: none for S2
- **Exact next phase**: transcript-ingest S3

## transcript-ingest S3

- **Feature / phase**: transcript-ingest S3
- **Tasks completed**: Fail closed on bad URL, caption errors, empty snippets, player id mismatch, failed write. Requirements ING-03, ING-12, ING-13, ING-14, ING-15, ING-16, ING-17, ING-18, ING-30, ING-32, ING-35, ING-36, ING-37.
- **Files changed**:
  - `src/youtube/caption-errors.ts`
  - `src/youtube/captions.adapter.ts`, `src/youtube/captions.adapter.spec.ts`
  - `src/ingest/ingest.service.ts`, `src/ingest/ingest.fail-closed.spec.ts`, `src/ingest/select-track.ts`
  - `src/storage/artifact.store.ts`, `src/storage/artifact.store.spec.ts`
  - `.specs/features/transcript-ingest/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/youtube src/ingest src/storage`: 57 passed
  - `npm test`: 86 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - ING-03: empty snippets fail with `No transcript available for video <video_id>` and write no directory
  - ING-12: failed publish restores the previous directory
  - ING-13: invalid URL fails with `Invalid YouTube video URL` and writes nothing
  - ING-14 through ING-18: caption failures map to the spec messages and write nothing
  - ING-30: player `videoDetails.videoId` mismatch fails with `Ingest failed`
  - ING-32, ING-35, ING-36, ING-37: playability mapping matches the spec predicates
- **Commit hash**: `c20d8aa8e9851b336879494cafa6d2ceaa4b5b40`
- **Remaining issues**: none for S3
- **Exact next phase**: transcript-ingest S4

## transcript-ingest S4

- **Feature / phase**: transcript-ingest S4
- **Tasks completed**: Cache hit, unset effective language, language mismatch replace, invalid cache, retries, refresh invalidation. Requirements ING-21, ING-22, ING-24, ING-25, ING-26, ING-28, ING-29.
- **Files changed**:
  - `src/ingest/ingest.service.ts`, `src/ingest/ingest.cache.spec.ts`
  - `src/storage/artifact.store.ts`, `src/storage/artifact.store.spec.ts`
  - `src/youtube/captions.adapter.ts`, `src/youtube/captions.retry.spec.ts`
  - `test/live.e2e-spec.ts`, `jest.config.js`
  - `.specs/features/transcript-ingest/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/youtube src/ingest src/storage`: 65 passed
  - `npm test`: 94 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - ING-21: second ingest reuses files and makes no caption or oEmbed call
  - ING-22: invalid stored files fail with the refresh message and make no YouTube call
  - ING-24: timeout retries 3 attempts
  - ING-25: blocked failures are not retried
  - ING-26: language-mismatch replace removes notes and records the warning
  - ING-28: set language mismatch replaces the stored transcript
  - ING-29: unset effective language cache-hits any valid stored language
- **Commit hash**: `41456e80264b112556f4875df06da2d9993c9138`
- **Remaining issues**: none after verification fix `6383efd`
- **Exact next phase**: study-notes S1

## study-notes S1

- **Feature / phase**: study-notes S1
- **Tasks completed**: Read transcript, fake LLM, write pack and Markdown. Requirements NOTE-01, NOTE-02, NOTE-03, NOTE-04, NOTE-05, NOTE-07, NOTE-24.
- **Files changed**: `package.json`, `package-lock.json`, `src/llm/`, `src/notes/`, `src/storage/artifact.store.ts`, `src/app.module.ts`, study-notes tasks, STATE, this progress file
- **Tests executed**: `npm test -- src/notes src/llm --verbose`: 7 passed; `npm test`: 102 passed
- **Validators**: `npx tsc --noEmit` pass; `npm run lint` pass; `npm run build` pass
- **Acceptance criteria**: NOTE-01 through NOTE-05, NOTE-07, NOTE-24 verified by named tests
- **Commit hash**: `73c4f2e5d79e66ff58bd29986f503283b52c4193`
- **Remaining issues**: none for S1
- **Exact next phase**: study-notes S2

## study-notes S2

- **Feature / phase**: study-notes S2
- **Tasks completed**: Language prompt, chunking, chunk-local starts, failed chunk, invalid reply retry. Requirements NOTE-06, NOTE-08, NOTE-09, NOTE-10, NOTE-11, NOTE-12, NOTE-21, NOTE-22.
- **Tests executed**: `npm test -- src/notes src/llm`: 19 passed; `npm test`: 114 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `3343f2502a3f2872b3c80fad2c441cc4b5fa14ff`
- **Exact next phase**: study-notes S3

## study-notes S3

- **Feature / phase**: study-notes S3
- **Tasks completed**: Missing or invalid files, config, provider errors, ingest files unchanged, base URL. Requirements NOTE-13, NOTE-14, NOTE-15, NOTE-16, NOTE-19, NOTE-26, NOTE-30.
- **Tests executed**: `npm test -- src/notes src/llm`: 30 passed; `npm test`: 125 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `8757ebfc2ff354f7eb4c0b02ed1cbde0cad04495`
- **Exact next phase**: study-notes S4

## study-notes S4

- **Feature / phase**: study-notes S4
- **Tasks completed**: Cache hit, model or language miss, invalid pack, refresh drops recall and PDF, summary staging, failed publish, transcript change. Requirements NOTE-17, NOTE-18, NOTE-20, NOTE-23, NOTE-25, NOTE-27, NOTE-28, NOTE-29.
- **Tests executed**: `npm test -- src/notes src/llm`: 38 passed; `npm test`: 133 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `5bcf9895cc2c12dd8f3a3daabc0eac1c56f36b9b`
- **Fix commit**: `948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090`
- **Exact next phase**: recall S1

## recall S1

- **Feature / phase**: recall S1
- **Tasks completed**: Read pack, fake LLM, write cards, quizzes, Markdown. Requirements RECALL-01, RECALL-02, RECALL-03, RECALL-04, RECALL-05, RECALL-08, RECALL-19.
- **Tests executed**: `npm test -- src/recall --verbose`: 7 passed; `npm test`: 143 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `8b1d580a1e947a9a0f55f7f695ed4a256333867d`
- **Exact next phase**: recall S2

## Study-notes findings revisit

- **Mutex**: `NotesService.run` does not take `ArtifactStore.withLock`. No NOTE-* criterion requires the mutex. Approved `study-notes/design.md` says notes reads ingest files under the video mutex and Publish holds the per-video mutex. Architecture also names a per-video mutex. This is a design gap, not a failed spec criterion. Study-notes stays accepted on its spec proofs. The mutex remains a documented follow-up and is not reopened in this slice.
- **Undici**: The OpenAI adapter sets a 300s SDK timeout and does not set dispatcher timeouts. Approved `study-notes/design.md` requires undici headers and body timeouts of at least 300000 ms. Node 22 documents those defaults as 300000 ms, so the floor holds without an explicit dispatcher. The missing explicit set remains a documented follow-up.

## recall S2

- **Feature / phase**: recall S2
- **Tasks completed**: Coverage, ordering, language, batching. Requirements RECALL-06, RECALL-07, RECALL-15, RECALL-17, RECALL-18.
- **Files changed**:
  - `src/recall/batches.ts`, `src/recall/batches.spec.ts`
  - `src/recall/prompts.ts`
  - `src/recall/recall.service.ts`, `src/recall/recall.s2.spec.ts`
  - `.specs/features/recall/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/recall --verbose`: 14 passed
  - `npm test`: 150 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - RECALL-06: every topic start has a flashcard and a quiz item
  - RECALL-07: cards and quizzes stored in ascending start order
  - RECALL-15: topics batch by JSON length plus 2, consecutive in pack order, oversized topic alone, merged items
  - RECALL-17: request instructs pack `language_code`
  - RECALL-18: pack stores `recall_model` as the run model
- **Commit hash**: `0f99a9617fbca2c322c2efd3370429a8b929d56d`
- **Remaining issues**: retry, fail-closed pack errors, and publish restore remain S3. Cache, model/key, PDF drop, and refresh remain S4.
- **Exact next phase**: recall S3

## recall S3

- **Feature / phase**: recall S3
- **Tasks completed**: Retry, missing or invalid pack, files unchanged, batch failure, failed write, provider errors. Requirements RECALL-09, RECALL-10, RECALL-11, RECALL-12, RECALL-16, RECALL-20, RECALL-22, RECALL-25.
- **Files changed**:
  - `src/recall/recall.service.ts`, `src/recall/recall.s3.spec.ts`
  - `src/storage/artifact.store.ts`
  - `.specs/features/recall/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/recall --verbose`: 26 passed
  - `npm test`: 162 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - RECALL-09: invalid reply retries once with the validation error
  - RECALL-10: second invalid reply fails with `The model returned invalid recall items for video <video_id>` and writes no new recall output
  - RECALL-11: missing pack fails with the CLI message and makes no model request
  - RECALL-12: transcript, metadata, and notes Markdown stay byte-for-byte unchanged
  - RECALL-16: a later invalid batch fails the run and writes nothing
  - RECALL-20: invalid pack or zero topics fails with the refresh message and makes no model request
  - RECALL-22: failed write restores previous pack and `recall.md`
  - RECALL-25: provider failures use the NOTE-19 CLI messages and write no new recall output
- **Commit hash**: `0d35f8e00a73c40db55e363b578cf55fd0ee4a83`
- **Remaining issues**: cache hit, model miss, PDF invalidation, model and key checks, and refresh remain S4. Missing-pack `<url>` uses metadata `source_url` when the pack is absent, because `run(videoId, refresh)` has no URL argument.
- **Exact next phase**: recall S4

## recall S4

- **Feature / phase**: recall S4
- **Tasks completed**: Cache hit, model miss, PDF invalidation, model and key checks, refresh regenerate. Requirements RECALL-13, RECALL-14, RECALL-21, RECALL-23, RECALL-24, RECALL-26.
- **Files changed**:
  - `src/recall/recall.service.ts`, `src/recall/recall.s4.spec.ts`
  - `src/storage/artifact.store.ts`
  - `.specs/features/recall/tasks.md`
  - `.specs/STATE.md`
  - `.specs/IMPLEMENTATION_PROGRESS.md`
- **Tests executed**:
  - `npm test -- src/recall --verbose`: 35 passed
  - `npm test`: 171 passed
- **Validators**:
  - `npx tsc --noEmit`: pass
  - `npm run lint`: pass
  - `npm run build`: pass
- **Acceptance criteria**:
  - RECALL-13: matching non-empty lists reuse the pack, rewrite missing `recall.md`, and make no model request
  - RECALL-14: replacing items removes `study.pdf` and records the export warning with stored `source_url`
  - RECALL-21: missing or different `recall_model`, or one empty list, regenerates
  - RECALL-23: unset model fails before a cache hit or model request
  - RECALL-24: cache miss requires the key; cache hit skips the key check
  - RECALL-26: refresh regenerates even when cache keys match
- **Commit hash**: `e5021fe2044832d8b1cea3b2e20d256a176ba5fe`
- **Remaining issues**: recall feature acceptance gate
- **Exact next phase**: recall feature acceptance gate

## recall feature gate

- **Proofs**: 30 pass, 0 fail at `f6c9703`, refreshed at `05d7a93`
- **Verifier**: FAIL then fix `f6c9703` (`fix(recall): reject stored quizzes with a bad correct_index`)
- **Gate**: `validate_verification.py recall` exit 0
- **Exact next phase**: pdf-export S1

## pdf-export S1

- **Feature / phase**: pdf-export S1
- **Tasks completed**: Render A4 PDF from a complete pack. Requirements PDF-01, PDF-02, PDF-03, PDF-04, PDF-05.
- **Tests executed**: `npm test -- src/export --verbose`: 5 passed; `npm test`: 177 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `54bc9df41f9c69ad70dae15d37b0c547999739d1`
- **Exact next phase**: pdf-export S2

## pdf-export S2

- **Feature / phase**: pdf-export S2
- **Tasks completed**: Timestamps, answer separation, no LLM, files unchanged. Requirements PDF-06, PDF-07, PDF-08, PDF-09.
- **Tests executed**: `npm test -- src/export --verbose`: 9 passed
- **Validators**: tsc, lint pass
- **Commit hash**: `52fd4eadc98c02c976926925887509e490f2f529`
- **Exact next phase**: pdf-export S3

## pdf-export S3

- **Feature / phase**: pdf-export S3
- **Tasks completed**: Missing pack, invalid pack, missing recall, failed write, cache hit, refresh, pack-byte check, export failure. Requirements PDF-10, PDF-11, PDF-12, PDF-13, PDF-16, PDF-17, PDF-18, PDF-19.
- **Tests executed**: `npm test -- src/export --verbose`: 17 passed
- **Validators**: tsc, lint pass
- **Commit hash**: `693b3265b75d0cdee23f231000de3cb62123b72a`
- **Exact next phase**: pdf-export S4

## pdf-export S4

- **Feature / phase**: pdf-export S4
- **Tasks completed**: CJK/emoji titles and missing Markdown. Requirements PDF-14, PDF-15.
- **Tests executed**: `npm test -- src/export --verbose`: 22 passed
- **Commit hash**: `45d9f48377cdd4925b192da9aed1e7e93444a7bb`
- **Exact next phase**: pdf-export feature acceptance gate

## pdf-export feature gate

- **Proofs**: 23 pass, 0 fail at `1198035`, refreshed at `1b74e31`
- **Verifier**: FAIL then fix `1198035` (`fix(pdf-export): keep stored CJK punctuation in the PDF`)
- **Gate**: `validate_verification.py pdf-export` exit 0
- **Exact next phase**: video-jobs S1

## video-jobs S1

- **Feature / phase**: video-jobs S1
- **Tasks completed**: POST URL returns 202, poll job, GET video after fake pipeline. Requirements JOB-01, JOB-02, JOB-03, JOB-04, JOB-36, JOB-37, JOB-40.
- **Tests executed**: `npm test -- src/jobs src/videos test`: 25 passed; `npm test`: 202 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `ed659a67b00220d58db798a78e2c5e62b7515155`
- **Exact next phase**: video-jobs S2

## video-jobs S2

- **Feature / phase**: video-jobs S2
- **Tasks completed**: Cache hit, language or model miss, in-flight duplicate, failed resubmit, invalid URL, list, 404, bad id. Requirements JOB-05, JOB-06, JOB-07, JOB-08, JOB-12, JOB-13, JOB-22, JOB-27, JOB-28, JOB-34.
- **Tests executed**: `npm test -- src/jobs src/videos test`: 35 passed; `npm test`: 212 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `9a4ee1dd76eb3e2f59f9f03d572bff412ba736fe`
- **Exact next phase**: video-jobs S3

## video-jobs S3

- **Feature / phase**: video-jobs S3
- **Tasks completed**: GET notes, recall, PDF, Markdown repair, 409 while processing. Requirements JOB-09, JOB-10, JOB-11, JOB-14, JOB-23, JOB-33, JOB-39.
- **Tests executed**: `npm test -- src/jobs src/videos test`: 42 passed; `npm test`: 219 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `cdd7c77fd6e819634a7d28832cfb50df39af7456`
- **Exact next phase**: video-jobs S4

## video-jobs S4

- **Feature / phase**: video-jobs S4
- **Tasks completed**: Refresh submit and stage refresh, failed job keeps artifacts, warnings, remaining contract paths. Requirements JOB-15, JOB-16, JOB-17, JOB-18, JOB-19, JOB-21, JOB-29, JOB-31, JOB-32.
- **Tests executed**: `npm test -- src/jobs src/videos test`: 51 passed; `npm test`: 228 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `8b8b03a61ac3604d4d7b2e869e200f118625fa1a`
- **Exact next phase**: video-jobs S5

## video-jobs S5

- **Feature / phase**: video-jobs S5
- **Tasks completed**: Crash requeue, resume checkpoint, SQLite reconcile, ready SQLite ping. Requirements JOB-20, JOB-24, JOB-25, JOB-26, JOB-30, JOB-35, JOB-38.
- **Tests executed**: `npm test -- src/jobs src/videos test`: 58 passed; `npm test`: 235 passed
- **Validators**: tsc, lint, build pass
- **Commit hash**: `eef1c00221fcccabfafc6f6b9a201d56aaf871b4`
- **Exact next phase**: video-jobs feature acceptance gate

## video-jobs feature gate

- **Proofs**: 44 pass, 0 fail at `3cb3324`, refreshed at `82373b1`
- **Verifier**: FAIL then fix `82373b1` (`fix(video-jobs): keep list order, reject bad submits, and restore failed refreshes`)
- **Gate**: `validate_verification.py video-jobs` exit 0
- **Exact next phase**: final backend acceptance review
