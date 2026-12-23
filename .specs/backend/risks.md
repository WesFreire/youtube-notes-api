# Risks, trade-offs, and unresolved questions

Q1-Q8 are answered. Feature specs and tasks are approved. INGEST-SPIKE recorded 2026-12-23.

---

## Unresolved questions requiring approval

| ID | Question | Recommendation | Why it blocks |
| --- | --- | --- | --- |
| Q1 | Pipeline submit | Answered: full pipeline plus refresh | Closed |
| Q2 | Cache-hit submit | Answered: 200 with existing video | Closed |
| Q3 | snake_case JSON | Answered: yes | Closed |
| Q4 | Files plus SQLite | Answered: yes | Closed |
| Q5 | Auto PDF in pipeline | Answered: yes | Closed |
| Q6 | CLI URL rules | Answered: yes | Closed |
| Q7 | No auth in v1 | Answered: yes | Closed |
| Q8 | Caption library | Answered: spike youtube-transcript-plus first | Spike recorded 2026-12-23; keep `youtube-transcript-plus` |

Q1-Q8 are closed. Specs and tasks are approved. INGEST-SPIKE recorded 2026-12-23 in the ingest spec External behavior. Clone, selected-track download, and ING-32 age payloads succeeded. Live 429 and recaptcha HTML were not induced.

---

## Technical risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Unofficial YouTube caption APIs break | Ingest fails in production | Port behind `CaptionClient`; live opt-in test; map errors; do not scrape HTML as a silent fallback |
| `youtube-transcript-plus` public fetch cannot pin manual vs generated | Wrong captions stored, CLI ING-11 broken | AD-006: clone the `playerFetch` Response, parse the clone, return the original unread body, select the track, download that track URL. INGEST-SPIKE 2026-12-23 proved `listLanguages` still succeeds after the clone and fetched both `en` tracks for `dQw4w9WgXcQ` |
| Age-restricted errors are not a library error class | CLI age-restricted message cannot be preserved | AD-007: ING-32 matches `LOGIN_REQUIRED` plus `This video may be inappropriate for some users.` INGEST-SPIKE 2026-12-23 recorded that live ANDROID payload. If a later payload differs, `reason` is missing, or ANDROID returns `OK` with captions, stop and ask; do not map to unavailable without a later user decision |
| `playerFetch` body consumed by the adapter | Library cannot parse tracks | ING-34: clone, parse the clone, return the original unread Response |
| Caption XML has no video id | Invented ING-30 check | AD-014: compare parsed id with `videoDetails.videoId` when that field is present |
| YouTube blocks datacenter IPs | Docker ingest fails while a laptop works | Document; readiness does not call YouTube; live test is opt-in |
| PDFKit has no font fallback | CJK/emoji titles fail readability, as the CLI once did | Bundle the same Noto fonts; Unicode-range font runs; tests with CJK, Hangul, kana, emoji |
| LLM jobs exceed HTTP timeouts | Client disconnects, duplicate work | 202 + job polling; never generate inside POST |
| Process crash mid-publish | Partial files | Temp write + rename; boot cleanup; previous tree kept until rename succeeds |
| SQLite + files diverge after crash | List/status wrong | AD-010: reconcile on boot, list, and GET; directory is source of artifact flags; an active job keeps status `processing` |
| Crash resume re-runs refresh | Later artifacts dropped, duplicate LLM cost | AD-009: `completed_stage_names` checkpoint written with artifact flags; resume at first incomplete stage |
| Node SDK timeout vs undici header timeout | False LLM timeouts | Raise undici timeouts to >= 300s in the LLM adapter |
| Single-process runner | Cannot scale horizontally | Accept for v1; revisit only if a second host is required |
| Export cache hit skips pack validation | Corrupt pack with leftover PDF still downloads | Keep CLI behavior for cache hit; `refresh` re-reads the pack. Documented in pdf-export spec PDF-13 |
| Empty pack title | PDF readability check is weak | Keep CLI rule; optional later hardening is out of scope unless requested |
| Secrets in CLI `.env` | Accidental leak if copied | Backend `.env.example` only; never copy CLI secrets |

---

## Compatibility differences

These are intentional API redesigns, not silent behavior changes:

- HTTP status codes and JSON replace process exit codes and stdout paths.
- One submit runs the pipeline. CLI users ran four commands.
- Job progress exists. The CLI printed no progress.
- Config is environment variables. `youtube-notes.toml` is not required.
- Filesystem paths are not part of the public API.
- WHILE a job is active, artifact GET returns 409 instead of serving the previous generation.

These must stay the same:

- URL rules, track selection, schemas, timestamp checks, prompt language rules, Markdown/PDF section order, cache keys, invalidation, and CLI error message text for the same business failures.

---

## Assumptions

| Assumption | Default | Confirmed? |
| --- | --- | --- |
| Single operator, one data volume, one process | Yes | y - Q4, Q7 |
| npm is the package manager | Yes | y - Q9 |
| Jest is the test runner | Yes, Nest default | y - Q9 |
| `JOB_CONCURRENCY=1` | Yes | y - architecture default recorded in AD-009 runner |
| Markdown download endpoints are included | Yes, because the CLI produced Markdown | y - API contract |
| Caption fetch uses cloned player JSON track URLs | Yes | y - AD-006 |
| Age-restricted detection uses CLI `LOGIN_REQUIRED` plus exact age reason | Yes | y - AD-007 |
| Live ANDROID age-restricted payload matches that predicate | Yes | y - INGEST-SPIKE 2026-12-23 |
| Artifact GET returns 409 while a job is active | Yes | y - AD-012 |

---

## Spikes required before ingest implementation

**INGEST-SPIKE** (no production code in the app until recorded):

1. Install `youtube-transcript-plus` in a throwaway directory outside the Nest app, or run `npx`.
2. `listLanguages('dQw4w9WgXcQ')` and record whether `en` manual and `en` generated both appear, and in which order.
3. Record which track `fetchTranscript('dQw4w9WgXcQ', { lang: 'en' })` downloads.
4. Install a `playerFetch` hook that clones the Response, parses the clone, and returns the original unread Response. Call `listLanguages('dQw4w9WgXcQ')`. Confirm `listLanguages` still succeeds and the clone contains `captionTracks` with `baseUrl` or `url` and `kind` for both `en` tracks, plus `playabilityStatus` and `videoDetails.videoId` when present.
5. Download the manual `en` track URL and the generated `en` track URL separately. Record that segments include `text`, `offset`, `duration`.
6. Trigger a missing language and record the error type.
7. Record whether blocked, disabled, unavailable, and age-restricted failures are distinguishable. For an age-restricted video, record the live ANDROID `playabilityStatus.status`, `reason`, and messages. Confirm whether they match ING-32.
8. Write the results into `.specs/features/transcript-ingest/spec.md` `## External behavior` as `sandbox` with the date.

If step 2, 4, or 5 fails, stop and switch to `youtubei.js` only after recording the failure. If step 7 cannot match ING-32, stop and ask before changing ING-18. Do not treat `OK` with captions as age-restricted.

INGEST-SPIKE ran on 2026-12-23 against live YouTube with `youtube-transcript-plus` 2.0.5 in `/tmp/ingest-spike`. Results are in the ingest spec External behavior and in `.specs/backend/ingest-spike-results.json` plus `.specs/backend/ingest-spike-followup.json`. Steps 2, 4, and 5 succeeded, so the library stays `youtube-transcript-plus`. Step 7 matched ING-32. Live blocked 429 and recaptcha HTML were not induced.

---

## Trade-offs accepted

- Pipeline API over CLI command parity.
- SQLite over Postgres.
- In-process jobs over Redis.
- PDFKit layout over Chromium fidelity.
- snake_case over Nest's usual camelCase.
- No auth in v1.
- Player JSON track fetch over the public `fetchTranscript` helper.
- 409 artifact reads while a job is active.

---

## What was not verified in this pass

- Live oEmbed from Node (CLI already verified oEmbed; Node `fetch` is assumed equivalent).
- Live LLM generation.
- Docker build (no application exists yet).
- Live HTTP 429 or recaptcha HTML for blocked mapping.
