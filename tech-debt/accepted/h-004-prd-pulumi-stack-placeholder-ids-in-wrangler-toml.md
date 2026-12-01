---
type: tech-debt
status: accepted
severity: low
category: complexity
review_cadence: quarterly
last_reviewed: "2026-12-02"
created: "2026-04-25"
linked_blueprints: []
affected_modules:
  - apps/workers/wrangler.toml
  - infra/src/deploy/sync-wrangler-ids.ts
---

# prd Pulumi stack — placeholder IDs in wrangler.toml

## Problem

`apps/workers/wrangler.toml` contains placeholder resource identifiers under `[env.production]` (`placeholder-prd-hyperdrive-id`, `placeholder-prd-kv-id`, and `placeholder-prd-r2-bucket`) because those IDs come from the `prd` Pulumi stack outputs rather than checked-in static literals.

## Mitigation

`infra/src/deploy/sync-wrangler-ids.ts` resolves the live `prd` Pulumi stack outputs and rewrites the Hyperdrive ID, KV namespace ID, and R2 bucket name into `apps/workers/wrangler.toml` before production deploy (`infra/src/deploy/deploy.ts` and `infra/src/deploy/deploy-production.ts`). Preview lanes generate ephemeral Wrangler configs in a temp directory instead of modifying tracked files.

## When to close

Close once production resource IDs are promoted directly via generated deploy config or synced back into `apps/workers/wrangler.toml` with CI drift verification.
