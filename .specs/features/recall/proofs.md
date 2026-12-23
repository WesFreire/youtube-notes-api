# recall proofs

**HEAD**: 00579e4
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 30 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| RECALL-01 | `run recall` | pass |
| RECALL-02 | `run recall` | pass |
| RECALL-03 | `run recall` | pass |
| RECALL-04 | `run recall` | pass |
| RECALL-05 | `run recall` | pass |
| RECALL-06 | `run recall` | pass |
| RECALL-07 | `run recall` | pass |
| RECALL-08 | `run recall` | pass |
| RECALL-09 | `run recall` | pass |
| RECALL-10 | `run recall` | pass |
| RECALL-11 | `run recall` | pass |
| RECALL-12 | `run recall` | pass |
| RECALL-13 | `run recall` | pass |
| RECALL-14 | `run recall` | pass |
| RECALL-15 | `run recall` | pass |
| RECALL-16 | `run recall` | pass |
| RECALL-17 | `run recall` | pass |
| RECALL-18 | `run recall` | pass |
| RECALL-19 | `run recall` | pass |
| RECALL-20 | `run recall` | pass |
| RECALL-21 | `run recall` | pass |
| RECALL-22 | `run recall` | pass |
| RECALL-23 | `run recall` | pass |
| RECALL-24 | `run recall` | pass |
| RECALL-25 | `run recall` | pass |
| RECALL-26 | `run recall` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run recall` - exit 0

```
    ✓ RECALL-04 accepts a quiz only with unique choices and a valid index
    ✓ RECALL-05 stores card and quiz starts that equal a topic start (1 ms)
    ✓ RECALL-08 renders questions first and answers later
    ✓ RECALL-19 stores flashcards with non-blank prompt and answer (1 ms)

PASS src/recall/batches.spec.ts
  batchTopics
    ✓ RECALL-15 keeps every topic once in pack order
    ✓ RECALL-15 keeps a single topic larger than 12000 as its own batch (1 ms)

Test Suites: 5 passed, 5 total
Tests:       36 passed, 36 total
Snapshots:   0 total
Time:        0.862 s, estimated 1 s
Ran all test suites matching /src\/recall/i.
```
