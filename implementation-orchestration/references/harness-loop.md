# The loop contract — what every driver implements

Both drivers (dynamic workflow, in-context orchestrator) and the `/batch` sweep execute the same
loop. This file states it **once**; the driver templates reference it instead of restating it. It
distills what has held up in long-running-agent harnesses: fresh context per unit of work, a
handoff file as memory, a separate skeptical judge, evidence over self-report, mechanical
backpressure, and explicit budgets.

**Read before Phase 4.** The driver you write must implement every numbered contract below; where
the runtime makes one impossible (a workflow can't pause for a human), the template says how the
gate moves instead.

---

## 0. Roles

| Role | Lives where | Context | Job |
|---|---|---|---|
| **Initializer** | this skill, Phases 0–5 | one planning session | writes the four docs + S0, makes the initial commit, seeds the progress main file + log |
| **Driver** | workflow script *or* orchestrator session | holds the loop, not the code | picks eligible steps, dispatches, records state, stops at gates |
| **Worker** | fresh subagent per step | zero history; repo + docs only | implements ONE step, runs its Verify, commits on the step branch |
| **Reviewer** | fresh subagent per review | zero history | re-runs Verify, reviews the diff skeptically, returns a verdict; never fixes |
| **Fixer** | fresh subagent (or the worker resumed) | the diff + the review issues | addresses numbered issues, re-runs Verify |
| **Evaluator** | `/goal` (or a Stop hook) | `/goal` and prompt hooks see only the transcript; a command hook can grep the progress main file | decides whether the *run's* completion condition holds; keeps the driver going |
| **Integrator** | subagent in the driver's `<slug>/main` checkout | the step branch + progress files | rebases, squash-merges, runs the full verify, files LOW issues, writes the step record, the main row and a log entry |
| **Rebase-resolver** | fresh subagent | the step branch + current `main` | resolves a conflict or decides to redo the step (cap 2) |
| **Promotion-brief writer** | fresh subagent per promotion window | artifacts only: commits, step records, deltas, test diffs | writes the one-page brief with a "Not verified" section |
| **Promote-checker** | subagent in the driver's checkout | candidate SHA, staging manifest, ledger | runs `promote-check`; PASS/FAIL per item; never deploys prod |
| **Doc-truth checker** | fresh subagent | `docs/ARCHITECTURE.md`, ADRs, code | confirms/refutes 5 random doc claims against code |
| **Explainer** | `/explain` → subagent | code + step records | walks the human through a module or a step diff on demand |

Each role has a ready subagent definition under this skill's `agents/` (see `agents/README.md`);
S0 installs and specializes them into the repo's `.claude/agents/`.

The point of the split: an agent grading its own output skews positive (Anthropic's harness work:
self-graded agents confidently praise their own output); an agent that holds the loop *and* writes
code loses the loop as its context fills. Separate them.

## 1. Session-start ritual (worker, fixer, orchestrator on resume)

Every fresh context starts the same way, before any edit:

1. `pwd` — confirm you're in the right worktree; a worker then creates its step branch explicitly:
   `git switch -C <slug>/S<N> <slug>/main` (worktrees don't branch from the integration branch on
   their own; `-C` so a redo starts clean from the current integration branch). Check with
   `git branch --show-current`.
2. **Bootstrap** — run the repo's bootstrap command (S0's script) so the app/tests can run.
3. `git log --oneline -15` — what landed recently.
4. **Read `<slug>-progress.md`** (the main file: status, gates, Open work, Active CARRY-FORWARD,
   Learnings) and **`tail -n 30 docs/progress/<slug>/log.md`**. Open a step record under
   `docs/progress/<slug>/steps/` only when you need it — a prerequisite's full CARRY-FORWARD, or a
   redo of a step that already has one. Then read only the step you were given in `<slug>-implementation-steps.md` and the
   files it names. Do not read the whole steps doc into context.
5. **Run the fast verify** for your area — the starting state must be green. If it isn't, that's
   the first finding: report it (the driver logs it), and either fix it as part of this step (if it's
   in your file set) or stop and report `blocked` (if it isn't).
6. Only then: plan → act.

This is the "session start" that catches the previous session's undocumented breakage before a
new step is built on top of it.

## 2. Worker contract

Skeleton the driver fills per step (the fenced prompt in the steps doc goes in the middle):

```
You are the WORKER for step S<N> of <slug>. Run the session-start ritual first (pwd;
`git switch -C <slug>/S<N> <slug>/main`; bootstrap: <cmd>; git log; read <slug>-progress.md and
the log tail; fast verify: <cmd>).

Implement ONLY this step:
<paste S<N>'s prompt from <slug>-implementation-steps.md>

Before editing, write a 3–6 line plan (files, order, how Verify will prove it). <If an
advisor/plan-review exists: get feedback on it and revise.> Then act.

Rules that are not judgment calls:
- Do not edit, delete, skip, or weaken any existing test, the Verify block, or
  <slug>-implementation-steps.md. If a check seems wrong, STOP and report it.
- No stubs, no TODOs, no "follow-up later". The step is done when its Verify passes end to end.
- Restate and honor these project rules: <the rules this step touches>.
- Run the codegen/build trigger if the step hits it: <cmd>.
- Stay inside the step's file set: <Edits>. Touching another file is a finding, not an edit.
- Edge cases the step prompt doesn't cover: if you have a strong recommendation, implement it
  without asking and record it as a `Decision:` line in your report ("chose X for <edge case>
  because <reason>"; add an ADR if it shapes the architecture). Ask only when the choice is a product/irreversible fork or the options are
  genuinely balanced — then STOP and report the fork, don't guess.

Then RUN the Verify block yourself and paste the ACTUAL output (quiet form, not the full log):
<paste Verify>

Commit on `<slug>/S<N>`: stage files BY NAME, follow <commit convention>, don't bypass hooks,
never force-push. Do not edit the progress files — only the driver's checkout writes them; a
step branch that touched them would conflict with every other step at merge.

Report: files changed, diff summary, Verify output, Deploy delta, `Decision:` lines, failed
approaches (what you tried, why it failed), `Learning:` lines (repo facts you discovered the hard
way), anything you could not satisfy. Then STOP — do not
start another step.
```

Sizing: a worker should finish well inside one context window. If a step regularly needs the
worker to compact, the step is too big — split it in the steps doc, don't stretch the worker.

## 3. Reviewer contract

```
You are the REVIEWER for step S<N> of <slug>: branch `<slug>/S<N>` vs `<slug>/main`. Start with
the session-start ritual (pwd, bootstrap, read the step's Goal + Verify).

1. RE-RUN the Verify block yourself. Paste the output. A worker's paste is a claim, not evidence.
2. Read the test diff FIRST: any test removed, skipped, loosened, or special-cased → VERDICT:
   CHANGES_REQUESTED regardless of anything else.
3. Review the code diff against: correctness; the Goal (exactly this, nothing more); the project
   rules <list>; security at trust boundaries; test adequacy (would the test fail without the
   change?); stubs/TODOs/dead branches; files outside the declared Edits set.
4. For user-visible behavior, exercise it end to end (<how: dev server + curl / browser / CLI>)
   and say what you observed.

Return exactly:
VERDICT: PASS | PASS_WITH_ISSUES | CHANGES_REQUESTED
then a numbered list of specific, actionable findings, each as
`<n>. [HIGH|MEDIUM|LOW] file:line — problem — suggested fix`. Do NOT fix anything.
Severity: HIGH = wrong behavior, data loss, security, a weakened test/Verify, the Goal not met;
MEDIUM = a real defect or missing case a user could hit, or a project-rule violation;
LOW = style, naming, non-blocking cleanup, a nice-to-have test, an edge case with no realistic
trigger. Verdict rule: any HIGH or MEDIUM → CHANGES_REQUESTED; only LOWs → PASS_WITH_ISSUES;
nothing → PASS.
Be skeptical: the failure modes you're there to catch are premature completion, stubbed
functionality, and green-by-editing-the-test.
```

Routing: repo review agents by diff area when they exist (schema, security, …); else this checklist
in a fresh subagent. A reviewer defined with `memory: project` learns the migration's recurring
issues across steps. High-stakes steps get several independent reviewers; one MEDIUM/HIGH
objection is a `CHANGES_REQUESTED`.

### Severity policy — what stops the loop and what doesn't

- **HIGH / MEDIUM → fix cycle.** The step does not merge until they are resolved.
- **LOW → file it and move on.** On `PASS_WITH_ISSUES` the driver merges the step and files each
  LOW finding (or one grouped issue per step) with
  `gh issue create --title "[<slug>] S<N>: <finding>" --body "<file:line, problem, suggested fix, branch, SHA>" --label "<slug>,low"`,
  records the issue URLs in the step record, and moves to the next step. No fix cycle is
  spent on LOWs. If the repo isn't on GitHub or `gh` isn't authenticated (check in Phase 1 with
  `gh auth status`), record the finding in the step record's **Deferred** section instead — the
  decommission/cleanup step sweeps those sections
  (`grep -A20 '^## Deferred' docs/progress/<slug>/steps/*.md`).
- A **test weakened, skipped or deleted is never LOW** — it is HIGH by contract, whatever the
  reviewer's instinct.

## 4. Fixer contract

Fresh subagent by default, given the branch diff + the reviewer's numbered issues + the step's
Verify: "Address every numbered issue, re-run Verify, paste output, commit; report what you
addressed, failed approaches and `Learning:` lines; never edit the progress files." Then back to
review.
Where the runtime can resume an agent with its context (Claude Code `SendMessage` to the worker's
id/name), resuming the original worker is acceptable for a small fix; prefer fresh when the review
found the worker's *approach* wrong, so the fix isn't anchored on it.

## 5. Evidence rules

- Verify output is pasted **quietly** (`-q`, a grep for `ERROR|FAIL|passed`), never the whole log.
- The step record cites the evidence from the reviewer's re-run: test count, the tripwire grep
  result, the e2e observation. A `passed` row without a linked step record is not a valid row; the
  worker's own report is kept in the record, labeled self-reported.
- Anything a `/goal` evaluator or a `type: "prompt"` Stop hook must judge has to be *in the
  transcript*: those evaluators run no commands and read no files. (A `type: "command"` Stop hook
  can grep `<slug>-progress.md` or run the full verify itself — a stronger, deterministic gate; an
  experimental `type: "agent"` hook can use tools.) Unobserved state is unproven.
- End-to-end checks for user-visible behavior are not optional. Unit tests + `curl` are not proof.

## 6. State and handoff

- **The progress files are the only memory** (`references/progress-template.md`): the **main
  file** `<slug>-progress.md` (current status, gates, open work, links), one **step record** per
  passed step under `docs/progress/<slug>/steps/`, and the chronological **log**
  `docs/progress/<slug>/log.md`. Write the main row + a log entry *before* anything that might lose
  context (compaction, session end). On resume, read the main file and the log tail first; never
  reconstruct state from a transcript.
- **Only the driver checkout writes them, one writer at a time.** Workers, fixers and reviewers
  report; the driver (or, in a workflow, the `integrator` in record mode) records attempts, failures
  and blocks; the `integrator` writes the step record when a step passes, in one
  `progress: S<N> passed` commit with the main-row update and log entry; `/promote` writes only
  between runs. Writers never overlap: the orchestrator runs the integrator in the foreground, a
  workflow routes every integrator call through one serialized lane. Every state write is
  committed at once as `progress: <what>`; nothing on a step branch touches them. Uncommitted
  edits to the state files found on resume are a crashed partial write — discard them
  (`git checkout --` / `git clean -f docs/progress/`) before anything else. Paths assume the
  design-doc directory is `docs/`.
- **Closed work leaves the main file.** When a step passes, its failed approaches, decisions,
  review cycles, LOW findings and evidence move into its step record; the main row keeps one line
  and a link. The main file stays bounded by one row per step plus in-flight work.
- **Resets over compaction.** A fresh subagent that reads the files is more reliable than a
  compacted context. The driver may compact between steps; workers shouldn't need to.
- **CARRY-FORWARD**: a constraint a later step must honor. It lives in the main file's *Active
  CARRY-FORWARD* list until the consuming step passes; both step records name it.
- **Failed approaches**: one line each — what was tried, why it failed. In *Open work* while the
  step is live (fresh workers read it so they don't repeat it), in the step record afterwards.
- **Learnings** (≤ 15 in the main file): repo facts discovered the hard way (a flaky test, an env
  var, a hidden codegen). Each is logged first; the main list keeps the ones still useful. If the
  learning is permanent and the repo has a rules doc, the *decommission/cleanup step* moves it
  there — not the worker mid-step.
- **The log is one chronological file** because an entry may involve several steps (a parallel
  batch, a conflict between two branches, a promotion). Append only; readers use `tail`.
- **Plan drift:** if three or more remaining steps no longer match reality, stop; regenerate the
  steps doc from the plan and re-seed the unfinished rows. Patching prompts one at a time is slower.

## 7. Budgets and stop conditions

| Budget | Default | Where set |
|---|---|---|
| Review cycles per step | **4**; the driver may extend by **at most 2** (→ 6) when cycles show measurable progress (fewer or lower-severity findings each cycle); otherwise stuck → stop and ask | driver + the main file's "Gates and rules in force"; each extension logged with its reason |
| Turns per unattended run | `/goal … or stop after N turns` (N ≈ 6 × steps in segment) | `/goal` condition / orchestrator prompt |
| Turns per subagent | `maxTurns` on the subagent, or an instruction | subagent frontmatter / prompt |
| Agents per workflow run | size guideline (`small` <5, `medium` <15, `large` <50) | `/config workflowSizeGuideline` |
| Redo of a conflicting step | 2 → stuck trade-off | `rebase-resolver`; progress log |
| Promotion window | pause at unapplied deploy deltas ≥ 3 **or** unpromoted steps ≥ 8; propose a delta-free promotion instead of idling; never raise the cap | driver; `/goal` clause; `promotion.md` §4 |
| Flag budget per segment | ≤ 20% of steps flagged for human deep-read; above → segment not promotable until flag rules tighten | `promotion.md` §5 |
| Manual deploy deltas per promotion | ≤ 2 | `promote-check` item 9 |
| Wall clock / cost | gauge on a 2–3-step slice first; watch `/workflows` or `/goal` status | human |

**Stop (and surface a summary) when:** every step in the segment is `passed`; a step hits its
cycle cap without measurable progress; a worker reports a blocker; a step needs a
product/architecture decision; the next eligible step is a human-sign-off or destructive gate;
the turn/agent budget is spent; the **promotion window cap** is reached (propose a delta-free
promotion in the summary if one exists); or the starting state can't be made green. Never a silent "one
more try" past a budget — extensions are explicit, bounded, and logged.

**Stuck means: offer the trade-off, don't grind.** When a step is stuck (cap reached with no
progress, the same findings recurring, or a fix that keeps breaking something else), the driver
stops and gives the human a decision, not a status:

```
S<N> is stuck after <k> cycles. Remaining findings: <list with severity>.
Option A — keep fixing: est. <n> more cycles; risk: <what keeps breaking / why it recurs>.
Option B — file `gh issue` for the remaining findings, mark S<N> `passed` with verdict PASS_WITH_ISSUES
  (its step record lists them under Deferred), move on:
  what stays broken: <concrete behavior>; who it blocks downstream: <steps / users>; when it
  must be fixed by: <gate or step>.
My recommendation: <A or B, one sentence why>. Reply "fix" or "move on".
```

Option B is only offered when the remaining findings are MEDIUM or LOW **and** no downstream
step depends on the broken behavior; a HIGH finding or a broken dependency leaves only "fix" or
`blocked`. In an unattended run (`claude -p`, workflow) nobody can answer: write the same
trade-off into the step's *Open work* entry in the main file, mark the step `blocked`, finish the other independent steps,
and end the segment — the human decides on resume.

**Completion is judged, not declared.** The driver's own "done" is a claim; the `/goal`
evaluator (fresh model, reads only evidence) or a human reading the progress files confirms it.

## 8. Mechanical backpressure (Claude Code hook recipes)

Rules that a hook can enforce shouldn't rely on the prompt. Add to `.claude/settings.json` for
the duration of the migration (remove in the cleanup step):

**Protect the steps doc and existing tests from edits** (`PreToolUse`, exit 2 blocks the edit and
feeds the reason back to Claude). New test files are allowed (steps add them); existing ones and
the steps doc are not:

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Edit|Write|NotebookEdit",
      "hooks": [{
        "type": "command",
        "command": "bash -c 'p=$(jq -r \".tool_input.file_path // .tool_input.notebook_path // empty\"); [ -n \"$p\" ] && [ -e \"$p\" ] || exit 0; case \"$p\" in *<slug>-implementation-steps.md|*/tests/*|*_test.go|*.test.ts|*_test.py) echo \"Blocked: $p is read-only during <slug>. Add new tests in a new file; if an existing check is wrong, stop and report it.\" >&2; exit 2;; esac'"
      }]
    }]
  }
}
```

Adjust the glob list to the repo's test layout. The hook also blocks the initializer when it
regenerates the steps doc on plan drift — remove it (or edit outside Claude) for that operation,
then put it back.

**Re-inject the pointer after compaction** (`SessionStart`, matcher `compact`):

```json
{
  "hooks": {
    "SessionStart": [{
      "matcher": "compact",
      "hooks": [{ "type": "command",
        "command": "echo 'You are driving <slug>. Re-read <path>/<slug>-progress.md and tail -n 30 docs/progress/<slug>/log.md before acting; do not trust the summary for step status.'; git log --oneline -10" }]
    }]
  }
}
```

**Keep the driver going with an independent judge** — prefer `/goal` (a session-scoped
prompt-based Stop hook with a fresh evaluator):

```
/goal Every step S1–S5 in docs/<slug>-progress.md is `passed`, each passed row links a step
record whose Evidence lines the orchestrator has pasted in this transcript, `<slug>/main` has the full suite green (<full verify cmd> output shown), and no test
file was modified except the ones the steps add — or stop after 40 turns, or stop at the first
`blocked` row, or stop when the orchestrator has put a fix-vs-move-on decision to me and is
waiting for my answer, or stop when unapplied deploy deltas ≥ 3 or unpromoted steps ≥ 8.
```

Without that last clause the evaluator reads "asked the human a question" as "not done" and
pushes the driver back into the loop it just stopped.

Or a settings-level Stop hook (`type: "prompt"`) with the same condition for every session in the
repo. A Stop hook is overridden after 8 consecutive blocks without progress; `/goal` stops the loop
when Claude answers without tool use for several turns — both are the safety net, not the plan.

**Agent teams:** a `TaskCompleted` hook that exits 2 unless the task's Verify evidence is present
blocks a teammate from marking a step done without proof.

## 9. Unattended runs

- **Headless orchestrator:** `claude -p "/goal Follow docs/<slug>-orchestrator-prompt.md. Done
  when: <condition> — or stop after N turns"` runs the loop to completion in one process (the
  condition is also the first directive; keep it under 4,000 characters and point at the prompt
  file rather than pasting it). Add `--output-format stream-json --verbose` to see progress.
  Pre-add the tools the workers need to `permissions.allow` (bootstrap/test/build/lint/`git`
  commands, `Workflow` if used) so the run never stalls on a prompt; use auto mode where the org
  allows it. Agent teams don't form under `-p`.
- **Workflow segment:** launch, then watch `/workflows`; a `Large workflow` warning (>25 agents or
  >1.5M projected tokens) is the moment to check the size guideline.
- **Overnight:** a Routine / desktop scheduled task starts a *fresh* session each firing — fine,
  because the progress files are the memory. Its prompt must be self-contained (`/goal … Follow
  docs/<slug>-orchestrator-prompt.md …`), not an `ultracode:` brief (the keyword only fires from a
  typed prompt) and not a skill marked `disable-model-invocation` (scheduled tasks can't fire
  those). Only gate-free segments run unattended. Gates stay human.
- **Worktrees:** `.worktreeinclude` carries `.env`-style files into each step worktree; add
  `.claude/worktrees/` to `.gitignore`. Branch point: subagent worktrees branch from the default
  branch, or from the driver session's HEAD with `worktree.baseRef: "head"` — so keep the driver on
  `<slug>/main` and have each worker run `git switch -C <slug>/S<N> <slug>/main` first. Merge in
  the driver's checkout, not in a worktree.

## 10. Integration & promotion (summary — the spec is `promotion.md`)

- **Merge = squash per step** onto `<slug>/main` in the driver's checkout, after the full verify,
  by the `integrator`. Hotspots (declared in S0) serialize otherwise-independent steps; lockfiles
  and generated files are regenerated at merge. Conflict → `rebase-resolver`: rebase, or redo the
  step from current `main` (cap 2), never a human merge.
- **Deploy delta per step** → `DEPLOY_DELTAS.md`; env contract + probing validator from S0.
- **Promotion = tag + `promote-check`** (9 items, `promotion.md` §3) → staging → seeded smoke →
  prod; rollback = previous tag. The loop never deploys prod; the human triggers `/promote`.
- **Window cap** (deltas ≥ 3 or steps ≥ 8) is a stop condition; the loop proposes delta-free
  promotions rather than idling; the cap is never raised to release it.
- **Human reads** one one-page brief per segment (`promotion-brief-writer`, from artifacts, "Not
  verified" section) + flagged steps (≤ 20%) with `/explain`. Map + ADRs ship with the code they
  describe; `doc-truth-checker` runs in the gate.
- **Hotfix**: branch from the deployed tag → fix → tag → deploy; `S-hotfix` merge-back runs before
  any other step; `promote-check` asserts every deployed tag is an ancestor of the candidate.

## 11. Harness audit (run after the first segment)

Every component above encodes an assumption about what the model can't do alone. After the first
segment, look at what actually fired:

- Did any step hit the cycle cap? If none did in 20+ steps, consider 3. Were extensions ever
  granted, and did the extended cycles actually land the step? If not, stop granting them.
- Did the reviewer ever catch something the Verify didn't? If never, the Verify blocks are strong —
  keep the reviewer only for high-stakes steps.
- Did the session-start fast verify ever fail? If never, keep it (it's cheap); if often, the
  previous step's Verify is too weak.
- Did workers ever compact? If yes, steps are too big.
- Is the main progress file still short? Past one row per step + ~120 lines, closed work isn't
  moving into step records, or Learnings aren't being curated.

Remove what wasn't load-bearing; strengthen what caught real problems. Record the audit as a log
entry and keep its conclusions in the main file's Learnings. Add the promotion signals from `promotion.md` §9: flag rate,
brief-to-tag interval, loop idle %, hotspot-touch rate, redo count, validator failures caught on
staging, `hotfix/*` age.
