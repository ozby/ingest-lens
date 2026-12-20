import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { findE2eRepoRoot } from "#repo-root";

const REPO_ROOT = findE2eRepoRoot(import.meta.url);

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, relativePath), "utf8")) as T;
}

describe("global wp contract", () => {
  it("uses global wp scripts while keeping agent-config as the only direct shared package", () => {
    const packageJson = readJson<{
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }>("package.json");

    expect(packageJson.devDependencies?.["@webpresso/app-config"]).toBe("catalog:");
    expect(packageJson.devDependencies?.["@webpresso/agent-kit"]).toBe(undefined);
    expect(packageJson.scripts?.["setup:agent"]).toBe("wp setup");
    expect(packageJson.scripts?.postinstall).toBe(undefined);
    expect(JSON.stringify(packageJson.scripts ?? {})).not.toContain("run-webpresso-cli");
    expect(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8")).not.toContain(
      '"@webpresso/agent-kit"',
    );
  });

  it("loads the global Webpresso plugin in OpenCode", () => {
    const opencodeConfig = readJson<{ plugins: string[] }>("opencode.json");
    expect(opencodeConfig.plugins).toContain("@webpresso/plugin-opencode");
  });

  it("keeps contributor-facing entrypoints on the global wp surface", () => {
    const huskyPreCommit = readFileSync(resolve(REPO_ROOT, ".husky/pre-commit"), "utf8");
    const huskyCommitMsg = readFileSync(resolve(REPO_ROOT, ".husky/commit-msg"), "utf8");
    const e2eReadme = readFileSync(resolve(REPO_ROOT, "apps/e2e/README.md"), "utf8");

    expect(huskyPreCommit).toContain("wp audit secret-provider-quarantine");
    expect(huskyPreCommit).not.toContain("node_modules/.bin/wp");
    expect(huskyCommitMsg).toContain(">>> managed by webpresso (husky-commit-msg)");
    expect(huskyCommitMsg).toContain(">>> user-owned (husky-commit-msg)");
    expect(huskyCommitMsg).not.toContain("wp audit commit-message");
    expect(huskyCommitMsg).not.toContain("node_modules/.bin/wp");
    expect(e2eReadme).toContain("wp e2e --suite foundation");
    expect(e2eReadme).not.toContain("webpresso agent e2e");
  });
});
