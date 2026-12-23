# Transcript Ingest Tasks

**Approved**: 2026-12-23 - user: "approve tasks"
INGEST-SPIKE recorded 2026-12-23. S1 may start after platform.
**Slice gate**: `npm test -- src/youtube src/ingest src/storage`
**Run ingest**: `npm test -- src/youtube src/ingest src/storage --verbose`
**Run live**: `YOUTUBE_NOTES_LIVE=1 npm test -- test/live.e2e-spec.ts --verbose`
**Build**: `npm run build; npx tsc --noEmit; npm run lint; npm test`

## Slices

- [x] **S1** Parse URL, clone player JSON, fake-fetch captions, write transcript and metadata - ING-01, ING-02, ING-04, ING-05, ING-08, ING-10, ING-31, ING-34
  Where: `src/youtube/`, `src/ingest/`, `src/storage/`
- [x] **S2** Effective language, track selection, selected-track fetch, language miss, generated warning, oEmbed fallback - ING-06, ING-07, ING-09, ING-11, ING-19, ING-20, ING-23, ING-27, ING-33
- [x] **S3** Fail closed on bad URL, caption errors, empty snippets, player id mismatch, failed write - ING-03, ING-12, ING-13, ING-14, ING-15, ING-16, ING-17, ING-18, ING-30, ING-32, ING-35, ING-36, ING-37
- [x] **S4** Cache hit, unset effective language, language mismatch replace, invalid cache, retries, refresh invalidation - ING-21, ING-22, ING-24, ING-25, ING-26, ING-28, ING-29

## Checks

**C1** - Live ingest of `dQw4w9WgXcQ` writes timestamped snippets (ING-05)
Proof: run live | snippets include start and duration

**C2** - INGEST-SPIKE records cloned player JSON, selected-track fetch, and live ANDROID age-restricted playability before S1 (ING-11, ING-18, ING-27, ING-32, ING-34)
Proof: `python3 -c "from pathlib import Path; t=Path('.specs/features/transcript-ingest/spec.md').read_text(); rows=[ln for ln in t.splitlines() if ln.startswith('|') and '| sandbox |' in ln]; assert len(rows)>=7; print('sandbox', len(rows))"`

## Handoff

**Settled mid-build:** none
**Dispatched:** Verifier at ad0ca44 returned
**Walked:** none
