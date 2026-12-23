# Recall verification

verified_sha: 729e6a054701b99ce10699144a00b74007de4613
fix_pass_sha: f6c9703c2d7130048d92107b5f9f57c2356811c0
**Verdict**: FAIL
**Proofs**: `proofs.md` at 729e6a0
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| A stored pack with quiz `correct_index` 99 and three choices is treated as a cache hit: recall succeeds, makes no model request, and rewrites `recall.md` with answers line `1. ¤.  — Yes.` (RECALL-20 requires an invalid pack to fail with `Study notes for video <video_id> are invalid; run youtube-notes notes <url> --refresh`; RECALL-04 and N2 reject a bad index) | seed matching `recall_model`, non-empty lists, quiz choices `A`/`B`/`C` and `correct_index` 99; `studyPackSchema.parse` succeeded; `run(dQw4w9WgXcQ, false)` returned `{ ok: true, warnings: [], error_message: null }`, `llmCalls` 0, wrote `recall.md` ending `1. ¤.  — Yes.`, pack still stored `correct_index` 99 | reject stored quizzes whose choices are not unique after strip or whose `correct_index` is outside `0 .. choices.length - 1` when reading the pack | f6c9703c2d7130048d92107b5f9f57c2356811c0 |

## Notes

- RECALL-04’s proof stores one valid quiz and does not send a bad index or duplicate choices through generation.
- Topic batch cost uses compact `JSON.stringify`; the CLI dump inserts spaces after `:` and `,`, so a pack near 12000 characters can split differently.
- `YOUTUBE_NOTES_MODEL` is checked before the pack file is read, so a missing pack with an unset model returns `Set YOUTUBE_NOTES_MODEL to the model name` rather than the RECALL-11 string.
- Pack `nonBlank` fields accept padded strings and store them unstripped.
- A cache hit reuses non-empty lists and does not re-check per-topic coverage.
