---
type: guide
last_updated: "2026-12-06"
---

# Execution Roadmap

Current as of: 2026-12-06

Vision and public positioning live in [`VISION.md`](../../VISION.md);
this file is execution sequencing only. The system-level mermaid view of
what has shipped lives in
[`docs/system-architecture.md`](../system-architecture.md).

## Related navigation

- [`./REVIEWER-GUIDE.md`](./REVIEWER-GUIDE.md)
- [`./README.md`](./README.md)
- [`../../blueprints/README.md`](../../blueprints/README.md)

## Status

Wave 1 (engineering rigor), Wave 2 (public identity / IngestLens
rebrand), Wave 3 (integration-platform AI demo), and the
[`system-clarity-hardening`](../../blueprints/completed/system-clarity-hardening/_overview.md)
cleanup wave have all **shipped**.

## Completed

| Blueprint                          | Goal                                                                              |
| ---------------------------------- | --------------------------------------------------------------------------------- |
| pnpm-catalogs-adoption             | Standardise deps via pnpm catalogs                                                |
| vite-plus-migration                | Replace Turbo with Vite Plus                                                      |
| commit-hooks-guardrails            | Husky + lint-staged + commitlint + secretlint                                     |
| secret-provider-contract           | Secret-provider contract adoption                                                 |
| ci-hardening                       | GitHub Actions gates + setup action                                               |
| cloudflare-pulumi-infra            | Pulumi IaC for CF infrastructure                                                  |
| client-workers-assets-deploy       | SPA hosted on Workers Assets (ADR 006)                                            |
| workers-hono-port                  | Hard-cut Express → Hono/Workers + Drizzle                                         |
| stryker-mutation-guardrails        | Per-package mutation testing + CI gate                                            |
| adr-lore-commit-protocol           | ADR system + lore commit trailers                                                 |
| integration-payload-mapper-dataset | Dataset + eval harness for payload mapper                                         |
| agents-md-guidance-rewrite         | CLAUDE.md repository-guidance rewrite                                             |
| cf-rate-limiting                   | Rate limiter middleware for Workers                                               |
| analytics-engine-telemetry         | Delivery-attempt telemetry via Analytics Engine                                   |
| cf-queues-delivery                 | Push delivery + retry/DLQ via Cloudflare Queues                                   |
| durable-objects-fan-out            | TopicRoom DO for WebSocket fan-out                                                |
| message-replay-cursor              | Postgres seq + DO cursor replay                                                   |
| client-route-code-splitting        | Route-level lazy + bundle-budget audit gate                                       |
| consistency-lab-core               | Lab core: SessionLock, gauge, sanitizer, telemetry, kill switch, schema           |
| consistency-lab-shell              | Hono SSR + htmx shell, Workers Assets                                             |
| consistency-lab-probes             | CFQueues, PgPolling, PgDirectNotify probes                                        |
| consistency-lab-01a-correctness    | Scenario 1a: inversion / duplicate / Kendall-tau across 3 paths                   |
| consistency-lab-01b-latency        | Scenario 1b: p50/p95/p99 latency + cost annotation                                |
| consistency-lab-ops                | Heartbeat cron, cost ceiling auto-kill, audit log                                 |
| foundation-hardening-100           | Security, contract, typecheck, CI, dependency, test, and metrics blockers closed  |
| rebrand-ingestlens                 | Rebrand public surfaces from node-pubsub to IngestLens                            |
| ai-oss-tooling-adapter             | Adopt the minimal OSS AI/validation stack behind one Worker adapter               |
| ai-payload-intake-mapper           | Workers AI suggestion-only payload mapping with validation and approval           |
| public-dataset-demo-ingestion      | Demo packaged around public ATS fixture data with optional allowlisted live fetch |
| adopt-workers-test-kit             | Replace hand-rolled CF mock factories with `@webpresso/agent-workers-test`        |
| adopt-db-branching                 | Adopt `@webpresso/db-branching` `BranchProvider` interface for Neon E2E branches  |
| system-clarity-hardening           | Reviewer-first docs, architecture distillation, and contract normalization        |

## Recently shipped (post-wave hardening)

These landed after the last wave closed and aren't tracked as separate
blueprints, but are load-bearing for the current state:

- **JWT `jti` revocation check in middleware** (partial progress on [`h-001`](../../tech-debt/accepted/h-001-jwt-jti-revocation-blocklist.md)) — `isJtiRevoked` (`revoked:<jti>` in KV) is wired in `apps/workers/src/middleware/auth.ts`, while the `/logout` route in `apps/workers/src/routes/legacyAuth.ts` remains open (`apps/workers/src/auth/crypto.ts` keeps the logout route TODO; commit `f29d83e` updated test fixtures only).
- **oxlint complexity ≤ 10 enforcement** — hot-path decomposition across
  workers, intake adapter, and lab core; commit `83c3a88`.
- **Pulumi `prd` stack resources + lab UI fonts committed** — commit
  `78990b0`.
- **Shared `@webpresso/app-config` catalog dependency** — root and workspace
  packages consume `@webpresso/app-config` via `pnpm-workspace.yaml` `catalog:`
  (superseding the retired `@webpresso/agent-kit` git+ssh migration in commit
  `af1c3b7`).
- **`delivery-consumer-correctness` (blueprint)** — three correctness fixes in
  the push-delivery consumer: `msg.attempts` for backoff (B1), 4xx/5xx
  failure classification routing permanents to DLQ (B2), and README +
  `delivery-guarantees.md` reconciliation to match implemented semantics (B4).
  DLQ (`delivery-dlq-{dev,prd}`) provisioned in Pulumi IaC via `ab0eeb1`.
  B3 (notify-before-ack reorder) deferred pending TopicRoom dedupe.

## What's next

With [`system-clarity-hardening`](../../blueprints/completed/system-clarity-hardening/_overview.md)
completed, natural follow-on candidates include:

- `manual-replay-after-approval` — surface a re-run button for already-approved
  mapping revisions (deferred from `ai-payload-intake-mapper` v1).
- `additional-demo-lenses` — extend beyond the seeded ATS fixture catalog
  while preserving the public-data boundary.
- Open accepted tech-debt items under `tech-debt/accepted/` (`h-001` through `h-005`) — promote to blueprints when scheduled.

## Key constraints (still binding)

- Use pinned public fixtures by default; optional live public ATS
  fetches must be allowlisted, cached, and disabled by default.
- No paid SaaS dependency and no full connector marketplace.
- Treat `VISION.md` (repo root) as the product source of
  truth and `docs/research/2026-04-24-messy-hr-ats-data-demo-sources.md`
  as the messy-data research source.
- Public-package isolation: extracted `@webpresso/*` deps must remain
  installable standalone — no imports from the private `webpresso/monorepo/`.
