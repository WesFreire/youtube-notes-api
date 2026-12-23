# Platform verification

verified_sha: unknown
**Verdict**: FAIL
**Proofs**: `proofs.md` at unknown
**Verifier**: independent sub-agent (author != verifier)

## Findings

| Finding | Probe | Fix | Closed |
| --- | --- | --- | --- |
| An unhandled `HttpException` with status 500 bypasses the required `internal_error` envelope and can return a stack trace supplied in the exception body, violating PLAT-08 and N3 | Compiled the current `src/` into a temporary directory, added a probe controller that throws HTTP 500 with `{ stack: "SECRET PROBE STACK", message: "sensitive detail" }`, and requested it through the real Nest app: HTTP 500 returned that body verbatim instead of the required envelope | Normalize unhandled HTTP 500 exceptions to `{ "error": { "code": "internal_error", "message": "Internal server error", "details": {} } }` without caller-supplied fields | 32faa07e07e5a8f042893001d01f3ec2dacd1527 |

## Notes

- None.
