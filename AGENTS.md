<!-- >>> managed by webpresso (operating-contract) -->

# Operating Contract

## Setup after clone

```bash
vp install && wp run setup:agent
```

Run it in every fresh worktree before the first commit; `wp worktree new` hydrates deps itself.

The Webpresso catalog is the source of truth for generated agent surfaces; `wp`
owns the end-user command surface.

- Host CLIs (`codex`, `claude`, `opencode`, `agy`) live on `PATH`; add-on: `wp install oh-my opencode` (`openagent`); WP scopes use `wp update`.
- `wp setup` repairs the managed `.gitignore` block for regenerated surfaces.
- Keep `@webpresso/app-config` as the only local Webpresso config package.
- `.agent/rules/` is authoritative policy: read the rule matching your task.
- Track instruction sources; ignore other generated/runtime surfaces (`.agents/`, `.antigravity/`, `.codex/`, `.gemini/`, `.opencode/`).
- Keep the generated default `AGENTS.md` under 8 KB.

Codex routing instruction surface:
<wp_instruction_surface host="codex" artifact="AGENTS.md" source="wp_routing">
<host_contract>
<native_tool_families>blueprint, quality, pr-workflow, review, session-memory, tool-discovery, worktree, ultragoal</native_tool_families>
<cli_discovery>Core stays in MCP; CLI ops (qa, e2e, rust-check, bench, ultragoal, conversation, agent, coordinator, release-progress, release-readiness, session, delivery, sandbox, gain) run via wp cmd [--json]. Discover: wp help --json or tool_surface(surface='cli', query='...').</cli_discovery>
<stdout_noop>No-op hooks write {} on stdout; durable guidance belongs in AGENTS.md.</stdout_noop>
<lifecycle_notes>
<note>Codex reads repository instruction files for durable guidance.</note>
<note>Unsupported managed lifecycle names are documented in the host capability matrix, not emulated here.</note>
</lifecycle_notes>
<public_support>Public support: first-class Codex instruction artifact.</public_support>
</host_contract>
</wp_instruction_surface>

## Plan

Use blueprints for non-trivial work. Keep specs, tasks, dependencies, checks,
and acceptance criteria current in the local SQLite blueprint store synced via
Platform (`blueprint_save`, `blueprint_transition`, `blueprint_sync`,
or `wp blueprint`). Link PRs with a `Blueprint: <slug>` trailer.

For non-trivial changes, create and start a blueprint before edits. Never edit
`main`. Non-`*.md` PRs need one unless `Blueprint-exempt: <reason>` or Dependabot-only.

Use `wp ultragoal` and `wp worktree`; never use a repo-local launcher as the normal command surface.

Catalog-owned surfaces:

- `.agent/commands/` — slash-command sources
- `.agent/skills/` — generated/projected skills; edit the catalog, not generated copies

## Implement

- Command routing is `wp`, then `vp`, then `bun`; use each only when the prior facade has no equivalent.
- Prefer repo scripts/wrappers over ad-hoc commands.
- Repo hook/tool denial: switch to the named facade/lifecycle; do not retry raw.
- Reuse nearby patterns; apply DRY, SOLID, YAGNI, and KISS.
- No hardcoded relative paths in executable code or config; derive from an explicit absolute anchor.
- Prefer the exact native MCP route when one exists; otherwise use the matching
  `wp` command.
- Legacy-removal work deletes obsolete implementation, prose, fixtures, and
  assertions. Update positive authority and expected-output contracts; do not
  add negative tests or permanent audits for newly added behavior or retired
  tokens. Prefer net deletion across affected implementation, test, and
  instruction files.

Hook invariant: global hooks use the canonical contract; skill hooks never enter
host settings. Bound hot paths; never raise timeouts or hide work asynchronously.

## Verify

Run bounded affected typecheck, lint, format, tests, policy and blueprint checks. Delegate full checks to verified CI; run `wp sync --check` after catalog edits. Fix blockers.

## Communicate

Explain rationale, tradeoffs, and verification. Commit, push and open PRs without asking (`land-policy` § Ship finished work); if a merge queue/bot is configured (Mergify, GitHub, Graphite, Aviator, Trunk, Kodiak, bors), enqueue via its label/command rather than direct merge or auto-merge. Prefill model disclosure, `Review artifact/verdict`, and `wp session-info`, or `Review-skip: SKIP <specific reason>` / `Session-skip: SKIP <reason>`.

<!-- <<< managed by webpresso (operating-contract) -->

<!-- >>> user-owned (repo-customizations) -->

## Repo-specific customizations

Command routing is a hard invariant: prefer `wp`, then `vp`, then `pnpm`.
Use `vp` only when `wp` has no equivalent, and raw `pnpm` only when neither
facade can perform the operation. All documentation, instructions, scripts,
and workflow examples must follow this hierarchy without exception.

### Tech stack addendum

- Cloudflare Workers + Wrangler
- React + Vite
- Vitest
- TypeScript
- Pulumi
- configured secret provider
- Webpresso app (`wp`, blueprints, audits)

### Architecture governance

- Architecture source of truth: `docs/architecture.md`
- Machine-checkable contract: `docs/architecture.contract.json`
- Active blueprints must link both files
- Architecture-changing blueprints must include `## Architecture before` and `## Architecture after`
- Local drift check: `python3 scripts/check_architecture_drift.py`
- Shared target surface once released in `wp`: `wp audit architecture-drift --root .`

<!-- <<< user-owned (repo-customizations) -->

<!-- >>> managed by webpresso (planning-and-release) -->

## Safety boundaries

- Never commit secrets or credentials, or persist secret files (`.env*`, `.dev.vars*`); use `wp secrets doctor`/`wp secrets run` and shared audit surfaces.
- Never commit agent surfaces or hand-edit generated files; edit the catalog in webpresso/app.
- Never push to `main` directly, bypass hooks or verification gates, or treat publishable tarballs as non-public; keep CI green.
- Surface conflicts between this file and deeper repo instructions instead of silently ignoring either.

## Planning and release

- Blueprints: local SQLite store (`~/.webpresso/data/blueprints.sqlite`) synced with Platform (`wp login && wp blueprint sync`); generated planning files live under `.agent/planning/` (contracts, state, notepad, project memory). Update boundary contracts before claiming readiness when ownership, build boundaries, or package consumption changes.
- Releases: Changesets, `patch` by default; never bump versions or publish locally (`wp run changeset:status`).
- Packages: no `../` imports, no `.mjs`, `wp` > `vp` > `bun`, `"type": "module"`.

Full planning, release, package, and safety detail: `.agent/rules/planning-and-release.md`

## Repository map

Authoritative in `package.json#workspaces` and each `package.json#name` (or the generated `monorepo-navigation` skill).

## Tech stack

- Playwright
- React
- TypeScript
- Vitest

<!-- <<< managed by webpresso (planning-and-release) -->

<!-- >>> user-owned (escalation-map) -->

## Escalation map

- Client UI (`apps/client`) — frontend lane owner / UI maintainer
- Workers API (`apps/workers`) — backend lane owner / Workers maintainer
- Infra + deploy (`infra`, Wrangler, Pulumi, configured secret provider) — infrastructure operator
- E2E + Neon branch tooling (`apps/e2e`) — QA / release lane owner
- Agent/runtime surfaces (`.agent`, audits, blueprints, CI guardrails) — repo operator

<!-- <<< user-owned (escalation-map) -->
