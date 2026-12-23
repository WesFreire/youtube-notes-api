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
- **Commit hash**: pending
- **Remaining issues**: S2 still owns effective language, track selection, selected-track fetch, language miss, generated warning, and oEmbed fallback. S1 picks a matching language track when `language` is set, otherwise the first listed track.
- **Exact next phase**: transcript-ingest S2
