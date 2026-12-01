/**
 * s1a-correctness end-to-end test.
 *
 * Exercises the Lab shell trigger endpoint (`POST /lab/s1a/run`) when a
 * deployed Lab Worker URL and `LAB_RUN_TOKEN` are provided.
 * Skipped until the Lab Worker path runners are wired (`SKIP_REASON=lab-worker-not-deployed`).
 */
import { describe, it, expect } from "vitest";

const SKIP_REASON = process.env["SKIP_REASON"] ?? "lab-worker-not-deployed";
const BASE_URL = process.env["E2E_BASE_URL"];
const RUN_TOKEN = process.env["LAB_RUN_TOKEN"];
const SKIP = !BASE_URL || !RUN_TOKEN || SKIP_REASON === "lab-worker-not-deployed";

describe.skipIf(SKIP)("s1a-correctness e2e — full three-path run", () => {
  it("starts a session and returns a streamUrl", async () => {
    const res = await fetch(`${BASE_URL}/lab/s1a/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RUN_TOKEN}`,
      },
      body: JSON.stringify({
        workloadSize: 100,
        seed: "e2e-seed",
        mode: "sequential",
      }),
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

describe("s1a-correctness e2e — skip guard", () => {
  it("is skipped until the Lab Worker is wired and deployed", () => {
    if (SKIP) {
      expect(SKIP_REASON).toBe("lab-worker-not-deployed");
    } else {
      expect(BASE_URL).toBeTruthy();
    }
  });
});
