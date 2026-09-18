# Template — `<slug>-progress.md` (durable state)

The driver's memory (SKILL.md Phase 5). It exists so a context compaction, a crashed run, or a fresh
session never loses the place: state lives in this file, **never** in a transcript. It is also the
handoff artifact between the initializer (the planning session) and every worker session after it.

**How to use:** seed this at SETUP with every step `pending`, write the row + a Log line **before**
anything that could lose context, and read it first on every start/resume (the session-start
ritual in `harness-loop.md` §1). Both drivers use it — the orchestrator writes it inline, the
workflow has a subagent append to it after each merged step.

**Markdown vs JSON.** Keep the human-readable table below. If workers keep "tidying" it, or you want
a script to gate on it, add a companion `<slug>-progress.json` (`{"steps":[{"id":"S1",
"status":"pending","attempts":0,"sha":null,"evidence":null}]}`) and make the JSON the value the
driver keys on — models are less likely to edit JSON casually. One of the two is authoritative;
say which in the header.

---

```markdown
# <Change title> — Orchestration Progress

**Durable state for the driver.** On start/resume, RUN THE SESSION-START RITUAL (pwd → bootstrap
`<cmd>` → `git log --oneline -15` → read this file → fast verify `<cmd>` green) before acting.
Source script: `<slug>-implementation-steps.md` (S0..S<n>, read-only).
Worktree: `<path>` · Integration branch: `<slug>/main` · Initial commit: `<sha>`
Review routing: <diff-type → reviewer mapping you confirmed at SETUP, or "fresh reviewer subagent +
contract">.
Authoritative status: this table <or `<slug>-progress.json`>.

## Rules and budgets in force
- Respect the dependency graph: start a step only when its prerequisites are `passed`; run
  independent steps (disjoint file sets, no edge) in parallel; never let two steps edit the same file
  concurrently.
- One step per fresh worker; the reviewer re-runs Verify; a row is `passed` only with evidence cited.
- Existing tests, the steps doc, and Verify blocks are read-only. No stubs.
- Budget: 4 review cycles per step; at most 2 more when cycles show measurable progress (log each
  extension + reason); stuck → stop and give the human the fix-vs-move-on trade-off. Run turn
  budget: <N> (`/goal … or stop after N turns`).
- Severity routing: HIGH/MEDIUM findings → fix cycle. LOW findings → `gh issue create --label
  "<slug>,low"` (URL in the Note) and move on; if `gh` is unavailable, list them under Deferred
  issues below. A weakened/skipped test is always HIGH.
- STOP before destructive steps and human-sign-off steps; require an explicit "go".
  <Name them: "S<k> = human sign-off. S<k+1> = DESTRUCTIVE (deletes …) — require go.">
- Never auto-run paid/live operations (a deploy, a production migration, a paid eval, secret
  rotation). Promotion (`/promote`) is human-triggered and `promote-check`-gated.
- Window cap: pause at unapplied deploy deltas ≥ <3> or unpromoted steps ≥ <8>; propose a
  delta-free promotion instead of idling; never raise the cap. Hotspots: <list or "see steps doc">.

## ⚠️ Deferred verification gate (run before the sign-off / destructive steps)
> Steps whose Verify needs live infra, a deploy, paid calls, or a production migration can't be fully
> run in an offline loop. List them here so they're not forgotten — they prove the change WORKS
> end-to-end, not just that the code compiles.
- S<k>: <command/scenario that needs live infra>.
- S<k>: <the validation that proves the behavior on real data/load>.
- S<k>: <the paid/quality gate — run AFTER the relevant steps land>.

## Status table

| Step | Title | Status | Attempts | Branch | Commit SHA | Note (evidence · CARRY-FORWARD · why blocked) |
|------|-------|--------|----------|--------|-----------|------|
| S0 | Harness: bootstrap, tripwire, branch | pending | 0 | — | — | |
| S1 | <title> | pending | 0 | — | — | |
| S2 | <title> | pending | 0 | — | — | |
| …  | … | pending | 0 | — | — | |

> Status values: pending | in_progress | passed | blocked. A `passed` Note cites its evidence
> (test count, tripwire result, e2e observation, reviewer + cycles). CARRY-FORWARD = a constraint
> a downstream step must honor. A `blocked` Note states the reason and the question for the human.

## Dependency graph
\```
<paste the graph from the steps doc>
\```

## Promotions
> One row per tag. `promote-check` result links, staging run id, prod deploy time. The ledger of
> env changes is `DEPLOY_DELTAS.md`; this table is the release history.

| Tag | SHA | Steps included | promote-check | Staging run | Prod | Brief |
|---|---|---|---|---|---|---|
| release/<slug>-1 | <sha> | S0–S4 | 9/9 PASS | <run id / smoke result> | <date> | <path> |

## Deferred issues
> LOW findings filed and moved past (issue URL, or the finding itself when `gh` is unavailable),
> plus anything the human chose to "move on" from. The cleanup step sweeps this list.
- S<k>: <finding> — <gh issue URL | "no gh: <file:line, problem, fix>">.

## Failed approaches
> One line each: step, what was tried, why it failed. Fresh workers read this so they don't repeat it.
- S<k> attempt 1: <approach> — failed because <reason>.

## Learnings
> Repo facts discovered the hard way (a flaky test, a hidden codegen, an env var, a slow suite).
> Permanent ones move to the rules doc in the cleanup step. Include the harness audit
> (`harness-loop.md` §10) after the first segment.
- <date>: <learning>.

## Log
> Append-only. One line per state change: what passed/blocked, merge SHA, evidence, what's next.
- <date>: SETUP done. Worktree + integration branch created, progress seeded, initial commit <sha>. Next: S0.
- <date>: S0 PASSED (1 cycle, <reviewer>). init.sh ok in fresh worktree; tripwire baseline 17. Merged <sha> → <slug>/main. Next: S1, S4 (parallel; depend S0 ✓).
- <date>: S1 attempt 1 CHANGES_REQUESTED (2 issues: read.ts:42 null path; test asserts stub). Fixer dispatched.
- <date>: S1 PASSED (verdict PASS_WITH_ISSUES, 2 cycles). `pytest -q tests/orders` 14 passed; tripwire 17→17. 1 LOW filed: <gh url>. Merged <sha>. CARRY-FORWARD → S4: callers must handle NULL status until S6.
```

---

## Why the table columns are what they are

| Column | Pulls its weight by… |
|---|---|
| Status | the driver's gate: a step runs only when its deps are `passed` |
| Attempts | surfaces a thrashing step before it hits the 4-cycle budget (extensions logged) |
| Branch | where the work is, for a re-review or a discard |
| Commit SHA | the merge point on the integration branch — the audit trail and the rollback unit |
| Note | the **evidence** that justifies `passed`, plus **CARRY-FORWARD** constraints between steps (the thing a downstream step must not assume), which is where multi-step changes silently break |

## The patterns that make this durable

- **State in the file, not the transcript.** After every step the driver writes the row and a Log
  line, then compacts (or ends). A crashed or compacted session resumes by reading this file —
  nothing is lost. Write *before* compaction, never after.
- **Evidence, not claims.** "passed" without a citation is not a valid row; the reviewer's re-run
  is what gets cited, not the worker's paste.
- **CARRY-FORWARD notes.** When a step establishes a constraint a later step must honor (an edge
  case, a "caller must flush/commit", a "still validate these inputs"), record it in the Note column
  and repeat it in the dependent step's Log line. These are what keep a long chain of steps coherent.
- **Failed approaches.** A fresh worker has no memory of the last attempt; this section is that
  memory. It also tells the human when a step is thrashing on the same idea.
- **The initial commit.** Seeding progress and committing the four docs before S0 gives every
  later session a known-good SHA to diff against and to reset to.
