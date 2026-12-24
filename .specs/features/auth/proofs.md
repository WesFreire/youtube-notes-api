# auth proofs

**HEAD**: f4c7007
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 59 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| AUTH-01 | `run auth` | pass |
| AUTH-02 | `run auth` | pass |
| AUTH-03 | `run auth` | pass |
| AUTH-04 | `run auth` | pass |
| AUTH-05 | `run auth` | pass |
| AUTH-11 | `run auth` | pass |
| AUTH-12 | `run auth` | pass |
| AUTH-06 | `run auth` | pass |
| AUTH-08 | `run auth` | pass |
| AUTH-09 | `run auth` | pass |
| AUTH-10 | `run auth` | pass |
| AUTH-13 | `run auth` | pass |
| AUTH-17 | `run auth` | pass |
| AUTH-18 | `run auth` | pass |
| AUTH-15 | `run auth` | pass |
| AUTH-16 | `run auth` | pass |
| AUTH-14 | `run auth` | pass |
| AUTH-19 | `run auth` | pass |
| AUTH-20 | `run auth` | pass |
| AUTH-21 | `run auth` | pass |
| AUTH-22 | `run auth` | pass |
| AUTH-23 | `run auth` | pass |
| AUTH-24 | `run auth` | pass |
| AUTH-48 | `run auth` | pass |
| AUTH-46 | `run auth` | pass |
| AUTH-47 | `run auth` | pass |
| AUTH-26 | `run auth` | pass |
| AUTH-27 | `run auth` | pass |
| AUTH-28 | `run auth` | pass |
| AUTH-29 | `run auth` | pass |
| AUTH-30 | `run auth` | pass |
| AUTH-31 | `run auth` | pass |
| AUTH-32 | `run auth` | pass |
| AUTH-40 | `run auth` | pass |
| AUTH-33 | `run auth` | pass |
| AUTH-34 | `run auth` | pass |
| AUTH-35 | `run auth` | pass |
| AUTH-36 | `run auth` | pass |
| AUTH-37 | `run auth` | pass |
| AUTH-38 | `run auth` | pass |
| AUTH-39 | `run auth` | pass |
| AUTH-56 | `run auth` | pass |
| AUTH-57 | `run auth` | pass |
| AUTH-41 | `run auth` | pass |
| AUTH-42 | `run auth` | pass |
| AUTH-43 | `run auth` | pass |
| AUTH-44 | `run auth` | pass |
| AUTH-49 | `run auth` | pass |
| AUTH-50 | `run auth` | pass |
| AUTH-51 | `run auth` | pass |
| AUTH-52 | `run auth` | pass |
| AUTH-53 | `run auth` | pass |
| AUTH-54 | `run auth` | pass |
| AUTH-55 | `run auth` | pass |
| AUTH-58 | `run auth` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run auth` - exit 0

```
    ✓ JOB-19 implements the contract list, transcript, markdown, and refresh paths (193 ms)
    ✓ JOB-21 accepts refresh true and reruns ingest through export (304 ms)
    ✓ JOB-29 leaves the video incomplete after a notes refresh (259 ms)
    ✓ JOB-31 returns the existing refresh job when stage and language match (2250 ms)
    ✓ JOB-32 returns 409 when an in-flight refresh stage or language differs (2252 ms)

PASS test/docker.e2e-spec.ts (11.454 s)
  docker image
    ✓ PLAT-09 serves GET /health/live with a writable DATA_DIR volume (9326 ms)

Test Suites: 22 passed, 22 total
Tests:       130 passed, 130 total
Snapshots:   0 total
Time:        11.979 s, estimated 12 s
Ran all test suites matching /src\/auth|src\/config|src\/jobs|src\/videos|src\/storage|src\/common|test/i.
```
