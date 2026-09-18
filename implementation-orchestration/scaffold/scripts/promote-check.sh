#!/usr/bin/env bash
# promote-check — the mechanical promotion gate. PASS/FAIL per item; exit 1 on any FAIL.
# Usage: scripts/promote-check.sh <candidate-sha> [--doc-truth PASS|FAIL]
# Fill every <placeholder> in S0. A leftover placeholder must FAIL the gate (see item 0).
set -u
SHA="${1:?candidate sha required}"; shift || true
DOC_TRUTH="UNKNOWN"; [ "${1:-}" = "--doc-truth" ] && DOC_TRUTH="${2:-UNKNOWN}"
SLUG="<slug>"
FULL_VERIFY="<full verify cmd>"                       # e.g. make ci-local
ENV_VALIDATE="<env validator cmd against staging>"    # e.g. ENV_FILE=.env.staging node scripts/validate-env.js --probe
TRIPWIRE_CMD="<tripwire cmd printing a count>"        # e.g. git grep -n 'legacy_state' -- src | wc -l
TRIPWIRE_BASELINE="<baseline int from progress file>"
TEST_PATHS="<test paths>"                             # e.g. tests/ src/**/*.test.ts
MIGRATIONS_DIR="<migrations dir or empty>"
LEDGER="DEPLOY_DELTAS.md"
MAX_MANUAL=2
fail=0; n=0
item(){ n=$((n+1)); if [ "$1" = PASS ]; then printf '%d. PASS — %s\n' "$n" "$2"; else printf '%d. FAIL — %s\n' "$n" "$2"; fail=1; fi; }

# 0. placeholders left?
if grep -v '^[[:space:]]*#' "$0" | grep -q '"<[a-z][a-z ]*>"'; then echo "0. FAIL — placeholders left in $(basename "$0"); an empty gate is worse than no gate"; exit 1; fi

LAST_TAG="$(git tag -l "release/${SLUG}-*" --sort=-v:refname | head -1)"
RANGE="${LAST_TAG:+${LAST_TAG}..}${SHA}"
git merge-base --is-ancestor "$SHA" "${SLUG}/main" 2>/dev/null || { echo "candidate $SHA is not on ${SLUG}/main"; exit 1; }

# 1. full verify at SHA (in a temporary worktree so the driver checkout stays put)
WT="$(mktemp -d)"; git worktree add -q "$WT" "$SHA" && ( cd "$WT" && eval "$FULL_VERIFY" >/tmp/pc_full.log 2>&1 ) && item PASS "full verify green at $SHA" || item FAIL "full verify red — $(tail -1 /tmp/pc_full.log 2>/dev/null)"
git worktree remove -f "$WT" 2>/dev/null || true

# 2. env validator against staging manifest (probes, not presence)
eval "$ENV_VALIDATE" >/tmp/pc_env.log 2>&1 && item PASS "env validator green on staging manifest" || item FAIL "env validator — $(grep -m1 -iE 'error|missing|fail' /tmp/pc_env.log)"

# 3. tripwire ≤ baseline
TW="$(eval "$TRIPWIRE_CMD" 2>/dev/null | tr -d '[:space:]')"
[ -n "$TW" ] && [ "$TW" -le "$TRIPWIRE_BASELINE" ] && item PASS "tripwire $TW ≤ baseline $TRIPWIRE_BASELINE" || item FAIL "tripwire $TW > baseline $TRIPWIRE_BASELINE"

# 4. no existing test modified/deleted in window (added is fine)
MOD="$(git diff --name-status "$RANGE" -- $TEST_PATHS 2>/dev/null | grep -Ev '^A' || true)"
[ -z "$MOD" ] && item PASS "no existing test modified in window" || item FAIL "modified/deleted tests: $(echo "$MOD" | awk '{print $2}' | tr '\n' ' ')"

# 5. every migration in window has a down
if [ -n "$MIGRATIONS_DIR" ]; then
  MISSING=""; for f in $(git diff --name-only "$RANGE" -- "$MIGRATIONS_DIR" 2>/dev/null); do
    grep -qiE 'down|revert|rollback' "$f" 2>/dev/null || MISSING="$MISSING $f"; done
  [ -z "$MISSING" ] && item PASS "all migrations in window define down" || item FAIL "no down in:$MISSING"
else item PASS "no migrations dir configured"; fi

# 6. every delta in window applied on staging
PENDING="$(awk '/^\| S[0-9]+/ && /\| *pending *\|/ {print $2}' "$LEDGER" 2>/dev/null | tr '\n' ' ')"
[ -z "$PENDING" ] && item PASS "all deltas applied-staging" || item FAIL "deltas still pending:$PENDING"

# 7. every deployed tag is an ancestor of the candidate
BAD=""; for t in $(git tag -l "release/${SLUG}-*"); do git merge-base --is-ancestor "$t" "$SHA" || BAD="$BAD $t"; done
[ -z "$BAD" ] && item PASS "all deployed tags are ancestors" || item FAIL "not ancestors (hotfix fork?):$BAD"

# 8. doc-truth result handed in
[ "$DOC_TRUTH" = PASS ] && item PASS "doc-truth PASS" || item FAIL "doc-truth $DOC_TRUTH (run doc-truth-checker and pass --doc-truth PASS)"

# 9. manual deltas in window ≤ MAX_MANUAL
MANUAL="$(grep -cE '^\| S[0-9]+.*\| *manual' "$LEDGER" 2>/dev/null || echo 0)"
[ "$MANUAL" -le "$MAX_MANUAL" ] && item PASS "manual deltas $MANUAL ≤ $MAX_MANUAL" || item FAIL "manual deltas $MANUAL > $MAX_MANUAL"

[ $fail -eq 0 ] && echo "PROMOTE-CHECK $SHA → PROMOTABLE" || { echo "PROMOTE-CHECK $SHA → NOT PROMOTABLE"; exit 1; }
