# Contributing to IngestLens

Thanks for your interest. IngestLens runs on Cloudflare Workers and uses
[vite-plus](https://github.com/webpresso) (`vp`) as its workspace runner, with
`wp secrets run` (secret-provider-wrapped) for secret injection. There are **no `.env`
files** — never add one.

## Prerequisites

- Node `>=24`
- the repo package manager through `vp install`
- Bun (used by the repo's scripts)
- `vp`, plus the global `wp` CLI from the Webpresso app

`wp` is installed globally, not as a repo dependency. Run `wp ...` directly.

## Setup

```bash
vp install
```

This repo no longer materializes project-local Claude/Codex/OpenCode host
surfaces. If shared tooling drifts, diagnose with the relevant `wp audit ...`
command rather than reintroducing repo-local host scaffolding.

Start the dev server (secrets injected) or offline:

```bash
wp run dev           # injects preview secrets via wp secrets run
wp run dev:offline   # offline (no secret injection)
```

## Verify before you open a PR

Run the fast contributor check locally — it needs no secrets:

```bash
wp run lint          # oxlint + per-package lint
wp run check-types   # tsc, no type errors
wp run test          # vitest suites
```

The full maintainer check mirrors CI. Some steps require secrets or a Neon E2E
branch and are **maintainer-only**:

```bash
vp check                          # aggregate lint + types + format
wp run build                      # all packages build
wp audit docs-frontmatter         # docs:check
wp audit blueprint-lifecycle      # blueprints:check
wp e2e --suite foundation         # maintainer-only; needs a Neon E2E branch (or --suite full)
```

## Planned work goes through blueprints

Non-trivial work is tracked as blueprints under `blueprints/`. The blueprint
lifecycle is gated by `wp audit blueprint-lifecycle`. Do not
hand-edit generated agent surfaces (`.agent/`, `.cursor/`,
`catalog/`, `agent-rules/`, `agent-skills/`,
`blueprints/` runtime files) — those are kept in sync by the `wp`
symlinker.

## Branch and commit conventions

- Branch off `main`; never commit directly to `main`.
- Commit subjects follow Conventional Commits (`feat(delivery): ...`,
  `fix(ci): ...`, `docs(blueprints): ...`), validated by `commitlint`
  (`@commitlint/config-conventional`).
- `.husky/commit-msg` notes that Webpresso does not enforce Lore trailers here;
  squash commits are the durable review boundary. Optional decision and
  verification trailers follow the
  [Lore Commit Protocol](docs/conventions/lore-commit-protocol.md).

Example commit with optional trailers:

```
<type>(<scope>): <subject>

<body explaining the decision>

Verified:
- <command or check that was run, e.g. wp test --files ...>
- <command or check>

Co-Authored-By: <Name> <email>
```

## Pull request expectations

- Keep PRs focused on one change.
- The fast contributor check must pass locally before review.
- Describe the change and link any relevant blueprint or ADR.
- For behavior changes, include or update the proving test (prefer an E2E
  journey under `apps/e2e/journeys/` for user-facing flows).
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities — do **not** open
  a public issue or PR for a security report.

By contributing you agree that your contributions are licensed under the
project's [MIT License](LICENSE).
