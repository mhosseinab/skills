---
name: implementation-orchestration
description: "Plan and orchestrate a substantial piece of work — implement a PRD or spec, or run a migration, refactor, decommission, schema change, dependency upgrade, or greenfield build too big for one PR — as an agent harness loop: ordered, independently verifiable steps driven by a fresh-context worker → independent reviewer → fix loop with durable file-based state. Picks the driver (Claude Code dynamic workflow, in-context subagent orchestrator under /goal, or a /batch sweep) by decision tree and discovers the repo's own bootstrap/test/lint/CI/worktree conventions at runtime. Use for 'implement this PRD', 'plan the X migration', 'break this refactor into reviewable steps', 'turn this into a workflow', 'run this as a loop overnight'. Not for a one-PR change or for executing one already-written step."
---

# Implementation Orchestration

Large changes succeed when they are **planned as a sequence of small, independently verifiable
steps** and **executed through a fresh-context worker → independent reviewer → fix loop** whose
**state lives in a file, not a transcript**. This skill turns that method into four hand-off
documents plus a runnable driver, so a big change becomes reviewable, resumable, partly parallel.

Your output is **planning documents + a driver**, never hand-written production code. Workers and
reviewers (a dynamic workflow, an in-context orchestrator, or a `/batch` sweep) write and verify
the code against your spec.

Three ideas carry the method — every rule below protects one of them:

- **Standalone, independently verifiable steps.** Each step lands, verifies and commits on its
  own. If a step cannot be verified without the next one, the split is wrong.
- **State lives in files, not a transcript.** The progress files are the source of truth; a fresh
  session picks up from it. Prefer a **context reset** (new worker + the file) over compaction —
  models lose coherence as context fills and wrap up early.
- **The doer never grades its own work.** Agents skew positive, declare victory early, leave
  stubs. A step is done when an *independent* check re-ran the Verify block and saw real evidence.
  "Should pass" is not a result; no rule, test or Verify is ever weakened to produce one.

## Use this when / don't

**Use it** to plan or scope a substantial build or change (a PRD/feature, migration, refactor,
decommission), break one into ordered reviewable steps, get a workflow / subagent / loop execution
plan (including unattended runs), or backfill prompts, a driver or a tracker onto an existing plan.

**Don't use it** for a one-PR change (edit directly) or for *running* one already-written step.
One mechanical transformation over many files with no ordering ("convert 400 components to TS")
needs no step plan — see `/batch` in the decision tree.

## The four deliverables

Write to the repo's design-doc location: **`docs/` if it exists → else next to the rules doc
(`CLAUDE.md` / `AGENTS.md` / `CONTRIBUTING.md`) → else a new `docs/`.** `<slug>` = a short kebab
id (`pg-partitioning`, `auth-extraction`).

| File | Role | Holds |
|---|---|---|
| `<slug>-plan.md` | **the why** | rationale, scope + boundary, current state (verified `file:line`), harness facts, target architecture, design forks resolved, phased rollout, decommission checklist, risks/rollback, acceptance criteria with evidence |
| `<slug>-implementation-steps.md` | **the how** | ordered `S0..Sn` (S0 = harness), each with Goal, Depends-on, **Files**, **Deploy delta**, a paste-ready prompt, a real Verify block; the dependency graph; `hotspots:`; the rules prompts restate. **Read-only for workers.** |
| `<slug>-workflow.md` **or** `<slug>-orchestrator-prompt.md` | **the driver** | how to run the steps — a **dynamic workflow** (segmented at every gate) or an **in-context orchestrator** (inline gates, under `/goal`) — implementing the loop contract |
| `<slug>-progress.md` | **durable state** (main file) | compact `S0..Sn` status table linking each passed step's record, gates + budgets, deferred gates, window, open work, active CARRY-FORWARD, learnings (≤ 15), promotions. Beside it: `docs/progress/<slug>/steps/S<N>.md` (one record per passed step: evidence, cycles, findings, decisions) and `docs/progress/<slug>/log.md` (chronological, append-only) |

Plus, in the repo: `DEPLOY_DELTAS.md` (the env-change ledger), `docs/ARCHITECTURE.md` + `docs/decisions/`
(legibility), and the repo-specialized subagents under `.claude/agents/` (installed by S0 from this
skill's `agents/`).

Templates under `references/` — **read the matching one before writing each file**:

- `references/harness-loop.md` — **the loop contract** every driver implements: roles,
  session-start ritual, worker/reviewer/fixer contracts, evidence rules, state handoff, budgets and
  stop conditions, hook recipes, unattended runs, harness audit. **Read before Phase 4.**
- `references/plan-template.md` · `references/steps-template.md` · `references/progress-template.md`
- `references/workflow-template.md` (driver A) · `references/orchestrator-template.md` (driver B,
  `/goal`, agent-teams variant)
- `references/workflow-patterns.md` — fan-out → refute → synthesize briefs for grounding/planning
- `references/promotion.md` — **integration & promotion**: squash-merge + hotspots, deploy deltas +
  env contract, tag-based promotion with `promote-check`, window cap, promotion brief + flag
  budget, legibility on demand, hotfix path, audit metrics. **Read before Phase 3.**
- `agents/README.md` — the subagent set this skill ships (implementers, reviewers, loop mechanics,
  promotion/legibility, grounding) and how S0 installs them into `.claude/agents/`.
- `scaffold/` — files S0 drops into the repo: `/explain` and `/promote` skills,
  `scripts/promote-check.sh`, `DEPLOY_DELTAS.md`, `docs/ARCHITECTURE.md`, ADR template.

## Operating procedure

Work top-down; each phase has a **Done-when** bar. Don't advance on a half-finished phase — the
cost compounds below it. Phases 0–5 are the **initializer session**; every later worker session
boots from the files with zero history.

### Phase 0 — Confirm the change in one breath (with the human)

State the end state, *why now*, and an explicit **"what does NOT change"** boundary in 2–3
sentences. Resolve ambiguity and escalate product/irreversible calls **now**, not mid-build.
**Done when** you can say the end state and boundary in one breath and no fork is open.

### Phase 1 — Discover the repo's conventions and its harness

This replaces project-specific knowledge and decides how much *mechanical* backpressure the loop
gets. Detect from the real source, never assumption:

- **Rules doc / invariants** — `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `CONTRIBUTING.md`,
  `docs/`, `ADR/`. Quote the relevant subset into the steps doc.
- **Bootstrap** — how a fresh checkout/worktree becomes runnable (install, `.env` /
  `.worktreeinclude`, services, seed data). No single command? S0 creates one.
- **Build / test / lint / typecheck** — scripts, task runners, and the **CI workflow** (the most
  reliable "what must pass"). Record exact invocations; split the **fast subset** (loop) from the
  **full suite** (merge gate). A repo `/verify` or `/run` recipe is authoritative.
- **Mechanical guardrails** — linters, custom rules, pre-commit, `.claude/settings.json` hooks. If
  the change's key invariant has no mechanical check, S0 adds a **tripwire** (grep-test or lint).
- **Codegen / generated artifacts** — a step touching the source MUST run the regen.
- **Review setup** — `.claude/agents/`, review skills/commands, `CODEOWNERS`, PR templates; is
  the repo on GitHub with `gh` authenticated (`gh auth status`)? LOW review findings become issues.
- **Branch / commit / PR conventions**, worktree setup (`.claude/worktrees/`, `worktree.baseRef`).
- **Flag / rollout mechanism** — how this repo ships dark and rolls back.
- **Runtime observability** — how a worker proves behavior end to end (dev server + `curl`,
  browser, CLI, logs).
- **Deploy target truth** — where the environment's truth lives (repo config like `wrangler.toml`
  / compose / Terraform; CLI-only secrets; console-only settings); whether a **staging/preview
  environment** exists; how deploys and rollbacks happen today. Write the answer into plan §2 —
  it decides whether `promote-check` can be real (see `promotion.md`, hidden assumption).
- **Hotspots** — files most steps will touch (route/registry indexes, schema, lockfile, generated
  code). They set the parallelism ceiling.

```bash
ls CLAUDE.md AGENTS.md .cursorrules CONTRIBUTING.md 2>/dev/null
ls -d docs ADR adr .github/workflows .claude/agents 2>/dev/null
cat package.json 2>/dev/null | jq -r '.scripts'; cat Makefile Justfile Taskfile.yml 2>/dev/null
sed -n '1,80p' .github/workflows/*.y*ml 2>/dev/null
cat .worktreeinclude .claude/settings.json 2>/dev/null; git log --oneline -15
```

**The greenfield case is a finding, not an exception.** No test command, lockfile or CI → say so
in the plan and make **establishing the toolchain the S0**. Until it lands, the only honest
Verify is a build or a file-existence check. Never write a Verify against a command the repo
will not have by that step.

**Done when** the bootstrap, fast + full verify, lint, codegen commands, the rules subset, the
guardrails (+ tripwire), review entry points, flag mechanism and e2e method are written down.

### Phase 2 — Write the plan (`<slug>-plan.md`)

Ground EVERY current-state claim in real code with `file:line` — never from memory. Surface the
real design forks and **resolve them now**. Be ambitious on *product* scope, light on
implementation detail — early technical over-specification cascades into wrong steps. Wide
surface? `workflow-patterns.md` Patterns 1–2. **Done when** §2 is verified, every §4 fork is
decided, and the rollout starts with the harness phase and ends with destructive/sign-off work.

### Phase 3 — Decompose into standalone, verifiable steps (`<slug>-implementation-steps.md`)

Ordered `S0..Sn`, each landing, verifying and committing on its own. **S0 is the harness step**
(bootstrap script, tripwire, integration branch). Each step: Goal, Depends-on, **declared file
set**, paste-ready prompt, real Verify. Draw the **dependency graph** (it doubles as the
parallelism plan — disjoint files + no edge = concurrent); ship early steps dark behind a flag
(no flag mechanism → additive-only changes, don't invent a framework); destructive and sign-off
steps **last**. Size each step for **one fresh worker session**. Every step declares its
**Deploy delta** (`none | codified | scripted | manual`); non-empty deltas are what the window cap
counts. S0 also installs the harness in `promotion.md` §8 (env contract, hotspots, ledger,
`promote-check`, `/explain`, `/promote`, docs skeleton, subagents). **Hotspot gate:** if >25% of
steps touch a hotspot, insert a refactor-for-parallelism step first. Validate with Pattern 3.
**Done when** every Verify runs without the next step; every prompt names files to read, restates
only its rules, and says what is forbidden; every Verify is quiet exact commands + expected
results (fast in the loop, full at merge, e2e for user-visible behavior) that a stub or an edited
test cannot satisfy; no missing edges, no unordered same-file overlap.

### Phase 4 — Choose and write the driver

Read `references/harness-loop.md`, pick via the decision tree, write the matching driver doc wired
to Phase 1's specifics; segment at every gate. **Done when** the driver names the integration
branch, bootstrap, per-area reviewers, fast/full verify, budgets, stop conditions, and every gate.

### Phase 5 — Seed progress and hand off (`<slug>-progress.md`)

Seed the main file with `S0..Sn = pending` (`pending | in_progress | passed | blocked`), gates +
budgets, deferred gate; start `docs/progress/<slug>/log.md` (first entry: `SEEDED`) and
`docs/progress/<slug>/steps/.gitkeep` (step records land beside it). **Commit the four docs** so the start
is a known SHA. **Done when** the docs agree
(slug, ids, graph) and you can hand over a 3-line summary + how to start: `ultracode:` / "use a
workflow" for a segment; the `/goal` line + pasted prompt (or `claude -p "/goal …"`) for the
orchestrator; `/promote` when the first window is ready.

## Choosing the driver (decision tree)

All drivers run the same docs and the same loop contract; they differ in **who holds the loop**,
**whether a human can act mid-run**, and **how much sequencing exists**.

0. **Codemod-shaped** (one transformation, many files, no ordering)? → no step plan. **`/batch`**
   (5–30 worktree-isolated subagents, one PR each) or a workflow `pipeline()` over the file list.
   Still write plan §2/§4 and one Verify — a wrong verifier converts everything wrong, fast.
1. **Dynamic workflows available?** (all paid plans; Pro toggles them in `/config`; API, Bedrock,
   Google Cloud's Agent Platform, Foundry.) A `Workflow` tool or `/workflow-authoring` skill in your
   list means yes. Unsure → ask one question, or default to the orchestrator (runs everywhere).
   - **No / unknown** → **orchestrator** (`orchestrator-template.md`).
2. **Human needed *mid-orchestration*** (inline sign-off, product call, "review then continue")?
   - **Yes** → **orchestrator.** A workflow has zero mid-run human interaction; each such point
     would force a relaunched run. The orchestrator stops inline, takes your "go", continues.
3. **Otherwise** — gate-free or cleanly segmentable, maximum parallelism, loop out of context →
   **dynamic workflow** (`workflow-template.md`); the saved script becomes `/<slug>-seg<N>`.

| | Dynamic workflow | Orchestrator (+ `/goal`) | `/batch` |
|---|---|---|---|
| Mid-run human | none — gates are relaunched runs | inline stop → "go" → continue | none (review PRs) |
| Loop lives in | a background script | the orchestrator's context, kept going by a fresh `/goal` evaluator | the bundled skill |
| Parallelism | native, ≤16 concurrent agents | independent disjoint-file steps at once (cap 20 subagents) | 5–30 worktrees |
| Resume | in-session; `--resume` replays cached results; progress files are cross-session memory | re-paste anytime; `/goal` survives resume | rerun remaining files |
| Needs | paid plan | any agent that spawns subagents | Claude Code |
| Best for | large, gate-light, segmentable | inline gates; turn-by-turn; unattended `claude -p` | homogeneous codemods |

**Agent teams** (experimental, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`, interactive only): an
orchestrator variant — lead + 3–5 teammates self-claiming steps from a shared task list with
dependencies. Worth it when independent tracks need to *talk* (frontend ↔ backend ↔ tests); not
for a serial graph. Teammates aren't worktree-isolated — partition by declared file sets. See
`orchestrator-template.md`.

## The loop, in one paragraph (full contract: `references/harness-loop.md`)

Every fresh context runs the **session-start ritual** — `pwd`, explicit step branch off
`<slug>/main`, bootstrap, `git log`, read the progress main file + log tail, fast verify green —
before editing.
A **worker** implements one step, may not touch existing tests / the steps doc / files outside
its set, leaves no stubs, runs its Verify, pastes quiet output, commits, stops. A fresh
**reviewer** re-runs Verify, reads the test diff first, exercises user-visible behavior end to
end, returns a verdict + `[HIGH|MEDIUM|LOW] file:line` findings, never fixes. **Only MEDIUM/HIGH
findings stop the loop**; LOW findings are filed with `gh issue create` and the step moves on. A
fresh **fixer** addresses the MEDIUM/HIGH findings — budget **4 cycles**, at most 2 more when
cycles show measurable progress; stuck means the driver stops and hands the human a **fix vs.
file-an-issue-and-move-on** trade-off with a recommendation, never a silent retry. Workers decide
uncovered edge cases on their own strong recommendation (reported as `Decision:` lines), asking
only for product/irreversible forks. The **driver** merges in its own `<slug>/main` checkout, runs the
full suite, writes the step record + main row + log entry *before* anything that could lose
context (workers never touch the progress files), and stops at
every gate, budget, blocker, or decision. Completion is **judged** (`/goal` evaluator or human
reading the progress files), never declared. Budgets, severity policy, the stuck trade-off script,
hook recipes, unattended-run mechanics, and the harness audit live in `harness-loop.md`.

## Integration & promotion, in one paragraph (full spec: `references/promotion.md`)

Merging and deploying are **separate acts**. The `integrator` squash-merges each passed step onto
`<slug>/main` (one commit per step; hotspots serialized; generated files regenerated at merge;
conflicts rebased by the fixer or the step redone — never by you). Every step's **Deploy delta**
lands in `DEPLOY_DELTAS.md`; S0 ships an **env contract** whose validator probes bindings, not just
keys. **Promotion is a tag** (`release/<slug>-N`) that `promote-check` must pass (full suite, env
validator on staging, tripwire, no test tampering, `down` for every migration, all deltas applied
on staging, ancestry of deployed tags, doc-truth) → staging → seeded smoke → prod; rollback is the
previous tag. The loop **pauses at unapplied deltas ≥ 3 or unpromoted steps ≥ 8** and may propose
delta-free promotions rather than idle. You read **one one-page brief per segment** (fresh agent,
from artifacts, with a "Not verified" section) and deep-read only **flagged steps (≤ 20%)** with
`/explain`; the map (`docs/ARCHITECTURE.md`) and ADRs are maintained by the loop, ship only with
the code they describe, and are spot-checked against code at every promotion. Hotfixes branch
from the deployed tag and merge back as `S-hotfix` before anything else.

## The step shape

| Field | Why |
|---|---|
| `### S<n> — <title>` | stable label the progress table and runner key on |
| **Goal** | the single observable outcome |
| **Depends on** | the graph edge; the "only when prereqs passed" gate |
| **Files** | the declared set — **what makes parallelism safe**; overlapping sets never run concurrently; the reviewer flags out-of-set edits |
| **Deploy delta** | `none` or typed `codified(...) / scripted(...) / manual(...)` — appended to `DEPLOY_DELTAS.md`; what the window cap and `promote-check` count |
| fenced **prompt** | pasted verbatim into a worker; self-contained; restates only its rules; says what is forbidden |
| **Verify** | real, quiet commands + expected result; run by the worker, **re-run by the reviewer** |

> ### S2 — Add the `status` column (nullable, backfilled) — expand phase
> **Goal:** the new column exists and is populated; the app still reads the old path.
> **Depends on:** S1. **Files:** `migrations/0007_add_status.sql`, `tests/db/test_0007.py`.
> **Deploy delta:** codified(`migrations/0007` — runs via the deploy pipeline; `down` verified).
> ```
> Read migrations/0006_*.sql and tests/db/test_0006.py first. Add a migration that adds
> `orders.status` as NULLABLE with a default, plus a backfill from `orders.legacy_state`. Do NOT
> change any read path yet (that's S4). Rule: every migration ships a reversible `down`. Add a
> test that applies the migration on the scratch DB, asserts zero NULL statuses after backfill,
> and asserts `down` drops the column. Do not edit or skip any existing test. Run the Verify
> block and paste the ACTUAL output.
> ```
> **Verify:** `make db-scratch && pytest -q tests/db/test_0007.py` → `2 passed`;
> `psql $SCRATCH -c "select count(*) from orders where status is null"` → `0`;
> `make db-down N=0007 && psql $SCRATCH -c '\d orders' | grep -c status` → `0`; full suite green
> at merge.

## Verification

A Verify block = the discovered command(s) for the step's area **plus the expected result**.
Prefer exact CI invocations. Four rules make it work inside a loop: **quiet and grep-able**
(noise burns context and hides failures); **fast in the loop, full at the merge gate** (an agent
can't tell time and will rerun a 40-minute suite instead of progressing); **end-to-end for
user-visible behavior** (unit tests + `curl` still ship features that don't work as a user);
**the verifier must be nearly perfect** (the agent solves whatever the check measures).

| Stack | Typical verify |
|---|---|
| JS/TS | `npm test -- --silent` / `vitest run --reporter=dot`; `tsc --noEmit`; `eslint .`; `npm run build` |
| Python | `pytest -q [--failed-first]`; `mypy <pkg>`; `ruff check`; `python -m build` |
| Go | `go test ./...`; `go vet ./...`; `golangci-lint run`; `go build ./...` |
| Rust | `cargo test -q`; `cargo clippy -- -D warnings`; `cargo build` |
| JVM / Android | `./gradlew test -q`; `./gradlew assembleDebug` |
| DB migration | apply on a scratch DB → assert schema/rowcount → **and** assert the down/rollback |
| Service / API | contract test or `curl` smoke against a local instance; golden-response diff |
| UI | browser automation through the real flow; what was observed |
| Any | the change's own test RED→GREEN; tripwire grep empty; CI green on the branch |

Anything needing live infra, paid calls, a deploy, or a third party's real data is a **deferred /
gated** check — run at a boundary with human authorization, never inside an unattended run.

## Review routing

- This skill ships a reviewer set in `agents/` (S0 installs and specializes them): **always-on**
  `test-integrity-reviewer` + `spec-conformance-reviewer`; by diff area `security-reviewer`,
  `migration-reviewer`, `contract-drift-reviewer`, `idempotency-concurrency-reviewer`,
  `state-integrity-reviewer`, `performance-reviewer`, `infra-ops-reviewer`,
  `ui-conformance-reviewer`, `platform-reviewer`. Route **by diff area**, dispatch matching ones
  **concurrently** (in a workflow, as `agentType`). Reviewers carry `memory: project` so recurring
  issues accumulate across steps. Repo-native review agents take precedence where they exist.
- **Reviewers never edit.** `VERDICT: PASS | PASS_WITH_ISSUES | CHANGES_REQUESTED` + numbered
  `[HIGH|MEDIUM|LOW] file:line — problem — fix`. Any MEDIUM/HIGH → CHANGES_REQUESTED; LOW-only →
  PASS_WITH_ISSUES → `gh issue` per finding, merge, next step. A weakened test is always HIGH.
- **Merge, don't concatenate.** HIGH → MEDIUM → LOW, deduplicated, contradictions visible.
  High-stakes steps get several independent reviewers; one MEDIUM/HIGH objection is
  CHANGES_REQUESTED.

## Execution conventions (bake into the driver)

- **Branch per step** off `<slug>/main`, in a worktree where supported (`isolation: worktree`,
  `claude --worktree`). The driver stays on `<slug>/main`; workers branch explicitly (worktrees
  don't branch from the integration branch on their own). **Squash-merge** per step (`S<N>: title`);
  hotspots serialized; generated files regenerated at merge. Trunk via promotion tags, then a
  normal PR at the end.
- **One step per fresh worker; a fresh subagent per fix** — the lever against one-shotting and
  the main context-hygiene win.
- **Plan before acting** on high-blast-radius steps (schema, auth, trust boundaries, anything
  irreversible); use an advisor/plan-review mechanism where one exists. No blind edits.
- **Route model and effort by step.** Cheap model for mechanical steps; strongest for
  architecture, schema, trust boundaries. Reviewers at high effort — a cheap reviewer
  manufactures confidence.
- **Commit hygiene:** stage by name, repo convention, no hook bypass, never force-push. One
  commit per passed step is the audit trail and rollback unit.
- **Steps doc and existing tests are read-only for workers** — enforced by hook where possible.
- **Board mode (optional):** file each step as a ticket and drive it through the PR pipeline;
  `/loop` babysits open PRs. One runner per change.

## Hard gates (never auto-cross)

1. **Destructive** — deletes, decommission, dropping a column, secret rotation.
2. **Paid or live** — a deploy, a production migration, a paid eval.
3. **Human sign-off** — validation, dogfood, load test, device trial: the run stops, a written
   go/no-go is recorded, then it continues.
4. **Third-party live data** — the first real write to a customer's or team's live system.
   Develop against a fixture copy; the first real write is its own gated step, human watching.

Always: prerequisites `passed` before a step starts; no overlapping file sets concurrently; never
skip a Verify; never advance past a non-`passed` step; never weaken a rule, test or Verify to pass
a check — escalate; a step needing an architectural/product decision is `blocked` with the
question written down, not retried. **Promotion is human-triggered and `promote-check`-gated;
the loop never deploys a tag on its own**, and never releases the window cap by raising it.

## Long horizons: expand steps phase by phase

For many-phase changes — especially greenfield builds — steps written now for a far-later phase
are fiction. Specify in full only phases whose inputs are decided. Later phases get **step
stubs** (id, title, goal, depends-on, file set, the *source* of the eventual Verify) plus an
expansion gate in the driver: *before phase P, expand its stubs against the code that now
exists.* Say in the plan which phases are stubs.

## Patterns worth reaching for

- **Fixture parity across languages** — one canonical fixture file for the tricky shared
  behaviour every language's tests consume; divergence becomes a failing test.
- **Generate the stub from the contract** — a mock generated from the API spec cannot drift.
- **Tripwires that ratchet** — today's count of the old pattern as the ceiling, tightened to 0 in
  the decommission step.
- **Fan out → refute → synthesize** for grounding and planning (`workflow-patterns.md`
  Patterns 1–4), independent of the driver.

## Quality bar / common failure modes

- **Not independently verifiable** — Verify needs the next step → merge or re-split.
- **Current-state fiction** — guessed "today" → steps edit the wrong lines. Anchor `file:line`.
- **Undecided forks in steps** — "decide whether to…" → lift into plan §4.
- **"Should pass" verifies** → exact command + exact expected result.
- **Self-graded completion** — nobody re-ran Verify; the chain collapses three steps later.
- **Premature victory / stubs** — context filled → smaller steps, one per session, skeptical review.
- **Verifier gaming** — green by editing a test → read-only tests, tripwires, test diff first.
- **Test-noise time sink** → fast subset, quiet output.
- **Plan drift** — several steps no longer match the code → regenerate from the plan.
- **Inventing commands the repo lacks** → verify with what Phase 1 found; no suite → build + smoke.
- **Undeclared file sets** → two workers edit the same file.
- **Destructive-first ordering** → irreversible goes last, gated.
- **Bloated prompts** → only the rules the step touches; files by path.
- **Green wall** — checks green, prod broken → probing validator, staging on seeded data, same
  tag on staging first.
- **Brief fatigue** — the human rubber-stamps → one page, flag budget ≤ 20%, brief-to-tag alarm.
- **Frozen window / big-bang promotion** — cap raised until deltas pile up → delta-free
  promotions, never a higher cap.
- **Legibility theater** — map drifts from code → docs ship with code, doc-truth in the gate.
- **Over-built harness** — every rule encodes an assumption about the model; drop what wasn't
  load-bearing after a smooth segment.
