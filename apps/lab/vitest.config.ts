import { nodeConfig } from "@webpresso/app-config/vitest/node";
import type { ViteUserConfig } from "vite-plus/test/config";

const base = nodeConfig as ViteUserConfig;

// Disable orphan-tripwire here because apps/lab/scenarios/* are separate workspace
// packages with their own package.json and vitest.config.ts.
export default {
  ...base,
  test: {
    ...base.test,
    name: "lab",
    environment: "node",
    globalSetup: [],
    include: ["src/**/*.test.ts"],
  },
} satisfies ViteUserConfig;
