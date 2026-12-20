import {
  spawnSync,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from "node:child_process";
import { findE2eRepoRoot } from "#repo-root";

export const repoRoot = findE2eRepoRoot(import.meta.url);

export interface CommandResult extends SpawnSyncReturns<string> {
  combinedOutput: string;
}

export function runCommand(
  command: string,
  args: readonly string[],
  options: Omit<SpawnSyncOptionsWithStringEncoding, "encoding"> = {},
): CommandResult {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    ...options,
    cwd: options.cwd ?? repoRoot,
  });

  return {
    ...result,
    combinedOutput: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}
