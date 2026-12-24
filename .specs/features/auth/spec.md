# Authentication Specification

**Approved**: 2026-12-24 - user: "Approve the spec including these defaults (Recommended)"

## Problem Statement

The API and its artifact store are single-tenant. Any caller can list videos, read jobs, and download notes, recall, and PDFs. The product now needs email/password accounts, cookie-backed sessions, and server-side ownership so one user cannot see or mutate another user's data. Existing unowned videos must remain on disk and stay unreachable.

## Goals

- [ ] Register and log in with email and password
- [ ] Issue short-lived JWTs and rotating HttpOnly refresh cookies
- [ ] Isolate every user-owned video, job, and artifact by authenticated identity
- [ ] Keep legacy unowned records on disk without exposing them
- [ ] Preserve the existing ingest, notes, recall, PDF, and job pipeline for the owning user

## Out of Scope

| Feature | Reason |
| --- | --- |
| Frontend UI, Next.js proxy changes, in-memory access-token handling | Stage 2, after backend acceptance |
| Email verification, password reset, magic links | Not requested |
| OAuth, passkeys, MFA | Not requested |
| Account deletion, profile editing, roles/admin | Not requested |
| Invite codes or closed registration | Q3: open registration |
| Cross-user artifact reuse or shared content cache | Q1: per-user copies |
| Operator reclaim of legacy rows | Q2: hide in this feature |
| Redis, PostgreSQL, extra worker process | AD-003 |
| Changes under `youtube-notes/` | Request: never modify the Python CLI |
| Replacing SQLite, filesystem artifacts, or the LLM adapter | Request: no architecture replacement |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Store or return a plaintext password | AUTH-12 |
| N2 | Put a refresh token, access token, password, or password hash in logs or in a JSON error body | AUTH-18 AUTH-55 AUTH-58 |
| N3 | Let user A read or mutate user B's video, job, notes, recall, transcript, markdown, or PDF by id, URL, body, or query | AUTH-28 AUTH-29 AUTH-30 AUTH-31 |
| N4 | Assign unowned legacy videos to the first registrant | AUTH-43 |
| N5 | List or return unowned legacy records to an authenticated user | AUTH-42 |
| N6 | Delete existing video, job, or artifact data during migration | AUTH-44 |
| N7 | Serve another user's files on a cache hit or same YouTube URL | AUTH-35 |
| N8 | Read files outside the authenticated user's artifact prefix via path traversal | AUTH-38 |
| N9 | Trust a user id supplied in a request body, query, or path for authorization | AUTH-40 |
| N10 | Set `Secure=false` on the refresh cookie when `AUTH_COOKIE_SECURE` is true | AUTH-48 |
| N11 | Introduce Redis for rate limiting | AUTH-52 |
| N12 | Drop job `user_id` during background processing or crash resume | AUTH-33 |

## External behavior

None - authentication uses in-process Argon2id, HMAC JWTs, SQLite, and the filesystem. No mailer, IdP, or other third party is called.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Password bounds not chosen in Q4 | 12 to 128 Unicode code points; no composition class rules | NIST SP 800-63B; the request asked for a documented minimum | y - spec approval |
| Cookie `Path` for the Next rewrite | `AUTH_COOKIE_PATH` default `/backend` | Next rewrites do not rewrite cookie Path; `/v1` would miss `/backend/v1/auth/refresh` | y - spec approval |
| Cookie `Secure` locally | `AUTH_COOKIE_SECURE` default false when not production HTTP; true when `NODE_ENV=production` or the flag is true | Browsers drop `Secure` cookies on `http://127.0.0.1`; production stays Secure | y - spec approval |
| CSRF allowlist | `AUTH_ALLOWED_ORIGINS` default `http://127.0.0.1:3001,http://localhost:3001` | Frontend origin; cookie-authenticated POSTs check Origin or Referer | y - spec approval |
| Rate-limit numbers | Register 5, login 10, refresh 30, each per IP per 15 minutes | In-memory; request forbids Redis | y - spec approval |
| Register does not start a session | `201` with `{ user }`; client calls login | Keeps register and login tests distinct; no cookie on a failed later login | y - spec approval |
| Refresh-token reuse | After a 10s grace for the just-rotated token, reuse revokes that session and returns 401 | Concurrent tabs; theft detection without locking every device on a race | y - spec approval |
| JWT algorithm and secret | HS256; `AUTH_JWT_SECRET` required, minimum 32 characters; process refuses to listen if unset or short | Existing boot fail-closed pattern (PLAT-04) | y - spec approval |
| User and session ids | `usr_` + ULID; `ses_` + ULID | Matches `job_` + ULID | y - spec approval |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 same YouTube URL, two users: "Per-user copies (Recommended) — no cross-user file sharing; duplicate YouTube/LLM work" - criteria AUTH-27 AUTH-32 AUTH-34 AUTH-35 AUTH-36 AUTH-37
- Q2 legacy data: "Hide forever in this feature (Recommended) — preserved on disk, unreachable via API" - criteria AUTH-41 AUTH-42 AUTH-43 AUTH-44
- Q3 who may register: "Open registration (Recommended) — anyone who can reach the API, rate-limited" - criteria AUTH-01 AUTH-49
- Q4 session lifetime: "15 min access / 14 day refresh (Recommended)" - criteria AUTH-13 AUTH-24
- Request: "Never store plaintext passwords" / "Use Argon2id for password hashing" - criteria AUTH-11 AUTH-12
- Request: "Return generic authentication errors where appropriate to avoid account enumeration" - criteria AUTH-09 AUTH-10
- Request: "Do not store access tokens or refresh tokens in localStorage or sessionStorage" and refresh via HttpOnly cookies - criteria AUTH-16 AUTH-15
- Request: "Do not trust a user ID supplied by the frontend" - criterion AUTH-40
- Request: "Do not automatically assign all existing videos to the first user who registers" / "Do not expose unowned legacy records to every authenticated user" / "Do not delete existing data" - criteria AUTH-41 AUTH-42 AUTH-43 AUTH-44
- Request: "A cache hit must not grant one user access to another user's records or artifacts" - criterion AUTH-35
- Request: "Do not introduce Redis or another external dependency just for authentication" - criterion AUTH-52
- Request: "Never modify `youtube-notes/`" - Out of Scope
- Request: "Do not weaken cookie security to make local development work" - criteria AUTH-15 AUTH-48
- Spec approval: "Approve the spec including these defaults (Recommended)" - Assumptions, AUTH-01 AUTH-05 AUTH-08 AUTH-15 AUTH-21 AUTH-46 AUTH-49 AUTH-53 AUTH-58

## User Stories

### P1: Register with email and password ⭐ MVP

**User Story**: As a new user, I want to create an account with email and password so that later requests belong to me.

**Why P1**: No identity, no isolation.

**Acceptance Criteria**:

1. **AUTH-01** WHEN a client sends `POST /v1/auth/register` with a valid unused email and a password of 12 to 128 Unicode code points THEN the system SHALL create a user, store only an Argon2id hash of the password, and return HTTP 201 with `{ "user": { "id": "<usr_ ULID>", "email": "<normalized email>" } }` and SHALL NOT include `password`, `password_hash`, `access_token`, or a refresh token in the JSON body
2. **AUTH-02** WHEN the system stores or looks up an email THEN the system SHALL normalize it by trimming ASCII whitespace, applying Unicode NFC, and lowercasing, and SHALL use that value for uniqueness and login
3. **AUTH-03** IF two registrations use emails that normalize to the same value THEN the system SHALL keep a single user and SHALL return HTTP 409 with `{ "error": { "code": "email_taken", "message": "Email already registered", "details": {} } }`
4. **AUTH-04** IF the email is missing, longer than 254 Unicode code points, or is not `local@domain` with a domain label containing a dot THEN the system SHALL return HTTP 400 with `error.code` `validation_error` and SHALL NOT create a user. The system SHALL reject a length over 254 before applying any regular expression
5. **AUTH-05** IF the password is missing, shorter than 12 code points, or longer than 128 code points THEN the system SHALL return HTTP 400 with `error.code` `validation_error` and SHALL NOT create a user
6. **AUTH-11** The system SHALL hash passwords with Argon2id before insert and SHALL persist only the hash
7. **AUTH-12** The system SHALL NOT persist plaintext passwords

**Independent Test**: Register once, register the same email with different casing, register an invalid email, register a 11-character password.

---

### P1: Log in and read the current user ⭐ MVP

**User Story**: As a registered user, I want to log in and see who I am so that the client can attach my session to later calls.

**Why P1**: Access tokens and the me endpoint are the authn contract.

**Acceptance Criteria**:

1. **AUTH-06** WHEN a client sends `POST /v1/auth/login` with the normalized email and correct password THEN the system SHALL return HTTP 200 with `{ "user": { "id", "email" }, "access_token": "<jwt>", "token_type": "bearer", "expires_in": 900 }`, SHALL set the refresh cookie specified by AUTH-15, and SHALL NOT include the refresh token in the JSON body
2. **AUTH-08** IF login `email` or `password` is missing or not a string THEN the system SHALL return HTTP 400 with `error.code` `validation_error` and SHALL NOT look up a user. IF both fields are strings of any length, including a password shorter than 12 code points, and they do not match a user THEN the system SHALL return the AUTH-09 401 body
3. **AUTH-09** IF the password is a string and is wrong THEN the system SHALL return HTTP 401 with `{ "error": { "code": "invalid_credentials", "message": "Invalid email or password", "details": {} } }` and SHALL NOT set a new refresh cookie
4. **AUTH-10** IF the email is a string and is unknown THEN the system SHALL return HTTP 401 with the same JSON body as AUTH-09
5. **AUTH-13** WHEN login succeeds THEN the system SHALL issue an HS256 JWT access token whose `sub` is the user id, whose lifetime is 900 seconds, and whose signature uses `AUTH_JWT_SECRET`
6. **AUTH-17** WHEN a client sends `GET /v1/auth/me` with `Authorization: Bearer` and a valid unexpired access token THEN the system SHALL return HTTP 200 with `{ "user": { "id", "email" } }` loaded from the database, not from a stale email claim
7. **AUTH-18** IF the access token is missing, malformed, expired, or has an invalid signature THEN `GET /v1/auth/me` and every protected video or job route SHALL return HTTP 401 with `{ "error": { "code": "unauthenticated", "message": "Authentication required", "details": {} } }` and SHALL NOT put the presented token in the JSON body

**Independent Test**: Login success, wrong password, unknown email, me with Bearer, me with expired token.

---

### P1: Refresh, logout, and logout-all ⭐ MVP

**User Story**: As a signed-in user, I want my session to survive a reload, to rotate, and to end when I log out.

**Why P1**: Access tokens are short-lived; the cookie is the session.

**Acceptance Criteria**:

1. **AUTH-15** WHEN login sets the refresh cookie THEN the system SHALL set cookie name `ytn_refresh`, `HttpOnly`, `SameSite=Lax`, `Path` equal to `AUTH_COOKIE_PATH` default `/backend`, `Max-Age` 1209600 seconds (14 days), and `Secure` as AUTH-48 specifies
2. **AUTH-16** The system SHALL NOT put the refresh token plaintext in any JSON success or error body
3. **AUTH-14** WHEN the system stores a refresh token THEN the system SHALL persist only SHA-256 of the 32 raw token bytes, never the plaintext, on a `session_tokens` row belonging to a session owned by the user
4. **AUTH-19** WHEN a client sends `POST /v1/auth/refresh` with a current unexpired refresh cookie THEN the system SHALL return HTTP 200 with a new access token in the AUTH-06 JSON shape without requiring `Authorization`, SHALL set a new `ytn_refresh` cookie, SHALL persist only the new hash, and SHALL treat the previous token as rotated
5. **AUTH-20** IF refresh is called without a cookie, with an unknown token, or with an expired token THEN the system SHALL return HTTP 401 `unauthenticated` and SHALL NOT issue tokens
6. **AUTH-21** IF a refresh token that was rotated more than 10 seconds ago is presented THEN the system SHALL revoke that session, SHALL return HTTP 401 `unauthenticated`, and SHALL NOT issue tokens. WHILE two refresh calls for the same current token overlap within 10 seconds of the first rotation, the system SHALL return the already issued new access token and SHALL keep a single new refresh cookie
7. **AUTH-22** WHEN a client sends `POST /v1/auth/logout` with the current refresh cookie THEN the system SHALL revoke that session, SHALL send `Set-Cookie` clearing `ytn_refresh` with the same `Path` and `HttpOnly` flags, and SHALL return HTTP 204 with an empty body. IF the cookie is already missing or revoked THEN the system SHALL still clear the cookie and return HTTP 204
8. **AUTH-23** WHEN a client sends `POST /v1/auth/logout-all` with a valid access token THEN the system SHALL revoke every session for that user, SHALL clear `ytn_refresh`, and SHALL return HTTP 204. IF the access token is missing or invalid THEN the system SHALL return HTTP 401 `unauthenticated` and SHALL NOT revoke sessions
9. **AUTH-24** IF a refresh token is older than 14 days from its session `created_at` THEN the system SHALL reject refresh with HTTP 401 `unauthenticated`
10. **AUTH-48** The system SHALL set cookie `Secure` when `AUTH_COOKIE_SECURE` is the string `true` or when `NODE_ENV` is `production`, and SHALL NOT force `Secure=false` in production to make HTTP work
11. **AUTH-46** IF `POST /v1/auth/login`, `refresh`, `logout`, or `logout-all` carries an `Origin` header that is not listed in `AUTH_ALLOWED_ORIGINS` THEN the system SHALL return HTTP 403 with `{ "error": { "code": "forbidden", "message": "Origin not allowed", "details": {} } }` and SHALL NOT rotate, issue, or revoke as that request asked. IF `Origin` is absent, a `Referer` whose origin is in the list SHALL pass. IF both are absent on those POSTs THEN the system SHALL return HTTP 403 `forbidden`
12. **AUTH-47** WHEN a client sends `POST /v1/auth/register` THEN the system SHALL apply the same Origin/Referer rule as AUTH-46

**Independent Test**: Login, refresh, rotate, reuse old cookie after 10s, logout, logout-all, expired refresh, bad Origin.

---

### P1: Isolate videos, jobs, and artifacts ⭐ MVP

**User Story**: As a signed-in user, I want only my videos and jobs so that nobody else can read my notes, recall, or PDF.

**Why P1**: Authentication without authorization leaves the product open.

**Acceptance Criteria**:

1. **AUTH-26** IF `Authorization` is missing or invalid THEN `POST/GET /v1/videos`, `GET /v1/videos/{video_id}`, `POST /v1/videos/{video_id}/refresh`, `GET /v1/videos/{video_id}/transcript`, `notes`, `notes.md`, `recall`, `recall.md`, `pdf`, and `GET /v1/jobs/{id}` SHALL return HTTP 401 `unauthenticated`. `GET /health/live`, `GET /health/ready`, `GET /docs`, and `GET /docs-json` SHALL remain reachable without a token
2. **AUTH-27** WHEN user A is authenticated THEN `GET /v1/videos` SHALL list only videos whose `user_id` is A, newest `updated_at` first, with the existing `limit`/`offset` rules
3. **AUTH-28** IF user A requests `GET /v1/videos/{video_id}` for a video that exists only for user B, or for an id that exists for nobody, THEN the system SHALL return HTTP 404 with `{ "error": { "code": "not_found", "message": "Video not found", "details": {} } }`
4. **AUTH-29** IF user A requests `GET /v1/jobs/{id}` for a job whose `user_id` is B, or for an unknown id, THEN the system SHALL return HTTP 404 with `{ "error": { "code": "not_found", "message": "Job not found", "details": {} } }`
5. **AUTH-30** IF user A requests notes, recall, transcript, markdown, or PDF for a `video_id` that user B owns THEN the system SHALL return HTTP 404 `not_found` with the same message that a missing artifact uses today for that route
6. **AUTH-31** IF user A sends `POST /v1/videos/{video_id}/refresh` for any `video_id` that A does not own, including an id nobody owns and including `stage` `all`, THEN the system SHALL return HTTP 404 `Video not found` and SHALL NOT enqueue a job. This replaces the video-jobs exception that enqueued `stage` `all` when no row existed
7. **AUTH-32** WHEN user A sends `POST /v1/videos` THEN the system SHALL set `videos.user_id` and `jobs.user_id` to the `sub` of the validated access token and SHALL ignore any `user_id` field in the body
8. **AUTH-40** The system SHALL NOT authorize by a user id taken from the request body, query string, or path
9. **AUTH-33** WHILE a job runs, including after crash requeue, the system SHALL keep the original `jobs.user_id` and SHALL write artifacts only under that user's prefix
10. **AUTH-34** WHEN the same authenticated user resubmits a URL that is a cache hit under the existing JOB-05 rules scoped to that user THEN the system SHALL return HTTP 200 with that user's video and SHALL NOT start a job
11. **AUTH-35** WHEN user B submits the same YouTube URL that user A already has `ready` THEN the system SHALL enqueue a job for B, SHALL NOT read or copy A's files, and SHALL NOT return A's video
12. **AUTH-36** The system SHALL allow at most one `queued` or `running` job per pair `(user_id, video_id)` and SHALL NOT block user B because user A has an active job for the same YouTube id
13. **AUTH-37** The system SHALL store user-owned artifacts at `DATA_DIR/users/<user_id>/<video_id>/` and SHALL resolve reads for an authenticated user only under that user's prefix
14. **AUTH-38** IF `video_id` fails `^[A-Za-z0-9_-]{11}$` THEN the system SHALL return HTTP 400 `invalid_video_id` and SHALL NOT read a file path built from the raw parameter
15. **AUTH-39** WHEN reconcile runs for list or get THEN the system SHALL scan only `DATA_DIR/users/<authenticated_user_id>/` for that request and SHALL NOT attach `DATA_DIR/<video_id>/` leftover directories to that user
16. **AUTH-56** WHEN OpenAPI is served THEN the system SHALL document the six `/v1/auth/*` routes, bearer auth on protected video and job routes, and the refresh cookie
17. **AUTH-57** WHEN an authenticated user submits a video with fake caption, metadata, and LLM clients THEN the system SHALL still return 202, reach `ready`, and serve notes, recall, and PDF for that user under the existing job contract

**Independent Test**: Two users; A processes a video; B lists empty; B GETs A's video id, job id, notes, recall, PDF and gets 404; B submits the same URL and gets a separate job.

---

### P1: Hide legacy unowned data ⭐ MVP

**User Story**: As an operator, I want existing videos to stay on disk without appearing in anyone's library after auth ships.

**Why P1**: Live data already exists.

**Acceptance Criteria**:

1. **AUTH-41** WHEN the process opens SQLite THEN the system SHALL add `users` and `sessions` tables and a nullable `user_id` on `videos` and `jobs`, SHALL leave existing rows with `user_id` NULL, and SHALL leave existing files under `DATA_DIR/<video_id>/` in place
2. **AUTH-42** WHEN any authenticated list, get, job, or artifact route runs THEN the system SHALL omit rows with `user_id` NULL and SHALL return 404 for direct access to those video ids and job ids
3. **AUTH-43** WHEN the first user registers THEN the system SHALL NOT set `user_id` on pre-existing video or job rows
4. **AUTH-44** WHEN the auth migration runs THEN the system SHALL NOT delete rows from `videos` or `jobs` and SHALL NOT delete artifact files

**Independent Test**: Seed unowned ready video; migrate; register user A; list is empty; GET that video_id is 404; files still exist on disk.

---

### P2: Abuse protection and secrets

**User Story**: As an operator, I want registration, login, and refresh bounded, and secrets kept out of logs.

**Why P2**: Required, but isolation is P1.

**Acceptance Criteria**:

1. **AUTH-49** IF more than 5 `POST /v1/auth/register` requests arrive from the same client IP in 15 minutes THEN further register attempts from that IP SHALL return HTTP 429 with `{ "error": { "code": "rate_limited", "message": "Too many requests", "details": {} } }`. The client IP SHALL be the TCP peer address. Requests through the Next rewrite share the Next process address; that shared bucket is accepted
2. **AUTH-50** IF more than 10 `POST /v1/auth/login` requests arrive from the same IP in 15 minutes THEN further login attempts from that IP SHALL return HTTP 429 with the AUTH-49 body
3. **AUTH-51** IF more than 30 `POST /v1/auth/refresh` requests arrive from the same IP in 15 minutes THEN further refresh attempts from that IP SHALL return HTTP 429 with the AUTH-49 body
4. **AUTH-52** The system SHALL implement AUTH-49, AUTH-50, and AUTH-51 with in-process memory and SHALL NOT require Redis
5. **AUTH-53** IF `AUTH_JWT_SECRET` is unset, empty, or shorter than 32 characters THEN the process SHALL refuse to listen and SHALL exit non-zero
6. **AUTH-54** WHEN `AUTH_ALLOWED_ORIGINS` is unset THEN the system SHALL use `http://127.0.0.1:3001,http://localhost:3001`
7. **AUTH-55** IF a request fails or succeeds THEN application and access logs SHALL NOT contain the raw password, the refresh token plaintext, the access token plaintext, or the password hash
8. **AUTH-58** IF the request body is not valid JSON THEN the system SHALL return HTTP 400 with `{ "error": { "code": "validation_error", "message": "Invalid request body", "details": {} } }` and SHALL NOT include parser text or any substring of the raw body

**Independent Test**: Exceed login limit; boot without JWT secret; grep a login failure log for the password.

---

## Differences from the source

None - no binding capture.

## Sources

- User request 2026-12-24, YouTube Notes authentication implementation (backend first)
- Q1–Q4 answers 2026-12-24 via product questionnaire
- `.specs/auth/research.md`
- `.specs/backend/api-contract.md` (error envelope, video/job routes)
- AD-003, AD-004, AD-005 (to be superseded), AD-009, AD-010
