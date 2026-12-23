# pdf-export proofs

**HEAD**: 1198035
**Tree**: clean
**Shell**: /bin/bash -o pipefail
**Result**: 23 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| PDF-01 | `run export` | pass |
| PDF-02 | `run export` | pass |
| PDF-03 | `run export` | pass |
| PDF-04 | `run export` | pass |
| PDF-05 | `run export` | pass |
| PDF-06 | `run export` | pass |
| PDF-07 | `run export` | pass |
| PDF-08 | `run export` | pass |
| PDF-09 | `run export` | pass |
| PDF-10 | `run export` | pass |
| PDF-11 | `run export` | pass |
| PDF-12 | `run export` | pass |
| PDF-13 | `run export` | pass |
| PDF-14 | `run export` | pass |
| PDF-15 | `run export` | pass |
| PDF-16 | `run export` | pass |
| PDF-17 | `run export` | pass |
| PDF-18 | `run export` | pass |
| PDF-19 | `run export` | pass |
| Build | `npm run build` | pass |
| Build | `npx tsc --noEmit` | pass |
| Build | `npm run lint` | pass |
| Build | `npm test` | pass |

## Output

`Run export` - exit 0

```

PASS src/export/export.service.spec.ts
  ExportService S1
    ✓ PDF-01 reads study_pack.json when the run is not a cache hit (746 ms)
    ✓ PDF-02 writes DATA_DIR/<video_id>/study.pdf (42 ms)
    ✓ PDF-03 writes an A4 PDF (41 ms)
    ✓ PDF-04 writes a readable PDF whose text includes the pack title (26 ms)
    ✓ PDF-05 includes stored pack fields in extractable text (25 ms)
    ✓ PDF-05 keeps stored CJK punctuation in extractable text (32 ms)

Test Suites: 4 passed, 4 total
Tests:       23 passed, 23 total
Snapshots:   0 total
Time:        2.205 s, estimated 5 s
Ran all test suites matching /src\/export/i.
```
