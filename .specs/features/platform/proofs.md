# platform proofs

**HEAD**: unknown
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
    ✓ PLAT-01 listens on PORT when configuration is valid (228 ms)
    ✓ PLAT-01 listens on default port 3000 when PORT is unset (215 ms)
    ✓ PLAT-04 refuses to listen and exits non-zero when PORT is invalid (159 ms)
    ✓ PLAT-04 refuses to listen and exits non-zero when JOB_CONCURRENCY is invalid (148 ms)
    ✓ PLAT-04 refuses to listen and exits non-zero when LOG_LEVEL is invalid (138 ms)
    ✓ PLAT-04 refuses to listen and exits non-zero when DATA_DIR cannot be created (134 ms)
    ✓ PLAT-04 creates a missing DATA_DIR including parents and then listens (213 ms)
    ✓ PLAT-11 fills PORT from .env when the process value is unset (217 ms)
    ✓ PLAT-12 listens when YOUTUBE_NOTES_MODEL and OPENAI_API_KEY are unset (213 ms)

Test Suites: 8 passed, 8 total
Tests:       29 passed, 29 total
Snapshots:   0 total
Time:        5.395 s, estimated 8 s
Ran all test suites matching /src\/config|src\/health|src\/common|test/i.
```
