# Architecture map — <repo>

The map, not the manual. Maintained by the loop; every edit ships in the same commit as the code
it describes; `doc-truth-checker` samples claims against code at every promotion. If this file and
the code disagree, the code is right and this file is a bug.

## Modules and boundaries
| Module | Owns | Must not import | Entry points |
|---|---|---|---|
| `<path>` | <responsibility> | <modules> | `<file:symbol>` |

## Data flow (the 3–5 flows that matter)
1. <Request/event> → `<file:fn>` → `<file:fn>` → <store>. Idempotency: <how>. Failure: <what happens>.

## Invariants (each enforced somewhere — name where)
- <invariant> — enforced by `<test or runtime check, file:line>`.

## Risk areas (where a change needs a flagged review)
- <schema / auth / money / third-party writes / deletes> — `<paths>`.

## How to debug at 02:00
- Entry point: `<file>`. First log line to grep: `<pattern>`. First query/command: `<cmd>`.
- Staging: `<url / how to reach>`. Rollback: previous `release/<slug>-*` tag + `down` where needed.

## Decisions
See `docs/decisions/` — one ADR per plan §4 fork and per worker edge-case decision.
