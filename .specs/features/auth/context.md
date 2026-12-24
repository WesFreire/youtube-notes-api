# Authentication Context

**Gathered:** 2026-12-24
**Spec:** `.specs/features/auth/spec.md`
**Status:** Spec approved 2026-12-24. Design reviewed; findings fixed. Waiting for tasks approval.

---

## Feature Boundary

Backend-only authentication and multi-user authorization for `youtube-notes-api`. Frontend integration is a later stage. The Python CLI is untouched.

---

## Implementation Decisions

### Same YouTube URL, two users

- Per-user copies. No cross-user file sharing. Duplicate YouTube and LLM work.
- Paths: `DATA_DIR/users/<user_id>/<video_id>/`
- Cache hits only for the same authenticated user.

### Legacy data

- Keep files and SQLite rows.
- `user_id` NULL on existing rows.
- Authenticated APIs never list or return them.
- First registrant does not inherit them.

### Registration

- Open. Email and password. Rate-limited.

### Session lifetime

- Access JWT 15 minutes (`expires_in` 900).
- Refresh cookie 14 days, rotated on every successful refresh.

### Agent's Discretion

Pending spec approval of the `n` rows in spec.md Assumptions: password 12–128, cookie Path `/backend`, Secure flag, CSRF origins, rate-limit numbers, register does not auto-login, 10s refresh grace, required JWT secret, `usr_` / `ses_` ids.

### Declined / Undiscussed Gray Areas → Assumptions

See spec.md Assumptions table. Those defaults are recommendations in the spec presentation, not yet confirmed.

---

## Specific References

Request required Argon2id, opaque hashed refresh tokens, HttpOnly cookies, refresh rotation, logout and logout-all, 404 for another user's resources, no Redis, no assignment of legacy rows to the first user.

---

## Deferred Ideas

- Frontend auth UI and Next proxy cookie proof (Stage 2)
- Operator reclaim of NULL-owner rows
- Email verification and password reset
