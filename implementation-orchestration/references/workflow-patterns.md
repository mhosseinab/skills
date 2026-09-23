# Quality-pattern workflows — use a workflow for more than the execution loop

A dynamic workflow's real edge isn't just running steps in parallel — it's the
**fan-out → reduce → synthesize** quality pattern (the shape `/deep-research` uses: decompose a
question into several angles, search them in parallel, then run an *adversarial* cross-check where
skeptics try to refute each finding before it's reported). That pattern is most valuable in this
skill's **weakest phases — grounding (Phases 1–2) and planning (Phase 2/§4)** — not the execution loop,
because those are where the named failure modes live (current-state fiction, under-examined design
forks).

This file is a small library of paste-ready **`ultracode:` briefs** for those phases. You paste a
brief (typed by you — the keyword doesn't trigger from `-p`, a scheduled prompt, or a relayed PR
comment), Claude writes and runs the workflow, and you save the run to `.claude/workflows/` as a
`/<name>` command for reuse. **They work with either driver** — run them to produce a better plan
and step list, then execute with whichever driver the decision tree chose. **Before pasting any
brief, replace every `<…>` placeholder** (areas, slug, forks, step range) — they're fill-ins, not
literal text.

## The primitives (documented) — and what they can't do

The saved script is plain JavaScript with top-level `await`, `export const meta = {name,
description, phases?}` first. The runtime provides:

- `agent(prompt, {label?, schema?, model?, agentType?, isolation?, …})` — one subagent from an
  inline prompt; `schema` returns structured JSON you can branch on; `agentType` runs a named
  subagent from the same registry as the Agent tool (a `.claude/agents/` reviewer, `Explore`,
  `general-purpose`); `isolation: 'worktree'` gives it its own worktree; resolves to `null` if
  stopped or on an unrecoverable API error.
- `parallel([() => agent(...), () => agent(...)])` — run a set of agent *thunks* at once and
  **wait for all** (a barrier). Pass functions, not started promises.
- `pipeline(items, item => agent(...), …stages)` — one agent per item, streamed through stages
  with **no** barrier between items (keeps `null`s in the result array → `.filter(Boolean)`).
- `phase(title)` / `log(msg)` — progress-view grouping and messages; `args` — input from the
  invocation, structured.
- `Date.now()`, `Math.random()`, `new Date()` **throw** so relaunches replay deterministically;
  pass a run id via `args`.

Load `/workflow-authoring` (v2.1.248+) before editing a saved script by hand — it carries the
exact signatures. Two things the briefs work around:

- **Reviewer routing is explicit.** A workflow reaches a repo reviewer only if the brief names it
  (`agentType: 'schema-reviewer'`); otherwise it gets the default workflow subagent. So each brief
  either names the reviewer agent per diff area or **inlines the reviewer contract** from
  `harness-loop.md` §3. Either way ask for a `schema` (`{verdict, issues[]}`) so the script
  branches on data, not prose.
- **No mid-run human input.** These briefs are for grounding/planning/validation/execution *within*
  a gate; human sign-off and destructive steps remain separate, manually-launched runs.

A workflow you keep tweaking by hand is a sign the *brief* (or this skill) needs another revision —
that's why these live here as briefs, not as committed `.js` you edit each time. Once a brief is
stable, save its run as a command (`.claude/workflows/`) and stop re-pasting.

---

## Pattern 1 — Ground the current state (fan-out → refute → synthesize)

*Serves plan §2. Attacks the #1 failure mode (current-state fiction). Run BEFORE writing the plan.*

```
ultracode: Ground the current state of <change/area> in this repo for a migration plan — do NOT
propose the change yet. Fan out one agent per major area (<edit to this repo: e.g. src/, api/,
db/migrations/, tests/, config/, CI>); each reads the REAL files and returns current-state facts,
every one anchored to file:line — no claim without an anchor. Then run a skeptic pass: for each
collected fact, an independent agent opens the cited file and CONFIRMS or REFUTES it; drop or correct
anything refuted; list claims that could not be checked as UNVERIFIED, never as confirmed.
Synthesize a single current-state table (Piece | Location file:line | Status today) plus the list of
invariants the change must not break, plus the repo's bootstrap/test/lint commands and any mechanical
guardrails (linters, hooks) that already enforce those invariants. Output only verified, anchored
facts.
```

Shape: fan-out `agent()` per area → `parallel()` skeptic refute → synthesize at a barrier. Save as
`/<slug>-ground`.

## Pattern 2 — Draft the plan from several angles (multi-angle → adversarial weigh)

*Serves plan §3–§4. Attacks under-examined design forks: a hard plan is worth drafting from several
independent angles before you commit.*

```
ultracode: Draft the approach for <change> from THREE independent angles, in parallel: (a) the
minimal-diff / expand-contract path, (b) a clean re-architecture, (c) the lowest-risk reversible
path. Each angle agent proposes: the target architecture, how it resolves EACH open design fork
[<list the forks>], the phased rollout, and its top risks — product scope and high-level design,
not implementation detail. Then a judge agent weighs the three against this repo's rules [<rules
doc>] and the acceptance bar, recommends a resolution PER FORK, and RECORDS the dissent (why the
rejected angles lost). Escalate any product/founder/irreversible fork to me instead of deciding it.
Output: the §4 design decisions (decision + rationale + trade + recorded dissent) and the phased plan.
```

Shape: parallel angle `agent()`s → judge at a `parallel()` barrier. Save as `/<slug>-plan-angles`.

## Pattern 3 — Validate the decomposition + dependency graph (makes parallelism safe)

*Serves the steps doc (Phase 3). Attacks "steps that aren't independently verifiable", weak
verifiers, and bad edges/file overlaps — the things the parallel executor relies on being correct.*

```
ultracode: Validate the steps in <slug>-implementation-steps.md. Fan out one agent per step: each
checks the step is standalone and independently verifiable (its Verify runs without later steps),
that the Verify is quiet and exact (a count/exit code/grep, not "should pass"), that it cannot be
satisfied by a stub or by editing an existing test, that user-visible behavior has an e2e proof,
that its prompt restates the rules it touches and says what is forbidden, that it fits one fresh
worker session, and lists the EXACT files the step edits. Then a reconcile agent (barrier) builds
the dependency graph from the declared file-sets + prerequisites and flags: (1) MISSING edges (a step
uses another's output but no edge connects them); (2) FALSE edges that needlessly serialize
independent work; (3) FILE-OVERLAP collisions (two steps with no edge that edit the same file — must
be serialized for safe parallel runs). Output: a corrected dependency graph, a per-step file-set
table, the weak-verifier list, and the concrete fixes to apply to the steps doc.
```

Shape: per-step `agent()` fan-out → reconcile at a barrier. Save as `/<slug>-validate-steps`.

## Pattern 4 — Execute a segment (pipeline + adversarial review for high-stakes steps)

*Serves execution. This is `workflow-template.md`'s loop, expressed in the primitives, with the loop
contract from `harness-loop.md` and stronger review for the steps that matter.*

```
ultracode: Execute segment <N> (steps <range>) of <slug>-implementation-steps.md as a workflow,
following the loop contract in <path>/harness-loop.md. Walk the steps as a DAG: stream them through
a pipeline (worker → review → fix), running independent disjoint-file steps in PARALLEL (each in its
own worktree branched from <slug>/main) and serializing dependent or same-file steps. Per step: a
worker agent runs the session-start ritual (pwd, bootstrap <cmd>, git log, read <slug>-progress.md
and tail -n 30 docs/progress/<slug>/log.md, fast verify green), implements ONLY that step, never edits
existing tests, the steps doc or the progress files, leaves no stubs, runs the step's Verify (paste
quiet real output), commits on a per-step branch, returns its report. Review — route to the repo's reviewer agent by diff area (agentType: <schema-reviewer /
security-reviewer / …>) or inline the reviewer contract from harness-loop.md §3 when none exists:
the reviewer RE-RUNS Verify, reads the test diff first, exercises user-visible
behavior end to end, and returns {verdict, issues[]} as structured output; for ORDINARY steps one
reviewer; for HIGH-STAKES steps (destructive-adjacent, security/identity, schema/persistence) THREE
independent reviewers with consensus — a single MEDIUM/HIGH objection is CHANGES_REQUESTED.
Findings carry a severity; LOW-only findings mean PASS_WITH_ISSUES: merge, and the integrator files
each with `gh issue create --label "<slug>,low"` (or lists it under Deferred in the step record) — no
fix cycle.
On CHANGES_REQUESTED a fresh fix agent addresses the MEDIUM/HIGH findings and re-verifies (budget
4 cycles, at most 2 more if the last two cycles reduced findings; else mark blocked with the
fix-vs-move-on trade-off written into the main file's Open work by the integrator in record mode, and finish the other independent steps). On PASS, the integrator agent — non-isolated, every call
through one serialized lane in the script — rebases, runs the FULL verify (red → no merge, back to the
fix loop), squash-merges into <slug>/main, files LOW issues, and writes
docs/progress/<slug>/steps/S<N>.md (reviewer evidence, cycles, findings, decisions, CARRY-FORWARD),
set the main row (passed, SHA, record link), and append a log entry.
Before dispatching anything, a reconcile agent reads the main progress file and `git log --grep
'^S'` and returns the passed / blocked / merged-without-record steps; key eligibility on that. Treat
a null agent result as a failed step. Stop at the segment's last step with a summary (rows,
SHAs, record links, deferred gates due, learnings); do NOT cross a human/destructive gate.
```

Shape: `pipeline()` worker→review→fix; `parallel()` fan-out for independent steps and for the 3-vote
review; merge + progress write at the end. Save as `/<slug>-exec-seg<N>` and parameterize the step
range + `runId` via `args`.

## Pattern 5 — Promotion window (brief → doc-truth → promote-check; never deploys prod)

*Serves `promotion.md` §3–§5. A human-launched run per promotion window. It produces the decision
inputs and stops; the tag and the prod deploy are the human's.*

```
ultracode: Prepare promotion of <slug>/main at <sha> (window: steps <range> since tag <last tag>).
In parallel: (a) agentType promotion-brief-writer — from artifacts only (squash commits in the
window, their step records, Deploy delta fields, test-file diffs, tripwire counts) write a ONE-PAGE
brief to docs/briefs/release-<slug>-<n>.md with sections: changes by module, deploy deltas (typed,
status), decisions workers made (ADR links), risk flags, 10-minute manual test script, NOT
VERIFIED; flag steps touching schema/auth/trust boundary/money/deletes/third-party writes and
report the flag rate; (b) agentType doc-truth-checker — pick 5 claims from docs/ARCHITECTURE.md
and touched ADRs, confirm or refute each against code with file:line; (c) agentType
promote-checker — run scripts/promote-check.sh <sha> and return PASS/FAIL per item with evidence.
Then a reconcile agent: if flag rate > 20% or any check FAILED or any doc claim refuted → output
NOT PROMOTABLE with the exact blockers; else output PROMOTABLE with the brief path and the
flagged steps to deep-read. Do NOT tag, do NOT deploy.
```

Shape: `parallel()` of three agents → reconcile at a barrier. Save as `/<slug>-promote-prep`. The
`/promote` skill (scaffold) runs this, then waits for the human's "go" before tagging and deploying
to staging.

---

## How these fit the skill's flow

| SKILL.md phase | Pattern | Why a workflow helps |
|---|---|---|
| Phase 1–2: discover / ground (§2) | Pattern 1 | research-grade, refuted, file:line-anchored — not a single guessing pass |
| Phase 2: design forks / plan (§3–4) | Pattern 2 | several angles weighed adversarially → a more trustworthy decision |
| Phase 3: decompose / graph | Pattern 3 | catches weak verifiers, bad edges, file overlaps → safe parallel execution |
| Phase 4–5: execute a segment | Pattern 4 | parallel where independent; consensus review where it's risky; evidence in the file |
| Promotion window | Pattern 5 | brief, doc-truth and gate produced in parallel by fresh agents; the human decides, the loop never deploys prod |

Each is `args`-parameterizable (slug, paths, step range, run id) so a saved workflow reruns across
segments and migrations. Gates between phases stay human boundaries — these patterns make each
*phase* better; they don't remove the sign-offs.
