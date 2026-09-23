# Template — `<slug>-workflow.md` (driver A: Claude Code dynamic workflow)

The **driver** deliverable when you picked a dynamic workflow (SKILL.md Phase 4, decision-tree
branch 3). It explains how to execute the plan + steps as one or more Claude Code dynamic workflows,
implementing the loop contract in `harness-loop.md`. Dynamic workflows are available on all paid
plans (on Pro, switch them on from the *Dynamic workflows* row in `/config`), with API access, and
on Bedrock / Google Cloud Agent Platform / Microsoft Foundry.

You describe the orchestration as a **brief**; Claude writes the script, shows you the planned
phases to approve, runs it in the background, and lets you save it to `.claude/workflows/` as a
rerunnable `/<name>` command. The saved script is plain JavaScript you *can* read and edit (load
`/workflow-authoring` first, v2.1.248+), commit with the repo, or distribute in a plugin's
`workflows/` directory — so a segment workflow that works becomes a versioned, reusable artifact,
not a one-off.

**Placeholders to fill before this doc is usable:** `<slug>`, the segment boundaries (Step 1), the
integration branch name, the bootstrap + fast/full verify commands, the per-area reviewer checklist
(Step 2), and the allow-rules list (Step 3).

> Why a workflow fits: "a workflow moves the plan into code" — the loop, branching, and intermediate
> results live in the script, so the session's context holds only the final answer; and it can
> "have independent agents adversarially review each other's findings before they're reported".
> That is exactly the worker→reviewer→fix loop. Source: https://code.claude.com/docs/en/workflows

## The constraints that shape the run

Documented runtime behavior (verify against the docs page if your version differs):

- **No mid-run user input** — "Only agent permission prompts can pause a run. For sign-off between
  stages, run each stage as its own workflow."
- **No direct filesystem or shell access from the script** — "Agents read, write, and run commands.
  The script coordinates the agents." No `import()` either.
- **Up to 16 concurrent agents** (fewer on CPU-limited machines/containers), **1,000 agents per
  run**, **4,096 items per `parallel()`/`pipeline()` call**.
- **Deterministic replay:** `Date.now()`, `Math.random()`, and `new Date()` throw inside the script
  so a relaunch replays the same `agent()` calls — pass a timestamp/seed via `args`.
- **An `agent()` call resolves to `null`** if stopped or on an unrecoverable API error;
  `pipeline()` keeps the `null` — filter it and treat it as a failed step, never as passed.

So:

- **Every human-sign-off and every destructive/irreversible step is a WORKFLOW BOUNDARY, not an
  in-run stop.** Split the step list into segments at the gates; each segment is one run; you review
  the result + the progress main file, then *manually launch* the next segment.
- **Nothing irreversible runs inside an unattended segment.** Deletes, decommissions, secret
  rotation, a production migration, a deploy, a paid eval — each is its own explicitly-launched,
  single-purpose run (or a manual command), never a step a loop crosses on its own.
- **All state changes go through subagents**: the worker runs Verify, the reviewer re-runs it, a
  *non-isolated* `integrator` in the driver checkout writes the progress files — as a merge, or in
  record mode for dispatches, fix cycles and blocks. Every integrator call goes through ONE serialized
  lane in the script (`let lane = Promise.resolve(); const inLane = f => (lane = lane.then(f, f));`),
  so two writers never touch the checkout at once. Workers never write them. The script only
  sequences.

## Step 1 — Partition the steps into segments at the gates

Take the dependency graph from `<slug>-implementation-steps.md` and cut it at every:

- human-sign-off step (validation / dogfood / load test),
- destructive step (deletes, decommission, secret rotation, prod data migration),
- paid or live operation that needs explicit authorization (a deploy, a paid eval).

Each contiguous run of auto-runnable steps **between** gates is one segment → one workflow.

```
Steps:   S0 S1 S2 S3 S4 S5 │ S6(sign-off) │ S7(destructive) │ S8(flip)
Segments:└── workflow 1 ────┘   (human go)    (human go)         workflow 2
```

Workflow 1 builds + lands S0–S5 and **ends before** the sign-off. You read its report and the
progress main file, give the go, run the validation (itself a small workflow or manual), then launch the
decommission as its own approved run, and so on.

## Step 2 — Launch a segment with a brief (Claude writes the script)

For each segment, start a workflow by pasting a brief after the `ultracode:` keyword — or just ask
in your own words ("use a workflow to…"). The keyword only counts when *you* type it (not from
`-p`, a scheduled prompt, or a relayed PR comment). Approve the planned phases (`View raw script`
or `Ctrl+G` to read it; `Tab` to adjust the brief); watch with `/workflows`. When a run does what
you want, save it (`/workflows` → select the run → `s` → `.claude/workflows/` for the repo, or
`~/.claude/workflows/` for just you) so it becomes `/<slug>-seg1` for reruns, parameterized by
`args`.

A good segment brief tells the runtime to:

1. Read `<slug>-implementation-steps.md`, `<slug>-plan.md` §4, `<slug>-progress.md`, and the repo's
   rules doc. Use the **session-start ritual** from `harness-loop.md` §1 in every worker/reviewer
   prompt: `pwd`, bootstrap `<cmd>`, `git log --oneline -15`, read the progress main file +
   `tail -n 30 docs/progress/<slug>/log.md`, fast verify green. **Reconcile first:** before
   dispatching anything, one non-isolated agent (in the lane) reads the main file and
   `git log --grep '^S'` and returns `{passed, blocked, mergedWithoutRecord}` as a `schema`; a step
   in `mergedWithoutRecord` goes straight to the integrator's resume path. The reconcile agent
   first discards uncommitted edits to the progress files and `DEPLOY_DELTAS.md` (a crash
   mid-write; real state is always committed). Put the relaunch number from `args` in its prompt so
   replay can't hand back a cached result from an earlier run — that also reruns every agent after
   it, which is fine because steps already `passed` are skipped. The script keys eligibility on
   that result.
2. Drive the segment's steps as a **DAG** using the dependency graph — **respect the sequence, but
   exploit parallelism**:
   - A step is **eligible** once all its dependency-graph prerequisites are `passed` in the
     progress main file (re-read it; don't trust a script variable across relaunches).
   - Run **eligible steps with disjoint file sets in parallel**, each in its own worktree
     (`isolation: 'worktree'`) whose first command is `git switch -C <slug>/S<N> <slug>/main`
     (worktrees don't branch from the integration branch on their own), up to the runtime's
     concurrency cap — independent tracks should overlap, not wait. This is where a workflow beats
     a serial orchestrator.
   - **Serialize** steps joined by a dependency edge, and any two steps that touch the **same files**
     (concurrent edits to one file collide on the integration branch — even if the graph leaves them
     unordered, file overlap forces a sequence).
   - Each step runs the full loop below and merges on PASS before its dependents become eligible.

   Per step, the workflow spawns:
   - **Worker subagent** — the area implementer (`agentType`: `api-implementer`,
     `schema-implementer`, `ui-implementer`, `mobile-implementer`, `infra-implementer`,
     `contracts-implementer`, else `step-implementer`) under the worker contract
     (`harness-loop.md` §2): implement ONLY this step, restate the project rules it touches, no
     edits to tests/steps doc, no stubs, run any codegen trigger, **run the step's fast Verify and
     paste the actual output**, commit on a per-step branch, return its report (Verify output,
     Deploy delta, `Decision:` lines, failed approaches, `Learning:` lines) — never edit the
     progress files — stop.
   - **Reviewer subagent** — the reviewer contract (§3): **re-run Verify**, read the test diff
     first, review against the checklist. Name the reviewer agents per diff area in the brief
     (the script passes them as `agentType`): always `test-integrity-reviewer` +
     `spec-conformance-reviewer`, plus the area reviewer(s) S0 installed (`migration-reviewer`,
     `security-reviewer`, `contract-drift-reviewer`, `idempotency-concurrency-reviewer`,
     `state-integrity-reviewer`, `performance-reviewer`, `infra-ops-reviewer`,
     `ui-conformance-reviewer`, `platform-reviewer`); inline the contract only when none exist. Return `VERDICT: PASS | PASS_WITH_ISSUES | CHANGES_REQUESTED` +
     numbered `[HIGH|MEDIUM|LOW] file:line` findings; never fix. For high-stakes steps, use the
     **3-vote consensus** review in `workflow-patterns.md` (Pattern 4). Ask for a structured
     result (`schema: {verdict, findings:[{severity,file,line,problem,fix}]}`) so the script
     branches on `verdict` and `severity`, not on prose.
   - **Fix loop** — only MEDIUM/HIGH findings trigger it: a fresh subagent addresses them, re-runs
     Verify, re-reviews. Budget 4 cycles; the script may grant at most 2 more when the finding
     count/severity dropped in the last two cycles (log the extension). LOW-only findings never
     cost a cycle: the step proceeds to merge and the integrator files them there (`gh issue create
     --label "<slug>,low"`, or under "Deferred" in the step record when `gh` is unavailable). Out of budget with no progress → mark the step `blocked` with the stuck trade-off
     (remaining findings, what stays broken, who it blocks, fix-vs-move-on recommendation) written
     into the step's *Open work* entry in the main file + a log entry (integrator, record mode,
     through the lane), and let the *segment finish its other independent steps* before
     stopping — don't cancel unrelated work; the human decides on the next launch.
   - On PASS, a *non-isolated* `integrator` agent (the session's checkout, which stays on
     `<slug>/main`) rebases the step branch (conflict → `rebase-resolver`: resolve or redo the step,
     cap 2), regenerates lockfiles/generated files, runs the **full** verify, **squash-merges** as
     `S<N>: <title>`, appends the Deploy delta to `DEPLOY_DELTAS.md`, and **writes the step record
     `docs/progress/<slug>/steps/S<N>.md`, sets the main row (passed, SHA, record link), moves the
     step's Open-work entry and CARRY-FORWARD, and appends a log entry** — in one commit. Merges are serialized — one at a
     time; hotspot steps are dispatched one at a time. A red full suite aborts the merge and sends the
     step back to the fix loop as CHANGES_REQUESTED (it counts against the budget).
   - **Window cap:** before dispatching each step, count unapplied deltas and unpromoted steps;
     at ≥ 3 / ≥ 8 stop dispatching, finish in-flight steps, and end the segment with a summary
     that names a delta-free promotion if one exists. The script never tags or deploys.
3. Stop at the segment's last step and surface a summary: rows passed/blocked, SHAs + record
   links, deltas pending, deferred gates due, Learnings to record. **Do not cross into the next (gated)
   segment.** Promotion (`/promote`: brief → doc-truth → `promote-check` → tag → staging) is a
   separate, human-launched run or skill, never part of an execution segment.

This is the adversarial worker/reviewer pattern the workflow runtime is built for — the loop, the
severity routing, the 4(+2)-cycle budget, and the merge all live in the script Claude writes
from this brief.

## Step 3 — Honor the runtime's behavior and limits

| Documented behavior | What to do |
|---|---|
| **No mid-run user input** | Gates = segment boundaries (Step 1). Never await a human inside a run. |
| **Script has no FS/shell** | All edits/builds/tests/commits/`git` happen **inside subagents** — the worker runs Verify, the reviewer re-runs it, the non-isolated integrator writes the progress files, one call at a time through the lane. |
| **Subagents use your permission rules; prompts pause the run** | **Pre-add** the commands subagents need (bootstrap, test, build, lint, `git`, any CLI) to `permissions.allow` before a long run; use auto mode where allowed. A `Workflow` / `Workflow(<name>)` allow rule lets `claude -p` / SDK launches start unprompted. |
| **≤16 concurrent agents (fewer on small CPUs), ≤1,000 per run, ≤4,096 items per call** | **Parallelize independent steps** (disjoint files, no edge) per the graph; serialize dependent or file-sharing steps. Each step spawns a reviewer (+ up to 3 fixers) that count toward the cap — keep effective fan-out well under 16. |
| **Size guideline** (`/config workflowSizeGuideline`: `small` <5, `medium` <15 (default), `large` <50 agents; advice, not a cap) | Set `large` for a wide segment; a `Large workflow` warning (>25 agents or >1.5M projected tokens) is your cue to check the plan, not a limiter. |
| **`agent()` → `null` on stop/error** | Treat as a failed step: mark `blocked`, don't merge, don't count as passed. |
| **Replay semantics** — completed agents return cached results; the first agent whose prompt differs, and every agent after it, reruns; a failed agent and everything after it reruns | Keep the progress main file authoritative: every relaunch starts with the reconcile agent and skips a step already `passed` on `<slug>/main`. Pass a run id/timestamp via `args`, never `Date.now()`. |
| **Resume:** in-session via `/workflows` → `p`; backgrounding the session carries the run; `claude --resume` can replay saved results when you ask to relaunch; a fresh session starts over | `<slug>-progress.md` (+ step records + log) is the **cross-session** truth (a subagent updates it each step). A relaunched run reconciles against it first. |
| **Prompt-cache fan-out** — agents with the same model, effort, agent type, tools, output schema, and working directory share the first agent's cached tools-and-system prefix (up to 5 s stagger) | Use one model/effort/`agentType`/`schema` per role so same-role agents share the prefix; expect no sharing across worktree-isolated workers (different working directories). `subagentPromptCacheTtl: 1h` still helps within each agent on a long run. |
| **Cost scales with subagent count** | Gauge spend on a 2–3-step segment first. `/workflows` shows per-agent tokens; `x` stops without losing completed work. Name a smaller model for light reviewers in the brief; keep the integrator at the default — it writes the evidence record. |

## Step 4 — Inputs via `args`

A saved segment workflow can take `args` (read as a global; structured data, or `undefined` if
omitted). Parameterize the slug, the step range, the integration branch, and a `runId` so you rerun a
segment without editing the script — e.g. "Run `/<slug>-seg1` with steps S3–S5, runId 2".

## Step 5 — Ship the script with the docs (optional, recommended)

Once the segment script is stable, commit it to `.claude/workflows/<slug>-seg.js` (or a plugin's
`workflows/` directory if the shape is reusable across repos). Editing it later:
run `/workflow-authoring` to load the script reference, edit, `/reload-skills`, rerun `/<name>`.
Keep `export const meta = { name, description, phases }` a pure literal, first statement.

## Approval & control quick reference

- **Launch approval**: Manual/acceptEdits prompt every run (until "don't ask again for this
  workflow in this project", offered for saved/bundled workflows); auto mode prompts first launch
  only; bypass / `claude -p` / Agent SDK never prompt (permission rules still apply). Desktop app
  shows an approval card with Once/Always/Deny.
- **Watch / control**: `/workflows` → select a run → `p` pause/resume, `x` stop a subagent or the
  run, `r` restart a subagent, `s` save the script, `f` filter agents by status.
- **Disable**: toggle Dynamic workflows in `/config`, or `"disableWorkflows": true` in settings, or
  `CLAUDE_CODE_DISABLE_WORKFLOWS=1`.

A built-in example to study first: run `/deep-research <question>` to watch the
worker→cross-check→synthesize shape before launching your own.

## Done-when (this driver doc is finished)

- [ ] Segments are drawn, with each gate (sign-off / destructive / paid) as a boundary.
- [ ] A reusable segment brief is written, with the session-start ritual, the inline reviewer
      checklist, and the fast/full verify commands filled in.
- [ ] The allow-rules list of bootstrap/build/test/`git` commands the subagents need is listed for
      the user to pre-add.
- [ ] Budgets stated: cycle cap, size guideline, the "stop the segment when" conditions.
- [ ] The progress files (main, step records, log) are named as the cross-session source of truth,
      written only by a non-isolated subagent in the driver checkout.
