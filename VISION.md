---
type: vision
last_updated: "2026-12-01"
---

# IngestLens Vision

IngestLens is a Cloudflare Workers integration-observability platform that validates incoming third-party webhooks and payloads, repairs drifted field mappings with deterministic AI guardrails, delivers events over durable push/pull rails, and gives operators replayable debugging.

## The problem

Third-party webhook integrations fail silently in two places: upstream payload schemas drift without warning, and downstream delivery drops or duplicates events when endpoints flake. Teams either hardcode brittle mappers that page on every field rename, or bolt on unchecked LLM transformations that mutate production schemas without auditability or replay guarantees.

## North star

> **Probabilistic AI proposes; deterministic systems validate, version, and deliver.**

IngestLens isolates AI strictly to schema-checked mapping suggestions while keeping persistence, tenant isolation, at-least-once delivery, DLQ handling, and WebSocket replay under deterministic, testable state machines.

## Boundaries

**In scope**

- Deterministic payload intake validation, shape fingerprinting, and AI-assisted field mapping repair (`Workers AI`) with human review and confidence-gated auto-heal + rollback.
- Durable queue/topic delivery on Cloudflare Workers (`Postgres` outbox via Hyperdrive, `DELIVERY_QUEUE`, `TopicRoom` Durable Object replay, pull visibility leases).
- Explicit failure classification, idempotency keys, ephemeral PR preview environments, and E2E journey verification.

**Out of scope**

- Acting as a general-purpose ordered message broker (no Kafka-style partition offsets or consumer groups).
- Multi-region active-active Postgres replication or global distributed rate-limit counters.
- Autonomous AI mutation of target contracts, auth policies, or unreviewed production payloads below confidence thresholds.

## Design principles

- **Narrow AI boundary** — Only mapping suggestion uses an LLM; schema validation, source-path resolution, envelope normalization, and delivery remain deterministic code.
- **Database-backed truth** — Postgres foreign keys (`ON DELETE CASCADE`), `FOR UPDATE SKIP LOCKED` pull leases, and append-only `approvedMappingRevisions` enforce tenant isolation and auditability below the app layer.
- **Explicit failure semantics** — Transient vs. permanent delivery failures, at-least-once duplicates, and enqueue failures (`502` + persisted `enqueueState`) are modeled and documented as product contracts.
- **Proof over narration** — Shipped capabilities map directly to executable unit and E2E proofs rather than unverified claims.
