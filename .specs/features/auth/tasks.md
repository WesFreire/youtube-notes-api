# Authentication Tasks

**Approved**: 2026-12-24 - user: "Approve tasks and implement the backend through B5 (Recommended)"
**Slice gate**: `npm test -- src/auth src/config src/jobs src/videos src/storage src/common test --verbose`
**Run auth**: `npm test -- src/auth src/config src/jobs src/videos src/storage src/common test --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** Register a user, persist Argon2id, require JWT secret, migrate without deleting legacy rows - AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05, AUTH-11, AUTH-12, AUTH-41, AUTH-44, AUTH-47, AUTH-53, AUTH-54
  Where: `src/auth/`, `src/config/`, `src/storage/sqlite.ts`, `src/app.module.ts`, `src/config/load-config.spec.ts`, `test/boot.e2e-spec.ts`, `test/docker.e2e-spec.ts`
- [x] **S2** Login, me, refresh rotation and reuse, logout, logout-all, cookie flags, CSRF origin - AUTH-06, AUTH-08, AUTH-09, AUTH-10, AUTH-13, AUTH-14, AUTH-15, AUTH-16, AUTH-17, AUTH-18, AUTH-19, AUTH-20, AUTH-21, AUTH-22, AUTH-23, AUTH-24, AUTH-46, AUTH-48
  Where: `src/auth/`, `test/auth.e2e-spec.ts`
- [x] **S3** JWT on video/job routes, two-user isolation, ignore body user_id, invalid video id - AUTH-26, AUTH-27, AUTH-28, AUTH-29, AUTH-30, AUTH-31, AUTH-32, AUTH-38, AUTH-40
  Where: `src/videos/videos.controller.ts`, `src/jobs/jobs.service.ts`, `test/auth.ownership.e2e-spec.ts`
- [x] **S4** Per-user artifact paths, job runner ownership, same-user cache, legacy hide, reconcile, pipeline regression - AUTH-33, AUTH-34, AUTH-35, AUTH-36, AUTH-37, AUTH-39, AUTH-42, AUTH-43, AUTH-57
  Where: `src/jobs/job.runner.ts`, `src/storage/artifact.store.ts`, `src/ingest/ingest.service.ts`, `src/notes/notes.service.ts`, `src/recall/recall.service.ts`, `src/export/export.service.ts`, `test/jobs*.e2e-spec.ts`
- [x] **S5** Rate limits, log redaction, Swagger auth docs, malformed JSON body - AUTH-49, AUTH-50, AUTH-51, AUTH-52, AUTH-55, AUTH-56, AUTH-58
  Where: `src/auth/auth.controller.ts`, `src/common/errors/api-exception.filter.ts`, `src/swagger.ts`, `src/app.module.ts`

## Handoff

**Settled mid-build:** none
**Dispatched:** plan reviewer returned; 8 Blockers and 9 Majors fixed in spec.md and design.md; Verifier at HEAD 55d99cb returned PASS; security review Medium: Docker NODE_ENV (fix pass)
**Walked:** none
