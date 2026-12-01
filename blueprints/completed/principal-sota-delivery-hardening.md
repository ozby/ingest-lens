---
type: blueprint
title: Principal SOTA delivery security and zero-error TypeScript hardening
status: completed
complexity: S
created: "2026-12-01"
last_updated: "2026-12-01"
progress: "100% — completed on 2026-12-01 after resolving all 5 @repo/workers TS errors, adding IPv6/CGNAT SSRF hardening + WebCrypto HMAC-SHA256 webhook signing + 10s fetch timeout + redirect:manual, updating ADR 0001/delivery-guarantees, and passing typecheck/lint/build/tests/audits."
owner: ozby
depends_on: []
tags:
  - security
  - typescript
  - webhooks
  - hardening
---

# Principal SOTA delivery security and zero-error TypeScript hardening

**Goal:** Eliminate the 5 pre-existing TypeScript diagnostics in `@repo/workers` and harden outbound webhook delivery with IPv6/CGNAT SSRF validation, `redirect: "manual"`, bounded 10s timeouts, and WebCrypto HMAC-SHA256 signing.

## Architecture governance

- [`docs/architecture.md`](../../docs/architecture.md)
- [`docs/architecture.contract.json`](../../docs/architecture.contract.json)

## Lane alignment (non-goals)

Open PR #76 (`chore/contract-convergence`) owns `package.json`, workspace `package.json` files, `AGENTS.md`, `CONTRIBUTING.md`, `.github/workflows/*`, `justfile`, `package-surface.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `docs/secrets/doppler.md`, and `apps/e2e/src/cli/run-e2e*.ts`. This blueprint does not modify any of those files.

## Architecture before

- `wp typecheck --package @repo/workers` failed on 5 pre-existing errors (`createDb` import in `message.ts`, `KeyUsage` in `crypto.ts`, `schemaName` placement in `aiMappingRunnerSupport.ts`, `Hyperdrive` cast in `helpers.ts`, `"exact"` drift category in `telemetry.test.ts`).
- `validatePushEndpoint()` did not block IPv6 loopback/ULA/link-local/IPv4-mapped literals, `0.0.0.0/8`, or CGNAT `100.64.0.0/10`.
- `deliveryConsumer.ts` called `fetch(pushEndpoint)` without re-checking `validatePushEndpoint()`, without `redirect: "manual"`, without a fetch timeout, and without HMAC signing.

## Architecture after

- `@repo/workers` passes `wp typecheck --package @repo/workers` with zero errors.
- `validatePushEndpoint()` blocks private/loopback/link-local/CGNAT/unspecified/multicast IPv4 and IPv6 literals, and `deliveryConsumer.ts` enforces SSRF re-validation, `redirect: "manual"`, `AbortSignal.timeout(10_000)`, replay headers (`X-IngestLens-Delivery-Id`, `X-IngestLens-Timestamp`), and per-queue HMAC-SHA256 signatures (`X-IngestLens-Signature-256`) via `webhookSigning.ts`.

## Tasks

#### Task 1.1: Fix all 5 pre-existing `@repo/workers` TypeScript diagnostics

**Status:** done
**Wave:** 0
**Lane:** workers
**Files:**

- `apps/workers/src/routes/message.ts`
- `apps/workers/src/auth/crypto.ts`
- `apps/workers/src/intake/aiMappingRunnerSupport.ts`
- `apps/workers/src/tests/helpers.ts`
- `apps/workers/src/tests/telemetry.test.ts`

**Acceptance:**

- [x] `wp typecheck --package @repo/workers` exits 0 with zero diagnostics.

#### Task 1.2: Harden SSRF validation and add WebCrypto HMAC webhook signing

**Status:** done
**Wave:** 0
**Lane:** workers-security
**Files:**

- `apps/workers/src/lib/validate-push-endpoint.ts`
- `apps/workers/src/lib/validate-push-endpoint.test.ts`
- `apps/workers/src/consumers/webhookSigning.ts`
- `apps/workers/src/consumers/webhookSigning.test.ts`
- `apps/workers/src/db/client.ts`
- `apps/workers/src/consumers/deliveryConsumer.ts`
- `apps/workers/src/tests/deliveryConsumer.test.ts`

**Acceptance:**

- [x] IPv6 loopback/unspecified/link-local/ULA/IPv4-mapped, `0.0.0.0/8`, `100.64.0.0/10`, and `*.localhost` are rejected by `validatePushEndpoint()`.
- [x] `webhookSigning.ts` provides `deriveQueueSigningSecret`, `signWebhookPayload`, and constant-time `verifyWebhookSignature` with replay window enforcement.
- [x] `deliveryConsumer.ts` re-validates `pushEndpoint`, sets `redirect: "manual"` and `AbortSignal.timeout(10_000)`, attaches delivery/timestamp headers, and signs with `X-IngestLens-Signature-256` when `WEBHOOK_SIGNING_SECRET` is set.

#### Task 1.3: Update ADR 0001 and Delivery Guarantees documentation

**Status:** done
**Wave:** 1
**Lane:** docs
**Files:**

- `docs/adrs/0001-event-delivery-signing-model.md`
- `docs/adrs/README.md`
- `docs/delivery-guarantees.md`
- `blueprints/completed/principal-sota-delivery-hardening.md`

**Acceptance:**

- [x] ADR 0001 and `docs/delivery-guarantees.md` accurately document the shipped WebCrypto HMAC signing, headers, timeout, and SSRF defense-in-depth.
- [x] `vp check`, `vp run build`, `check_architecture_drift.py`, `wp audit`, and all workspace tests pass.
