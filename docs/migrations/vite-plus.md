---
type: migration
last_updated: "2026-12-06"
---

# Migration: Turbo → Vite Plus

Date: 2026-04-22

> Historical record: this migration landed on `vite-plus` 0.1.19. The workspace
> now pins `^1.8.0` in `pnpm-workspace.yaml`; the pre-1.0 notes below describe
> the original cut, not the current pin.

## What changed

| Before                                 | After                                               |
| -------------------------------------- | --------------------------------------------------- |
| `turbo run <task>`                     | `wp run <task>`                                     |
| `turbo.json` task graph                | pnpm workspace deps + `wp run --deps`               |
| `"turbo": "^2.4.4"` devDep             | `"vite-plus": "^1.8.0"` devDep (initially `0.1.19`) |
| `eslint-plugin-turbo` in config-eslint | removed                                             |

## Timing baseline

Cold-run benchmarks were not available pre-migration. Run the following after
deploying to record the new baseline:

```bash
time wp run build 2>&1 | tail -5
time wp run test  2>&1 | tail -5
```

## Rollback recipe

1. `git revert <this-commit-sha>` — restores `turbo.json`, reverts all
   `wp run` → `turbo run` script replacements, and restores `turbo` devDependency.
2. `vp install` — reinstalls turbo.
3. Verify: `wp run build && wp run test`.

No data migrations or database changes; rollback is purely a config revert.

## Accepted trade-offs

- No remote cache equivalent to Turbo remote caching in vite-plus v0.1.x.
  Add Nx remote cache or similar only if cold-start regression is measured.
- Originally migrated on pre-1.0 `v0.1.19`; the workspace now pins `vite-plus: ^1.8.0` in `package.json` and `pnpm-workspace.yaml`.
