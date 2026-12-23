# Study Notes verification

verified_sha: 5bcf9895cc2c12dd8f3a3daabc0eac1c56f36b9b
fix_pass_sha: 948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090
**Verdict**: FAIL
**Proofs**: `proofs.md` at 5bcf9895cc2c12dd8f3a3daabc0eac1c56f36b9b
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| A provider 500 with body text `upstream exploded` fails with `The model provider returned an error: 500 upstream exploded` (NOTE-19 requires body text, so `The model provider returned an error: upstream exploded`) | local HTTP 500 `text/plain` `upstream exploded`; adapter and NotesService both returned `The model provider returned an error: 500 upstream exploded` | extract provider text from the raw body when JSON `message` is absent; use SDK text only after that | 948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090 |
| A publish write failure after a valid transcript and successful model replies fails with `Stored files for video dQw4w9WgXcQ are invalid; run youtube-notes ingest https://www.youtube.com/watch?v=dQw4w9WgXcQ --force` (NOTE-26). Previous `study_pack.json` and `notes.md` stayed unchanged | seed valid ingest files and a previous pack/notes pair, refresh with a store whose `writeFile` throws `disk full`: `error_message` was the NOTE-26 string; pack and notes bytes unchanged | map a publish failure to a notes generation failure; keep NOTE-26 for invalid ingest files | 948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090 |
| A publish failure after `recall.md` is deleted restores the previous pack and Markdown and leaves `recall.md` gone | previous pack with flashcards, `recall.md` present, `study.pdf` a directory so the PDF delete throws: pack and notes restored, `recall.md` missing | move recall and PDF aside before replace and restore them if publish fails | 948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090 |
| WHEN metadata `video_id` is `OTHERVIDEO1`, the stored pack `video_id` is the run id `dQw4w9WgXcQ` (NOTE-03 requires `video_id` from metadata) | seed matching directory id and metadata `video_id` `OTHERVIDEO1`; notes succeeded; pack `video_id` was `dQw4w9WgXcQ`; Markdown linked `youtu.be/dQw4w9WgXcQ` | store `video_id` from metadata | 948b1f48644b7bdfa3a70bf9cbc8f5c37d4c2090 |

## Notes

- NOTE-04 reverse-start probe stored topics `[1, 10]`.
- NOTE-19 list-wrapped body probe returned `The model provider returned an error: Model is not supported`. JSON `error.message`, 401, connection failure, and 429 after 3 HTTP hits matched the CLI strings.
- NOTE-19 tests throw already-mapped `LlmError` values and do not call the adapter.
- `NotesService.run` does not take the per-video mutex. Design asks for that lock; the spec criteria do not.
- The OpenAI adapter sets a 300s SDK timeout and does not set undici dispatcher timeouts.
