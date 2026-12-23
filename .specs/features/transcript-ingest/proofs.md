# transcript-ingest proofs

**HEAD**: 3c94cd3
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 43 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run live / snippets include start and duration` | pass |
| C2 | `python3 -c "from pathlib import Path; t=Path('.specs/features/transcript-ingest/spec.md').read_text(); rows=[l` | pass |
| ING-01 | `run ingest` | pass |
| ING-02 | `run ingest` | pass |
| ING-03 | `run ingest` | pass |
| ING-04 | `run ingest` | pass |
| ING-05 | `run ingest` | pass |
| ING-06 | `run ingest` | pass |
| ING-07 | `run ingest` | pass |
| ING-08 | `run ingest` | pass |
| ING-09 | `run ingest` | pass |
| ING-10 | `run ingest` | pass |
| ING-11 | `run ingest` | pass |
| ING-12 | `run ingest` | pass |
| ING-13 | `run ingest` | pass |
| ING-14 | `run ingest` | pass |
| ING-15 | `run ingest` | pass |
| ING-16 | `run ingest` | pass |
| ING-17 | `run ingest` | pass |
| ING-18 | `run ingest` | pass |
| ING-19 | `run ingest` | pass |
| ING-20 | `run ingest` | pass |
| ING-21 | `run ingest` | pass |
| ING-22 | `run ingest` | pass |
| ING-23 | `run ingest` | pass |
| ING-24 | `run ingest` | pass |
| ING-25 | `run ingest` | pass |
| ING-26 | `run ingest` | pass |
| ING-27 | `run ingest` | pass |
| ING-28 | `run ingest` | pass |
| ING-29 | `run ingest` | pass |
| ING-30 | `run ingest` | pass |
| ING-31 | `run ingest` | pass |
| ING-32 | `run ingest` | pass |
| ING-33 | `run ingest` | pass |
| ING-34 | `run ingest` | pass |
| ING-35 | `run ingest` | pass |
| ING-36 | `run ingest` | pass |
| ING-37 | `run ingest` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run ingest` - exit 0

```

PASS src/ingest/select-track.spec.ts
  selectTrack
    ✓ ING-06 selects en when effective language is unset and en is present
    ✓ ING-06 selects the first en-* code when en is absent
    ✓ ING-06 selects the first listed track when no English track exists
    ✓ ING-07 selects a track whose language_code equals the set effective language
    ✓ ING-11 stores the manual track when both manual and generated exist for the selected language
    ✓ ING-23 throws LanguageNotFound when the set language has no matching track (1 ms)

Test Suites: 10 passed, 10 total
Tests:       66 passed, 66 total
Snapshots:   0 total
Time:        0.944 s, estimated 1 s
Ran all test suites matching /src\/youtube|src\/ingest|src\/storage/i.
```

`Run live` - exit 0

```
> youtube-notes-api@0.0.1 test
> jest test/live.e2e-spec.ts --verbose

npm warn Unknown env config "devdir". This will stop working in the next major version of npm. See `npm help npmrc` for supported config options.
PASS test/live.e2e-spec.ts
  live ingest
    ✓ ING-05 live ingest snippets include start and duration (1621 ms)

Test Suites: 1 passed, 1 total
Tests:       1 passed, 1 total
Snapshots:   0 total
Time:        2.357 s
Ran all test suites matching /test\/live.e2e-spec.ts/i.
```

`python3 -c "from pathlib import Path; t=Path('.specs/features/transcript-ingest/spec.md').read_text(); rows=[l` - exit 0

```
sandbox 7
```
