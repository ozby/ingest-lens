/**
 * WebCrypto HMAC-SHA256 webhook signing and verification.
 *
 * Signature header format (`X-IngestLens-Signature-256`):
 *   t=<unix_seconds>,v1=<lowercase_hex_hmac>
 *
 * Signed string:
 *   `${timestamp}.${deliveryId}.${body}`
 *
 * Per-queue signing keys are derived deterministically via HMAC-SHA256 from
 * `env.WEBHOOK_SIGNING_SECRET` so each queue gets an isolated key without
 * storing extra secret columns in Postgres.
 */

const DEFAULT_MAX_AGE_SECONDS = 300;
const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeStringEqual(left: string, right: string): boolean {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  let mismatch = leftBytes.length ^ rightBytes.length;
  const maxLen = Math.max(leftBytes.length, rightBytes.length);
  for (let i = 0; i < maxLen; i++) {
    mismatch |= (leftBytes[i] ?? 0) ^ (rightBytes[i] ?? 0);
  }
  return mismatch === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toHex(signature);
}

export async function deriveQueueSigningSecret(
  masterSecret: string,
  queueId: string,
): Promise<string> {
  return hmacSha256Hex(masterSecret, `ingest-lens:queue:${queueId}`);
}

export async function signWebhookPayload(input: {
  secret: string;
  timestamp: number;
  deliveryId: string;
  body: string;
}): Promise<string> {
  const mac = await hmacSha256Hex(
    input.secret,
    `${input.timestamp}.${input.deliveryId}.${input.body}`,
  );
  return `t=${input.timestamp},v1=${mac}`;
}

function parseSignatureHeader(
  signatureHeader: string,
): { timestamp: number; signature: string } | null {
  const parts = new Map<string, string>();
  for (const segment of signatureHeader.split(",")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = segment.slice(0, eqIndex).trim();
    const val = segment.slice(eqIndex + 1).trim();
    if (key && val) {
      parts.set(key, val);
    }
  }

  const rawTs = parts.get("t");
  const signature = parts.get("v1");
  if (!rawTs || !signature || !/^\d+$/.test(rawTs) || !/^[0-9a-f]{64}$/.test(signature)) {
    return null;
  }

  return { timestamp: Number(rawTs), signature };
}

export async function verifyWebhookSignature(input: {
  secret: string;
  deliveryId: string;
  body: string;
  signatureHeader: string;
  nowSeconds?: number;
  maxAgeSeconds?: number;
}): Promise<boolean> {
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed) {
    return false;
  }

  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAgeSeconds = input.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS;
  if (Math.abs(nowSeconds - parsed.timestamp) > maxAgeSeconds) {
    return false;
  }

  const expectedSig = await hmacSha256Hex(
    input.secret,
    `${parsed.timestamp}.${input.deliveryId}.${input.body}`,
  );
  return constantTimeStringEqual(parsed.signature, expectedSig);
}
