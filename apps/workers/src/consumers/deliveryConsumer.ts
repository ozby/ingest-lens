import { eq } from "drizzle-orm";
import { createDb, type DeliveryPayload, type Env } from "../db/client";
import { messages } from "../db/schema";
import { validatePushEndpoint } from "../lib/validate-push-endpoint";
import { retryDelaySeconds } from "./failureClassifier";
import { deriveQueueSigningSecret, signWebhookPayload } from "./webhookSigning";
import { recordDelivery } from "../telemetry";

const PUSH_TIMEOUT_MS = 10_000;

async function buildPushHeaders(
  env: Env,
  queueId: string,
  deliveryId: string,
  body: string,
): Promise<Record<string, string>> {
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-IngestLens-Delivery-Id": deliveryId,
    "X-IngestLens-Timestamp": String(timestamp),
  };

  if (env.WEBHOOK_SIGNING_SECRET) {
    const queueSecret = await deriveQueueSigningSecret(env.WEBHOOK_SIGNING_SECRET, queueId);
    headers["X-IngestLens-Signature-256"] = await signWebhookPayload({
      secret: queueSecret,
      timestamp,
      deliveryId,
      body,
    });
  }

  return headers;
}

export async function handleDeliveryBatch(
  batch: MessageBatch<DeliveryPayload>,
  env: Env,
): Promise<void> {
  const db = createDb(env);

  for (const msg of batch.messages) {
    const msgType = (msg.body as { type?: string }).type;
    if (msgType !== undefined) {
      msg.ack(); // non-delivery typed messages (e.g. intake_audit) are fire-and-forget
      continue;
    }

    const { messageId, queueId, topicId, pushEndpoint } = msg.body;
    // Platform-tracked delivery count (1-indexed). Used for backoff and telemetry.
    const attempt = msg.attempts;

    // Defense-in-depth SSRF check before outbound fetch even if queue payload/DB row was tampered.
    const endpointCheck = validatePushEndpoint(pushEndpoint);
    if (!endpointCheck.valid) {
      console.warn("deliveryConsumer.blocked_push_endpoint", {
        queueId,
        messageId,
        reason: endpointCheck.reason,
      });
      msg.ack();
      recordDelivery(env, {
        queueId,
        messageId,
        topicId,
        status: "dropped",
        latencyMs: 0,
        attempt,
      });
      continue;
    }

    const [row] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);

    if (!row) {
      msg.ack();
      recordDelivery(env, {
        queueId,
        messageId,
        topicId,
        status: "dropped",
        latencyMs: 0,
        attempt,
      });
      continue;
    }

    const startMs = Date.now();
    const serializedBody = JSON.stringify({ ...row, seq: String(row.seq) });

    try {
      const headers = await buildPushHeaders(env, queueId, msg.id, serializedBody);
      const res = await fetch(pushEndpoint, {
        method: "POST",
        headers,
        body: serializedBody,
        redirect: "manual",
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      });

      const latencyMs = Date.now() - startMs;

      if (res.ok) {
        await db
          .update(messages)
          .set({
            pushDeliveredAt: new Date(),
            lastEnqueueError: null,
            updatedAt: new Date(),
          })
          .where(eq(messages.id, messageId));
        msg.ack();
        recordDelivery(env, { queueId, messageId, topicId, status: "ack", latencyMs, attempt });
        if (topicId !== null) {
          const seq = String(row.seq);
          try {
            const doId = env.TOPIC_ROOMS.idFromName(topicId);
            const stub = env.TOPIC_ROOMS.get(doId);
            const notifyResponse = await stub.fetch(
              new Request("https://do-internal/notify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ messageId, seq, queueId, topicId }),
              }),
            );
            if (!notifyResponse.ok) {
              console.error("TopicRoom notify failed", {
                messageId,
                queueId,
                topicId,
                status: notifyResponse.status,
              });
            }
          } catch {
            console.error("TopicRoom notify threw", { messageId, queueId, topicId });
          }
        }
      } else {
        msg.retry({ delaySeconds: retryDelaySeconds(res.status, attempt) });
        recordDelivery(env, { queueId, messageId, topicId, status: "retry", latencyMs, attempt });
      }
    } catch {
      const latencyMs = Date.now() - startMs;
      msg.retry({ delaySeconds: retryDelaySeconds("throw", attempt) });
      recordDelivery(env, { queueId, messageId, topicId, status: "retry", latencyMs, attempt });
    }
  }
}
