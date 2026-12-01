---
type: tech-debt
status: accepted
severity: medium
category: security
review_cadence: quarterly
last_reviewed: "2026-12-02"
created: "2026-04-25"
linked_blueprints: []
affected_modules:
  - apps/workers/src/auth/crypto.ts
  - apps/workers/src/middleware/auth.ts
  - apps/workers/src/routes/legacyAuth.ts
---

# JWT jti revocation blocklist

## Problem

`generateToken` in `apps/workers/src/auth/crypto.ts` mints HS256 JWTs with a unique `jti` claim and a 1-hour expiry, and `authenticate` in `apps/workers/src/middleware/auth.ts` already checks `revoked:<jti>` in Workers KV (`isJtiRevoked`). However, `apps/workers/src/routes/legacyAuth.ts` does not expose a `/logout` endpoint to write revoked `jti` entries into KV, so legacy bearer tokens remain valid until their 1-hour `exp` elapses.

## Mitigation

- Primary interactive authentication uses Better Auth session cookies rather than legacy JWTs.
- Legacy JWT TTL is bounded to `3600` seconds (`expiresInSeconds = 3600` in `generateToken`), and the KV revocation check (`revoked:<jti>`) is already wired in `authenticate`.

## When to close

Close once a `/logout` route (or token-revocation endpoint) writes `revoked:<jti>` keys into `c.env.KV` with TTL matching the remaining JWT lifetime (`exp - now`), covered by an integration test proving revoked tokens receive `401`.
