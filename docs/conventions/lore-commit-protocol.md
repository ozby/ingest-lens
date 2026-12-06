---
type: guide
last_updated: "2026-12-06"
---

# Lore Commit Protocol

A **Lore commit** is a commit that encodes an architectural decision,
constraint, or deliberate trade-off directly in the git history. `[lore]` is a
subject marker for commits that capture architectural decisions; Webpresso does
not enforce Lore trailers in `.husky/commit-msg` (squash commits are the
durable review boundary), while `commitlint` validates Conventional Commit
headers via `@commitlint/config-conventional`.

Everyday feature commits can use standard Conventional Commit messages and add
Lore trailers when recording design trade-offs.

## When to use `[lore]`

Use `[lore]` when:

- You are making or reversing a non-trivial design decision
- You explicitly rejected one or more alternatives
- You want future maintainers to understand the confidence level and
  reversibility of a choice

Do **not** use `[lore]` for:

- Routine bug fixes, formatting, dependency bumps, test updates
- Anything already documented in a linked ADR (link to the ADR instead via
  `Related:`)

## Trailer Vocabulary

All trailers follow the `git interpret-trailers` key-colon-space-value
convention. When authoring a Lore commit, include `Confidence:` plus at least one
of `Constraint:`, `Rejected:`, or `Directive:`.

### Recommended for Lore commits

| Trailer                           | Description                                                  |
| --------------------------------- | ------------------------------------------------------------ |
| `Confidence: <low\|medium\|high>` | How certain the author is that this is the right call today. |

### Constraint / Alternatives / Direction

| Trailer                              | Description                                                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `Constraint: <text>`                 | A hard boundary that forced or heavily shaped this decision (e.g., "must run on Cloudflare Workers, no native Node APIs").                     |
| `Rejected: <alternative> — <reason>` | An alternative that was seriously considered but rejected. Repeat the trailer for multiple alternatives.                                       |
| `Directive: <text>`                  | A forward-looking rule that this commit establishes (e.g., "all delivery attempts must be signed; unsigned delivery is not a valid fallback"). |

### Risk / Reversibility

| Trailer                                     | Description                                          |
| ------------------------------------------- | ---------------------------------------------------- |
| `Scope-risk: <low\|medium\|high>`           | Blast radius if this turns out to be wrong.          |
| `Reversibility: <easy\|hard\|irreversible>` | How painful it would be to undo this decision later. |

### Test evidence

| Trailer                     | Description                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Tested: <description>`     | What was verified before this commit landed (e.g., "integration test suite green, manual smoke on staging"). |
| `Not-tested: <description>` | Known gaps — what was NOT verified. Honest > silent.                                                         |

### Cross-references

| Trailer                      | Description                                                            |
| ---------------------------- | ---------------------------------------------------------------------- |
| `Related: ADR-NNNN`          | Links to an Architecture Decision Record. Use the `docs/adrs/` number. |
| `Related: <issue or PR URL>` | Links to a GitHub issue or PR for further context.                     |

## Worked Example

```
feat(delivery): sign every delivery attempt, not just first [lore]

Previously the dispatcher only signed the originating event payload once and
forwarded the same HMAC to all retry attempts. This meant the subscriber
could not distinguish a first delivery from a retry by verifying the
signature against the attempt-specific nonce.

Constraint: Consumers must be able to verify event origin without a shared PKI.
Rejected: Payload encryption (AES-GCM) — adds key-management overhead for
  consumers who only need origin assurance, not confidentiality.
Rejected: Sign once, embed nonce in headers — nonce is not part of the signed
  payload so a MITM can replay the original signature with a swapped body.
Directive: Every delivery attempt carries an independently computed HMAC over
  (payload + attempt-id + subscription-secret); unsigned delivery is not a
  valid fallback.
Confidence: high
Scope-risk: medium
Reversibility: hard
Tested: worker signing unit suite green (apps/workers/src/consumers/webhookSigning.test.ts)
Not-tested: replay-attack scenario under network partition
Related: ADR-0001
```

## Hook and validator behavior

- `commitlint.config.ts` extends `@commitlint/config-conventional` and validates
  Conventional Commit headers.
- `.husky/commit-msg` explicitly notes: "Webpresso does not enforce Lore trailers
  here; squash commits are the durable review boundary." Lore trailers remain a
  recommended convention for non-trivial decision commits, not a hook gate.
