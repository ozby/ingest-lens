---
type: blueprint
title: Claim-to-code hardening and docs convergence
status: completed
complexity: M
created: "2026-12-01"
last_updated: "2026-12-01"
progress: "100% — completed on 2026-12-01 after intake fast-path delivery fix, Lab DO contract repair, ADR/docs reconciliation, build, unit suites, and repo audits passed."
owner: ozby
depends_on: []
tags:
  - hardening
  - correctness
  - docs
  - architecture
---

# Claim-to-code hardening and docs convergence

**Goal:** Eliminate claim-vs-code discrepancies across the Worker intake fast-path, Consistency Lab DO contracts, ADRs, delivery guarantees, `VISION.md`, `README.md`, and local verification scripts.

## Architecture governance

- [`docs/architecture.md`](../../docs/architecture.md)
- [`docs/architecture.contract.json`](../../docs/architecture.contract.json)

## Lane alignment (non-goals)

Open PR #76 (`chore/contract-convergence`) owns `package.json`, workspace `package.json` files, `AGENTS.md`, `CONTRIBUTING.md`, `.github/workflows/*`, `justfile`, `package-surface.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `docs/secrets/doppler.md`, and `apps/e2e/src/cli/run-e2e*.ts`. This blueprint does not modify any of those files.

## Architecture before

- `POST /api/intake/mapping-suggestions` fast-path (`tryFastPathResponse` and `tryHealPath` race branch) normalized payloads and emitted an audit event without calling `publishToTarget()`.
- `S1bRunnerDO` lacked `fetch()` and required a constructor `pathFactory` incompatible with Cloudflare Workers DO instantiation; Lab E2E tests mismatched `/lab/s1*/run` auth/response contracts.
- `docs/adrs/0001`–`0003` remained marked `accepted` while contradicting `docs/decisions/` and `apps/workers/`; `docs/delivery-guarantees.md` claimed a non-existent `failure_class` DLQ attribute; `VISION.md` contained template placeholders; `scripts/check_architecture_drift.py` failed on Python 3.9.

## Architecture after

- Adaptive intake fast-path builds a branded `NormalizedRecordEnvelope` (with `mappingVersionId` persisted in `HealStreamDO` approved state) and dispatches through `publishToTarget()`, enforcing queue/topic ownership and surfacing enqueue errors.
- `S1bRunnerDO` exposes `fetch()` (`POST /start`, `POST /abort`, `GET /status`) with graceful `501` when runtime path bindings are unwired, and Lab docs/E2E contracts accurately reflect simulated vs. shipped behavior.
- ADRs, `docs/delivery-guarantees.md`, `docs/lab-architecture.md`, `docs/guides/claim-e2e-traceability.md`, `docs/project/REVIEWER-GUIDE.md`, `VISION.md`, and `README.md` align 1:1 with shipped code, and `scripts/check_architecture_drift.py` runs cleanly on Python 3.9+.

## Tasks

#### Task 1.1: Fix adaptive intake fast-path delivery and ownership enforcement

**Status:** done
**Wave:** 0
**Lane:** workers
**Files:**

- `apps/workers/src/consumers/HealStreamDO.ts`
- `apps/workers/src/intake/normalize.ts`
- `apps/workers/src/routes/intake.ts`
- `apps/workers/src/tests/HealStreamDO.test.ts`
- `apps/workers/src/tests/intake.test.ts`
- `apps/e2e/journeys/self-healing-intake.e2e.ts`

**Acceptance:**

- [x] `HealStreamDO` persists `mappingVersionId` on `/commitHeal` and `/rollback` and exposes it on `/state` and no-op `/tryHeal`.
- [x] `tryFastPathResponse` and the `tryHealPath` race branch construct a branded `NormalizedRecordEnvelope` and call `publishToTarget()`, returning explicit `403`/`404`/`502` on target or enqueue failures.
- [x] Worker unit tests and E2E assertion verify fast-path queue delivery and missing-queue rejection.

#### Task 1.2: Repair Consistency Lab DO/E2E contracts and infra imports

**Status:** done
**Wave:** 0
**Lane:** lab-and-infra
**Files:**

- `apps/lab/scenarios/s1b-latency/src/runner-do.ts`
- `apps/lab/scenarios/s1b-latency/src/runner-do.test.ts`
- `apps/lab/scenarios/s1a-correctness/test/e2e/full-run.test.ts`
- `apps/lab/scenarios/s1b-latency/test/e2e/full-run.test.ts`
- `infra/src/resources/main.ts`

**Acceptance:**

- [x] `S1bRunnerDO` implements `fetch()` (`/start`, `/abort`, `/status`), accepts optional `pathFactory`, and returns HTTP `501` (`lab_paths_not_wired`) when runtime bindings are absent.
- [x] Lab E2E tests match `POST /lab/s1*/run` Bearer auth and `{ ok, sessionId, streamUrl }` response contract.
- [x] Duplicate imports in `infra/src/resources/main.ts` are merged so `oxlint` passes.

#### Task 1.3: Reconcile ADRs, delivery guarantees, Lab docs, VISION, README, and drift script

**Status:** done
**Wave:** 0
**Lane:** docs-and-scripts
**Files:**

- `scripts/check_architecture_drift.py`
- `VISION.md`
- `README.md`
- `docs/adrs/README.md`
- `docs/adrs/0001-event-delivery-signing-model.md`
- `docs/adrs/0002-pubsub-in-process-vs-durable.md`
- `docs/adrs/0003-auth-story.md`
- `docs/delivery-guarantees.md`
- `docs/lab-architecture.md`
- `docs/architecture.md`
- `docs/guides/claim-e2e-traceability.md`
- `docs/project/REVIEWER-GUIDE.md`

**Acceptance:**

- [x] `scripts/check_architecture_drift.py` runs cleanly on Python 3.9+ (`from __future__ import annotations`).
- [x] `VISION.md` describes IngestLens accurately with zero template placeholders.
- [x] `docs/adrs/0001`–`0003` are marked `superseded` with explicit pointers to `docs/decisions/` and `apps/workers/`, and `docs/adrs/README.md` indexes both sets.
- [x] `docs/delivery-guarantees.md`, `docs/lab-architecture.md`, `docs/guides/claim-e2e-traceability.md`, `docs/project/REVIEWER-GUIDE.md`, and `README.md` remove unimplemented `failure_class` claims and separate shipped E2E-proven features from the experimental/unit-tested Consistency Lab.

#### Task 1.4: Verify full suite, complete blueprint, and land PR

**Status:** done
**Wave:** 1
**Lane:** verification
**Files:**

- `blueprints/completed/claim-to-code-hardening.md`

**Acceptance:**

- [x] `vp fmt`, `vp check`, `vp run build`, `python3 scripts/check_architecture_drift.py`, workspace unit tests, `docs-frontmatter`, `blueprint-lifecycle`, and `catalog-drift` audits pass.

## Trust Dossier

### Readiness Verdict

- promotion-ready: true
- unresolved-count: 0
- verified-at: 2026-12-01T16:52:00.000Z
- trust-gate-version: v1

### Material Claims

| ID  | Claim                                                                                                                  | Evidence                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| C1  | Adaptive intake fast-path builds `NormalizedRecordEnvelope` and delivers via `publishToTarget()`.                      | repo:apps/workers/src/routes/intake.ts               |
| C2  | `S1bRunnerDO` exposes `fetch()` (`/start`, `/abort`, `/status`) and returns `501` when runtime bindings are absent.    | repo:apps/lab/scenarios/s1b-latency/src/runner-do.ts |
| C3  | ADRs, `docs/delivery-guarantees.md`, `docs/lab-architecture.md`, `VISION.md`, and `README.md` align with shipped code. | repo:docs/delivery-guarantees.md                     |

### Material Decisions

| ID  | Decision               | Chosen option                                                   | Rejected alternatives                            | Rationale                                                  |
| --- | ---------------------- | --------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| D1  | Consistency Lab status | Scope as an experimental/unit-tested harness in docs and README | Claiming live E2E proof while specs were skipped | Docs must match executable proof until bindings are wired. |

### Promotion Gates

| Gate | Command                   | Expected outcome | Last result |
| ---- | ------------------------- | ---------------- | ----------- |
| Lint | wp lint                   | pass             | pass        |
| Docs | wp audit docs-frontmatter | pass             | pass        |

### Residual Unknowns

None.
