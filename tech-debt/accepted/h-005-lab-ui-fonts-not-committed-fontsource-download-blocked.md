---
type: tech-debt
status: accepted
severity: low
category: documentation
review_cadence: quarterly
last_reviewed: "2026-12-02"
created: "2026-04-25"
linked_blueprints: []
affected_modules:
  - apps/lab
---

# Lab UI fonts not committed — fontsource download blocked

## Problem

Bundled Fontsource webfont binaries are not committed in `apps/lab`, so the experimental Consistency Lab UI relies on local system font stacks when offline or in network-restricted environments.

## Mitigation

`apps/lab` is scoped as an experimental/unit-tested harness rather than the main product UI (`apps/client`), and CSS font stacks fall back cleanly to system fonts without blocking builds or tests.

## When to close

Close once self-hosted WOFF2 font assets or approved `@fontsource/*` packages are bundled in `apps/lab` (or if `apps/lab` UI assets are retired).
