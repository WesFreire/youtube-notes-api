# Transcript Ingest verification

verified_sha: ad0ca4403f1dee310f235604664a4b7590a0d000
fix_pass_sha: 6383efda18142206f24fa5ad7ddf9353bcc40f78
**Verdict**: FAIL
**Proofs**: `proofs.md` at ad0ca44
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| A lost caption connection is mapped to IngestFailed and attempted once, so ING-24 never retries list or fetch up to 3 attempts | `videoFetch` / `transcriptFetch` throw `TypeError: fetch failed`: list attempts 1 (`IngestFailed`), fetch attempts 1 (`IngestFailed`), ingest `Ingest failed` after 1 attempt and writes nothing (expected 3 attempts, ING-24) | Map fetch connection loss to `CaptionConnection` and retry timeout and connection up to 3 attempts | 6383efda18142206f24fa5ad7ddf9353bcc40f78 |

## Notes

- ING-24’s existing test injects `TimeoutError` only; that path still retries 3 times.
- C1 live ingest of `dQw4w9WgXcQ` stores snippets with `start` and `duration`; it does not assert that the manual track was stored.
- Adapter `defaultFetch` omits the library User-Agent; the live proof still succeeded.
