import { join } from "node:path";

export { findRepoRoot } from "@webpresso/app-config/repo-root";

export function resolveWorkspaceBinary(repoRoot: string, binaryName: string): string {
  return join(repoRoot, "node_modules", ".bin", binaryName);
}

export function resolveVpCommand(repoRoot: string): string {
  return resolveWorkspaceBinary(repoRoot, "vp");
}
