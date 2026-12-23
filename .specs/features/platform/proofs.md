# platform proofs

**HEAD**: 3c94cd3
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 16 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| PLAT-01 | `run platform` | pass |
| PLAT-02 | `run platform` | pass |
| PLAT-03 | `run platform` | pass |
| PLAT-04 | `run platform` | pass |
| PLAT-05 | `run platform` | pass |
| PLAT-06 | `run platform` | pass |
| PLAT-07 | `run platform` | pass |
| PLAT-08 | `run platform` | pass |
| PLAT-09 | `run platform` | pass |
| PLAT-10 | `run platform` | pass |
| PLAT-11 | `run platform` | pass |
| PLAT-12 | `run platform` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run platform` - exit 0

```
    ✓ JOB-15 regenerates notes and drops recall and PDF (2428 ms)
    ✓ JOB-16 keeps previous artifacts when a refresh job fails (521 ms)
    ✓ JOB-17 marks the job failed with the CLI error message (65 ms)
    ✓ JOB-18 records the auto-generated captions warning (147 ms)
    ✓ JOB-19 implements the contract list, transcript, markdown, and refresh paths (177 ms)
    ✓ JOB-21 accepts refresh true and reruns ingest through export (272 ms)
    ✓ JOB-29 leaves the video incomplete after a notes refresh (179 ms)
    ✓ JOB-31 returns the existing refresh job when stage and language match (2193 ms)
    ✓ JOB-32 returns 409 when an in-flight refresh stage or language differs (2196 ms)

Test Suites: 14 passed, 14 total
Tests:       74 passed, 74 total
Snapshots:   0 total
Time:        12.724 s, estimated 13 s
Ran all test suites matching /src\/config|src\/health|src\/common|test/i.
```
