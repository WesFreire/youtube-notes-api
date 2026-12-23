# study-notes proofs

**HEAD**: 948b1f4
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 34 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| NOTE-01 | `run notes` | pass |
| NOTE-02 | `run notes` | pass |
| NOTE-03 | `run notes` | pass |
| NOTE-04 | `run notes` | pass |
| NOTE-05 | `run notes` | pass |
| NOTE-06 | `run notes` | pass |
| NOTE-07 | `run notes` | pass |
| NOTE-08 | `run notes` | pass |
| NOTE-09 | `run notes` | pass |
| NOTE-10 | `run notes` | pass |
| NOTE-11 | `run notes` | pass |
| NOTE-12 | `run notes` | pass |
| NOTE-13 | `run notes` | pass |
| NOTE-14 | `run notes` | pass |
| NOTE-15 | `run notes` | pass |
| NOTE-16 | `run notes` | pass |
| NOTE-17 | `run notes` | pass |
| NOTE-18 | `run notes` | pass |
| NOTE-19 | `run notes` | pass |
| NOTE-20 | `run notes` | pass |
| NOTE-21 | `run notes` | pass |
| NOTE-22 | `run notes` | pass |
| NOTE-23 | `run notes` | pass |
| NOTE-24 | `run notes` | pass |
| NOTE-25 | `run notes` | pass |
| NOTE-26 | `run notes` | pass |
| NOTE-27 | `run notes` | pass |
| NOTE-28 | `run notes` | pass |
| NOTE-29 | `run notes` | pass |
| NOTE-30 | `run notes` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run notes` - exit 0

```
  chunkSnippets
    ✓ NOTE-08 covers every snippet once when transcript text exceeds 6000 characters
    ✓ NOTE-08 keeps a single snippet longer than the limit in its own chunk
    ✓ NOTE-08 chunks the long fixture in order (1 ms)

PASS src/notes/prompts.spec.ts
  notes prompts
    ✓ NOTE-06 instructs the transcript language, topics JSON shape, and bracketed snippet starts
    ✓ NOTE-06 summary request asks for summary and takeaways JSON from title and explanation items

Test Suites: 8 passed, 8 total
Tests:       41 passed, 41 total
Snapshots:   0 total
Time:        0.861 s, estimated 1 s
Ran all test suites matching /src\/notes|src\/llm/i.
```
