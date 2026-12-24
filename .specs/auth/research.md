# Authentication research

Inspection date: 2026-12-24. Read from the live NestJS and Next.js code, SQLite, and existing specs. Product decisions still open are listed at the end; they are not settled here.

---

## Current product

The backend is a NestJS 11 monolith (`youtube-notes-api/`). SQLite at `DATA_DIR/youtube-notes.sqlite` indexes videos and jobs. Artifact files live at `DATA_DIR/<video_id>/` with CLI filenames (`transcript.json`, `metadata.json`, `study_pack.json`, `notes.md`, `recall.md`, `study.pdf`). An in-process `JobRunner` claims SQLite rows and runs ingest → notes → recall → export.

AD-005 is still active: **v1 has no authentication**. Every HTTP route is public. There is no user table, no `user_id` column, no JWT, no cookies, no CORS, and no rate limiter.

The frontend (`youtube-notes-web/`) is a Next.js App Router app on port 3001. The browser never calls port 3000. Client `fetch` goes to `/backend/*`. `next.config.ts` rewrites `/backend/:path*` to `{YOUTUBE_NOTES_API_ORIGIN}/:path*` (default `http://127.0.0.1:3000`). Nest does not call `enableCors`.

Python CLI `youtube-notes/` is out of scope and must stay untouched.

---

## HTTP surface that must gain an owner

`VideosController` (`src/videos/videos.controller.ts`) exposes:

| Method | Path | Owner check today |
| --- | --- | --- |
| POST | `/v1/videos` | none — global cache by `video_id` |
| GET | `/v1/videos` | none — lists every row |
| GET | `/v1/videos/:videoId` | none |
| POST | `/v1/videos/:videoId/refresh` | none |
| GET | `/v1/videos/:videoId/transcript` | none |
| GET | `/v1/videos/:videoId/notes` | none |
| GET | `/v1/videos/:videoId/notes.md` | none |
| GET | `/v1/videos/:videoId/recall` | none |
| GET | `/v1/videos/:videoId/recall.md` | none |
| GET | `/v1/videos/:videoId/pdf` | none |
| GET | `/v1/jobs/:id` | none — any job id |

Stay public (ops, not user data):

| Method | Path |
| --- | --- |
| GET | `/health/live` |
| GET | `/health/ready` |
| GET | `/docs`, `/docs-json` |

Error envelope is already stable (`api-contract.md`): `{ error: { code, message, details } }`. Auth errors must reuse it. New codes will be needed (`unauthorized`, `unauthenticated`, plus validation). Missing-owner lookups must not distinguish “exists but not yours” from “does not exist”.

---

## Identity of a video today

`videos.video_id` is the primary key. It is the 11-character YouTube id. `jobs` has a unique partial index `jobs_one_active ON jobs(video_id) WHERE status IN ('queued', 'running')`. One process-wide mutex in `ArtifactStore` is keyed by `video_id`. Reconcile scans `DATA_DIR` for directory names matching `^[A-Za-z0-9_-]{11}$` and upserts the global `videos` row.

Consequence: two people cannot own the same YouTube video. A cache hit on `POST /v1/videos` returns whoever first finished that id. `GET /v1/videos/{id}` and the PDF route serve the shared directory. That is the isolation hole.

`JobRunner` stores ownership only as `jobs.video_id`. After claim, stages call `IngestService` / `NotesService` / `RecallService` / `ExportService` with the YouTube id, not a user. A later auth design must persist `user_id` on the job row and keep it through resume after crash (AD-009 requeue).

---

## Cache and deduplication today

`JobsService.cacheHit` (same user is the whole world today):

- video row `status === 'ready'`
- no active job
- stored transcript language matches effective language, or effective language is unset
- pack `model` and `recall_model` equal `YOUTUBE_NOTES_MODEL`
- `refresh` is false

Ingest, notes, recall, and export each have their own file-level cache under the same directory. A language or model miss replaces files in that directory.

A naive “add `user_id` but keep `DATA_DIR/<video_id>/`” would let user B’s cache hit serve user A’s notes, and let user B’s refresh delete user A’s files.

---

## Filesystem today

`ArtifactStore.videoDir(videoId)` is `join(dataDir, videoId)`. Temp publish dirs are `DATA_DIR/.tmp-<videoId>-<pid>` and `.bak-<videoId>-<pid>`. `video_id` is already regex-validated on HTTP paths, which blocks path traversal through the id.

Reconcile treats every 11-character child of `DATA_DIR` as a video. Any new layout (`users/<user_id>/<video_id>/`, `legacy/<video_id>/`) must stop treating those parent names as videos, and must not attach unowned directories to an authenticated list.

---

## Legacy records (2026-12-24)

SQLite `DATA_DIR/youtube-notes.sqlite`:

| video_id | title | status | language | model |
| --- | --- | --- | --- | --- |
| `dQw4w9WgXcQ` | Rick Astley — Never Gonna Give You Up | failed | en | null |
| `Yocja_N5s1I` | The Agricultural Revolution: Crash Course World History #1 | ready | en | gemini-3.5-flash-lite |
| `OQpICR-iywk` | A QUEDA DA BASTILHA E A REVOLUÇÃO FRANCESA | ready | pt | gemini-3.5-flash-lite |

Six job rows (four failed, two succeeded). Artifact directories exist for all three ids; the two ready videos have transcript, notes, recall, and PDF.

No owner column exists. The request forbids assigning these to the first registrant, exposing them to every user, or deleting them.

---

## Cookie and proxy constraints

Browser origin is `http://127.0.0.1:3001`. Nest origin is `http://127.0.0.1:3000`. They are different origins. Cookies set by a direct Nest response never apply to the Next origin.

The working browser path is:

```
Browser  →  GET/POST http://127.0.0.1:3001/backend/v1/...
Next rewrite  →  http://127.0.0.1:3000/v1/...
Nest Set-Cookie  →  Next response  →  browser, scoped to 127.0.0.1:3001
```

Facts checked against Next.js rewrite behavior:

- A rewrite to an external URL forwards `Set-Cookie`. Next.js does **not** rewrite cookie `Path` (no nginx `proxy_cookie_path`).
- If Nest sets `Path=/v1/auth`, the browser stores that path on origin `:3001`. The next call is `/backend/v1/auth/refresh`, which does **not** match `/v1/auth`. The refresh cookie is never sent.
- `Path=/backend` matches every proxied API call on the frontend origin.
- `Path=/` also matches `/backend/*` on that origin. Slightly wider, still host-only, still HttpOnly.
- `Secure` cannot be forced on `http://127.0.0.1` or the browser will drop the cookie. Production (HTTPS) must set `Secure`. That is not a local-dev weakening of other flags; it is the cookie spec.
- `SameSite=Lax` sends the cookie on same-site POSTs from the Next origin. Cross-site CSRF still needs Origin/Referer checks on cookie-authenticated POSTs (`refresh`, `logout`, `logout-all`).
- Client `fetch` today does not pass `credentials: 'include'` or an `Authorization` header (`src/lib/api/client.ts`). Stage 2 must add both for the proxy cookie and the in-memory access token. Not a backend blocker, but the cookie `Path` must be chosen for this proxy now.

Known risk: some Next versions have dropped or merged multiple `Set-Cookie` headers through rewrites. Stage 2 must prove the live browser → rewrite → Nest flow. If rewrite drops `Set-Cookie`, replace the rewrite for `/backend/v1/auth/*` with a Route Handler that copies `Set-Cookie` verbatim. Do not put the refresh token in JavaScript to work around a proxy bug.

---

## Stack gaps (libraries not present)

`package.json` has no `argon2`, `@nestjs/jwt`, `@nestjs/throttler`, `cookie-parser`, or Passport. Tests are Jest + Supertest against `AppModule.forRoot` with fake caption/metadata/LLM clients (`test/jobs*.e2e-spec.ts`). Ownership tests can follow that pattern with two registered users and real password hashing; they must not stub the auth guard into “user A” without going through login/register.

Config (`src/config/load-config.ts`) reads `PORT`, `DATA_DIR`, model, key, base URL, language, `JOB_CONCURRENCY`, `LOG_LEVEL`. Auth will add JWT secret, cookie flags, allowed origins, and token TTLs. Boot today does not require a secret (AD-011). A missing JWT secret in production should refuse to listen.

Rate limiting: none. `@nestjs/throttler` in-memory storage fits AD-003 (no Redis).

---

## AD-005

AD-005 (“v1 has no authentication”) must be superseded by a new decision when this feature is approved. Silent ignore is not allowed.

---

## Recommended technical defaults (not yet confirmed)

These are engineering defaults for the user to accept or override. They are not the spec.

| Topic | Recommendation | Why |
| --- | --- | --- |
| Password hash | Argon2id via `argon2` | Requested; Node 22 compatible |
| Access token | JWT, 15 minutes, `Authorization: Bearer`, memory only on the client | Short-lived; not in cookies so CSRF does not steal it |
| Refresh token | 32+ bytes CSPRNG, hashed (SHA-256) in SQLite, HttpOnly cookie | Opaque; DB hash only |
| Cookie name | `ytn_refresh` | Avoid generic `refresh_token` collisions |
| Cookie Path | `/backend` | Matches the Next rewrite; `AUTH_COOKIE_PATH` override for direct-API tests |
| Cookie SameSite | `Lax` | Same-origin proxy POSTs send it; not `None` |
| Cookie Secure | true when `AUTH_COOKIE_SECURE=true` or HTTPS; false on local HTTP | Required for localhost |
| CSRF | Require `Origin` (or `Referer`) in `AUTH_ALLOWED_ORIGINS` on cookie-auth POSTs | Refresh/logout are cookie-authenticated |
| Email | trim + Unicode lowercase (`email.trim().toLowerCase()` is not enough for all Unicode; use a documented NFC + lower form) | Unique index on normalized email |
| Password policy | 12–128 code points; reject empty/whitespace-only; no composition rules | NIST SP 800-63B |
| Unauthenticated video routes | HTTP 401 `unauthenticated` | Distinguishes “not signed in” from “not found” |
| Other user’s resource | HTTP 404 `not_found`, same body as missing | No existence leak |
| Health and Swagger | remain unauthenticated | Ops |
| Rate limits | register 5 / 15 min / IP; login 10 / 15 min / IP; refresh 30 / 15 min / IP; in-memory | No Redis |
| Failed login lock | generic error; same timing budget; do not reveal if email exists | Enumeration |
| Refresh reuse | rotate; reuse of a revoked token revokes that session (and optionally the family) | Theft detection |
| Job ownership | `jobs.user_id` NOT NULL for new jobs; runner never changes it | Crash resume |
| Reconcile | only directories under that user’s prefix; never scan unowned trees into a user list | Isolation |

---

## Isolation approaches (decision required)

**A — Per-user copies (recommended).**  
Schema: `videos` primary key `(user_id, video_id)`. Files: `DATA_DIR/users/<user_id>/<video_id>/`. Active job unique on `(user_id, video_id)`. Same-user cache hit unchanged. Two users submitting the same YouTube URL each run the pipeline. No shared artifacts. LLM/YouTube cost duplicates. Refresh cannot clobber another user.

**B — Copy-on-submit from a private cache.**  
Same per-user rows and paths as A. If another user already has a ready set with matching video id + language + models, copy those files into the new user’s directory and return 200 without YouTube/LLM. Refresh still writes only the caller’s prefix. Risk: copying another user’s artifacts is still a data flow between accounts, even if content is “the same video”. A compromised or malicious generation in user A’s tree would be copied to user B.

**C — Shared `DATA_DIR/<video_id>` with many owners.**  
Rejected. Refresh, mutex, unique active job, and reconcile are all global today. Sharing the directory makes isolation depend on never writing. Do not use.

---

## Legacy approaches (decision required)

**Hide (recommended).** Add nullable `user_id`. Existing rows stay NULL. Move or leave files where they are (`DATA_DIR/<video_id>/` remains, not under any user prefix). Authenticated list/get/job/artifact routes ignore `user_id IS NULL`. Reconcile for a user never imports those directories. Data remains on disk. Rollback: drop new tables/columns; files unchanged.

**Operator reclaim.** Same as hide, plus an explicit later tool (out of this feature unless requested) that assigns NULL rows to one email. Not automatic on first register.

Do not: assign on first register; show unowned rows to every user; delete.

---

## Python project

`youtube-notes/` is not in the allowed modification list. No file there should change.

---

## Product answers (2026-12-24)

- Isolation: per-user copies. No cross-user file sharing.
- Legacy: hide. Preserved on disk, unreachable via API.
- Registration: open, rate-limited.
- Session: 15 min access JWT, 14 day refresh cookie.

Engineering defaults (password 12–128, cookie Path `/backend`, CSRF origins, rate limits, register without auto-login, 10s refresh grace) are in spec.md Assumptions as `Confirmed? n` until spec approval.

Spec path: `.specs/features/auth/spec.md`
