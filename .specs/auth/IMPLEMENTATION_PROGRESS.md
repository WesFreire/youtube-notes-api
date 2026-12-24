# Authentication implementation progress

## Current phase

**B5 complete. Waiting for Stage 2 (frontend) approval.** Do not start `youtube-notes-web` until the user accepts the backend report.

## Inspection (2026-12-24)

- Backend: NestJS 11, SQLite, filesystem artifacts, in-process jobs. No auth. AD-005 superseded by AD-015.
- Identity today: `videos.video_id` PK; one active job per YouTube id; files at `DATA_DIR/<video_id>/`. PK rebuild deferred to S4.
- Frontend: Next.js rewrite `/backend/:path*` → API. No CORS. `fetch` without credentials. Stage 2.
- Legacy data: 3 video rows (`dQw4w9WgXcQ` failed; `Yocja_N5s1I` and `OQpICR-iywk` ready), 6 jobs, artifact dirs present. No owner. Hidden after S4.
- Python CLI `youtube-notes/` untouched.

## S1 (2026-12-24)

- `POST /v1/auth/register` with Origin/Referer guard.
- Users table, Argon2id hashes, unique normalized email.
- `AUTH_JWT_SECRET` required (min 32). Cookie path and origin defaults loaded.
- `user_id` nullable on videos/jobs. Pre-auth SQLite backup before schema change. Existing rows stay NULL.
- Tests named AUTH-01..05, AUTH-11, AUTH-12, AUTH-41, AUTH-44, AUTH-47, AUTH-53, AUTH-54.

## S2 (2026-12-24)

- Login, me, refresh with rotation and 10s grace, logout, logout-all.
- Refresh cookie `ytn_refresh` HttpOnly SameSite=Lax Path=/backend. Secure via AUTH-48.
- Origin/Referer CSRF on auth POSTs.
- jsonwebtoken HS256 (not @nestjs/jwt 12, which is ESM-only). Cookie header parsed without the ESM `cookie` package.
- Revocation commits before the 401 is thrown so SQLite does not roll it back.

## S3 (2026-12-24)

- JwtAuthGuard on every video and job route. Health and docs stay public.
- JobsService scopes list, get, submit, refresh, and artifacts with `WHERE user_id = ?`.
- Foreign ids return 404, not 403. Body `user_id` is ignored.
- Two real users in `test/auth.ownership.e2e-spec.ts` (AUTH-26..32, AUTH-38, AUTH-40).
- JwtAuthGuard returns 503 `not_ready` when SQLite cannot open (JOB-19/JOB-30).

## S4 (2026-12-24)

- Artifacts for owned videos live at `DATA_DIR/users/<user_id>/<video_id>/` via `ArtifactStore.forUser`.
- Schema rebuild: no PK on `video_id`; unique `(user_id, video_id)` for owned rows; unique `video_id` for NULL legacy rows; one active job per `(user_id, video_id)`.
- JobRunner claims only owned jobs, passes the scoped store into ingest/notes/recall/export, and updates videos with `WHERE user_id = ? AND video_id = ?`.
- Reconcile scans only `users/<user_id>/`. Leftover `DATA_DIR/<video_id>/` is not attached. NULL legacy rows stay hidden and are not assigned on register.
- Two users may process the same YouTube id; cache hits are per owner.

## S5 (2026-12-24)

- In-memory `@nestjs/throttler` on register (5), login (10), and refresh (30) per IP per 15 minutes. No Redis.
- OriginGuard runs before throttle so a missing Origin is 403, not 429.
- Pino redacts Authorization, Cookie, password, and Set-Cookie.
- Malformed JSON returns a fixed 400 `validation_error` envelope with no parser text.
- Swagger documents `/v1/auth/*`, bearer on video/job routes, and the `ytn_refresh` cookie.

## B5 (2026-12-24)

- `check_proofs.py auth`: 59 pass, 0 fail at `f4c7007`.
- Jest 293 tests, tsc, lint, nest build all pass.
- TLC Verifier PASS. Security review Medium (Docker Secure cookie) fixed in `f4c7007`.
- Report: `.specs/auth/implementation-report.md`.

## Exact next phase

Wait for explicit approval. Then Stage 2 frontend under `youtube-notes-web/.specs/auth/`.
