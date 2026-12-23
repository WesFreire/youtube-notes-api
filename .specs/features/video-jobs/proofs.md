# video-jobs proofs

**HEAD**: 82373b1
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 44 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| JOB-01 | `run jobs` | pass |
| JOB-02 | `run jobs` | pass |
| JOB-03 | `run jobs` | pass |
| JOB-04 | `run jobs` | pass |
| JOB-05 | `run jobs` | pass |
| JOB-06 | `run jobs` | pass |
| JOB-07 | `run jobs` | pass |
| JOB-08 | `run jobs` | pass |
| JOB-09 | `run jobs` | pass |
| JOB-10 | `run jobs` | pass |
| JOB-11 | `run jobs` | pass |
| JOB-12 | `run jobs` | pass |
| JOB-13 | `run jobs` | pass |
| JOB-14 | `run jobs` | pass |
| JOB-15 | `run jobs` | pass |
| JOB-16 | `run jobs` | pass |
| JOB-17 | `run jobs` | pass |
| JOB-18 | `run jobs` | pass |
| JOB-19 | `run jobs` | pass |
| JOB-20 | `run jobs` | pass |
| JOB-21 | `run jobs` | pass |
| JOB-22 | `run jobs` | pass |
| JOB-23 | `run jobs` | pass |
| JOB-24 | `run jobs` | pass |
| JOB-25 | `run jobs` | pass |
| JOB-26 | `run jobs` | pass |
| JOB-27 | `run jobs` | pass |
| JOB-28 | `run jobs` | pass |
| JOB-29 | `run jobs` | pass |
| JOB-30 | `run jobs` | pass |
| JOB-31 | `run jobs` | pass |
| JOB-32 | `run jobs` | pass |
| JOB-33 | `run jobs` | pass |
| JOB-34 | `run jobs` | pass |
| JOB-35 | `run jobs` | pass |
| JOB-36 | `run jobs` | pass |
| JOB-37 | `run jobs` | pass |
| JOB-38 | `run jobs` | pass |
| JOB-39 | `run jobs` | pass |
| JOB-40 | `run jobs` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run jobs` - exit 0

```
    ✓ JOB-15 regenerates notes and drops recall and PDF (2031 ms)
    ✓ JOB-16 keeps previous artifacts when a refresh job fails (339 ms)
    ✓ JOB-17 marks the job failed with the CLI error message (60 ms)
    ✓ JOB-18 records the auto-generated captions warning (134 ms)
    ✓ JOB-19 implements the contract list, transcript, markdown, and refresh paths (125 ms)
    ✓ JOB-21 accepts refresh true and reruns ingest through export (166 ms)
    ✓ JOB-29 leaves the video incomplete after a notes refresh (110 ms)
    ✓ JOB-31 returns the existing refresh job when stage and language match (2103 ms)
    ✓ JOB-32 returns 409 when an in-flight refresh stage or language differs (2153 ms)

Test Suites: 13 passed, 13 total
Tests:       63 passed, 63 total
Snapshots:   0 total
Time:        10.334 s, estimated 11 s
Ran all test suites matching /src\/jobs|src\/videos|test/i.
```
