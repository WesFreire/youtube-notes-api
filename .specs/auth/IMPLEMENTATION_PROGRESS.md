# Authentication implementation progress

## Current phase

Execute S2 complete. Next: S3 JWT on video/job routes and two-user isolation.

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

## Exact next phase

S3: JWT on video/job routes, two-user isolation, ignore body user_id, invalid video id.
