import { describe, expect, it } from "vitest";
import {
  deriveQueueSigningSecret,
  signWebhookPayload,
  verifyWebhookSignature,
} from "./webhookSigning";

describe("webhookSigning", () => {
  it("derives distinct secrets per queue", async () => {
    const master = "master-secret-value";
    const keyA = await deriveQueueSigningSecret(master, "queue-a");
    const keyB = await deriveQueueSigningSecret(master, "queue-b");

    expect(keyA).toMatch(/^[0-9a-f]{64}$/);
    expect(keyB).toMatch(/^[0-9a-f]{64}$/);
    expect(keyA).not.toBe(keyB);
  });

  it("signs and verifies a webhook payload within the replay window", async () => {
    const secret = await deriveQueueSigningSecret("master-secret", "queue-1");
    const timestamp = 1_700_000_000;
    const deliveryId = "cf-msg-1";
    const body = JSON.stringify({ id: "msg-1", seq: "42" });

    const signatureHeader = await signWebhookPayload({ secret, timestamp, deliveryId, body });

    expect(signatureHeader).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
    await expect(
      verifyWebhookSignature({
        secret,
        deliveryId,
        body,
        signatureHeader,
        nowSeconds: timestamp + 60,
      }),
    ).resolves.toBe(true);
  });

  it("rejects tampered body, wrong deliveryId, wrong queue secret, and expired timestamps", async () => {
    const secret = await deriveQueueSigningSecret("master-secret", "queue-1");
    const otherSecret = await deriveQueueSigningSecret("master-secret", "queue-2");
    const timestamp = 1_700_000_000;
    const deliveryId = "cf-msg-1";
    const body = JSON.stringify({ id: "msg-1" });

    const signatureHeader = await signWebhookPayload({ secret, timestamp, deliveryId, body });

    await expect(
      verifyWebhookSignature({
        secret,
        deliveryId,
        body: JSON.stringify({ id: "msg-2" }),
        signatureHeader,
        nowSeconds: timestamp,
      }),
    ).resolves.toBe(false);

    await expect(
      verifyWebhookSignature({
        secret,
        deliveryId: "cf-msg-other",
        body,
        signatureHeader,
        nowSeconds: timestamp,
      }),
    ).resolves.toBe(false);

    await expect(
      verifyWebhookSignature({
        secret: otherSecret,
        deliveryId,
        body,
        signatureHeader,
        nowSeconds: timestamp,
      }),
    ).resolves.toBe(false);

    await expect(
      verifyWebhookSignature({
        secret,
        deliveryId,
        body,
        signatureHeader,
        nowSeconds: timestamp + 301,
      }),
    ).resolves.toBe(false);

    await expect(
      verifyWebhookSignature({
        secret,
        deliveryId,
        body,
        signatureHeader: "v1=invalid",
        nowSeconds: timestamp,
      }),
    ).resolves.toBe(false);
  });
});
