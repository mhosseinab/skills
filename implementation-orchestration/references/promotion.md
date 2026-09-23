# Integration & promotion — fast merge, human-paced deploy

Why this exists: the loop merges faster than a human can understand the code or adapt the
deployment environment. Human-gated merging fixes pacing but is slow and breeds conflicts (the
conflicts come from long-lived branches, not from merging). So the design **separates three
things that used to be one act**: *integration* (machine speed), *promotion* (human pace, but a
mechanical gate decides if you *may*), and *comprehension* (on demand, not stockpiled).

Accept the premise: nobody reads this code the way they read their own. The design makes the
system **legible on demand, deployable by mechanism, recoverable by tag**, and keeps the one human
act per segment small enough to stay honest.

**Hidden assumption — check it in Phase 1:** the deployment environment's truth can be
represented in the repo (a manifest, a validator, a ledger). Where it can't (console-only
platforms, someone's head), `promote-check` is theater and the honest lever is *fewer manual
deltas per release*, not a better brief. Write the answer into plan §2 "Harness facts".

---

## 1. Integration (machine speed)

- **Squash-merge each passed step** onto `<slug>/main`, commit message `S<N>: <title>` — one
  commit per step. `git revert <sha>` undoes a step (the integrator, in record mode, then sets its row `blocked` and
  appends the revert under the record's *Later*); `bisect` works at step granularity. `progress:`
  commits carry state only, never code, so the `S<N>:` commits still map 1:1 to the status table,
  and each row links the step record for that commit. Merges run in the driver's checkout (`integrator` agent),
  after the **full** verify.
- **Hotspots.** S0 declares `hotspots:` (route/registry indexes, schema files, lockfiles,
  generated code, i18n catalogs). The driver serializes any two steps touching a hotspot even if
  the graph says independent. Lockfiles and generated files are **regenerated at merge**, not
  committed per step.
- **Conflicts are loop work.** The fixer rebases onto current `main` before review. If a small
  step conflicts, **redo beats resolve**: rerun the worker from current `main` (cap 2), then the
  human gets the fix-vs-move-on decision. A fresh worker is cheaper than a human merge.
- **Hotspot rate is a Phase 3 gate**: if >25% of steps touch a hotspot, add a
  refactor-for-parallelism step (per-module route registration, split schema files) before the
  segment starts.

## 2. Deploy delta (per step) and the env contract (S0)

Every step carries a field:

```
Deploy delta: none
Deploy delta: codified(wrangler.toml: KV binding SESSIONS) | scripted(`wrangler secret put STRIPE_KEY`) | manual(<console action, one line>)
```

- **codified** — lives in repo config (compose, helm, Terraform, `wrangler.toml`, `fly.toml`).
- **scripted** — a CLI line the human runs; recorded verbatim.
- **manual** — a console action; recorded as a runbook line. Capped at **2 per promotion**.

Non-empty deltas append to **`DEPLOY_DELTAS.md`** (scaffold provided) with status
`pending → applied-staging(<run id>) → applied-prod(<tag>)`.

**Env contract (S0):** `.env.example` / config schema + a **boot-time validator that probes**,
not just checks presence — a read/write probe per binding, a connectivity check per service, a
schema-version check per database. A tripwire lint fails when code reads a config key the schema
doesn't declare. If the platform can't express something in the repo, the validator at least
fails loudly when it's missing.

## 3. Promotion (human pace, mechanical gate)

Promotion = **tag** a SHA on `<slug>/main` (`release/<slug>-<n>`) and deploy the tag. No `staged`
branch: a pointer that only fast-forwards can't roll back, and one stray commit on it recreates
divergence. Rollback = redeploy the previous tag + `down` migrations where needed (hence
expand/contract discipline).

**`promote-check` (the gate — `promote-checker` agent runs `scripts/promote-check.sh`):**

1. full verify green at the candidate SHA;
2. env validator green against the **staging** manifest;
3. tripwire ≤ baseline;
4. no existing test file modified in the window (new test files fine);
5. every migration in the window has a `down` that ran on scratch;
6. every delta in the window is `applied-staging` with a run id;
7. every previously deployed tag is an **ancestor** of the candidate (catches hotfix forks);
8. doc-truth check passed for this window;
9. manual deltas in the window ≤ 2.

Order: tag → deploy to **staging** → scripted smoke against **seeded, prod-shaped data** → deploy
to **prod** → ledger rows `applied-prod`. No staging? S0 creates the cheapest preview environment
the platform offers; "we'll test on prod" is a hard gate, not a default.

## 4. Window cap (what keeps `main` promotable)

The loop **pauses** when *unapplied deploy deltas ≥ 3* **or** *unpromoted steps ≥ 8* (tune per
repo; record the numbers in the progress main file's gates and Window). Delta-free steps are cheap to promote, so the
loop may **propose a delta-free promotion** (tag + deploy with zero env work) to release the cap
instead of idling. Never release the cap by raising it — that recreates big-bang promotion.

`/goal` clause: `… OR unapplied deploy deltas ≥ 3 OR unpromoted steps ≥ 8 …`.

## 5. What the human reads (≈20–30 min per segment)

- **One promotion brief**, one page, written by a **fresh** `promotion-brief-writer` from
  artifacts only (squash commits, step records, delta fields, test-file diffs, tripwire counts),
  with links to evidence and a mandatory **"Not verified"** section. Sections: changes by module ·
  deploy deltas (typed, with status) · decisions workers made (edge cases, ADR links) · risk flags
  · a 10-minute manual test script · not verified. Overflow goes to an appendix nobody must read.
- **Deep-read the flagged steps** (schema, auth, trust boundary, money, deletes, third-party
  writes), guided by `code-explainer`. **Flag budget ≤ 20% of the segment's steps** — above that
  the segment is not promotable until the flag rules in the plan are tightened. The budget
  protects the human's attention, which is the resource this whole design spends.
- Everything else (step records under `docs/progress/<slug>/steps/`, the log, ADRs, the map) is
  available, not mandatory.

## 6. Legibility on demand

- `docs/ARCHITECTURE.md` (the map: modules, data flow, invariants, risk areas, how to debug) and
  `docs/decisions/ADR-*.md` (one per plan §4 fork *and* per worker edge-case decision), maintained
  by the loop. **Doc edits ship only in the step whose code they describe.**
- **Doc-truth check** at every promotion: `doc-truth-checker` verifies 5 random claims in the map
  against the code and refutes or confirms each (Pattern 1's skeptic pass, pointed at docs).
- Test names are behavior sentences (`test_refund_is_idempotent_on_retry`) — the suite reads as
  a spec.
- `/explain <path|step>` (scaffolded skill → `code-explainer`) walks a human through a module or a
  step's diff from code + digests, never from docs alone.

## 7. Hotfix path

Branch from the deployed tag → fix (worker + reviewer, normal loop) → new tag → deploy. The
merge-back into `<slug>/main` is an **`S-hotfix` row that runs before any other step**; a
`hotfix/*` branch alive > 48 h is an audit alarm. `promote-check` item 7 catches a forgotten one.

## 8. S0 build list (expect it to be the largest step)

bootstrap script · env contract + probing validator · tripwire · `hotspots:` list ·
`DEPLOY_DELTAS.md` · `scripts/promote-check.sh` · `.claude/skills/explain` and
`.claude/skills/promote` · squash-merge + tag conventions in the rules doc · `docs/ARCHITECTURE.md`
skeleton + ADR template · staging/preview environment if absent · the repo-specialized subagents
from this skill's `agents/` (see `agents/README.md`).

## 9. Audit after segment 1 (kill or keep each rule)

| Signal | Target | Alarm means |
|---|---|---|
| Flag rate | ≤ 20% | flag rules too loose → brief fatigue |
| Brief-to-tag interval | minutes, not seconds | rubber-stamping; the brief isn't being read |
| Loop idle % | ≤ 40% | promote delta-free windows more often; never raise the cap |
| Hotspot-touch rate | ≤ 25% | add a refactor-for-parallelism step |
| Redo count per step | ≤ 1 | hotspots or step sizing wrong |
| Validator failures caught on staging | > 0 over time | if never, the validator checks nothing |
| `hotfix/*` age | < 48 h | merge-back deferred → fork |

## 10. Premortem residue (why the rules look like this)

The design was premortemed; these are the deaths it is patched against — **Green Wall** (checks
green, prod broken → probing validator, staging on seeded data, same tag on staging first),
**Brief Fatigue** (rubber stamp → one page, flag budget, interval alarm), **Frozen Window** (cap
raised until big-bang → delta-free promotions), **Hotspot Pile-up** (serial loop → hotspot gate,
redo cap), **Hotfix Fork** (regression on next tag → ancestry check, `S-hotfix` first),
**Legibility Theater** (map drifts → docs ship with code, doc-truth check in the gate).
