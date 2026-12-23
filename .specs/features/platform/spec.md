# Platform Specification

**Approved**: 2026-12-23 - user: "approve specs"

## Problem Statement

The NestJS backend cannot host ingest, notes, or jobs until the process boots, validates configuration, exposes health and OpenAPI, and has a test harness. This feature creates that shell with no video pipeline yet.

## Goals

- [ ] Boot a NestJS HTTP server from environment configuration
- [ ] Serve liveness, readiness, and Swagger
- [ ] Fail closed on invalid configuration
- [ ] Provide Jest, lint, typecheck, and a Docker image

## Out of Scope

| Feature | Reason |
| --- | --- |
| Video submit, ingest, notes, recall, PDF | Later features |
| Authentication | Q7: no auth in v1 |
| Redis, PostgreSQL | Architecture: SQLite and files come with later features; platform only needs DATA_DIR writable |
| SQLite readiness | AD-013: video-jobs adds the SQLite ping |

---

## Must never

| # | Must never | Criterion |
| --- | --- | --- |
| N1 | Boot with a missing required setting and serve traffic | PLAT-04 |
| N2 | Report ready when DATA_DIR is not writable | PLAT-06 |
| N3 | Return a stack trace in an HTTP error body | PLAT-08 |

## External behavior

None - this feature calls no third party.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |

**Open questions:** none - all resolved or logged above.

## Answers

- Q9 toolchain: "Yes: npm and Jest (Recommended)" - Assumptions, PLAT-10
- Q7 auth: "Yes: no auth in v1 (Recommended)" - Out of Scope authentication
- Cold review H4: "Resolve every High finding (H1–H9)." - PLAT-04, PLAT-07, PLAT-11, PLAT-12; AD-011
- Cold review H8: "Resolve every High finding (H1–H9)." - PLAT-05, PLAT-06; AD-013
- Cold design review: "Apply all proposed spec corrections and I will re-approve the specs" - PLAT-01, PLAT-04, PLAT-08
- Spec re-approval: "approve specs" - PLAT-01, PLAT-04, PLAT-08

## User Stories

### P1: Boot and observe the service ⭐ MVP

**User Story**: As an operator, I want the API process to start from env vars and report health so I can run it in Docker.

**Why P1**: Every later feature needs a running app.

**Acceptance Criteria**:

1. **PLAT-01** WHEN the process starts with valid configuration THEN the system SHALL listen on `PORT`, default `3000`. Unset `PORT` SHALL take that default. Valid `PORT` is an integer from 1 through 65535
2. **PLAT-02** WHEN a client calls `GET /health/live` THEN the system SHALL return HTTP 200 and a JSON body whose `status` is `ok`
3. **PLAT-03** WHEN a client calls `GET /docs` THEN the system SHALL return the Swagger UI, and WHEN a client calls `GET /docs-json` THEN the system SHALL return the OpenAPI document
4. **PLAT-04** IF `DATA_DIR` cannot be created, or `PORT`, `JOB_CONCURRENCY`, or `LOG_LEVEL` is invalid THEN the system SHALL refuse to listen and SHALL exit non-zero. Unset `DATA_DIR` SHALL default to `./data`. Unset `JOB_CONCURRENCY` SHALL default to `1`. Unset `LOG_LEVEL` SHALL default to `info`. Valid `JOB_CONCURRENCY` is an integer `>= 1`. Valid `LOG_LEVEL` is one of `fatal`, `error`, `warn`, `info`, `debug`, `trace`
5. **PLAT-05** WHEN a client calls `GET /health/ready` and `DATA_DIR` is writable THEN the system SHALL return HTTP 200
6. **PLAT-06** IF `DATA_DIR` is not writable THEN `GET /health/ready` SHALL return HTTP 503
7. **PLAT-07** WHEN configuration is loaded THEN the system SHALL apply PLAT-11 `.env` fill, then SHALL read `PORT`, `DATA_DIR`, `YOUTUBE_NOTES_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `YOUTUBE_NOTES_LANGUAGE`, `JOB_CONCURRENCY`, and `LOG_LEVEL` from the resulting process environment
8. **PLAT-08** IF an unhandled request error occurs THEN the system SHALL return HTTP 500 with the JSON error envelope from `.specs/backend/api-contract.md`, `code` `internal_error`, `message` `Internal server error`, and SHALL NOT include a stack trace
9. **PLAT-09** WHEN the Docker image is built and run with a writable volume at `DATA_DIR` THEN `GET /health/live` SHALL return HTTP 200
10. **PLAT-10** The system SHALL expose `npm test`, `npm run lint`, `npm run build`, and `npx tsc --noEmit` as the project verification commands
11. **PLAT-11** WHEN `.env` exists in the working directory THEN the system SHALL fill unset or empty process values from that file and SHALL keep a non-empty process value
12. **PLAT-12** WHEN `YOUTUBE_NOTES_MODEL` or `OPENAI_API_KEY` is unset THEN the system SHALL still listen if PLAT-04 settings are valid

**Independent Test**: Start the app with a temp `DATA_DIR`, call live, ready, and `/docs`, then start with an unwritable `DATA_DIR` and confirm ready is 503.

---

**Edge cases are criteria.** Invalid config, unwritable data dir, error envelope shape, `.env` fill, and boot without a model key are PLAT-04, PLAT-06, PLAT-08, PLAT-11, and PLAT-12.

## Sources

- User request, 2026-12-23: NestJS, TypeScript, REST, OpenAPI, automated tests, Docker
- `.specs/backend/architecture.md`
- `.specs/backend/api-contract.md` health and error envelope
- `.specs/backend/cold-review.md` H4, H8
- AD-011, AD-013
