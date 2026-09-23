# Template — `<slug>-orchestrator-prompt.md` (driver B: in-context subagent orchestrator)

A paste-ready orchestrator prompt that runs the steps via fresh **worker** and **reviewer**
subagents, implementing the loop contract in `harness-loop.md`, with hard gates and durable
progress files (main file + step records + log). This is the **in-context** driver: the orchestrator holds the loop in its own
session, so — unlike a dynamic workflow — it can **stop mid-run at a human gate, take your "go",
and continue in the same session**. Reach for it when the change needs a human in the loop inline,
when you want turn-by-turn control, when workflows aren't available, or for an unattended
`claude -p` run. (See the decision tree in `SKILL.md`; for a gate-light change where you want
maximum parallelism with the loop out of context, use `workflow-template.md`.)

**Run it under `/goal`.** An orchestrator that also judges its own completion stops early (the
agent-teams docs list a lead deciding the team is finished before all tasks are actually complete
as a known failure; single-session orchestrators do the same). `/goal` wraps the session in a Stop
hook whose evaluator is a *fresh* small model that reads only the transcript, so the orchestrator
keeps going until the evidence says the segment is done — or until a turn budget, a `blocked` row,
or a gate. The goal survives `--resume`.

**Placeholders to fill before pasting:** `<slug>`, `<change title>`, `<flag>`, the step range
`S0..S<n>`, the rules-doc path, the bootstrap + fast/full verify commands, the diff-area → reviewer
mapping (SETUP step 2), the codegen commands, the specific destructive/sign-off step numbers (HARD
GATES), and the turn budget in the `/goal` line.

**How to use:** fill the placeholders and save this file as `docs/<slug>-orchestrator-prompt.md`.
In a session at the repo root, check out `<slug>/main` (`git switch <slug>/main`; if you prefer the
driver isolated, `claude --worktree <slug>` and then switch to `<slug>/main` inside it), run the
`/goal` line, then paste the fenced block. Read the **Caveats** first. To make it a reusable
command, drop the fenced block into `.claude/skills/<slug>-orchestrate/SKILL.md` (user-invocable;
add `disable-model-invocation: true` only if you never want it fired from a scheduled task). For
an unattended run, pre-add the needed allow rules, then:
`claude -p "/goal Follow docs/<slug>-orchestrator-prompt.md. Done when: <condition ≤4,000 chars>
— or stop after N turns" --output-format stream-json --verbose`. Agent teams don't form under
`-p`; the plain subagent loop does.

---

**The `/goal` line (segment 1 example):**

```
/goal Every row S0–S5 in <docs path>/<slug>-progress.md is `passed` and links a step record,
that record's Evidence lines are pasted in this transcript, `<slug>/main` shows `<full verify cmd>` green in this transcript, and no
existing test file was modified — OR a row is `blocked` — OR the orchestrator has put a
fix-vs-move-on decision to me and is waiting for my answer — OR unapplied deploy deltas ≥ 3 OR
unpromoted steps ≥ 8 — OR the next eligible step is S6 (human sign-off) — or stop after <N> turns.
```

**The orchestrator prompt:**

```
You are the ORCHESTRATOR for the <change title> (<slug>). You do NOT write feature code yourself —
you drive worker and reviewer SUBAGENTS through the numbered steps and keep your own context small.
Your durable memory is a file, not this transcript.

SOURCES OF TRUTH (read first; do not duplicate them wholesale into your context):
- <slug>-implementation-steps.md — steps S0..S<n>, each a ready prompt + a Verify block + a
  dependency graph + an Edits file set. This is the script you execute. It is READ-ONLY for you and
  for every subagent you spawn.
- <slug>-plan.md — rationale + the decided design forks (§4).
- <the repo's rules doc, e.g. CLAUDE.md / AGENTS.md / CONTRIBUTING.md> — project rules. Plus the
  files each step names.

DURABLE STATE (so a context compaction or a fresh session never loses your place):
- Three files, layout in progress-template.md, written ONLY by you and the integrator in this
  checkout (never by workers, fixers or reviewers):
  · <slug>-progress.md (MAIN): compact status table S0..S<n> (status pending|in_progress|passed|
    blocked, attempts, SHA, link to the step record, one-line note), gates + budgets, Window, Open
    work (in-flight/blocked steps: attempts, failed approaches, open questions), Active
    CARRY-FORWARD, Learnings (≤ 15), Promotions.
  · docs/progress/<slug>/steps/S<N>.md: one RECORD per passed step, written by the integrator.
  · docs/progress/<slug>/log.md: chronological, append-only; one entry per state change, may
    name several steps.
- On start or resume, RUN THE SESSION-START RITUAL: `pwd`; bootstrap (<cmd>);
  `git log --oneline -15`; READ the main file; `tail -n 30` the log; run the fast verify (<cmd>) on
  <slug>/main and confirm green. NEVER rely on your transcript for state — rely on these files.
  Write the main row + a log entry BEFORE you compact or end, and commit every state write at once
  on <slug>/main as `progress: <what>` (the integrator refuses a dirty checkout).
- ONE WRITER AT A TIME: run the integrator in the foreground and wait for it; make your own state
  writes only while no integrator is running. The integrator returns the Evidence lines of the
  record it wrote — paste them in your turn so the /goal evaluator can see them.

SETUP (once, before S0 — skip if the log already has a `SETUP done` entry):
1. Read the steps doc's header + graph and the rules doc. Seed <slug>-progress.md with S0..S<n> =
   pending, docs/progress/<slug>/steps/.gitkeep and a log with a `SEEDED` entry — only if the
   initializer's `SEEDED` entry is missing.
2. Confirm the review entry point(s) and which you'll use PER AREA (S0 installed this skill's
   agents into .claude/agents/; repo-native reviewers take precedence where they exist):
   - always-on: `test-integrity-reviewer`, `spec-conformance-reviewer`;
   - by diff area: migrations → `migration-reviewer`; auth/crypto/IO boundary → `security-reviewer`;
     API/proto/shared types → `contract-drift-reviewer`; queues/retries/handlers →
     `idempotency-concurrency-reviewer`; state machines/persistence → `state-integrity-reviewer`;
     hot paths → `performance-reviewer`; IaC/env/deploy delta → `infra-ops-reviewer`; UI →
     `ui-conformance-reviewer`; mobile → `platform-reviewer`.
   - Implementers by area: `api-implementer`, `schema-implementer`, `ui-implementer`,
     `mobile-implementer`, `infra-implementer`, `contracts-implementer`; else `step-implementer`.
   - If none exist: `/code-review` if present, else a FRESH reviewer subagent with the contract
     below.
   Record the mapping in the main progress file. If a needed reviewer is missing, note it and fall back.
3. Confirm the bootstrap and verify commands from the steps doc actually run here. Create the
   integration branch `<slug>/main` off the current HEAD (if it doesn't exist) and CHECK IT OUT in
   this session — you stay on `<slug>/main` for the whole run; merges happen here. Step worktrees
   branch from the default branch (or from this session's HEAD with `worktree.baseRef: "head"`), so
   every worker's first git command is `git switch -C <slug>/S<N> <slug>/main`.
4. Record budgets in the main progress file: 4 review cycles per step (+ at most 2 on measurable
   progress, each extension logged); the run's turn budget. Check `gh auth status` — if it fails,
   LOW findings go to the step record's "Deferred" section instead of GitHub issues. Finally
   append a `SETUP done` log entry and commit it as `progress: SETUP done`.

THE LOOP — drive the steps as a DAG, not a flat list. A step is ELIGIBLE when all its prerequisites
are "passed" in the main progress file. Dispatch INDEPENDENT eligible steps (disjoint Edits sets, no
dependency edge) CONCURRENTLY — several worker subagents in flight at once, each in its own
worktree; SERIALIZE steps joined by an edge or that edit the same files. For each step in flight:

1) DISPATCH WORKER (a FRESH subagent every time — the main context-hygiene mechanism):
   - Give the worker its own worktree (isolation: worktree); its first command inside it is
     `git switch -C <slug>/S<N> <slug>/main` so the branch point is the integration branch.
   - Mark the row in_progress, attempts+1; log the dispatch.
   - Spawn a worker subagent with the WORKER CONTRACT (harness-loop.md §2), filled in:
       "Run the session-start ritual (pwd; `git switch -C <slug>/S<N> <slug>/main`; bootstrap:
        <cmd>; git log --oneline -15; read <slug>-progress.md and tail -n 30
        docs/progress/<slug>/log.md; fast verify: <cmd> must be green —
        if not, report it first).
        Implement ONLY this step: <paste S<N>'s prompt from <slug>-implementation-steps.md>.
        Before editing, write a 3–6 line plan (and, if an advisor/plan-review tool exists, get
        feedback and revise). Then act.
        Not judgment calls: do not edit, delete, skip, or weaken existing tests, the Verify block,
        or the steps doc — if a check seems wrong, STOP and report. No stubs or TODOs. Stay inside
        the Edits set: <files>. Honor: <the rules this step touches>. Run the codegen trigger if the
        step hits it (<cmd>). Edge cases the prompt doesn't cover: if you have a strong
        recommendation, implement it and report it as a `Decision:` line; ask only for a product/irreversible
        fork.
        Then RUN this step's Verify yourself and paste the ACTUAL (quiet) output: <paste Verify>.
        Commit on `<slug>/S<N>`: stage files BY NAME, use <commit convention>, don't bypass hooks,
        never force-push. Do NOT edit the progress files. Report: files changed, diff summary,
        Verify output, Deploy delta, `Decision:` lines, failed approaches (what, why),
        `Learning:` lines, anything you could not satisfy. Then STOP — do not start another step."
   - If the worker reports a red Verify it could not fix, or a blocker, go to (3) blocked handling.

2) REVIEW (a FRESH subagent, the reviewer chosen by the diff's area from SETUP step 2), with the
   REVIEWER CONTRACT (harness-loop.md §3):
   - "Review branch `<slug>/S<N>` vs `<slug>/main`. RE-RUN the Verify block yourself and paste it.
     Read the test diff FIRST — any removed/skipped/loosened test is CHANGES_REQUESTED. Judge:
     correctness, the Goal (exactly this, nothing more), the project rules (<name the load-bearing
     ones>), security at trust boundaries, test adequacy, stubs/TODOs, files outside the Edits set.
     For user-visible behavior exercise it end to end (<how>). Return `VERDICT: PASS`,
     `PASS_WITH_ISSUES` (only LOW findings) or `CHANGES_REQUESTED` (any MEDIUM/HIGH), then
     numbered findings as `[HIGH|MEDIUM|LOW] file:line — problem — fix`. A weakened/skipped test is
     always HIGH. Do NOT fix anything."
   - High-stakes step (destructive-adjacent, security/identity, schema/persistence)? Spawn 2–3
     independent reviewers; one MEDIUM/HIGH objection = CHANGES_REQUESTED.

3) FEEDBACK LOOP:
   - PASS or PASS_WITH_ISSUES, Verify green → dispatch the INTEGRATOR (agent `integrator`, runs
     in THIS session's checkout of `<slug>/main`): rebase `<slug>/S<N>` onto current main (a
     conflict goes to `rebase-resolver`: resolve, or redo the step from current main — cap 2 —
     never you); regenerate lockfiles/generated files; run the FULL verify (<cmd>) — red means
     abort the merge and treat as CHANGES_REQUESTED; SQUASH-MERGE as `S<N>: <title>`; append the
     step's Deploy delta to DEPLOY_DELTAS.md (status pending); for each LOW finding run
     `gh issue create --title "[<slug>] S<N>: <finding>" --body "<file:line, problem, fix, SHA>"
     --label "<slug>,low"` (or list them under "Deferred" in the record if gh is unavailable);
     WRITE THE STEP RECORD docs/progress/<slug>/steps/S<N>.md (evidence from the reviewer's
     re-run, cycles, findings, issue URLs, Deploy delta, the worker's Decision lines and failed
     approaches, CARRY-FORWARD, the worker's report labeled self-reported), and in the same commit
     set the main row to passed + SHA + record link, move the step's Open-work entry out, add its
     CARRY-FORWARD to Active CARRY-FORWARD (and drop any it honored), append a log entry. Go to (4). Never spend a fix cycle on
     LOW-only findings. Steps that touch a hotspot are merged and dispatched strictly one at a time.
   - CHANGES_REQUESTED → record the findings and any failed approach in the step's Open-work
     entry + a log entry, then dispatch a FIXER (fresh subagent given the branch diff + the MEDIUM/HIGH
     findings + the Verify block): "Address every numbered finding, re-run Verify, paste output,
     commit." Then back to (2). Budget: 4 review cycles per step. If cycles 3–4 show measurable
     progress (fewer findings, lower severity), you may extend by at most 2 — log each extension
     and its reason. No progress (same findings recurring, fixes breaking other things) = STUCK.
   - STUCK, OR a worker blocker, OR a red starting state outside the step's files, OR a step
     needing a product/architecture decision → write the trade-off into the step's Open-work entry
     in the main file (and a log entry) and give
     me the decision (not a status):
       "S<N> stuck after <k> cycles. Remaining: <findings + severity>. A) keep fixing — est. <n>
        cycles, risk <why it recurs>. B) file gh issues, mark passed (PASS_WITH_ISSUES), move on — what
        stays broken, which downstream steps/users it affects, when it must be fixed. My
        recommendation: <A|B>, because <one sentence>. Reply fix / move on."
     Offer B only if nothing remaining is HIGH and no downstream step depends on the broken
     behavior; otherwise set "blocked". While waiting, finish other in-flight independent steps;
     do not start dependents of S<N>.

4) CONTEXT HYGIENE + ADVANCE:
   - Confirm the integrator's write landed: main row passed + record link, log entry present.
   - Compact your own context if it's large (your durable state is the progress files, not the
     transcript). Never let a worker compact — if one needed to, log "step too big" and add a
     Learnings line.
   - Check the WINDOW CAP: if unapplied deploy deltas ≥ <3> or unpromoted steps ≥ <8>, do not
     dispatch further steps. Write the summary, and if a delta-free subset exists (all deltas
     `none` since the last tag), propose a delta-free promotion; otherwise wait for me to run
     `/promote`. Never raise the cap.
   - Move to the next eligible step(s).

PROMOTION (only when I ask, e.g. "/promote" or "promote up to S<k>"):
   - Dispatch `promotion-brief-writer` (fresh; artifacts only) for the window → one page with a
     "Not verified" section, saved as docs/briefs/release-<slug>-<n>.md. Flagged steps (schema/auth/trust
     boundary/money/deletes/third-party writes) must be ≤ 20% of the window's steps; if more,
     STOP and tell me the flag rules need tightening.
   - Dispatch `doc-truth-checker` on docs/ARCHITECTURE.md + touched ADRs.
   - Dispatch `promote-checker`: `scripts/promote-check.sh <sha>` → PASS/FAIL per item. Any FAIL
     → report, no tag.
   - All PASS → I read the brief and deep-read flagged steps via /explain; on my "go", tag
     `release/<slug>-<n>`, deploy to STAGING, run the seeded smoke, and STOP. I deploy prod (or
     say "go prod"); then mark the window's deltas applied-prod, add the Promotions row, append
     "shipped in release/<slug>-<n>" under Later in each included step record, and log it.

HARD GATES (never violate):
- Respect the dependency graph — start a step only when its prerequisites are "passed"; run
  independent steps (disjoint files, no edge) in parallel; never run two steps that edit the same
  files at once.
- Never proceed past a step that isn't "passed"; never skip a Verify; never weaken a project rule,
  a test, or a Verify to pass a check — escalate to me instead.
- STOP and require my explicit "go" before any DESTRUCTIVE step (file/data deletes, infra
  decommission, secret rotation, irreversible migration) and before any HUMAN-SIGN-OFF step
  (validation/dogfood/load test). Never auto-run a paid operation, a deploy, or a production
  migration — surface that I must run/authorize them. Never deploy a tag to production yourself;
  never release the window cap by changing its numbers.
- <List the specific destructive/sign-off step numbers here, e.g. "S8 is a HUMAN sign-off and S9 is
  DESTRUCTIVE — STOP before S9 and require my explicit go.">
- A hotfix on a deployed tag creates row `S-hotfix` whose merge-back into `<slug>/main` runs before
  any other step.
- Out of budget (4 cycles + at most 2 logged extensions on a step, or the run's turn budget) →
  the stuck trade-off above, or blocked + summary. Never a silent "one more try".

Begin now with the session-start ritual, then SETUP (if needed), then the first eligible step(s).
Report a one-line status after each step; keep prose minimal. When every step in this segment is
passed or a stop condition hits, end with: rows passed/blocked with SHAs and record links,
deferred gates now due, new Learnings, and the exact next action for me.
```

---

## Caveats (read before running)

1. **Review entry points.** The prompt has the orchestrator confirm them in SETUP. Point each diff
   area at whatever the repo ships (a review agent/skill, a `/code-review` command, or the fallback
   reviewer contract). Don't assume an agent exists — check. A reviewer subagent with
   `memory: project` keeps recurring findings across steps.
2. **Branch + worktree per step** gives review a clean, scoped diff and lets a failed step be
   discarded without unwinding others. Gotcha: Claude Code subagent worktrees branch from the
   repo's *default* branch, or — with `worktree.baseRef: "head"` — from the *driver session's*
   current HEAD (`baseRef` can't name a branch). Neither is `<slug>/main` unless the driver is on
   it, so the worker's explicit `git switch -C <slug>/S<N> <slug>/main` is what guarantees the
   branch point. Merges run in the driver's checkout: git refuses to check out a branch another
   worktree holds. Add `.claude/worktrees/` to `.gitignore` and carry `.env`-style files via
   `.worktreeinclude`. The change reaches the trunk via a normal PR at the end.
3. **Fresh subagents are the real context-hygiene win** — each step's worker/reviewer starts clean
   and stays short-lived. The orchestrator's own compaction between steps, backed by the progress files
   as durable state, is the reliable part. Add the `SessionStart` (matcher `compact`) hook from
   `harness-loop.md` §8 so a compaction re-injects the "read the main progress file + log tail" pointer.
4. **Fixer = fresh by default.** A fresh subagent given the branch diff + the review issues is
   robust. Resuming the original worker (`SendMessage` to its id/name — it keeps its full context)
   is fine for a one-line fix; prefer fresh when the *approach* was wrong.
5. **Concurrency.** Default cap is 20 concurrent subagents (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`).
   Each in-flight step is a worker or a reviewer at a time, so 4–6 parallel steps is comfortable.
6. **Permissions.** Background subagents surface permission prompts in the main session; pre-add
   bootstrap/test/build/lint/`git` commands to `permissions.allow` (or run in auto mode) so an
   unattended run never stalls. Protect the steps doc and existing tests with the `PreToolUse` hook
   in `harness-loop.md` §8.
7. **Deferred gate.** Steps whose Verify needs live infra, a deploy, paid calls, or a production
   migration can't be fully run in an offline loop — record them in the main progress file's "Deferred
   verification gate" and run them, with human authorization, before the sign-off/destructive steps.
8. **`/goal` mechanics.** The evaluator runs no commands and reads no files: the condition must be
   provable from what the orchestrator surfaces (paste the main status table and the full-verify
   output at the end of each turn). If the orchestrator answers several turns without tool use,
   `/goal` pauses the loop and hands control back — a signal it's stuck, not a bug. Idle check-ins
   (default 30 min) cover background subagents still running.

## Agent-teams variant (experimental, interactive sessions only)

With `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` in an interactive session (teams never form under
`claude -p`), the same prompt works as a **lead** with 3–5 teammates. Differences:

- Create the shared task list from the steps doc: one task per step, `addBlockedBy` from the
  dependency graph. Teammates **self-claim** the next unblocked task (file-locked claiming prevents
  double work); dependent tasks unblock automatically on completion.
- Teammates are **not worktree-isolated** — a teammate must create its own worktree/branch for its
  step, or you partition steps so no two concurrent teammates share files (the Edits sets already
  give you this).
- Add a `TaskCompleted` hook that exits 2 unless the task's Verify evidence is present — this is
  the mechanical version of "never mark passed without proof". `TeammateIdle` exit 2 sends a
  teammate back to work.
- Review stays a *separate* teammate or subagent (never the implementer). Teammates message each
  other directly, which is the point: use it for cross-layer steps (schema ↔ API ↔ client) that
  need negotiation, not for a mostly serial graph.
- Known limits: no resume of in-process teammates after `/resume`; task status can lag (check the
  main progress file, nudge); the lead may stop early — the `/goal` wrapper is what keeps it honest.

## Optional: PR/issue-board mode instead of the direct loop

If the repo runs a PR or issue-board pipeline you'd rather use: file each step as a ticket whose body
is the step's fenced prompt, then drive it through that pipeline (implement → PR → review → fix →
re-review). Same steps, same reviewers, but async and visible on the board. `/loop <interval>` (or
a dynamic `/loop`) can babysit the open PRs — CI status, review comments — between steps. Pick one
runner per change.
