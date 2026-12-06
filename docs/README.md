---
type: docs-index
last_updated: "2026-12-06"
---

# Documentation

Cross-cutting repository documentation lives under `docs/`. Package- and
app-specific material lives in the owning workspace's `README.md`. Implementation
plans live under `blueprints/`.

## Structure

```text
docs/
├── adrs/                    # architecture decision records (and ADR index)
├── ai/                      # AI payload-mapper dataset and eval design
├── conventions/             # commit and repository conventions
├── decisions/               # Cloudflare Workers runtime decisions (001–006)
├── guides/                  # how-to guides and traceability
├── migrations/              # migration notes for tooling/infra changes
├── project/                 # reviewer guide, roadmap, project records
├── research/                # audits, evaluations, and research notes
├── runbooks/                # operational and deploy playbooks
├── secrets/                 # how to access secrets; never the secrets themselves
├── architecture.md          # system architecture overview
├── architecture.contract.json
├── delivery-guarantees.md   # delivery semantics and retry/DLQ contract
├── lab-architecture.md      # Consistency Lab architecture
├── scale-considerations.md  # scaling characteristics and limits
├── system-architecture.md   # end-to-end system view
└── README.md
```

## Placement rules

| Content                                                   | Correct location                             |
| --------------------------------------------------------- | -------------------------------------------- |
| Architecture decision records                             | `docs/adrs/` (or `docs/decisions/` for CF)   |
| AI intake dataset and evaluation design                   | `docs/ai/`                                   |
| Commit and repository conventions                         | `docs/conventions/`                          |
| How-to guides, traceability, and demos                    | `docs/guides/`                               |
| Tooling/infra migration notes                             | `docs/migrations/`                           |
| Project execution status and reviewer orientation         | `docs/project/`                              |
| Audits, evaluations, and architecture research            | `docs/research/`                             |
| On-call procedures and deploy playbooks                   | `docs/runbooks/`                             |
| Secret-provider usage contracts (never secret values)     | `docs/secrets/`                              |
| System architecture and runtime invariants                | `docs/*.md` (`type: system`)                 |
| Local agent/runtime surfaces (generated, never committed) | local dotdirs like `.agent/`, `.agents/`     |
| Package-specific behavior                                 | `packages/<name>/README.md`                  |
| App- or worker-specific behavior                          | `apps/<name>/README.md`                      |
| Implementation plans                                      | `blueprints/<lifecycle>/<slug>/_overview.md` |

## Strict rules

1. Every `.md` under `docs/` has frontmatter with `type` and `last_updated`.
2. Allowed `type` values: `guide`, `system`, `research`, `runbook`, `postmortem`, `adr`, `migration`, `template`, `docs-index`.
3. `type` must match the document category (`adrs/`, `decisions/` -> `adr`; `ai/`, `research/` -> `research`; `conventions/`, `guides/`, `project/` -> `guide`; `runbooks/`, `secrets/` -> `runbook`; `migrations/` -> `migration`).
4. File names are lowercase kebab-case (except existing uppercase index/guide names).
5. No duplicate sources of truth. Link, don't copy.
6. Package- and app-specific behavior lives in the owning `README.md`, not here.
7. When describing capabilities, label truth state explicitly: **shipped**, **partial**, **aspirational**.
8. Docs that depend on another doc's path must survive a rename. Use workspace-relative references, not absolute filesystem paths.

## Frontmatter template

```yaml
---
type: guide | system | research | runbook | postmortem | adr | migration | template
last_updated: "YYYY-MM-DD"
---
```

Generic templates are setup-owned by Webpresso and can be materialized by `wp setup`.

## Linting

Current repo-owned docs checks are:

- **Vite+ formatter** — `wp run format:check` runs `vp fmt --check` for markdown and code formatting.
- **Frontmatter check** — `wp run docs:check` runs `wp audit docs-frontmatter` to enforce rules 1–3 above.

## Runbooks

- [`./runbooks/consistency-lab.md`](./runbooks/consistency-lab.md) — Consistency Lab incident playbooks (high cost, heartbeat failures, wrong run numbers).
- [`./runbooks/dev-deploy.md`](./runbooks/dev-deploy.md) — full and client-only `dev` environment deployment.
- [`./runbooks/deploy-rollback.md`](./runbooks/deploy-rollback.md) — rolling back `dev` API and client Workers.
- [`./secrets/doppler.md`](./secrets/doppler.md) — consumer-facing secret-provider contract (`wp secrets`).

## Key entry points

- [`../AGENTS.md`](../AGENTS.md) — top-level operating contract.
- [`../README.md`](../README.md) — project README.
- [`./project/REVIEWER-GUIDE.md`](./project/REVIEWER-GUIDE.md) — fastest repo orientation path.
- [`./guides/claim-e2e-traceability.md`](./guides/claim-e2e-traceability.md) — shipped reviewer-facing claims mapped to executable E2E proof.
- [`./project/README.md`](./project/README.md) — project-state and execution records.
- [`./adrs/README.md`](./adrs/README.md) — index of ADRs (`docs/adrs/`) and Cloudflare Workers decisions (`docs/decisions/`).
- [`../blueprints/README.md`](../blueprints/README.md) — implementation plan index and lifecycle.
- [`./architecture.md`](./architecture.md) — architecture overview and runtime invariants.
- [`./system-architecture.md`](./system-architecture.md) — end-to-end system view.
- [`./guides/`](./guides/) — patterns and how-tos.
