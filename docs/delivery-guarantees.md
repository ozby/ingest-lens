---
type: system
last_updated: "2026-12-01"
---

# Delivery Guarantees

These guarantees describe the **current delivery substrate behind IngestLens**.
Queues/topics are shipped execution primitives; future intake/mapping features
must inherit these same guarantees instead of redefining them.

Reviewer-facing proof map: [`guides/claim-e2e-traceability.md`](./guides/claim-e2e-traceability.md).

## At-least-once delivery

When a message is published to a queue with a `pushEndpoint`, the system guarantees that it will be
delivered to that endpoint **at least once**. It does not guarantee exactly once.

The contract is:

1. The message is persisted to Postgres before the queue payload is enqueued. Push-targeted rows are
   stored with `deliveryMode = "push"` and `enqueueState = "pending"`. If the enqueue succeeds the
   row is updated to `enqueueState = "enqueued"`; if it fails the row is updated to
   `enqueueState = "failed"` with `lastEnqueueError` recorded. Direct queue publish returns `502`
   in that case, and topic/intake publish surfaces the failure explicitly instead of silently
   pretending the delivery was scheduled. Queue/topic/intake routes share this
   contract through `apps/workers/src/messages/lifecycle.ts`.

2. The Cloudflare Queue consumer (`apps/workers/src/consumers/deliveryConsumer.ts`) calls
   `msg.ack()` only after receiving a 2xx response from the push endpoint. Non-2xx responses and
   network errors call `msg.retry()` (transient failures use exponential backoff; permanent 4xx
   failures collapse retries immediately — see [Failure classification](#failure-classification)).

3. If the Worker crashes between a successful push and calling `msg.ack()`, the message is
   re-delivered. This is the fundamental source of duplicates in an at-least-once system.

**Implication for receivers:** Your push endpoint must be idempotent. The same message may arrive
twice. If duplicate processing is harmful, use idempotency keys (see below).

Executable proof: [`../apps/e2e/journeys/queue-message-flow.e2e.ts`](../apps/e2e/journeys/queue-message-flow.e2e.ts), [`../apps/e2e/journeys/topic-publish-flow.e2e.ts`](../apps/e2e/journeys/topic-publish-flow.e2e.ts).

## Pull receive visibility leases

`GET /api/messages/:queueId` supports a queue-style pull lease with two query
parameters:

- `maxMessages` — max messages to claim in one call, capped at 10
- `visibilityTimeout` — lease length in seconds, default `30`

Behavior:

1. The route returns currently visible pull-managed messages for the owned queue
   (`deliveryMode = "pull"` and `expiresAt > now`), ordered by `seq`.
2. Returned messages are marked with `received: true`, `receivedAt: <now>`,
   and `visibilityExpiresAt: <now + visibilityTimeout>`. This lease state is
   backed by the `visibility_expires_at` database column added in
   `apps/workers/src/db/migrations/0002_jazzy_karnak.sql`.
3. While the lease is active, the same message is hidden from later receive
   calls on that queue.
4. After the lease expires, the message becomes visible again unless it has
   been acknowledged by deletion.
5. `DELETE /api/messages/:queueId/:messageId` is the acknowledgement path for
   pull-managed rows only; it removes the leased row so it cannot reappear after
   the timeout. Push-managed rows are rejected with `409`.

Pull claims are now leased by a single atomic Postgres statement using
`FOR UPDATE SKIP LOCKED`, so concurrent consumers do not race by reading the
same visible row before the lease update lands. This is still an at-least-once
model overall: a message may be received more than once if the client does not
delete it before the lease expires.

Dashboard `activeMessages` counts only leases that are currently in-flight
(`received = true` with an unexpired `visibility_expires_at`). Expired leases do
not count as active even before a later receive call makes the row visible
again.

## Idempotency keys

Publishers can prevent duplicate _storage_ by supplying an `Idempotency-Key` header on
`POST /api/messages/:queueId`. The key is a client-generated identifier (UUID recommended).

Behavior:

| Scenario                                         | Response                                                  |
| ------------------------------------------------ | --------------------------------------------------------- |
| First request with key `abc`                     | `201 Created` — message inserted and enqueued             |
| Second request with same key `abc` to same queue | `200 OK` — existing message returned, nothing re-enqueued |
| Request without `Idempotency-Key` header         | `201 Created` — normal insert, no deduplication           |

The uniqueness constraint is scoped to `(queueId, idempotencyKey)`. The route now relies on the
database uniqueness constraint directly: insert first, then read back the existing row on conflict.
The same key can be reused across different queues without collision.

**What idempotency keys do not cover:** Duplicate _delivery_ after a successful insert. The queue
consumer may still deliver the same message more than once if the consumer crashes after a successful
push but before `msg.ack()`. Receivers must handle this case regardless of whether a key was used.

## Failure classification

Non-2xx responses are classified before deciding how to retry:

| Class         | Status codes                               | Behaviour                                                                                                                         |
| ------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| **Transient** | 5xx, 408, 425, 429, network throw          | `msg.retry()` with exponential backoff                                                                                            |
| **Permanent** | All other 4xx (401, 403, 404, 410, 422, …) | `msg.retry({ delaySeconds: 0 })` — retries collapse immediately, exhausting `max_retries` quickly to route the message to the DLQ |

**Why collapse permanent failures instead of acking?** Acking a permanent failure silently discards
the message with no operator visibility. Routing to the DLQ gives operators a single place to triage
all failed deliveries regardless of cause without burning backoff budget on misconfigured endpoints.

Executable proof: [`../apps/e2e/journeys/ownership-hardening.e2e.ts`](../apps/e2e/journeys/ownership-hardening.e2e.ts), [`../apps/e2e/journeys/topic-publish-flow.e2e.ts`](../apps/e2e/journeys/topic-publish-flow.e2e.ts).

**Receivers: do not return 4xx for transient failures.** A `401 Unauthorized` or `410 Gone`
response tells the system the endpoint is permanently misconfigured. Return `5xx` for transient
server-side errors.

Source: `apps/workers/src/consumers/failureClassifier.ts`.

## Retry backoff

Transient failures use exponential backoff keyed on `msg.attempts` — Cloudflare's platform-tracked
delivery count (1-indexed, persists across consumer restarts):

| Platform attempt (`msg.attempts`) | Delay         |
| --------------------------------- | ------------- |
| 1                                 | 5 s           |
| 2                                 | 10 s          |
| 3                                 | 20 s          |
| 4                                 | 40 s          |
| 5+                                | 80 s (capped) |

The attempt counter comes from the CF Queues runtime, not the queue payload. This means the backoff
correctly escalates even after a consumer restart — the platform remembers how many times it has
attempted delivery regardless of which consumer instance handles the retry.

The `wrangler.toml` consumer sets `max_retries = 5`. After five attempts, Cloudflare routes the
message to the dead-letter queue.

## Dead-letter queue

`delivery-dlq-{dev,prd}` receives messages that exhausted all retries. Both the main queue and
the DLQ are provisioned via Pulumi (`infra/src/resources/exports-queues.ts`) so they survive
across deployments and cannot be accidentally recreated empty by `wrangler deploy`.

Note: Cloudflare Queues `Message.retry({ delaySeconds })` schedules retry timing only and does not
attach custom metadata attributes to DLQ messages; `failureClassifier.ts` collapses permanent `4xx`
responses (`delaySeconds: 0`) so they exhaust `max_retries` immediately while transient failures
back off exponentially.

Operational recovery:

1. Inspect the DLQ message: read `messageId`, `queueId`, and `pushEndpoint`.
2. Investigate the root cause (downtime, auth failure, schema mismatch, etc.).
3. Re-enqueue by calling `DELIVERY_QUEUE.send` with the same `messageId`, `queueId`, and
   `pushEndpoint`. The `attempt` field in the payload is optional and ignored — backoff restarts
   from attempt 1 automatically via `msg.attempts`.
4. The consumer retries from the beginning of the backoff sequence.

There is no automated DLQ drain endpoint. Automated replay risks re-triggering a systematic failure.
Operational recovery is intentionally manual.

## Retention and expiry

Messages are written with an `expiresAt` derived from the owning queue's
`retentionPeriod`.

- Pull receive ignores expired rows entirely.
- The scheduled purge job deletes expired message rows from Postgres.
- Intake review payload cleanup and message retention cleanup run in the same
  scheduled worker pass.

Retention is therefore enforced both at read time and by background deletion.

## Experimental verification — Consistency Lab

The guarantees above describe the shipped production runtime. The **Consistency Lab** (`apps/lab`)
models ordering and latency tradeoffs across three delivery paths as an **experimental /
unit-tested measurement harness** (not yet wired to live Neon/Queues/TCP `connect()` in production
CI):

| Path               | Guarantee                              | Lab measure                                    |
| ------------------ | -------------------------------------- | ---------------------------------------------- |
| **CfQueues**       | At-least-once; no ordering guarantee   | Inversion count + Kendall-tau ordering score   |
| **PgPolling**      | Ordered by `ORDER BY seq`; polling lag | p50/p95/p99 latency; inversion count near zero |
| **PgDirectNotify** | Session-scoped NOTIFY order            | Inversion count; reconnect drop count          |

Scenario 1a (correctness) models how many messages arrive out-of-order relative to the send
sequence. Scenario 1b (latency) computes end-to-end latency percentiles and annotates each path with
a cost-per-million estimate from the pinned `PricingTable`.

Hyperdrive does not support `LISTEN/NOTIFY` (fact-check probe p01 confirmed this — Hyperdrive
multiplexes connections). In `PgDirectNotify`, the interface models bypassing Hyperdrive via a
direct TCP connection from a Durable Object; in v1 unit tests this connection is mocked.

Results are surfaced as SSE streams and modeled for `lab.events_archive`. The lab is gated by
`KillSwitchKV` and disabled by default (`404`).

Unit-test proof: [`../apps/lab/scenarios/s1a-correctness/src/runner-do.test.ts`](../apps/lab/scenarios/s1a-correctness/src/runner-do.test.ts), [`../apps/lab/scenarios/s1b-latency/src/runner-do.test.ts`](../apps/lab/scenarios/s1b-latency/src/runner-do.test.ts) (live E2E files remain skipped until Worker bindings are wired).

See [architecture.md](architecture.md) for the full Consistency Lab component breakdown.

## What at-least-once means for receivers

Your push endpoint should:

1. Return `2xx` only after successfully processing the message. Returning `200` before processing
   and then crashing is indistinguishable from a network failure — the message will be re-delivered.

2. Handle the same message arriving twice without corrupting state. Typical approaches:
   - Check for the message ID in a processed-IDs table before acting.
   - Use database upserts keyed on the message ID.
   - Design side effects to be naturally idempotent (e.g., setting a value rather than incrementing).

3. Return `5xx` (or 408/425/429) when processing fails transiently. Returning `2xx` for a failure
   silently drops the message — the consumer will ack it and stop retrying.

4. Do **not** return `4xx` for transient failures. Any 4xx except 408, 425, and 429 is treated as
   a permanent misconfiguration and routes directly to the DLQ after exhausting `max_retries`.

## Outbound push security & signing

Every outbound webhook POST from `apps/workers/src/consumers/deliveryConsumer.ts` enforces:

- **SSRF & redirect protection:** `validatePushEndpoint()` rejects non-`https://` schemes, `localhost` / `*.localhost` / `*.local`, cloud metadata hosts (`metadata.google.internal`, `metadata.azure.com`, `169.254.169.254`), and private/loopback/CGNAT/unspecified/multicast IPv4 & IPv6 literals both at queue creation (`POST /api/queues`) and again in the queue consumer before calling `fetch()`. Outbound requests set `redirect: "manual"` (blocking 3xx redirect bypasses) and `AbortSignal.timeout(10_000)`.
- **Delivery & replay headers:** Every push carries `X-IngestLens-Delivery-Id` (`msg.id`) and `X-IngestLens-Timestamp` (Unix seconds).
- **HMAC-SHA256 signature (`X-IngestLens-Signature-256`):** When `WEBHOOK_SIGNING_SECRET` is configured, `webhookSigning.ts` derives a per-queue key (`HMAC-SHA256(WEBHOOK_SIGNING_SECRET, "ingest-lens:queue:" + queueId)`) and signs `${timestamp}.${deliveryId}.${body}` as `t=${timestamp},v1=${hex}`. `verifyWebhookSignature()` enforces a 300s replay window and constant-time comparison.
