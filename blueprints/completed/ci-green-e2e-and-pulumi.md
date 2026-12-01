---
type: blueprint
title: Green GitHub CI e2e runner and Pulumi deploy bootstrap
status: completed
complexity: XS
created: "2026-12-01"
last_updated: "2026-12-01"
progress: "100% — completed on 2026-12-01 after pinning CI e2e to ubuntu-24.04, installing Pulumi in preview/production deploy workflows, and verifying workflow pins and deploy-lane contract tests."
owner: ozby
depends_on: []
tags:
  - ci
  - e2e
  - pulumi
---

# Green GitHub CI e2e runner and Pulumi deploy bootstrap

**Goal:** Resolve the two CI runner issues blocking `e2e` and `Deploy preview (PR)` (`ubuntu-latest` resolving to `ubuntu26.04-x64` with Playwright 1.60.0, and missing `pulumi` CLI in the `webpresso/github-actions` deploy runners).

## Architecture governance

- [`docs/architecture.md`](../../docs/architecture.md)
- [`docs/architecture.contract.json`](../../docs/architecture.contract.json)

## Architecture before

- `.github/workflows/ci.yml` `e2e` job ran on `ubuntu-latest` (Ubuntu 26.04), failing `playwright install --with-deps chromium`.
- `.github/workflows/ci.yml`, `deploy-preview.yml`, and `release.yml` invoked `infra/src/deploy/deploy-*.ts` inside `webpresso/github-actions` without installing `pulumi` in `$PATH`.

## Architecture after

- `.github/workflows/ci.yml` `e2e` job runs on `ubuntu-24.04` (supported by Playwright 1.60.0).
- `.github/workflows/ci.yml`, `deploy-preview.yml`, and `release.yml` install `pulumi` into `$HOME/.pulumi/bin` and export it to `$GITHUB_PATH` during `install_command`.

## Tasks

#### Task 1.1: Pin CI e2e runner to ubuntu-24.04 and install Pulumi in deploy workflows

**Status:** done
**Wave:** 0
**Lane:** ci
**Files:**

- `.github/workflows/ci.yml`
- `.github/workflows/deploy-preview.yml`
- `.github/workflows/release.yml`
- `blueprints/completed/ci-green-e2e-and-pulumi.md`

**Acceptance:**

- [x] `node scripts/check-workflow-action-pins.ts`, `vp check`, `python3 scripts/check_architecture_drift.py`, `bun test src/deploy-lane-contract.test.ts test/secrets-config-contract.test.ts`, and `wp audit` checks pass.
- [x] GitHub CI `wp-check`, `e2e`, `Deploy preview (PR)`, `architecture-drift`, and `Security scan` pass.
