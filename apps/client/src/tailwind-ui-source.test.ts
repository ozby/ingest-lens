// @vitest-environment node
/**
 * Guards Tailwind v4 scanning of the compiled @webpresso/ui package under
 * Bun's isolated node_modules linker. Sentinel class tokens are assembled at
 * runtime from split segments so Tailwind's automatic scanner cannot satisfy
 * them from this test file itself.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function escapeCssClass(token: string): string {
  return token.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

const UI_SENTINELS = [
  { component: "Alert", segments: ["[&>svg~*]", "pl-7"] },
  { component: "Badge", segments: ["hover", "bg-primary/80"] },
  { component: "Checkbox", segments: ["data-[state=checked]", "bg-primary"] },
  { component: "TabsTrigger", segments: ["data-[state=active]", "shadow-sm"] },
].map(({ component, segments }) => ({
  component,
  token: segments.join(":"),
  selector: `.${escapeCssClass(segments.join(":"))}`,
}));

interface OutputAssetLike {
  type: "asset";
  fileName: string;
  source: string | Uint8Array;
}

interface BuildResultLike {
  output: ReadonlyArray<{ type: string; fileName: string; source?: string | Uint8Array }>;
}

function isCssAsset(item: {
  type: string;
  fileName: string;
  source?: string | Uint8Array;
}): item is OutputAssetLike {
  return item.type === "asset" && item.fileName.endsWith(".css") && item.source !== undefined;
}

describe("Tailwind v4 @webpresso/ui source scanning", () => {
  it("emits all @webpresso/ui sentinel selectors in the real Vite build CSS", async () => {
    const rawResult = await build({
      root: clientRoot,
      configFile: resolve(clientRoot, "vite.config.ts"),
      logLevel: "silent",
      build: {
        write: false,
      },
    });

    const outputs = (Array.isArray(rawResult) ? rawResult : [rawResult]) as BuildResultLike[];
    const decoder = new TextDecoder();
    const cssChunks = outputs
      .flatMap((result) => result.output)
      .filter(isCssAsset)
      .map((asset) =>
        typeof asset.source === "string" ? asset.source : decoder.decode(asset.source),
      );

    expect(cssChunks.length).toBeGreaterThan(0);

    const compiledCss = cssChunks.join("\n");
    const matched = UI_SENTINELS.filter(({ selector }) => compiledCss.includes(selector));
    const missing = UI_SENTINELS.filter(({ selector }) => !compiledCss.includes(selector));

    expect(missing.map(({ component, token }) => `${component} (${token})`)).toEqual([]);
    expect(matched).toHaveLength(UI_SENTINELS.length);
  });
});
