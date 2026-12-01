/**
 * s1b-latency E2E suite — Task 3.7
 *
 * Auto-skips until `E2E_S1B_BASE_URL` and `LAB_RUN_TOKEN` are set for a wired
 * and deployed Lab Worker.
 */
import { describe, it, expect } from "vitest";

const BASE_URL = process.env["E2E_S1B_BASE_URL"];
const RUN_TOKEN = process.env["LAB_RUN_TOKEN"];
const isWired = BASE_URL !== undefined && RUN_TOKEN !== undefined;

describe.skipIf(!isWired)("s1b-latency full-run E2E", () => {
  it("POST /lab/s1b/run starts a session and returns a streamUrl", async () => {
    const res = await fetch(`${BASE_URL}/lab/s1b/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RUN_TOKEN}`,
      },
      body: JSON.stringify({ messageCount: 100, mode: "sequential" }),
    });

    expect(res.ok).toBe(true);
    const body = (await res.json()) as {
      ok: boolean;
      sessionId: string;
      streamUrl: string;
    };

    expect(body.ok).toBe(true);
    expect(body.sessionId).toBeTruthy();
    expect(body.streamUrl).toBe(`/lab/sessions/${body.sessionId}/stream`);
  });
});
