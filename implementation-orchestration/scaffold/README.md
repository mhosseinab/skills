# Scaffold — files S0 drops into the target repo

Copy, then replace every `<placeholder>`. Nothing here is usable with placeholders left in it;
`promote-checker` FAILs the whole gate if it finds one in `scripts/promote-check.sh`.

| Source | Destination in repo | Purpose |
|---|---|---|
| `skills/explain/SKILL.md` | `.claude/skills/explain/SKILL.md` | `/explain <path|step>` → `code-explainer` |
| `skills/promote/SKILL.md` | `.claude/skills/promote/SKILL.md` | `/promote [sha]` → brief + doc-truth + promote-check → human go → tag → staging |
| `scripts/promote-check.sh` | `scripts/promote-check.sh` | the mechanical gate, 9 items, PASS/FAIL per item |
| `DEPLOY_DELTAS.md` | `DEPLOY_DELTAS.md` | env-change ledger (typed deltas, staging/prod status) |
| `docs/ARCHITECTURE.md` | `docs/ARCHITECTURE.md` | the map: modules, data flow, invariants, risk areas, how to debug |
| `docs/decisions/ADR-0000-template.md` | `docs/decisions/` | one ADR per plan §4 fork and per worker edge-case decision |
| `docs/briefs/.gitkeep` | `docs/briefs/` | promotion briefs land here |

Also add to the rules doc (CLAUDE.md / AGENTS.md): squash-merge per step (`S<N>: <title>`), tags
`release/<slug>-<n>`, `hotspots:` list, "docs ship only with the code they describe".
