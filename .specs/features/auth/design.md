# Authentication Design

**Spec**: `.specs/features/auth/spec.md`
**Status**: Draft
**Reviewed**: review.md

---

## Architecture Overview

Auth is a Nest module on the existing monolith. Identity lives in SQLite. Access is a Bearer JWT. Refresh is an opaque cookie. Video and job rows gain `user_id`. Artifacts for authenticated users live under `DATA_DIR/users/<user_id>/<video_id>/`. Domain ingest/notes/recall/export stay file-oriented: `JobRunner` passes a user-scoped `ArtifactStore` so those services do not learn about users.

Chosen approach: per-user copies (Q1). Not a shared cache. Not a global `DATA_DIR/<video_id>` with many owners.

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as Next /backend
  participant A as AuthController
  participant V as VideosController
  participant G as JwtAuthGuard
  participant J as JobsService
  participant R as JobRunner
  B->>P: POST /backend/v1/auth/login
  P->>A: POST /v1/auth/login
  A-->>B: 200 access_token plus Set-Cookie Path=/backend
  B->>P: GET /backend/v1/videos Authorization Bearer
  P->>G: Cookie unused; Bearer forwarded
  G->>V: req.user
  V->>J: listVideos(user.id)
  J-->>B: that user's rows
  V->>J: submit(user.id, url)
  R->>R: claim job, store.forUser(job.user_id)
```

Cookie `Path=/backend` is for the browser origin that talks to Next. Supertest hits Nest directly; tests send `Cookie` explicitly and may set `AUTH_COOKIE_PATH=/`.

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `SqliteIndex.migrate` | `src/storage/sqlite.ts` | Extend the boot `CREATE TABLE` / `ALTER` block. No Drizzle. |
| `ApiExceptionFilter` | `src/common/errors/api-exception.filter.ts` | Keep the envelope. Map JSON parse failures to AUTH-58. Map `ThrottlerException` to 429 `rate_limited`. |
| `createJobId` ULID | `src/jobs/ulid.ts` | Same alphabet; new `createUserId` / `createSessionId` prefixes. |
| `VideosController` | `src/videos/videos.controller.ts` | Add JwtAuthGuard. Pass `req.user.id` into JobsService. |
| `JobsService` | `src/jobs/jobs.service.ts` | Scope every query by `user_id`. |
| `JobRunner` | `src/jobs/job.runner.ts` | Persist and use `job.user_id`; scoped store; composite video updates. |
| `ArtifactStore` | `src/storage/artifact.store.ts` | Add `forUser(userId)` returning a store whose `dataDir` is `join(root, 'users', userId)`. |
| `loadConfig` | `src/config/load-config.ts` | Add auth env fields. Require `AUTH_JWT_SECRET`. |
| Error envelope | `api-contract.md` | New codes only: `unauthenticated`, `invalid_credentials`, `email_taken`, `forbidden`, `rate_limited`. |
| Jest + Supertest e2e | `test/jobs*.e2e-spec.ts` | Helper: register, login, Origin header, Bearer. Do not mock the guard in ownership tests. |

### Integration Points

| System | Integration Method |
| --- | --- |
| SQLite | New `users`, `sessions`; `user_id` on `videos` and `jobs` |
| Filesystem | New prefix `users/<user_id>/`; leftover `DATA_DIR/<video_id>/` unread |
| Express | `Set-Cookie` / `Cookie` via the `cookie` package; no Passport |
| Pino | Redact `req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.access_token` |
| OpenAPI | Bearer scheme plus documented cookie on refresh |

---

## Components

### Config

- **Location**: `src/config/app-config.ts`, `load-config.ts`
- **Fields** (in addition to today's):
  - `jwtSecret: string` from `AUTH_JWT_SECRET`, min 32 characters. Unset, empty, or short: `loadConfig` throws. `main.ts` already exits non-zero on that throw (AUTH-53).
  - `cookiePath: string` from `AUTH_COOKIE_PATH`, default `/backend`.
  - `cookieSecure: boolean` true when `AUTH_COOKIE_SECURE` is `true` or `NODE_ENV` is `production`.
  - `allowedOrigins: string[]` from `AUTH_ALLOWED_ORIGINS` comma-separated, default `http://127.0.0.1:3001` and `http://localhost:3001` (AUTH-54).
  - `accessTtlSec: 900`, `refreshTtlSec: 1209600` as constants, not env.
- Platform unit tests that call `loadConfig({})` must pass a 32-character `AUTH_JWT_SECRET`. That is required by AUTH-53, not a platform spec change.

### AuthModule

- **Location**: `src/auth/`
- **Provides**: `AuthService`, `AuthController`, `JwtAuthGuard`, `OriginGuard`, password hasher, token helpers.
- **Imports**: Config, Storage (SqliteIndex).
- Wired in `AppModule.forRoot`.

### Password hasher

- **Location**: `src/auth/password.ts`
- `hash(plain: string): Promise<string>` Argon2id, `argon2` package, `type: argon2.argon2id`, memoryCost 19456, timeCost 2, parallelism 1 (OWASP 2024).
- `verify(hash, plain): Promise<boolean>`
- Never log arguments.

### Email

- **Location**: `src/auth/email.ts`
- `normalizeEmail(raw: string): string` trim ASCII whitespace, NFC, lowercase.
- `isEmail(normalized: string): boolean` returns false if length is 0 or greater than 254 **before** any regex. Then match `^[^@]+@[^@]+\.[^@]+$` (no nested quantifiers). AUTH-04.

### AuthService

- **Location**: `src/auth/auth.service.ts`
- `register({ email, password })` AUTH-01..05, AUTH-11, AUTH-12. Insert user. Unique constraint maps to 409 `email_taken`.
- `login({ email, password })` AUTH-06, AUTH-09, AUTH-10. Same 401 body for unknown email and bad password. Verify hash before any user-id leak. Create session, return access JWT plus raw refresh token for the controller to set as cookie.
- Login validate: missing or non-string `email`/`password` → 400 `validation_error` (AUTH-08). Any other two strings that do not match a user → AUTH-09 401, including a short password.
- `refresh(rawToken)` AUTH-19..21, AUTH-24. Decode base64url to 32 bytes; hash SHA-256; `BEGIN IMMEDIATE`; lookup `session_tokens.token_hash`. Then, in this order, still inside the transaction, with no `await`:
  1. No row, or session `created_at` older than 14 days: 401. Do not issue tokens.
  2. Hash is the session's **current** token (`rotated_at` IS NULL): rotate. Insert a new current hash, set `rotated_at` on the old hash, sign a new access JWT synchronously, store that JWT on the new current row as `grace_access_jwt` with `grace_until` = now+10s. Return `{ rotate: true, access_token, rawRefresh }` so the controller sets `Set-Cookie`.
  3. Hash is a **previous** token for that session and `now <= grace_until` of the current row: return `{ rotate: false, access_token: grace_access_jwt }`. Controller MUST NOT send `Set-Cookie`.
  4. Hash is a previous token and `now > grace_until`, or any older rotated hash for that session: revoke that session (delete the session row and its `session_tokens`). Return 401. Controller does not set a new cookie.
- Keep every rotated hash for the life of the session in `session_tokens`. Never clear old hashes. A token rotated two or more times ago hits rule 4.
- `logout(rawToken)` AUTH-22. Delete session if hash matches. Always succeed from the service; controller always clears cookie.
- `logoutAll(userId)` AUTH-23. Delete all sessions for user.
- `me(userId)` AUTH-17. SELECT user by id. Missing user: 401.
- Access JWT: `@nestjs/jwt` only (`jsonwebtoken` underneath). Sign and verify are synchronous. Payload `{ sub: userId }`, HS256, expires 900s. Email is not a claim. No `await` inside a SQLite transaction (the runner shares one connection and polls every 25 ms).
- Refresh token: `crypto.randomBytes(32)`, HTTP as base64url, SHA-256 over those 32 raw bytes (AUTH-14). Not a ULID. Not `Math.random`.

### AuthController

- **Location**: `src/auth/auth.controller.ts`
- Routes under `v1/auth`.
- `OriginGuard` on every POST (AUTH-46, AUTH-47).
- Throttle: register 5 / 900s, login 10 / 900s, refresh 30 / 900s, keyed by TCP peer address (`@nestjs/throttler` in-memory). Shared Next-rewrite peer is accepted (AUTH-49). 429 envelope AUTH-49.
- Set cookie via `Set-Cookie` built with the `cookie` package: name `ytn_refresh`, HttpOnly, SameSite=lax, Path `config.cookiePath`, Max-Age 1209600, Secure `config.cookieSecure` (AUTH-48).
- Clear cookie: same name/path/flags, `Max-Age=0`.
- Login/refresh JSON never includes the raw refresh token (AUTH-16).
- Refresh and logout read the cookie from the `Cookie` header (parse with `cookie.parse`). They do not require Bearer.
- Refresh `Set-Cookie` only when AuthService returns `rotate: true`. Grace hits send the JSON access token without a new cookie.
- Logout-all: `JwtAuthGuard` then `logoutAll`.
- Register: 201 `{ user }`. Login/refresh: 200 `{ user, access_token, token_type: "bearer", expires_in: 900 }`. Me: 200 `{ user }`. Logout: 204.

### OriginGuard

- **Location**: `src/auth/origin.guard.ts`
- Allow if `Origin` is in `allowedOrigins`, else if `Origin` absent and `Referer` parses to an allowed origin, else 403 `forbidden`.
- Compare exact origin strings (`scheme://host[:port]`), not prefixes.

### JwtAuthGuard

- **Location**: `src/auth/jwt.auth.guard.ts`
- Verify `Authorization: Bearer`. Invalid: 401 `unauthenticated` (AUTH-18).
- Load user by `sub`. Missing user: 401.
- Set `request.user = { id, email }`.
- Applied on `VideosController`, not globally. HealthModule and Swagger stay open (AUTH-26).

### Current user

- `@CurrentUser()` param decorator reads `request.user`. VideosController methods take `user: { id: string }` and pass `user.id` into JobsService. Body `user_id` is ignored (AUTH-40).

### SqliteIndex migration

On first open, before serving traffic:

1. If `users` already exists and `videos` already has a `user_id` column, skip the rebuild (idempotent).
2. Copy `DATA_DIR/youtube-notes.sqlite` plus `-wal` and `-shm` if present to `DATA_DIR/youtube-notes.sqlite.pre-auth` (overwrite only if the backup is not already there from a previous successful copy). AUTH-44 rollback uses this file, not DROP COLUMN.
3. Open a local `better-sqlite3` handle. Do not assign `this.database` until migrate returns. If migrate throws, close that handle; leave `this.database` undefined so `canOpen()` stays false and ready is 503.
4. `BEGIN IMMEDIATE`. `CREATE TABLE users` and `sessions` / `session_tokens` if missing. Rebuild `videos` and `jobs` in the same transaction:
   - `CREATE TABLE videos_new (... user_id TEXT, video_id TEXT NOT NULL, <existing columns, no PRIMARY KEY on video_id>)`
   - `INSERT INTO videos_new (user_id, video_id, ...) SELECT NULL, video_id, ... FROM videos`
   - Compare `SELECT COUNT(*)` on both tables; mismatch → `ROLLBACK` and throw
   - `DROP TABLE videos`; `ALTER TABLE videos_new RENAME TO videos`
   - Same pattern for `jobs` with `user_id TEXT`
   - `CREATE UNIQUE INDEX videos_user_video ON videos(user_id, video_id) WHERE user_id IS NOT NULL`
   - `CREATE UNIQUE INDEX videos_legacy_video ON videos(video_id) WHERE user_id IS NULL`
   - Drop `jobs_one_active`; `CREATE UNIQUE INDEX jobs_one_active ON jobs(user_id, video_id) WHERE status IN ('queued','running') AND user_id IS NOT NULL`
   - `COMMIT`
5. Only then assign `this.database`.

```sql
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS session_tokens (
  token_hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  rotated_at TEXT,
  grace_until TEXT,
  grace_access_jwt TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);
```

Replace every `ON CONFLICT(video_id)` upsert with SELECT-by `(user_id, video_id)` then INSERT or UPDATE.

Existing rows: `user_id` NULL, files stay at `DATA_DIR/<video_id>/` (AUTH-41, AUTH-44). Do not UPDATE them on first register (AUTH-43).

`JobRow` and `VideoRow` types gain `user_id: string | null`.

### ArtifactStore.forUser

- **Location**: `src/storage/artifact.store.ts`
- `forUser(userId: string): ArtifactStore` — `userId` must match `^usr_[0-9A-HJKMNP-TV-Z]{26}$`. Throw if not. New store with `dataDir = join(this.rootDataDir, 'users', userId)`.
- Keep a `rootDataDir` field. Today's constructor `new ArtifactStore(dataDir)` sets both root and dataDir to the same path so existing ingest unit tests keep writing `DATA_DIR/<video_id>/`.
- Locks stay per store instance. Concurrent pipelines are different videos or users (AUTH-36).
- `JobRunner` snapshot/restore/temp names stay inside the scoped `dataDir` so two users with the same YouTube id cannot clobber `.bak-<videoId>-<jobId>`.

### JobsService (authorization)

Every public method takes `userId: string` as the first argument from the controller.

- Queries: `WHERE user_id = ?` on list, get, cache hit, active job.
- Insert video/job with that `user_id` (AUTH-32).
- Cache hit only against that user's row and `store.forUser(userId)` files (AUTH-34).
- Unknown or other user's video/job: same 404 bodies as today (AUTH-28..31). Never 403.
- `refresh(...)`: if no video row for `(userId, videoId)`, return 404 for every stage including `all`. Drop `stage !== 'all'` (AUTH-31).
- `reconcileVideo(userId, videoId)` reads `store.forUser(userId).videoDir(videoId)` only (AUTH-39). It must not scan `DATA_DIR/<video_id>/`.
- `reconcileAll(userId)` unions directory names under `DATA_DIR/users/<userId>/` that match `VIDEO_ID` with that user's `videos` rows (`WHERE user_id = ?`). It never touches NULL-owner rows. Missing directory with no active job deletes that user's row only (AD-010).
- Active job unique per `(user_id, video_id)` (AUTH-36). User B may run the same YouTube id while A is running.
- Submit cache miss for B when A is ready: 202 for B, no read of A's prefix (AUTH-35).
- `GET` artifact methods use `store.forUser(userId)` and 404 if the video row is not owned.

### JobRunner

- Claim only `queued` rows with `user_id IS NOT NULL`. Never claim or resume NULL-owner jobs.
- `runJob` uses `const store = this.store.forUser(job.user_id)` for flags, snapshot, restore, `readMeta`, `artifactFlags`, and domain calls. Pass `store` into `checkpoint` and `finish`. Never read the root `DATA_DIR/<video_id>/` for an owned job.
- Domain `run` methods gain an optional last argument `store?: ArtifactStore` defaulting to the injected store so existing unit tests stay unchanged. JobRunner always passes the scoped store.
- `UPDATE videos ... WHERE video_id = ?` becomes `WHERE user_id = ? AND video_id = ?` in checkpoint and finish. Do not change `user_id` (AUTH-33).
- Recover: requeue `running` to `queued` as today. Then for each `users.id`, call `reconcileAll(userId)`. Do not adopt leftover top-level video directories. Do not reconcile NULL-owner rows.
- `cleanupTemps` also walks `DATA_DIR/users/*/` and `DATA_DIR/users/*/*/` for names starting `.tmp-` or `.bak-`. It still cleans `DATA_DIR` itself. It does not delete legacy `DATA_DIR/<video_id>/` trees.

### VideosController

- Class-level `JwtAuthGuard`.
- `@CurrentUser() user` on every handler; pass `user.id` into JobsService.
- Ignore body `user_id`.

### Rate limiting

- `@nestjs/throttler` `ThrottlerModule.forRoot` storage default (in-memory). AUTH-52.
- Skip throttle on health and video routes. Only auth POSTs named in AUTH-49..51.
- Map `ThrottlerException` in the filter to 429 `rate_limited`.

### Logging

- LoggerModule `pinoHttp.redact` paths: `req.headers.authorization`, `req.headers.cookie`, `req.body.password`, `res.headers["set-cookie"]`.
- AuthService never interpolates password, tokens, or hashes into log messages (AUTH-55).

### Swagger

- `DocumentBuilder.addBearerAuth()`.
- Auth routes decorated. Refresh documents `Set-Cookie` in the description. AUTH-56.

---

## Data Models

```typescript
type UserRow = {
  id: string; // usr_ + ULID
  email: string; // normalized unique
  password_hash: string;
  created_at: string;
};

type SessionRow = {
  id: string; // ses_ + ULID
  user_id: string;
  created_at: string;
  updated_at: string;
};

type SessionTokenRow = {
  token_hash: string;
  session_id: string;
  rotated_at: string | null; // null = current
  grace_until: string | null;
  grace_access_jwt: string | null;
};
```

`videos.user_id` / `jobs.user_id`: `string | null`. NULL means legacy, hidden.

Relationships: session → user. video → user (nullable). job → user (nullable) and video_id.

---

## Error Handling

Order on register: Origin → throttle → validate email/password → normalize → insert. Unique failure after insert → 409. No user row on 400.

Order on login: Origin → throttle → AUTH-08 type check → lookup normalized email → if missing, still `argon2.verify` against a dummy hash to keep timing closer to AUTH-09/10, then 401. If present and verify fails, 401 same body.

Refresh: Origin → throttle → parse cookie → transaction (no await).

Video routes: JwtAuthGuard (401) then ownership 404. Do not 401 on another user's id.

`ApiExceptionFilter`: if the exception is a body-parser / JSON syntax failure, return AUTH-58's fixed 400 envelope and drop the parser message.

Migration failure: `this.database` stays undefined; `canOpen()` is false; ready 503.

Rollback: restore `DATA_DIR/youtube-notes.sqlite` (and WAL/SHM) from `youtube-notes.sqlite.pre-auth`. The rebuilt schema cannot be reversed by DROP COLUMN. After two users share a YouTube id, restoring the backup is the only rollback.

---

## Must never

| # | Mechanism |
| --- | --- |
| N1 | Hasher writes Argon2id only; register/login responses omit password fields; column is `password_hash`. |
| N2 | Cookie is HttpOnly; JSON omits refresh; Pino redact; filter maps JSON parse failures to AUTH-58 and never returns `HttpException` text that contains the raw body. |
| N3 | JwtAuthGuard plus `WHERE user_id = ?` on every JobsService read/write; 404 not 403. |
| N4 | Migration leaves existing `user_id` NULL; register INSERT users only. |
| N5 | List/get filter `user_id = authenticated`; NULL never matches. |
| N6 | Rebuild copies every row in one transaction and compares counts before DROP. No DELETE FROM videos/jobs as a migration step. No `rm` of artifact trees. File backup `youtube-notes.sqlite.pre-auth` taken first. |
| N7 | Cache hit and artifact reads use `store.forUser(caller)`; B's submit does not read A's prefix. |
| N8 | `video_id` regex before `join`; `forUser` rejects a userId that is not `usr_` + ULID. |
| N9 | Controller passes `request.user.id` from verified JWT only. |
| N10 | `cookieSecure` true when production or AUTH_COOKIE_SECURE=true; tests may set the flag false. |
| N11 | Throttler in-memory module. package.json does not add Redis. |
| N12 | `jobs.user_id` set at insert; runner updates never include `user_id`; claim skips NULL. |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| `JobsService` is a single 900-line class keyed by `video_id` | `src/jobs/jobs.service.ts` | Easy to miss a query and leak rows | Every SQL in that file must include `user_id`; ownership e2e with two real users |
| `JobRunner` `UPDATE videos WHERE video_id` | `src/jobs/job.runner.ts:329` | Would overwrite the other user's row after PK change | Composite WHERE; unique index on `(user_id, video_id)` |
| Refresh snapshot path uses video_id only | `src/jobs/job.runner.ts:226` | Two users, same YouTube id, clobber `.bak` | Snapshot inside scoped `dataDir` |
| `reconcileAll` scans `DATA_DIR` 11-char names | `src/jobs/jobs.service.ts:721` | Would reattach legacy dirs to whoever lists | Scan only `users/<userId>/`; never top-level |
| Domain services hold one ArtifactStore | `src/ingest/ingest.service.ts:39` | Concurrent jobs would share a mutated dataDir | Immutable `forUser` instances; optional store arg on `run` |
| Required JWT secret | `src/config/load-config.spec.ts`; `test/boot.e2e-spec.ts`; `test/docker.e2e-spec.ts` | PLAT-01, PLAT-07, PLAT-09, PLAT-11, PLAT-12, Docker boot fail | Put a 32+ character `AUTH_JWT_SECRET` in those suites' base env, including PLAT-04 cases; clear new `AUTH_*` keys in `isolatedEnv`; extend the PLAT-07 `toEqual` object |
| Next rewrite vs cookie Path | `youtube-notes-web/next.config.ts:16` | Stage 2; backend still sets Path `/backend` | Backend tests assert Set-Cookie Path; Stage 2 proves the browser loop |
| Throttler in-memory per process | new AuthModule | Limits reset on restart; no shared limit across hosts | Accepted: single process (AD-003) |
| Dummy Argon2 on unknown email | AuthService.login | Extra CPU; hash must be a real Argon2id string baked as a constant | Constant dummy hash, not a per-request hash-from-password |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| JWT library | `@nestjs/jwt` only, synchronous HS256 sign/verify | Nest 11; no `await` inside SQLite transactions |
| Passwords | `argon2` (node-argon2) Argon2id | Requested algorithm |
| Sessions | SQLite `sessions` table | AD-003, server-side revoke |
| Guards | Method/controller guards, not a global APP_GUARD | Health and docs stay public without `@Public` on Swagger internals |
| No Passport | Guards + AuthService | Fewer moving parts |
| Cookie header | `cookie` package | Express already depends on it |
| Domain `run(store?)` | Optional ArtifactStore argument | Avoid rewriting every ingest unit test |
| videos identity | Drop `video_id` PRIMARY KEY; partial unique indexes `videos_user_video` and `videos_legacy_video` | Two users need the same YouTube id; legacy rows keep `user_id` NULL |

Project-level: AD-015 (auth required, per-user copies, hide legacy).
