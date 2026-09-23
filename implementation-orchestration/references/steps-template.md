# Template — `<slug>-implementation-steps.md` (the *how*)

Annotated skeleton for the **step-by-step** document (SKILL.md Phase 3) — the script the driver
executes. It turns the plan into an ordered list of **standalone, independently verifiable**
changes, each a paste-ready prompt plus a real Verify block. **It is read-only for workers**: a
worker never edits a Goal, a Verify, or a test to make a step pass.

**The non-negotiable property:** every step lands, verifies, and commits **on its own**. If a
step's Verify can't run until the next step exists, the split is wrong — that property is what makes
the worker→reviewer→fix loop and per-step rollback cheap.

**The sizing rule:** one step = one fresh worker session. Small enough that the worker never nears
its context limit; large enough that spawn/review overhead doesn't dominate. If a worker had to
compact, the step was too big.

**The deployability rule:** every step declares a **Deploy delta** — `none`, or typed
`codified(<repo config>) / scripted(<CLI line>) / manual(<console action>)`. Non-empty deltas are
appended to `DEPLOY_DELTAS.md` by the integrator and are what the promotion window cap counts
(`promotion.md` §2, §4). A step that silently needs an env change is a defect.

**Before you write a single step, confirm:**

- [ ] The plan's §4 forks are all decided — a step must never carry an open decision.
- [ ] You know each step's **exact file set** (it drives the dependency graph and safe parallelism).
- [ ] You have the repo's **real** bootstrap, fast + full test, build, lint commands from Phase 1.
- [ ] You know how user-visible behavior is proven end to end (dev server + curl / browser / CLI).
- [ ] You know the **hotspots** (files most steps touch) and where the **deploy target's truth**
      lives (repo config / CLI / console) — from Phase 1.

---

```markdown
# <Change title> — Step-by-Step Implementation

**Status: READY TO EXECUTE (<date>).** Companion to `<slug>-plan.md` (the *why*); this is the
*how* — ordered, **standalone, independently verifiable** changes, each a paste-ready prompt with an
explicit verification. **Read-only for workers.**

## How to use this

Run steps **in order** (or in parallel where the graph allows). Each is a self-contained change with
its own acceptance check — land it, verify it, commit it, then move on. A driver pastes the fenced
**prompt** into a fresh worker, a reviewer re-runs the **Verify** block, and the result is recorded
in the progress files (main row + the step's record under `docs/progress/<slug>/steps/`) before the
next step starts. Nothing destructive ships until the new path
is validated — `<flag/config gate>` keeps every earlier step dark until you flip it.

## Decisions baked in (final, <date> — from plan §4)

> Copy the RESOLVED forks from plan §4, one bullet each. A worker reads these instead of
> re-litigating a settled decision.

- <decision 1> …

## Project rules every prompt must respect (stated once)

> The subset of the repo's rules (from the rules doc / CONTRIBUTING / ADRs you found in Phase 1)
> that THIS change touches. Stated once here; each step's prompt restates only the ones it hits. If
> the repo has no rules doc, capture the invariants you inferred from the code/CI.

- <rule the change must not break, e.g. "public API in `api/` stays backward-compatible">.
- <rule, e.g. "every DB migration ships with a reversible `down` migration">.
- <rule, e.g. "no secrets in source; config via env only">.
- <codegen trigger, e.g. "after touching the schema, run `<codegen cmd>` and commit the generated files">.
- <"run `<lint/typecheck>` before any commit">.
- <"keep docs truthful — update the doc describing a behavior in the same commit">.
- Existing tests, this document, and Verify blocks are read-only. No stubs or TODOs.

## Commands (from Phase 1 — the only ones Verify blocks use)

| Purpose | Command | Expected |
|---|---|---|
| Bootstrap a fresh checkout/worktree | `<./scripts/<slug>-init.sh>` (created in S0) | exit 0, dev server/tests runnable |
| Fast verify (loop) | `<e.g. pytest -q tests/<area> --failed-first>` | `N passed` |
| Full verify (merge gate) | `<e.g. make ci-local>` | exit 0 |
| Lint / typecheck | `<cmd>` | clean |
| Tripwire (old path must not grow) | `<e.g. git grep -n "from legacy_state" -- src | wc -l>` | `0` (or the S0 baseline, decreasing) |
| E2E proof | `<e.g. npm run e2e -- --grep orders>` / browser flow | <observation> |

## Hotspots (serialized by the driver even when the graph says independent)

> Files most steps touch: route/registry indexes, schema files, lockfiles, generated code, i18n
> catalogs. Two steps touching one never run concurrently. Lockfiles and generated files are
> regenerated at merge, not committed per step. If >25% of steps touch a hotspot, insert a
> refactor-for-parallelism step (per-module registration, split schema) before the segment.

```
hotspots:
  - src/routes/index.ts
  - prisma/schema.prisma
  - package-lock.json        # regenerate at merge
  - src/generated/**         # regenerate at merge
```

## Dependency graph (quick view)

> The execution order, as a graph. The driver runs a step only when its prerequisites are `passed`.
> Group by phase. `A→B` = B depends on A; steps on separate lines with no edge run in parallel.

```
Phase 0 (harness)       S0
Phase A (foundations)   S0→S1→S2→S3 ; S0→S4→S5
Phase B (…)             S5→S6→S7
Phase C (validate→cut)  all → S8(sign-off) → S9(destructive) → S10(flip)
```

---

# Phase 0 — Harness (makes every later worker's first five minutes free)

### S0 — Harness: bootstrap, env contract, tripwire, promotion tooling, subagents
**Goal:** a fresh worktree becomes runnable with one command; the env contract probes real
bindings; the change's key invariant has a mechanical check; promotion is gated by a script; the
loop's subagents exist in the repo.
**Depends on:** none. **Deploy delta:** codified(staging/preview environment config, if created).
**Edits:** `scripts/<slug>-init.sh`, `scripts/promote-check.sh`, `<config schema / .env.example>`,
`<validator module>`, `tests/<slug>_tripwire.<ext>` (new), `DEPLOY_DELTAS.md`, `docs/ARCHITECTURE.md`,
`docs/decisions/ADR-0000-template.md`, `.claude/skills/explain/`, `.claude/skills/promote/`,
`.claude/agents/*.md`, `.worktreeinclude`, `.gitignore`, `<rules doc>` (merge/tag conventions).

\```
Read <rules doc>, <CI workflow file>, and this skill's scaffold/ + agents/ first. (1) Bootstrap:
`scripts/<slug>-init.sh` installs deps, derives env files, starts services/dev server the tests
need; exits non-zero with one ERROR line if anything is missing; idempotent. (2) Env contract:
declare every config key in <schema/.env.example>; add a boot-time validator that PROBES each
binding (read/write probe per store, connectivity per service, schema version per DB) and fails
fast; add a lint/tripwire that fails when code reads an undeclared key. (3) Tripwire for the
change's invariant (<e.g. no new imports of `legacy_state` outside <dirs>>) with today's count as
the ceiling. (4) Promotion tooling from scaffold/: `scripts/promote-check.sh` (fill the commands),
`DEPLOY_DELTAS.md`, `.claude/skills/explain`, `.claude/skills/promote`, `docs/ARCHITECTURE.md`
skeleton filled from plan §2/§3, ADR template. (5) Subagents: copy agents/*.md into
`.claude/agents/`, replacing every <placeholder> with this repo's commands, rules-doc path and
hotspots; drop agents for areas this repo doesn't have. (6) Record `hotspots:` and the
squash-merge + `release/<slug>-N` tag convention in <rules doc>. (7) `.claude/worktrees/` in
`.gitignore`; `.worktreeinclude` for `.env`-style files. (8) Create `<slug>/main` from HEAD. (9) If
no staging/preview environment exists, create the cheapest one the platform offers and record its
manifest. Do not change application code. Run the Verify block and paste the ACTUAL output.
\```

**Verify:** in a fresh worktree, `scripts/<slug>-init.sh && <fast verify>` → exit 0, `N passed`;
validator against the staging manifest → all probes pass; validator with one key removed → fails
with that key named; `<tripwire cmd>` → baseline printed, passes; `scripts/promote-check.sh HEAD`
→ runs every item and reports PASS/FAIL per item (FAILs expected only for "no deltas yet");
`ls .claude/agents | wc -l` ≥ <n>; `git branch --list '<slug>/main'` → present.

---

# Phase A — <name> (gated; ships dark)

### S1 — <imperative title>
**Goal:** <the one observable outcome that means this step is done>.
**Depends on:** S0.
**Edits:** `<the exact files this step touches>`  ← declared so the graph can parallelize safely.

\```
<REPLACE THIS ENTIRE BLOCK with the real, imperative worker prompt (see the worked examples at the
bottom of this file) — do NOT paste these meta-bullets. The prompt runs verbatim with no context
beyond the repo + the named files. It MUST:
 - name the files/specs to read FIRST;
 - describe ONLY this step's change (no scope creep);
 - restate the project rules THIS step touches (and nothing else — keep it lean);
 - say what the worker may NOT do (edit existing tests, touch files outside Edits, leave stubs);
 - name the codegen/build trigger if it applies ("after editing the schema, run `<cmd>` and commit
   the generated files");
 - end by telling the worker to RUN the Verify block and paste the ACTUAL (quiet) output.>
\```

**Verify:** <ACTUAL commands + expected result — never "should pass". Draw from the Commands
table, e.g. "`pytest -q tests/foo` → `12 passed` incl. the new case; `mypy pkg` clean; tripwire
unchanged; the diff touches only `pkg/foo.py`, `tests/foo_test.py`.">

---

### S2 — <title>
**Goal:** … **Depends on:** S1. **Edits:** `<files>`.

\```
<prompt>
\```

**Verify:** …

---

# Phase C — Validate, then decommission (destructive LAST)

### S8 — <Validation / dogfood> (HUMAN sign-off — no code cut)
**Goal:** prove the new path before deleting anything.
**Depends on:** <all prior>.

\```
Turn `<flag>` ON in a <staging/canary> environment (old path stays as fallback). Run <the
validation: N real scenarios / a load test / a shadow comparison>. Capture <the key metric + bar>
and any failures. Confirm <quality/perf gate> holds. Record findings + a go/no-go in
<slug>-plan.md. This is VALIDATION + written sign-off, not a code change.
\```

**Verify:** <validation ran>; <metric> ≥ <bar>; no regressions; written go/no-go recorded.
**Do not proceed to the destructive step without sign-off.**

---

### S9 — <Decommission> (DESTRUCTIVE)
**Goal:** delete the old path; retire the migration harness. **Depends on:** S8 (sign-off).

\```
Execute the §7 decommission checklist of <slug>-plan.md: <the exact deletes>. Tighten the tripwire
ceiling to 0 (or delete it if the old path no longer exists). Move any permanent Learnings from
<slug>-progress.md into <rules doc>; sweep every step record's "Deferred" section
(`grep -A20 '^## Deferred' docs/progress/<slug>/steps/*.md`) and close or re-file what is left. Remove the migration-only hooks from `.claude/settings.json`.
Update the docs index + task tracker in the same commit.
Verify: `grep -ri <oldthing> <dir>` empty; <lint/build>; <full verify>; <quality gate> green.
\```

**Verify:** `grep -ri <oldthing>` empty; full verify green; docs + rules doc updated in the same
commit; migration hooks gone.

---

## Notes on "standalone & verifiable"

- **Early phases ship dark** behind `<flag>`, and additive changes behave identically when the new
  path is off — safe to release before anything uses them.
- **Additive middle phases** keep behavior identical when the new fields/paths are absent (assert it
  in a test).
- **Only the decommission is destructive**, gated on the sign-off step; until then rollback is just
  leaving `<flag>` off.
- If a step's Verify fails, **stop and fix in that step** — never stack the next change on red.
```

---

## The step shape (what every `S<n>` must contain)

| Field | Why it's there |
|---|---|
| `### S<n> — <title>` | a stable label the progress table and any per-step runner key on |
| **Goal** | the single observable outcome — keeps the worker from over-building |
| **Depends on** | drives the dependency graph and the "only when prereqs passed" gate |
| **Edits** | the file set — lets the driver parallelize disjoint steps, serialize same-file ones, and lets the reviewer flag out-of-scope edits |
| **Deploy delta** | `none` or typed `codified/scripted/manual` — the env change this step needs; appended to `DEPLOY_DELTAS.md`; counted by the window cap and checked by `promote-check` |
| fenced **prompt** | pasted verbatim into a worker; self-contained; restates only the rules it touches; says what's forbidden |
| **Verify** | real, quiet commands + expected result; run by the worker, **re-run by the reviewer** |

## Per-step self-check (the Phase 3 done-when bar)

For each `S<n>`, confirm before you call the steps doc finished:

- [ ] Its **Verify runs without any later step existing**. (If not — merge with its dependency or
      re-split. This is the whole game.)
- [ ] The prompt names the files to read and restates **only** the rules this step touches.
- [ ] The Verify is exact commands + an expected result, not "should pass"; it's **quiet** (a
      count, an exit code, a grep), it uses the **fast** subset, and user-visible behavior has an
      **e2e** proof.
- [ ] The Verify can't be satisfied by a stub or by editing a test (would the new test fail
      without the change?).
- [ ] **Edits** is declared, and no two parallel-eligible steps share a file.
- [ ] **Deploy delta** is declared (`none` counts); manual deltas are rare and justified.
- [ ] Hotspot touches are ≤ 25% of steps, or a refactor-for-parallelism step precedes the segment.
- [ ] The step fits one fresh worker session.
- [ ] Anything destructive / sign-off / paid is in the last phase, gated.

## Verify-block sources (use the repo's real tooling)

Derive each Verify from what Phase-1 discovery found — prefer the exact CI invocations, in their
quiet form:

| Stack | Typical verify |
|---|---|
| JS/TS | `npm test -- --silent` / `vitest run --reporter=dot`; `tsc --noEmit`; `eslint .`; `npm run build` |
| Python | `pytest -q [--failed-first]`; `mypy <pkg>`; `ruff check`; `python -m build` |
| Go | `go test ./... 2>&1 \| grep -E "^(FAIL\|ok)"`; `go vet ./...`; `golangci-lint run`; `go build ./...` |
| Rust | `cargo test -q`; `cargo clippy -- -D warnings`; `cargo build` |
| JVM | `./gradlew test -q` / `mvn -q verify` |
| DB migration | apply on a scratch DB → assert schema/rowcount → assert the down/rollback path |
| Service / API | contract or smoke test against a locally-run instance; golden-response diff |
| UI | browser automation through the real flow (Playwright / DevTools MCP); what was observed |
| Anything live/paid/deploy | mark **deferred / gated** — not for the offline loop |

If the repo's test runner is noisy, S0 may add a wrapper (`scripts/<slug>-test.sh`) that prints
one `ERROR <reason>` line per failure and a final count — a grep-able verifier is worth the step.

## Worked step examples (the shape, language-neutral)

**A schema-migration step (expand-contract, additive):**

> ### S2 — Add the `status` column (nullable, backfilled) — expand phase
> **Goal:** the new column exists and is populated, with the app still reading the old path.
> **Depends on:** S1. **Edits:** `migrations/0007_add_status.sql`, `tests/db/test_0007.py`.
> ````
> Read migrations/0006_*.sql and tests/db/test_0006.py first. Add a migration that adds
> `orders.status` as NULLABLE with a default, and a backfill that sets it from
> `orders.legacy_state`. Do NOT change any read path yet (that's S4) — this step only expands the
> schema. Rule: every migration ships a reversible `down`. Add tests/db/test_0007.py that applies
> the migration on the scratch DB, asserts zero NULL statuses after backfill, and asserts `down`
> drops the column. Do not edit any existing test. Run the Verify block and paste the ACTUAL output.
> ````
> **Verify:** `make db-scratch && pytest -q tests/db/test_0007.py` → `2 passed`;
> `psql $SCRATCH -c "select count(*) from orders where status is null"` → `0`;
> `make db-down N=0007 && psql $SCRATCH -c '\d orders' | grep -c status` → `0`; full suite green
> at merge.

**A module-extraction step:**

> ### S5 — Extract `auth/` behind its current public interface
> **Goal:** auth code moves to `auth/` with the existing call sites unchanged.
> **Depends on:** S4. **Edits:** `auth/**`, callers' import lines only.
> ````
> Read src/session.py, src/tokens.py and their tests first. Move the auth functions into a new
> `auth/` module, keeping the exact public signatures so no caller changes. Update imports. Do NOT
> change behavior or add features; do not edit any test except import lines. Rule: no public API
> break. Run the Verify block and paste the ACTUAL output.
> ````
> **Verify:** `pytest -q` → same count as before (`<N> passed`); `mypy src auth` clean;
> `git diff --stat <slug>/main` shows only `auth/**` + import-line changes; `git grep -n "def
> login\|def refresh_token" -- src auth` shows each signature exactly once, unchanged.

**A user-visible step (e2e proof required):**

> ### S6 — Read `status` from the new column behind the flag
> **Goal:** with `ORDERS_STATUS_V2=1`, the order page shows status from `orders.status`; with the
> flag off, behavior is byte-identical to today.
> **Depends on:** S2, S4. **Edits:** `src/orders/read.ts`, `tests/orders/read.test.ts`,
> `e2e/orders-status.spec.ts` (new).
> ````
> Read src/orders/read.ts:30-80 and the flag helper in src/config/flags.ts first. Behind
> `ORDERS_STATUS_V2`, read `status` from the new column; otherwise keep the `legacy_state` path
> unchanged. Add a unit test for both branches and an e2e spec that loads /orders/123 with the flag
> on and asserts the status text. Do not edit existing tests. Run the Verify block and paste the
> ACTUAL output.
> ````
> **Verify:** `vitest run tests/orders --reporter=dot` → all passed (+2);
> `ORDERS_STATUS_V2=1 npx playwright test e2e/orders-status.spec.ts` → `1 passed`, screenshot
> shows the status badge; `ORDERS_STATUS_V2=0 npx playwright test e2e/orders-*.spec.ts` → unchanged
> results vs `<slug>/main`; tripwire count unchanged.
