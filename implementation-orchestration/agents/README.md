# Subagents shipped with this skill

Twenty-seven Claude Code subagent definitions (`.claude/agents/*.md` format) implementing every
role in `references/harness-loop.md` and `references/promotion.md`. They are **templates**: S0
copies them into the target repo's `.claude/agents/`, replaces every `<placeholder>` with the
repo's real commands and paths, and deletes the ones for areas the repo doesn't have. A workflow
brief names them via `agentType`; an orchestrator dispatches them by name.

Naming follows the *implementer / reviewer* pattern: one implementer per area does the work in
its own worktree; one or more reviewers per area judge it and never fix. The two always-on
reviewers run on every step regardless of area.

## Catalog

| Agent | Role | Dispatched when | Isolation / memory |
|---|---|---|---|
| `step-implementer` | worker | no area implementer fits | worktree |
| `api-implementer` | worker | HTTP/RPC handlers, routes, validation | worktree |
| `schema-implementer` | worker | migrations, backfills, ORM models | worktree |
| `ui-implementer` | worker | web UI, flags, a11y | worktree |
| `mobile-implementer` | worker | Android / iOS | worktree |
| `infra-implementer` | worker | IaC, platform config, env contract, CI, staging, promote tooling | worktree |
| `contracts-implementer` | worker | OpenAPI/proto/GraphQL, shared types, generated clients, fixtures | worktree |
| `fixer` | loop | CHANGES_REQUESTED with MEDIUM/HIGH findings | worktree |
| `rebase-resolver` | loop | rebase conflict; decides resolve vs redo (cap 2) | worktree |
| `integrator` | loop | step PASSED → squash-merge, full verify, ledger, gh issues, step record + main row + log | driver checkout |
| `test-integrity-reviewer` | reviewer, **always-on** | every step | memory: project |
| `spec-conformance-reviewer` | reviewer, **always-on** | every step | memory: project |
| `security-reviewer` | reviewer | auth, crypto, secrets, IO boundary, third-party writes | memory: project, model opus |
| `migration-reviewer` | reviewer | schema/data steps | memory: project, model opus |
| `contract-drift-reviewer` | reviewer | contract / shared-type changes | memory: project |
| `idempotency-concurrency-reviewer` | reviewer | handlers, queues, jobs, webhooks, retries | memory: project |
| `state-integrity-reviewer` | reviewer | state machines, persistence, caches, invariants | memory: project |
| `performance-reviewer` | reviewer | hot paths, data access | memory: project |
| `infra-ops-reviewer` | reviewer | Deploy deltas, env contract, IaC, CI | memory: project |
| `ui-conformance-reviewer` | reviewer | web UI steps | memory: project |
| `platform-reviewer` | reviewer | mobile steps | memory: project |
| `promotion-brief-writer` | promotion | `/promote` — one-page brief from artifacts | fresh |
| `promote-checker` | promotion | `/promote` — runs `scripts/promote-check.sh`, PASS/FAIL per item | driver checkout |
| `doc-truth-checker` | legibility | `/promote` and after doc-editing steps | fresh, read-only |
| `code-explainer` | legibility | `/explain <path\|step>` | read-only |
| `current-state-grounder` | planning | Phase 1–2 fan-out per area (Pattern 1) | read-only |
| `steps-validator` | planning | Phase 3 fan-out per step (Pattern 3) | read-only |

## Install (S0 does this; a human can too)

```bash
mkdir -p .claude/agents
cp <skill>/agents/*.md .claude/agents/          # skip README.md
# then replace placeholders in every file:
#   <slug> <bootstrap cmd> <fast verify cmd> <full verify cmd> <codegen cmd> <scratch db cmd>
#   <e2e method> <flag mechanism> <build cmd> <platform test cmd> <package manager install>
#   <commit convention> <hotspots> <test paths> <rules doc>
grep -rn '<[a-z ]*cmd>\|<slug>\|<hotspots>\|<test paths>' .claude/agents/ && echo "placeholders left"
```

Delete agents for areas the repo lacks (no mobile → drop `mobile-implementer`, `platform-reviewer`).
Keep every always-on reviewer and every loop/promotion agent.

## Conventions the agents assume

- Integration branch `<slug>/main`; step branches `<slug>/S<N>`; squash commits `S<N>: <title>`;
  promotion tags `release/<slug>-<n>`.
- `docs/<slug>-implementation-steps.md` (read-only for workers); progress state in `docs/<slug>-progress.md`
  (main), `docs/progress/<slug>/steps/S<N>.md` (one record per passed step) and
  `docs/progress/<slug>/log.md` — written only in the driver checkout (driver, `integrator`, and `/promote` between runs), one writer
  at a time, never by
  workers, fixers or reviewers;
  `DEPLOY_DELTAS.md`, `docs/ARCHITECTURE.md`, `docs/decisions/`, `docs/briefs/`.
- Reviewer output shape is identical across reviewers (`VERDICT` + severity-tagged findings +
  `Verify re-run` + `E2E observed` + `Not verified`) so a driver or workflow can parse it; ask for it
  as a `schema` in a workflow.
- Severity routing: HIGH/MEDIUM → fix cycle; LOW → `gh issue`, merge, move on; a weakened test is
  always HIGH.
- Frontmatter fields used: `name`, `description`, `tools`, `model`, `isolation: worktree`,
  `memory: project`, `maxTurns`. Reviewer `model: opus` is set only where a cheap reviewer is
  dangerous (security, migrations); change to taste. Subagent worktrees branch from the default
  branch, so every worker's first git command is `git switch -C <slug>/S<N> <slug>/main`.

## Adding an area

Copy the closest implementer/reviewer pair, rename, rewrite only the **lens** section (5–6 bullets
of what this area's failures look like, with the severity each earns). Keep the ritual, rules,
procedure and output shape verbatim — they are what the driver relies on.
