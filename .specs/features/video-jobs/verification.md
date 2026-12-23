# Video Jobs verification

verified_sha: 3cb3324ec3bc533c60f7a202b98f7db42c80543b
fix_pass_sha: 82373b1ac9730f65d32c2bdcaa023fbc1be1f3a4
**Verdict**: FAIL
**Proofs**: `proofs.md` at 3cb3324ec3bc533c60f7a202b98f7db42c80543b
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| `GET /v1/videos` rewrites every video `updated_at` during reconcile and returns the older video first, violating JOB-08 newest-first | Booted HEAD with fake adapters, finished `dQw4w9WgXcQ` then `bbbbbbbbbbb`. SQLite before list: `bbbbbbbbbbb` `2026-12-23T22:41:43.085Z`, `dQw4w9WgXcQ` `2026-12-23T22:41:42.944Z`. `GET /v1/videos` returned `dQw4w9WgXcQ` then `bbbbbbbbbbb`, both `updated_at` `2026-12-23T22:41:43.139Z` | Keep each video's existing `updated_at` unless that video's artifacts or job state actually change; list by the stored timestamps | 82373b1 |
| When SQLite cannot open, `POST /v1/videos` returns HTTP 500 `internal_error` instead of the contract 503, violating JOB-19 | Made `DATA_DIR/youtube-notes.sqlite` a directory, booted HEAD. `GET /health/ready` returned 503. `POST /v1/videos` with a valid URL returned 500 `{ "error": { "code": "internal_error", "message": "Internal server error", "details": {} } }` | Refuse submit with HTTP 503 and the `not_ready` envelope when the process cannot open SQLite | 82373b1 |
| `POST /v1/videos` accepts `refresh: "true"` and `language: ""` with HTTP 202 instead of HTTP 400, violating JOB-19 | Idle HEAD app. `POST /v1/videos` `{ url, refresh: "true" }` returned 202 with `refresh: false`. A separate idle boot, `POST /v1/videos` `{ url, language: "", refresh: false }` returned 202 with `language: null` | Reject a non-boolean `refresh` and an empty `language` with HTTP 400 `validation_error` before enqueueing | 82373b1 |
| `POST /v1/videos/{video_id}/refresh` with `stage: notes` accepts an invalid stored transcript with HTTP 202 instead of HTTP 422, violating JOB-19 | Wrote `{not-json` as `transcript.json` for `dQw4w9WgXcQ`, inserted an incomplete video row, posted refresh `stage: notes`. Response was 202 with a queued notes job | Return HTTP 422 when upstream artifacts required by the requested stage are missing or invalid | 82373b1 |
| A failed full refresh destroys previously published notes, recall, and PDF, violating JOB-16 and N4 | Finished a ready video, then `POST /v1/videos` `{ refresh: true }` with the LLM set to fail. Job ended `failed`. Before: pack, notes, recall, and PDF present. After: only `transcript.json` remained | On refresh-job failure, restore the artifacts that existed before that job started | 82373b1 |
| A failed job stores `error.code` `internal_error` instead of the contract code for that failure, violating JOB-19 | Booted HEAD with the LLM throwing. Job ended `failed` with `{ "code": "internal_error", "message": "The model provider returned an error: refresh exploded", "details": {} }` | Store the contract `code` that matches the stage failure, with the CLI message | 82373b1 |

## Notes

- JOB-08's proof only checks `items[0].updated_at >= items[1].updated_at`; after list both timestamps were equal, so that assertion still passed while order was wrong.
- JOB-19's proof hits list, transcript, markdown, and refresh success paths, not 503, body validation, or refresh 422.
- `POST /v1/videos` with `url: 123` returned HTTP 400 `invalid_url`.
- Concurrent identical `POST .../refresh` `stage: notes` both returned 202 with the same job id.
- JOB-02 returned 202 while the job was still `queued`. JOB-14 PDF body started with `%PDF`. While a job was running, video status was `processing` and GET notes returned 409. After a notes refresh, GET PDF and GET recall returned 404.
- JOB-17's CLI error message was present on the failed job; only the contract `code` was wrong.
