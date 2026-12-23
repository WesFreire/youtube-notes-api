# LESSONS - auto-maintained by scripts/lessons.py

> Machine-owned. Do NOT hand-edit. Changes are overwritten on the next `lessons.py` write.
> Canonical state lives in `.specs/lessons.json`. Edit lessons only via the script.
> promote_threshold=2 distinct features · window_days=45 · quarantine_threshold=2

## Confirmed (load these at Plan/Checks)

Corroborated across multiple features. Safe to apply as guidance.

_none_

## Candidates (under observation - do NOT load as guidance yet)

Seen once or not yet corroborated. Tracked, not trusted.

### L-001 - Retry tests must cover both timeout and connection loss, not only the timeout path
- signal: `weak_test` · recurrence: 1 feature(s) · scope: `youtube` · harmful: 0
- features: transcript-ingest
- evidence: src/youtube/captions.retry.spec.ts:25 (youtube)
- last seen: 2026-12-23T20:10:04Z

### L-002 - Provider error mapping must prefer body text over SDK status-prefixed messages
- signal: `weak_test` · recurrence: 1 feature(s) · scope: `llm` · harmful: 0
- features: study-notes
- evidence: src/llm/openai.adapter.ts:57 (llm)
- last seen: 2026-12-23T20:19:25Z

### L-003 - Validate stored quiz choice uniqueness and correct_index range when reading a pack, not only when accepting a model reply
- signal: `weak_test` · recurrence: 1 feature(s) · scope: `recall` · harmful: 0
- features: recall
- evidence: src/notes/models.ts:40 (recall)
- last seen: 2026-12-23T21:26:48Z

### L-004 - Route CJK punctuation and fullwidth characters to a bundled font that contains those glyphs, not only ideographs and kana
- signal: `weak_test` · recurrence: 1 feature(s) · scope: `export` · harmful: 0
- features: pdf-export
- evidence: src/export/fonts.ts:10 (export)
- last seen: 2026-12-23T22:06:21Z

## Quarantined (failed when applied - ignore)

A confirmed lesson that recurred alongside failure. Kept for the maintainer to review.

_none_
