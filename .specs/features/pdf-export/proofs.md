# pdf-export proofs

**HEAD**: ac42964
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
    ✓ PDF-05 keeps stored CJK punctuation in extractable text (34 ms)

PASS src/export/export.s4.spec.ts
  ExportService S4
    ✓ PDF-14 keeps a readable PDF when the title contains CJK (783 ms)
    ✓ PDF-14 keeps a readable PDF when the title contains Hangul (44 ms)
    ✓ PDF-14 keeps a readable PDF when the title contains kana (37 ms)
    ✓ PDF-14 keeps a readable PDF when the title contains emoji (30 ms)
    ✓ PDF-15 succeeds when Markdown files are missing (24 ms)

Test Suites: 4 passed, 4 total
Tests:       23 passed, 23 total
Snapshots:   0 total
Time:        2.169 s, estimated 5 s
Ran all test suites matching /src\/export/i.
```
