# Authentication implementation report (Stage 1 / B5)

**Status**: Backend complete. Waiting for Stage 2 approval. Do not start the frontend until this report is accepted.

**HEAD**: `f4c70078d5b134d7ed2dfa6ce4dfb8a0a009afe9`

**Branch**: `main` (local, 7 commits ahead of `origin/main`). Nothing was pushed.

**Python CLI**: `/Users/wes/Documents/projects/youtube-notes` was not modified. HEAD remains `8ba4472`. Working tree has only untracked `.DS_Store` files.

---

## Architecture decisions

Auth is a Nest module on the existing monolith. SQLite holds identity and sessions. Filesystem artifacts stay on disk. Jobs stay in-process. No Redis, Postgres, Passport, or extra worker.

| Decision | Choice | Why |
| --- | --- | --- |
| Identity | Email + Argon2id password | Requested. Emails trimmed, NFC-normalized, lowercased, unique. |
| Access token | HS256 JWT, 900s, `Authorization: Bearer`, `sub` = user id | Short-lived. Email is not a claim. `me` reloads the user from SQLite. |
| JWT library | `jsonwebtoken` (not `@nestjs/jwt` 12) | `@nestjs/jwt` 12 is ESM-only and breaks Jest. Sign/verify stay synchronous so they can run inside a SQLite transaction. |
| Refresh token | Opaque CSPRNG 32 bytes, base64url on the wire, SHA-256 of raw bytes in SQLite | Server-side revoke. Rotation on every successful refresh. 10s grace for the just-rotated hash. |
| Cookie | `ytn_refresh`, HttpOnly, SameSite=Lax, Path=`AUTH_COOKIE_PATH` default `/backend`, Max-Age 1209600 | Browser talks to Next at `/backend/*`. Direct API clients override the path. |
| CSRF | Origin, else Referer, else 403 on auth POSTs | Same-origin proxy still sends Origin from the browser. |
| Ownership | JWT `sub` only. Body `user_id` ignored. | Never trust the client. Other user's ids return 404, not 403. |
| Artifacts | `DATA_DIR/users/<user_id>/<video_id>/` | Per-user copies (Q1). Same YouTube id for two users runs two pipelines. |
| Legacy | `user_id` NULL rows and `DATA_DIR/<video_id>/` stay, stay hidden | Q2: do not assign, expose, or delete. |
| Rate limits | `@nestjs/throttler` in memory | Register 5 / login 10 / refresh 30 per IP per 15 minutes. No Redis. |
| Cookies in Node | Manual `Set-Cookie` serialize/parse | The `cookie` package is ESM-only in this toolchain. |

AD-015 supersedes AD-005: the API is multi-user. Health and Swagger stay public.

---

## Authentication contracts

All routes live under `/v1/auth`. Swagger at `/docs` documents Bearer and cookie `ytn_refresh`.

| Method | Path | Auth | Success | Notes |
| --- | --- | --- | --- | --- |
| POST | `/v1/auth/register` | Origin + throttle | 201 `{ user: { id, email } }` | Duplicate email → 409 `email_taken`. |
| POST | `/v1/auth/login` | Origin + throttle | 200 token body + `Set-Cookie` | Unknown email and wrong password share 401 `invalid_credentials`. |
| POST | `/v1/auth/refresh` | Origin + throttle + cookie | 200 token body; `Set-Cookie` only on rotate | Grace hit returns the already issued access JWT and does not set a new cookie. |
| POST | `/v1/auth/logout` | Origin + cookie | 204 empty | Always clears the cookie, including missing/revoked. |
| POST | `/v1/auth/logout-all` | Origin + Bearer | 204 empty | Revokes every session for that user. |
| GET | `/v1/auth/me` | Bearer | 200 `{ user }` | Loaded from SQLite, not from a stale JWT email. |

Token body:

```json
{
  "user": { "id": "usr_…", "email": "a@example.com" },
  "access_token": "<jwt>",
  "token_type": "bearer",
  "expires_in": 900
}
```

The JSON body never includes the refresh token. Protected video and job routes require `Authorization: Bearer`. Missing/invalid token → 401 `unauthenticated`.

Refresh cookie:

```
ytn_refresh=<opaque>; Max-Age=1209600; Path=/backend; HttpOnly; SameSite=Lax
```

`Secure` is set when `AUTH_COOKIE_SECURE=true` or `NODE_ENV=production`. It is not forced off in production.

Error envelope (existing shape, new codes):

| HTTP | `error.code` | When |
| --- | --- | --- |
| 400 | `validation_error` | Bad types, short/invalid register password, malformed JSON |
| 401 | `invalid_credentials` | Login mismatch |
| 401 | `unauthenticated` | Missing/invalid access token, bad refresh, reuse after grace |
| 403 | `forbidden` | Origin/Referer not allowed |
| 409 | `email_taken` | Duplicate email |
| 429 | `rate_limited` | Auth POST over limit |

Password policy: at least 12 code points. Register rejects shorter; login treats a short string that does not match as 401, not 400.

---

## Database changes

New tables: `users`, `sessions`, `session_tokens`.

`videos` and `jobs` gained nullable `user_id`. The `video_id` primary key was dropped so two owners can share a YouTube id.

Unique indexes after rebuild:

- `videos_user_video` on `(user_id, video_id)` WHERE `user_id IS NOT NULL`
- `videos_legacy_video` on `(video_id)` WHERE `user_id IS NULL`
- `jobs_one_active` on `(user_id, video_id)` WHERE status in (`queued`,`running`) AND `user_id IS NOT NULL`

`session_tokens` keeps every rotated hash for the life of the session. The current row stores `grace_for_hash`, `grace_until`, and `grace_access_jwt` for the 10-second overlap window.

---

## Migration strategy

On first open, before serving traffic:

1. Copy `DATA_DIR/youtube-notes.sqlite` (and `-wal`/`-shm` if present) to `youtube-notes.sqlite.pre-auth` if that backup is not already there.
2. Create `users` / `sessions` / `session_tokens`.
3. `ALTER TABLE` add `user_id` if missing (existing rows stay NULL).
4. If index `videos_user_video` is absent, rebuild `videos` and `jobs` in one `BEGIN IMMEDIATE` transaction: copy, compare row counts, drop old tables, create the partial unique indexes. Count mismatch rolls back.
5. Only then assign the live database handle. A failed migrate leaves `canOpen()` false so ready is 503.

Existing video, job, and artifact data is not deleted. Files under `DATA_DIR/<video_id>/` stay. Authenticated list/get/job/artifact routes omit `user_id IS NULL` and return 404 for those ids. Registration does not claim them.

**Rollback**: restore `youtube-notes.sqlite` (and WAL/SHM) from `youtube-notes.sqlite.pre-auth`. After two users share a YouTube id, that backup is the only rollback; the rebuilt schema cannot be reversed with `DROP COLUMN`.

---

## Security decisions

- Passwords: Argon2id, memoryCost 19456, timeCost 2, parallelism 1 (OWASP 2024). Never stored or returned in plaintext.
- Login hashes unknown emails against a constant dummy Argon2id string so timing is closer to a real miss.
- Refresh reuse after the 10s grace revokes that session and returns 401. The DELETE commits before the throw so SQLite does not roll it back.
- JwtAuthGuard loads the user by `sub`. Deleted users cannot use a still-valid JWT.
- JobRunner claims only jobs with `user_id IS NOT NULL`, passes `store.forUser(job.user_id)` into ingest/notes/recall/export, and updates videos with `WHERE user_id = ? AND video_id = ?`.
- `ArtifactStore.forUser` rejects a user id that is not `usr_` + ULID. Video ids are regex-checked before `join`.
- Reconcile scans `DATA_DIR/users/<userId>/` only. Leftover top-level dirs are not attached.
- Pino redacts `req.headers.authorization`, `req.headers.cookie`, `req.body.password`, and `res.headers["set-cookie"]`.
- Malformed JSON returns a fixed 400 envelope with no parser text.
- OriginGuard runs before ThrottlerGuard so a missing Origin is 403, not 429.

Independent reviews at B5:

- TLC Verifier: **PASS**. No Major findings. AUTH-55 probe confirmed passwords, refresh cookies, access tokens, and password hashes are absent from access logs.
- Security review: one Medium — Docker/`start:prod` did not set `NODE_ENV` or `AUTH_COOKIE_SECURE`, so the documented container path issued `ytn_refresh` without `Secure`. Closed by `f4c7007` (`ENV NODE_ENV=production` in the image, AUTH-48 unit test for `NODE_ENV=production`, README). Local `npm run start` / `start:prod` still omit `Secure` so HTTP on 127.0.0.1 works.

---

## Test results

`check_proofs.py auth` at `f4c7007`: **59 pass, 0 fail**. Every AUTH-01..58 criterion (except unused numbers 07, 25, 45) has a named passing test.

| Check | Result |
| --- | --- |
| `npm run build` | pass |
| `npx tsc --noEmit` | pass |
| `npm run lint` | pass |
| `npm test` | pass — 48 suites, 293 tests |

Coverage includes two real users (no mocked guard) for videos, jobs, notes, recall, PDF, cache isolation, filesystem isolation, and legacy hide. Job pipeline regression (JOB-*) still passes with Bearer tokens and user-prefixed paths.

---

## Known limitations

- Cookie Path `/backend` is for the Next rewrite. Direct browser hits to `:3000` will not send the cookie unless `AUTH_COOKIE_PATH` is changed. Stage 2 must prove `Set-Cookie` through `/backend/*`. If the rewrite drops `Set-Cookie`, Stage 2 replaces that path with a Route Handler. Cookie flags will not be weakened for local HTTP.
- In-memory throttles reset on process restart and are per TCP peer. Requests through Next share the Next process address; that shared bucket is accepted (AUTH-49).
- No email verification, password reset, MFA, account deletion, or closed registration.
- Access JWTs remain valid until expiry after logout. Refresh and logout-all revoke the session; protected routes still accept an unexpired access token until it expires.
- Legacy operator reclaim is out of scope. Unowned rows stay hidden forever in this feature.
- Rate-limit e2e in `auth.e2e-spec.ts` and `auth.register.e2e-spec.ts` override `ThrottlerGuard` because those files exceed 5/10 attempts on one app. Abuse limits are proven in `test/auth.abuse.e2e-spec.ts`.

---

## Commit hashes

| SHA | Message |
| --- | --- |
| `fad39e22161fa2a07068f48ba35c544823ce8ed8` | feat(auth): register users and require a JWT secret |
| `f0e96b831b66ed456db4ab3f673334010908610f` | feat(auth): issue sessions with rotating refresh cookies |
| `2838015f6ab3f3ed9963fee4dcc617090053c8a7` | feat(auth): isolate videos and jobs by jwt subject |
| `e050ef2793eb995164e02265888ceb05cea8b0fd` | feat(auth): store artifacts under each user prefix |
| `2c65d2ee3ed2037ac764b605d2b0e87814145979` | feat(auth): rate-limit auth posts and redact secrets |
| `55d99cb2f908db3120896f81d1fc79e13822bb85` | test(auth): name AUTH-16 on the login JSON assertion |
| `f4c70078d5b134d7ed2dfa6ce4dfb8a0a009afe9` | fix(auth): set production NODE_ENV so Docker refresh cookies are Secure |

---

## Confirmation

- `youtube-notes/` (Python CLI) was not edited, committed, or pushed.
- `youtube-notes-web/` was not edited in Stage 1.
- `git push` was not run.
- Frontend Stage 2 waits for explicit approval of this backend gate.
