import assert from "node:assert/strict";
import { createRequire } from "node:module";

const requireFromWorkspace = createRequire(import.meta.url);
const requireFromStryker = createRequire(import.meta.resolve("@stryker-mutator/core"));
const workspaceVersion = requireFromWorkspace("typescript/package.json").version as string;
const strykerVersion = requireFromStryker("typescript/package.json").version as string;

assert.match(workspaceVersion, /^7\./u, "The workspace must resolve TypeScript 7");
assert.match(strykerVersion, /^6\./u, "Stryker core must resolve TypeScript 6");
console.log(`TypeScript resolution: workspace ${workspaceVersion}, Stryker core ${strykerVersion}`);
