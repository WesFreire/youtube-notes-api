# PDF Export Tasks

**Approved**: 2026-12-23 - user: "approve tasks"
**Slice gate**: `npm test -- src/export`
**Run export**: `npm test -- src/export --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** Render A4 PDF from a complete pack - PDF-01, PDF-02, PDF-03, PDF-04, PDF-05
  Where: `src/export/`
- [x] **S2** Timestamps, answer separation, no LLM, files unchanged - PDF-06, PDF-07, PDF-08, PDF-09
- [x] **S3** Missing pack, invalid pack, missing recall, failed write, cache hit, refresh, pack-byte check, export failure - PDF-10, PDF-11, PDF-12, PDF-13, PDF-16, PDF-17, PDF-18, PDF-19
- [x] **S4** CJK/emoji titles and missing Markdown - PDF-14, PDF-15

## Handoff

**Settled mid-build:** none
**Dispatched:** Verifier at 8b638aa66de792718133d97901a196b0fcb80b49 returned
**Walked:** none
