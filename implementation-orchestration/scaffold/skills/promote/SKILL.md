---
name: promote
description: Prepare and run a promotion of <slug>/main — one-page brief, doc-truth check, promote-check gate — then, only on my explicit go, tag release/<slug>-<n>, deploy to staging and run the seeded smoke. Never deploys production. Use for "promote", "promote up to S12", "what's promotable?".
argument-hint: [sha | S<N> | "check"]
disable-model-invocation: true
allowed-tools: Bash(git *) Bash(scripts/promote-check.sh *) Read Grep Glob Edit
---

Promotion window: from the last `release/<slug>-*` tag to `$ARGUMENTS` (default: `<slug>/main` HEAD).
You never deploy production, never release the window cap by changing its numbers, and never tag
without my "go". Run only when no execution segment or orchestrator is running — you write the
progress files, and only one writer may touch them at a time. Before step 1: `git status` must be
clean and the log's last entry must not be an unfinished `MERGING` or dispatch; otherwise stop and
ask me whether a run is still in flight.

1. **Prepare, in parallel (fresh subagents):**
   - `promotion-brief-writer` → `docs/briefs/release-<slug>-<n>.md` (one page; flag rate stated;
     "Not verified" section).
   - `doc-truth-checker` → PASS/FAIL with 5 confirmed/refuted claims.
   - `promote-checker` → runs `scripts/promote-check.sh <sha>`; PASS/FAIL per item (hand it the
     doc-truth result for item 8).
2. **Reconcile.** Any FAIL, any refuted doc claim, or flag rate > 20% → report **NOT PROMOTABLE**
   with the exact blockers and stop. Else report **PROMOTABLE**: brief path, the flagged steps to
   deep-read (offer `/explain S<N>` for each), the deploy deltas the human must apply on staging
   (scripted/manual lines verbatim), and wait.
3. **On my "go":** `git tag release/<slug>-<n> <sha>`; deploy the tag to **staging**
   (`<staging deploy cmd>`); run the seeded smoke (`<smoke cmd>`); mark the window's deltas
   `applied-staging(<run id>)` in `DEPLOY_DELTAS.md`; append the Promotions row in the progress
   main file, a `shipped in release/<slug>-<n>` line under *Later* in each included step record, and a
   log entry; commit them as `progress: release/<slug>-<n>`; report the smoke result and stop. Production is my deploy (`<prod deploy cmd>`); when I
   say "prod done", mark deltas `applied-prod(<tag>)`.
4. If `$ARGUMENTS` is `check`: run only step 1's `promote-checker` and report.
