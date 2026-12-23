# Video Jobs Tasks

**Approved**: 2026-12-23 - user: "approve tasks"
**Slice gate**: `npm test -- src/jobs src/videos test`
**Run jobs**: `npm test -- src/jobs src/videos test --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** POST URL returns 202, poll job, GET video after fake pipeline - JOB-01, JOB-02, JOB-03, JOB-04, JOB-36, JOB-37, JOB-40
  Where: `src/jobs/`, `src/videos/`, `src/storage/sqlite.ts`
- [x] **S2** Cache hit, language or model miss, in-flight duplicate, failed resubmit, invalid URL, list, 404, bad id - JOB-05, JOB-06, JOB-07, JOB-08, JOB-12, JOB-13, JOB-22, JOB-27, JOB-28, JOB-34
- [x] **S3** GET notes, recall, PDF, Markdown repair, 409 while processing - JOB-09, JOB-10, JOB-11, JOB-14, JOB-23, JOB-33, JOB-39
- [x] **S4** Refresh submit and stage refresh, failed job keeps artifacts, warnings, remaining contract paths - JOB-15, JOB-16, JOB-17, JOB-18, JOB-19, JOB-21, JOB-29, JOB-31, JOB-32
- [ ] **S5** Crash requeue, resume checkpoint, SQLite reconcile, ready SQLite ping - JOB-20, JOB-24, JOB-25, JOB-26, JOB-30, JOB-35, JOB-38

## Handoff

**Settled mid-build:** none
**Dispatched:** none
**Walked:** none
