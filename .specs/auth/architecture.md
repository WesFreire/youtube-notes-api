# Authentication architecture

Feature design: `.specs/features/auth/design.md`
Spec: `.specs/features/auth/spec.md`
Research: `.specs/auth/research.md`

This file is the operator-facing summary. Requirement IDs and mechanisms live in the feature files.

## Decision

AD-015 supersedes AD-005. The API is multi-user. Health and Swagger stay public.

## Identity

- Email + password. Email unique after trim, NFC, lowercase.
- Argon2id hashes only.
- User id `usr_` + ULID.

## Session

- Access: HS256 JWT, 15 minutes, `Authorization: Bearer`, `sub` = user id.
- Refresh: opaque token, SHA-256 in `sessions`, HttpOnly cookie `ytn_refresh`, Path `/backend` (env override), SameSite=Lax, 14 days, rotate on every refresh, 10s grace for the previous hash.
- Logout revokes one session. Logout-all revokes every session for that user.
- Cookie-authenticated POSTs require Origin or Referer in `AUTH_ALLOWED_ORIGINS`.

## Ownership

- `videos.user_id` and `jobs.user_id` come from the verified JWT, never from the client.
- Files: `DATA_DIR/users/<user_id>/<video_id>/`.
- Cache hits are per user. The same YouTube URL for two users runs two pipelines.
- Other user's id → 404, same body as missing.
- Job runner keeps `user_id` through claim, stages, and crash resume.

## Legacy

- Existing rows stay `user_id` NULL. Files stay at `DATA_DIR/<video_id>/`.
- Authenticated routes never return them. First register does not claim them. Nothing is deleted.

## Abuse

- In-memory throttles: register 5, login 10, refresh 30, per IP per 15 minutes.
- No Redis.

## Proxy

Browser `:3001/backend/*` → Nest `:3000/*`. Cookie Path must be `/backend` so the browser sends it on the proxied path. Stage 2 proves Set-Cookie through the Next rewrite. If the rewrite drops Set-Cookie, Stage 2 replaces that path with a Route Handler; the backend cookie flags do not get weaker.
