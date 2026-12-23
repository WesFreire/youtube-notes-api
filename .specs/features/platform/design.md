# Platform Design

**Spec**: `.specs/features/platform/spec.md`
**Status**: Draft
**Reviewed**: review.md

## Architecture Overview

NestJS bootstrap loads `.env`, fills unset or empty process values, validates configuration, creates `DATA_DIR` when missing, refuses to listen on failure, then serves Terminus health and Swagger. A global exception filter writes the API error envelope.

```mermaid
sequenceDiagram
  participant Op as Operator
  participant Main as main.ts
  participant Cfg as Config
  participant Http as Nest HTTP
  Op->>Main: start
  Main->>Cfg: load .env then parse env
  Cfg->>Cfg: create DATA_DIR if missing
  alt invalid
    Cfg-->>Op: exit non-zero
  else valid
    Main->>Http: listen PORT
  end
```

## Code Reuse Analysis

No application code exists. CLI config rules inform env names only. Backend `.env` fill follows PLAT-11, not the CLI three-key allowlist.

## Components

### ConfigModule
- **Purpose**: Validate environment and expose typed config.
- **Location**: `src/config/`
- **Interfaces**: `loadConfig(env): AppConfig`
- **Dependencies**: Zod
- **Reuses**: none
- `.env` fill applies to every PLAT-07 variable. Empty means the empty string. A non-empty process value wins.
- `AppConfig` fields:
  - `port`: integer, default `3000`. Valid range 1..65535.
  - `dataDir`: string, default `./data`.
  - `model`: string or unset.
  - `apiKey`: string or unset.
  - `openaiBaseUrl`: string or unset. Unset means the OpenAI default host.
  - `language`: string or unset.
  - `jobConcurrency`: integer, default `1`. Valid values are integers `>= 1`.
  - `logLevel`: `fatal` | `error` | `warn` | `info` | `debug` | `trace`, default `info`.
- Unset `PORT`, `DATA_DIR`, `JOB_CONCURRENCY`, and `LOG_LEVEL` take those defaults.
- Boot does not require `YOUTUBE_NOTES_MODEL` or `OPENAI_API_KEY`.
- Boot creates `DATA_DIR`, including parents, when the path is missing.
- Refuse listen only when that create fails, or when `PORT`, `JOB_CONCURRENCY`, or `LOG_LEVEL` is invalid.
- An existing `DATA_DIR` that cannot be written still lets the process listen. Ready then returns 503.

### HealthModule
- **Purpose**: Live and ready checks.
- **Location**: `src/health/`
- **Interfaces**: `GET /health/live`, `GET /health/ready`
- **Dependencies**: Terminus, DATA_DIR
- **Reuses**: none
- Platform ready is `DATA_DIR` writable. SQLite ping is added by video-jobs.

### Error filter
- **Purpose**: Map exceptions to the contract envelope.
- **Location**: `src/common/errors/`
- **Interfaces**: Nest exception filter
- **Dependencies**: none
- **Reuses**: none
- An unhandled request error returns HTTP 500 and the contract envelope, with `code` `internal_error` and `message` `Internal server error`, and no stack trace.

### Docker
- **Location**: `Dockerfile`
- Multi-stage image, non-root user.
- Process listens on `0.0.0.0:PORT` so the published port reaches it.
- `DATA_DIR` is a volume path. The image creates that path at start if the volume is empty.

### Tooling
- `npm test` runs Jest.
- `npm run lint` runs ESLint.
- `npm run build` and `npx tsc --noEmit` use `tsconfig.json`.

## Must never

| # | Mechanism |
| --- | --- |
| N1 | `main.ts` parses env before `listen`; invalid config throws and exits |
| N2 | Ready indicator tries to write a probe file under DATA_DIR |
| N3 | Exception filter strips stacks from the response body |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| No repo yet | n/a | Commands do not exist | This feature creates npm scripts named in PLAT-10 |
| Unwritable existing DATA_DIR | ConfigModule | Boot would hide PLAT-06 | Create-only boot check; ready probe owns writability |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| HTTP docs | `@nestjs/swagger` at `/docs` and `/docs-json` | Requested OpenAPI |
| Logs | nestjs-pino | JSON logs without a stack in HTTP bodies |
| Boot secrets | Model and key optional at listen | AD-011 |
| Ready | DATA_DIR only in this feature | AD-013 |
| Test runner | Jest | Q9 |
| Lint | ESLint | Nest default behind `npm run lint` |
