import { describe, expect, it } from "vitest";

import { OPTIONAL_PREVIEW_API_SECRET_NAMES, PREVIEW_API_SECRET_NAMES } from "./lanes";

describe("preview API secret contract", () => {
  it("lists the required preview API secrets", () => {
    expect(PREVIEW_API_SECRET_NAMES).toEqual([
      "BETTER_AUTH_SECRET",
      "JWT_SECRET",
      "LANGFUSE_PUBLIC_KEY",
      "LANGFUSE_SECRET_KEY",
    ]);
  });

  it("includes WEBHOOK_SIGNING_SECRET in optional preview API secrets", () => {
    expect(OPTIONAL_PREVIEW_API_SECRET_NAMES).toContain("WEBHOOK_SIGNING_SECRET");
  });
});
