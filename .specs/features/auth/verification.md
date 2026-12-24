# auth verification

verified_sha: 55d99cb2f908db3120896f81d1fc79e13822bb85
fix_pass_sha: f4c70078d5b134d7ed2dfa6ce4dfb8a0a009afe9
**Verdict**: PASS
**Proofs**: `proofs.md` at 55d99cb2f908db3120896f81d1fc79e13822bb85
**Verifier**: independent sub-agent (author != verifier)

## Findings

None - AUTH-55 probe booted HEAD, registered/logged in/refreshed/failed login, and grepped access logs for the password, refresh cookies, access tokens, and password hash (none present; `authorization` and `set-cookie` logged as `[Redacted]`).

## Notes

- AUTH-55's named test greps only the password; the probe covered tokens and the hash as well.
- AUTH-26's named test hits `GET /v1/videos` and `GET /v1/jobs/:id`; `JwtAuthGuard` is on `VideosController`, so the other listed video and job routes share that check.
- AUTH-30's named test omits `notes.md` and `recall.md`; those handlers use the same `requireIdle` ownership check as notes and recall.
- AUTH-48's named test sets `AUTH_COOKIE_SECURE=true`; `NODE_ENV=production` is the other `cookieSecure` branch in `loadConfig`.
- AUTH-02 trims with `String.prototype.trim()`, which also strips Unicode whitespace beyond ASCII.
- Logout and logout-all revoke refresh sessions; an unexpired access JWT still authorizes until its AUTH-13 lifetime ends. The spec does not require a JWT denylist.
