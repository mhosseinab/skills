# Template — progress state (main file + step records + log)

The driver's memory (SKILL.md Phase 5). It exists so a context compaction, a crashed run, or a fresh
session never loses the place: state lives in files, **never** in a transcript. It is also the
handoff artifact between the initializer (the planning session) and every worker session after it.

State is split in three so the part every session reads stays small no matter how long the run is:

| File | Holds | Who writes | Who reads it at session start |
|---|---|---|---|
| `docs/<slug>-progress.md` (**main**) | current status, gates, rules in force, open work, links | driver, `integrator`, `/promote` — driver checkout, one writer at a time | everyone, in full |
| `docs/progress/<slug>/steps/S<N>.md` (**step record**) | the full record of one **passed** step: evidence, review cycles, findings, decisions, failed approaches, CARRY-FORWARD | `integrator`, once, when the step passes; later lines appended under *Later* | only when needed (a prerequisite's CARRY-FORWARD, a redo, `/explain`, the promotion brief) |
| `docs/progress/<slug>/log.md` (**log**) | append-only chronological log; one entry may name several steps | driver, `integrator`, `/promote` — driver checkout, one writer at a time | the last ~30 lines (`tail -n 30`) |

Paths assume the design-doc directory is `docs/`; if the plan lives elsewhere, `progress/` sits
beside the main file there and every link stays relative.

**How to use:** in Phase 5 seed the main file with every step `pending`, the log (first entry
`SEEDED`) and `steps/.gitkeep`; write the
main row + a log entry **before** anything that could lose context; read the main file and the log
tail first on every start/resume (the session-start ritual in `harness-loop.md` §1).

**Only the driver checkout writes state.** Workers, fixers, and reviewers never edit these files;
they return a report and the driver or `integrator` records it. Parallel step branches that each
appended to one shared file would conflict on every merge — the progress files would become a
hotspot. Per-step records avoid that by construction: each step gets its own file. Every state
write is committed on `<slug>/main` right away as `progress: <what>`, touching only these files (plus
`DEPLOY_DELTAS.md` at merge), so a crash loses nothing and the step's code stays in its single
`S<N>: <title>` commit.

**One writer at a time.** Writers share one checkout, so their commits must never interleave with a
merge in progress. In the orchestrator the integrator runs in the foreground and the driver writes
only while no integrator is running; in a workflow every integrator call (merge or record mode) goes
through one serialized lane in the script; `/promote` writes only when no run is in flight.

**What moves where when a step passes:** the step's Failed approaches, decisions, LOW findings,
review cycles and full evidence move out of the main file into its step record; the main row
shrinks to one line with a link; its CARRY-FORWARD stays in the main file's *Active CARRY-FORWARD*
list until the step that consumes it passes. The main file is therefore bounded by one row per step
plus in-flight and blocked work: the window cap limits the first, and every blocked step is a stop
condition, so neither piles up. The sections that would otherwise grow have pruning rules: a
deferred gate is removed once it has run (its result goes in the log), Promotions keeps the last
three tags (every release is in the log), Learnings is capped at 15, and a CARRY-FORWARD that binds
every later step is really a rule — it moves to *Gates and rules in force*.

**Markdown vs JSON.** Keep the human-readable table below. If workers keep "tidying" it, or you want
a script to gate on it, add a companion `<slug>-progress.json` (`{"steps":[{"id":"S1",
"status":"pending","attempts":0,"sha":null,"record":null}]}`) and make the JSON the value the driver
keys on. One of the two is authoritative; say which in the header.

---

## 1 · Main file — `docs/<slug>-progress.md`

```markdown
# <Change title> — Orchestration Progress

**Durable state for the driver.** On start/resume, RUN THE SESSION-START RITUAL (pwd → bootstrap
`<cmd>` → `git log --oneline -15` → read this file → `tail -n 30 docs/progress/<slug>/log.md` →
fast verify `<cmd>` green) before acting. Workers never edit this file; they report, the driver writes.
Source script: `<slug>-implementation-steps.md` (S0..S<n>, read-only) — dependency graph lives there.
Worktree: `<path>` · Integration branch: `<slug>/main` · Initial commit: `<sha>`
Step records: `docs/progress/<slug>/steps/` · Log: `docs/progress/<slug>/log.md`
Review routing: <diff-type → reviewer mapping confirmed at SETUP>.
Tripwire baseline: <int> · Authoritative status: this table <or `<slug>-progress.json`>.

## Gates and rules in force
- Respect the dependency graph: start a step only when its prerequisites are `passed`; run
  independent steps (disjoint file sets, no edge) in parallel; never two steps on one file at once.
- One step per fresh worker; the reviewer re-runs Verify; a row is `passed` only when its step
  record exists and cites the reviewer's evidence.
- Existing tests, the steps doc, and Verify blocks are read-only. No stubs.
- Budget: 4 review cycles per step; at most 2 more on measurable progress (each extension logged);
  stuck → stop and give the human the fix-vs-move-on trade-off. Run turn budget: <N>.
- Severity routing: HIGH/MEDIUM → fix cycle. LOW → `gh issue create --label "<slug>,low"`, recorded
  in the step record; no `gh` → the finding goes in the step record's *Deferred* section. A
  weakened/skipped test is always HIGH.
- STOP before destructive and human-sign-off steps; require an explicit "go".
  <Name them: "S<k> = human sign-off. S<k+1> = DESTRUCTIVE (deletes …) — require go.">
- Never auto-run paid/live operations. Promotion (`/promote`) is human-triggered and
  `promote-check`-gated.
- Window cap: pause at unapplied deploy deltas ≥ <3> or unpromoted steps ≥ <8>; propose a
  delta-free promotion instead of idling; never raise the cap. Hotspots: <list or "see steps doc">.

## ⚠️ Deferred verification gate (before the sign-off / destructive steps)
> Remove a gate once it has run; log its result.
- S<k>: <command/scenario that needs live infra>.
- S<k>: <the validation that proves the behavior on real data/load>.

## Window
Last promotion: `release/<slug>-<n>` at `<sha>` — brief `docs/briefs/release-<slug>-<n>.md`.
Unpromoted passed steps: <k> / <8> · Unapplied deploy deltas: <k> / <3> · Deferred LOW:
<gh issue list --label "<slug>,low" URL | "no gh: see step records' Deferred sections">.

## Status
| Step | Title | Status | Att. | SHA | Record | Note |
|------|-------|--------|------|-----|--------|------|
| S0 | Harness: bootstrap, tripwire, branch | passed | 1 | `a1b2c3d` | [S0](progress/<slug>/steps/S0.md) | |
| S1 | <title> | passed | 2 | `e4f5a6b` | [S1](progress/<slug>/steps/S1.md) | 1 LOW filed |
| S2 | <title> | in_progress | 1 | — | — | worker on `<slug>/S2` |
| S3 | <title> | blocked | 4 | — | — | see Open work |
| S4 | <title> | pending | 0 | — | — | |

> Status: pending | in_progress | passed | blocked. A step the human "moved on" from is `passed`
> with verdict PASS_WITH_ISSUES; its remaining findings sit in its record's Deferred section. A
> reverted step goes back to `blocked`; its record is renamed `S<N>.reverted-<sha>.md`. **Note ≤ 1 line**; anything longer belongs in
> *Open work* (not yet passed) or the step record (passed). `Record` links exist only for `passed`.

## Open work (steps not yet passed)
> Everything a fresh worker or the human needs about in-flight and blocked steps. When a step passes,
> the integrator moves its entry into the step record and deletes it here.
- **S3 — blocked** (4 cycles, no measurable progress). Question for the human: <…>.
  Fix-vs-move-on: <trade-off, recommendation>. Failed approaches: attempt 2 <approach> — <why>;
  attempt 3 <approach> — <why>.
- **S2 — in progress**, attempt 1. <nothing yet | failed approach from a previous attempt>.

## Active CARRY-FORWARD
> Constraints a passed step established that a later step must honor. Removed when the consuming
> step passes (the consumer's record repeats it as "honored").
- From S1 → S4, S6: callers must handle NULL `status` until S6.

## Learnings (≤ 15, curated)
> Repo facts discovered the hard way, from the `Learning:` lines in worker and fixer reports and
> the driver's own findings. Each is first logged in `log.md` as `LEARNING:`; this list keeps the ones
> still useful. Over 15 → move permanent ones to the rules doc, drop stale ones (the log keeps them).
> Include the harness audit (`harness-loop.md` §11) after the first segment.
- <learning>.

## Promotions
> Last three tags; every release is also in the log.

| Tag | SHA | Steps | promote-check | Staging | Prod | Brief |
|---|---|---|---|---|---|---|
| release/<slug>-1 | <sha> | S0–S4 | 9/9 PASS | <run id / smoke> | <date> | [brief](briefs/release-<slug>-1.md) |
```

---

## 2 · Step record — `docs/progress/<slug>/steps/S<N>.md`

Written by `integrator` **after** a green full verify and the squash-merge onto `<slug>/main`, in
one `progress: S<N> passed` commit together with the main-row update and the log entry. Immutable
afterwards, except for lines appended under *Later* (a promotion that shipped it, a revert, a hotfix
that supersedes it) by the integrator in record mode or by `/promote`.

```markdown
# S<N> — <title>

**Status:** passed · **Verdict:** PASS | PASS_WITH_ISSUES · **Merged:** `<sha>` on `<slug>/main`
as `S<N>: <title>` · **Branch:** `<slug>/S<N>` · **Date:** <date>
**Prerequisites:** S<a>, S<b> · **Edits (declared):** <file-set> · **Hotspots touched:** <none | …>

## Evidence (reviewer re-run — the only evidence that counts)
- Verify: `<cmd>` → <quiet output, e.g. "14 passed">
- Full verify on the rebased branch (what `<slug>/main` became): `<cmd>` → <result>
- Migrations: `down` applied on the scratch DB → <result> (schema steps; `n/a` otherwise)
- Tripwire: <before> → <after> (baseline <b>)
- E2E observed: <what the reviewer exercised and saw | "n/a — not user-visible">
- Existing tests modified: none (`git diff <base>..<sha> -- <test paths>` empty)

## Review cycles
| Cycle | Reviewer(s) | Verdict | Findings (severity) |
|---|---|---|---|
| 1 | <reviewer> | CHANGES_REQUESTED | HIGH read.ts:42 null path; MEDIUM test asserts stub |
| 2 | <reviewer> | PASS_WITH_ISSUES | LOW naming in orders.ts:88 |
Budget: 2 / 4 cycles <· extensions: none | +1 because <reason>>.

## Deploy delta
<none | codified | scripted | manual> — <what must change and why> · `DEPLOY_DELTAS.md` entry <id>.

## Decisions
- <edge case> → chose <X> because <reason> <· ADR `docs/decisions/ADR-00NN-….md`>.

## Deferred (LOW and moved-on findings)
- <finding> — <gh issue URL | "no gh: file:line, problem, fix">.

## Failed approaches
- Attempt 1: <approach> — failed because <reason>.

## CARRY-FORWARD
- Established → <S4, S6>: <constraint>. <or "Honored from S1: <constraint>">.

## Worker report (self-reported — not evidence)
<files changed, diff summary, anything the worker could not satisfy>

## Later
- <date>: shipped in `release/<slug>-2`. <· reverted in <sha> because … · superseded by S-hotfix-3>
```

---

## 3 · Log — `docs/progress/<slug>/log.md`

Append-only, chronological, one entry per state change. An entry may name several steps (a parallel
batch, a conflict between two branches, a promotion) — that is why the log is one file and not split
per step. Never rewrite or trim old entries; readers use `tail`.

```markdown
# <Change title> — Log

- <date>: SEEDED by the initializer — main file, log, steps/.gitkeep; four docs committed at <sha>.
- <date>: SETUP done — integration branch `<slug>/main`, review routing and budgets recorded. Next: S0.
- <date>: S0 PASSED (1 cycle, <reviewer>). Merged <sha>. Record: steps/S0.md. Next: S1, S4 in parallel.
- <date>: S1 attempt 1 CHANGES_REQUESTED (HIGH read.ts:42, MEDIUM stub assertion). Fixer dispatched.
- <date>: S4 rebase conflict with S1 on orders.ts; rebase-resolver → REDO 1 of 2.
- <date>: S1 PASSED (PASS_WITH_ISSUES, 2 cycles; 1 LOW filed <url>). Merged <sha>. CARRY-FORWARD → S4, S6.
- <date>: LEARNING: `pytest -q tests/orders` needs `ORDERS_DB=sqlite` locally.
- <date>: release/<slug>-1 at <sha> (S0–S4) — promote-check 9/9, staging smoke green. Prod pending human.
```

---

## Why the main table columns are what they are

| Column | Pulls its weight by… |
|---|---|
| Status | the driver's gate: a step runs only when its deps are `passed` |
| Att. | surfaces a thrashing step before it hits the 4-cycle budget |
| SHA | the merge point on the integration branch — the audit trail and the rollback unit |
| Record | the link to the full evidence; a `passed` row without one is invalid |
| Note | one line only — the short reason a human would want at a glance |

## The patterns that make this durable

- **State in files, not the transcript.** After every step the driver writes the main row and a log
  entry, then compacts (or ends). A crashed or compacted session resumes by reading the main file
  and the log tail. Write *before* compaction, never after.
- **Small by construction.** Closed work leaves the main file the moment it passes. The part
  everyone reads is bounded by the window cap and the 15-item Learnings cap, not by run length.
- **Evidence, not claims.** "passed" without a step record citing the reviewer's re-run is not a
  valid row. The worker's report is kept, labeled as self-reported.
- **CARRY-FORWARD stays visible until honored.** It is the thing a downstream step must not
  assume; it lives in the main file until the consuming step passes, then in both records.
- **Failed approaches.** A fresh worker has no memory of the last attempt; *Open work* is that
  memory while the step is live, the step record afterwards. A redo of an archived step reads it.
- **The initial commit.** Seeding the main file and the log and committing the four docs before S0
  gives every later session a known-good SHA to diff against and to reset to.
