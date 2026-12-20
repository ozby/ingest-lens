import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import {
  findE2eRepoRoot,
  resolveFromRepoRoot,
  resolveWorkspaceBinary,
  resolveVpCommand,
} from "./repo-root";

describe("e2e repo root helpers", () => {
  const repoRoot = findE2eRepoRoot(import.meta.url);

  it("finds the ingest-lens repo root from the e2e script module location", () => {
    expect(findE2eRepoRoot(new URL("../scripts/e2e-with-neon.ts", import.meta.url).href)).toBe(
      repoRoot,
    );

    expect(existsSync(resolve(repoRoot, "bun.lock"))).toBe(true);
    expect(existsSync(resolve(repoRoot, "package.json"))).toBe(true);
  });

  it("resolves worker migrations from the repo root instead of current cwd", () => {
    expect(resolveFromRepoRoot(repoRoot, "apps", "workers", "src", "db", "migrations")).toBe(
      resolve(repoRoot, "apps", "workers", "src", "db", "migrations"),
    );
  });

  it("resolves workspace binaries from the repo root node_modules bin", () => {
    expect(resolveWorkspaceBinary(repoRoot, "wrangler")).toBe(
      resolve(repoRoot, "node_modules", ".bin", "wrangler"),
    );
  });

  it("resolves the vp command from the repo root node_modules bin", () => {
    expect(resolveVpCommand(repoRoot)).toBe(resolve(repoRoot, "node_modules", ".bin", "vp"));
  });
});
