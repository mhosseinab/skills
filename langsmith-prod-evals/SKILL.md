---
name: langsmith-prod-evals
description: >
  Expert guide for LangSmith production-eval pipelines and prompt versioning, organized by
  the order you actually hit each problem: instrument → discover your online evals are empty
  under masking → emit a safe projection → judge → make the score page someone → close the
  loop into a dataset → gate it in CI → version the prompts. Use whenever the user asks about:
  LangSmith online evaluators, LLM-as-judge in production, code/composite evaluators, automation
  rules, alerts on feedback scores, sampling traces, promoting failing traces to datasets,
  backtesting against production traces, masking/anonymizer-safe evaluation under GDPR, online
  evals returning empty `{}` on masked traces, in-worker LLM judges, prompt hub, push/pull
  prompts, commit hashes, prompt tags, staging/production prompt environments, prompt webhooks,
  CI/CD with LangSmith, or baking versioned prompts at build time for serverless / edge
  (e.g. Cloudflare Workers) runtimes. Trigger even when the user only says "eval pipeline",
  "prod monitoring", "trace scoring", "prompt versioning", or "LangSmith workflow".
---

# LangSmith Production Evals + Prompt Versioning

Two systems, one loop: **online evals** score live traffic, **prompt versioning** tracks what
changed. Together they close the loop: deploy → monitor → catch regressions → fix → redeploy.

This guide is ordered the way the problems actually arrive in production, not by feature area.
The trap in step 2 is the one that wastes the most time, so it comes early.

```
1. Instrument          → you have traces
2. "Evals are empty!"  → masking hides the data evaluators read → emit a safe projection
3. Pick an evaluator   → code / LLM-judge / composite (online) vs evaluate() (offline)
4. Judge safely        → when content can't leave the region, judge in-process
5. Make it page someone→ automation rules + alerts on the feedback score
6. Close the loop       → promote failing traces into a dataset
7. Gate it in CI        → offline eval blocks the next bad deploy
8. Version the prompts  → git-for-prompts; on edge, bake at build
```

### Offline vs online — the mental model

| | Offline | Online |
|---|---|---|
| **Runs on** | Dataset (examples, with reference outputs) | Tracing project (live runs/threads) |
| **Data access** | Inputs, outputs, **reference outputs** | Inputs, outputs **only** (no ground truth) |
| **When** | Pre-deploy, in CI | Post-deploy, production |
| **Purpose** | Regression gate / benchmark | Drift detection / monitoring |
| **Setup** | `evaluate()` in code | Evaluators tab in the UI (automated) |
| **Evaluator code** | Python + TypeScript | Python + JavaScript (code evals) |
| **Cost model** | Pay per eval run | Pay per matched trace (+ retention upgrade) |

```
deploy → online evals score live traffic → bad runs alert + get collected
   ↑                                                       ↓
offline eval gate (CI) blocks the next bad deploy ← dataset grows from real failures
```

Run both. Offline catches the regressions you anticipated; online catches the tail you didn't.

---

## 1. Instrument first

Nothing downstream works without traces.

```bash
# Python:      pip install -U langsmith               (>= 0.1.99)
# TypeScript:  yarn add langsmith langchain           (langsmith >= 0.1.99)

export LANGCHAIN_TRACING_V2=true
export LANGCHAIN_API_KEY="ls__..."
export LANGCHAIN_PROJECT="my-app-prod"
# EU residency: export LANGCHAIN_ENDPOINT="https://eu.api.smith.langchain.com"
```

LangChain/LangGraph code traces automatically. For anything else, wrap with `traceable`:

```python
# Python
from langsmith import traceable

@traceable
def my_pipeline(user_input: str) -> str:
    ...                       # every call now logs a trace
```

```typescript
// TypeScript
import { traceable } from "langsmith/traceable";
const myPipeline = traceable(async (userInput: string) => { /* ... */ },
                             { name: "my_pipeline" });
```

> **Before going further, look at one real trace in the UI.** What you see stored is exactly
> what your evaluators will see. If it's blank, read the next section — that's by design, and
> it will silently break online evals.

---

## 2. The masking trap: why your online evals come back empty

**The single biggest production gotcha.** Online evaluators — code *and* LLM-judge — only read
what is **persisted on the trace**: `run["inputs"]` / `run["outputs"]`. If you mask
(`LANGSMITH_HIDE_INPUTS=true` / `LANGSMITH_HIDE_OUTPUTS=true`, or `hideInputs:true` on the
client — common under GDPR/PII rules), the evaluator receives `{}` and silently scores nothing.
"Turn on online evals" is a **no-op on a masked project**, and nothing errors to tell you.

### Fix: emit a born-safe projection

`hideInputs` / `hideOutputs` accept a **function**, not just a boolean — the function
**transforms** what gets stored. So instead of blanking everything, store a derived,
whitelist-only projection: enums, hashes, domains, counts — never raw content. Now code-evals
have safe structure to read, and no PII leaves your boundary.

```typescript
// TypeScript — masked-but-judgeable client
import { Client } from "langsmith";

const client = new Client({
  hideInputs:  () => ({}),                                       // raw inputs carry user content → drop
  hideOutputs: (o) => (o && o.cards ? projectForEval(o) : {}),   // store ONLY a safe projection
});

// Whitelist-only. Anything not listed is dropped. No transcript/PII, ever.
function projectForEval(state) {
  return {
    verdicts: state.cards.map((c) => ({
      verdict: c.verdict, confidence: c.confidence,              // enums — safe
      claimHash: sha256(c.claim),                                // correlate without exposing text
      sourceDomains: c.sources.map(hostname),                    // domain, not full URL+path
      evidenceLen: c.evidence.length,                            // shape, not content
    })),
  };
}
```

```python
# Python — same idea
from langsmith import Client
client = Client(hide_inputs=lambda i: {}, hide_outputs=project_for_eval)
```

Other masking tools, in order of preference:

- **`createAnonymizer([{pattern, replace}])`** from `langsmith/anonymizer` (`create_anonymizer`
  in Python) — regex redaction (emails, UUIDs). Takes precedence over `hide_*` fns. Good for
  structured PII, **not reliable for free-form text**.
- **`hide_metadata`** (bool or fn) — same idea for the metadata bag.
- **Heuristic, not law:** prefer *source-side minimization* (project derived fields) over
  scrubbing free text. You can't regex your way to GDPR-safe on arbitrary prose.

Available in JS ≥ 0.1.33 / Python ≥ 0.1.81. Verify what's actually stored on a trace after you
wire it — once.

---

## 3. Pick an evaluator

```
What are you checking?
│
├── Human-like judgment (relevance, tone, safety, groundedness)?  → LLM-as-judge
├── Structural / deterministic (JSON valid, enum, length, schema)? → Code evaluator
├── One number from several scores?                                → Composite evaluator
├── Pre-deploy regression vs known cases?                          → Offline evaluate()
└── Ground-truth comparison (you have reference answers)?          → Offline + reference dataset
```

### 3a. Online code evaluator (deterministic, runs in LangSmith's sandbox)

Single `run` arg, returns a flat `{key: score}`. **No `example` arg. No network.** Allowed
libs: `numpy, pandas, jsonschema, scipy, scikit-learn`. Reads the trace as stored — so it reads
your **projection** from §2.

```python
# Python — online code evaluator
def perform_eval(run):
    out = run["outputs"]
    if "verdicts" not in out:
        return {"well_formed": 0}
    ok = all(v["verdict"] in ("supported","contested","contradicted") for v in out["verdicts"])
    return {"verdict_enum_ok": 1 if ok else 0}     # multiple keys allowed: {"a":1,"b":0}
```

```javascript
// JavaScript — online code evaluator (same shape)
function perform_eval(run) {
  const out = run.outputs;
  if (!out.verdicts) return { well_formed: 0 };
  const ok = out.verdicts.every(v => ["supported","contested","contradicted"].includes(v.verdict));
  return { verdict_enum_ok: ok ? 1 : 0 };
}
```

> The **offline** evaluator signature is different — it takes `(run, example)` and returns
> `{"key": str, "score": float}`, because offline it has the reference output to compare against.

### 3b. Online LLM-as-judge (UI-configured)

**Tracing → project → Evaluators → + Evaluator → LLM-as-a-Judge.** Configure:

- **Prompt** with `{{input}}` / `{{output}}` template vars (filled from the trace). Multimodal:
  `{{attachment.file_name}}` / `{{attachments}}`.
- **Filter** — restrict which runs trigger it (negative user feedback, a specific tool call,
  metadata like `plan_type="enterprise"`).
- **Sampling rate** — `0.1` = 10%. Start low, expand after you've calibrated the judge.
- **Backfill from** — apply retroactively (background job).

```
Score 1 if every factual claim in {{output}} is grounded in the sources in {{input}},
else 0. Judge ONLY groundedness in the provided sources, not real-world truth.
```

> ⚠️ Any trace an evaluator matches is auto-upgraded to **extended data retention** →
> affects pricing. Filters + sampling are cost controls, not just noise controls.

### 3c. Composite evaluator (one number to alert on)

**+ Evaluator → Composite score.** Weighted **average** (`∑wᵢsᵢ / ∑wᵢ`) or **sum** (`∑wᵢsᵢ`)
of existing feedback keys. If any constituent key is missing on a run, the composite isn't
computed for that run. Fold your structural code-evals + the LLM judge into a single alertable
metric.

---

## 4. Judge safely when content can't cross a boundary

LangSmith's native online LLM-judge calls a judge model **with the trace content** — that's
another processor, in a region you may not control. Under GDPR / data-residency that can be a
hard no.

**Pattern: judge in-process, persist only the score.** Run the judge *inside your own app*,
where the content already legitimately lives, then write back only the verdict via the SDK:

```typescript
// inside your worker/service, where `card` + `sources` already exist:
const { score, reason } = await judge(card, sources);   // your model, your region
await client.createFeedback(rootRunId, {
  key: "faithfulness", score, comment: reason,
});
```

Only `{score, reason}` reach LangSmith — never the evidence. You keep the dashboards, alerts,
and dataset filters. Costs: you own the judge orchestration, and you need the **root run id**
(capture via a `traceable` wrapper / `getCurrentRunTree()` rather than a bare LangChain tracer).

> **Self-preference bias:** if the judge model == the model under test, scores inflate (models
> favor their own style). Pin a **distinct, ideally stronger** judge. Re-check it against human
> labels quarterly — judges drift.

---

## 5. Make a score actionable: automation rules + alerts

### Automation rules — act on trace data

**Tracing → project → + New → New Automation.** Rule = filter + sampling rate + action. Actions:

- **Add to dataset** — inputs/outputs become offline examples (this is the loop in §6).
- **Add to annotation queue** — route to human labelers.
- **Trigger webhook** — POST trace data anywhere (Slack, PagerDuty, CI/CD).
- **Extend data retention** — no other action.

Rules poll **independently** — not in sequence. Within one rule, actions run:
`annotation → dataset → webhook → online-eval → code-eval → alert`. If a webhook must fire
*after* an evaluator scores the trace, don't rely on ordering — add a feedback filter to the
webhook rule: `has(feedback_key, "your_eval_key")`.

Common patterns: `feedback_stats.thumbs_down.avg > 0` → annotation queue;
`sampling_rate = 0.05` → dataset (spot-check archive); `error is not None` → retain + webhook.

### Alerts — turn a feedback score into a page

Online evals only *write feedback*. **Alerts** are what notify a human. **Project → Alerts →
Create Alert.** Threshold metrics: **Feedback Score** (pick the `feedback_key`!), **Errors** %,
**Latency**, **Cost**, **Run Count**. Window: 5 or 15 min. Channels: **PagerDuty**,
**Dynatrace**, **Webhook** (e.g. Slack `chat.postMessage`).

This is the missing link between "the judge scored 0.4" and "someone finds out." A
faithfulness-score alert wired to PagerDuty is your production trust tripwire.

---

## 6. Close the loop: promote failing traces into a dataset

This is how your regression set grows from **real** failures instead of hand-written fixtures.

```python
# Python
from langsmith import Client
client = Client()

runs = list(client.list_runs(
    project_name="my-app-prod",
    filter='lt(feedback_stats.faithfulness.avg, 0.5)',   # the judge flagged these
    is_root=True,
))
client.create_examples(
    inputs=[r.inputs for r in runs],
    outputs=[r.outputs for r in runs],
    dataset_name="prod-failures",
)
```

JS mirrors this: `client.listRuns({ projectName, isRoot:true, filter })` → `client.createExamples`.

> **Masked-trace caveat:** if you projected (§2), promoted rows carry the *structure* of the
> failure, not the original content — backfill the raw input by hand from the source the trace
> came from (correlate via your `claimHash` + timestamp). That's the data-minimization tax.

**Backtest before promoting a new version** — not after discovering the regression live.
`convert_runs_to_test` snapshots prod runs into a dataset + baseline experiment, then you run
the candidate against it:

```python
from langsmith.beta import convert_runs_to_test   # ⚠️ Python only — no TS equivalent
convert_runs_to_test(prod_runs, dataset_name="backtest-2026-06-23",
                     include_outputs=False, load_child_runs=True,
                     test_project_name="prod-baseline")
# then: evaluate(new_version, data="backtest-2026-06-23", evaluators=[...])
```

From JS, approximate it: `listRuns` → `createExamples` into a dated dataset, then run your
normal eval suite against it. You lose the auto baseline-experiment UI, not the capability.

> **Small-N is jittery.** A 0.8 gate over ~15 examples flips ~6.7% per example. Treat
> single-run moves as noise, watch the trend, and grow N from this loop. Tag dataset versions so
> CI pins a known set.

---

## 7. Gate it in CI

The whole loop, with the offline eval as the gate:

```
code change OR prompt commit
        ↓
CI (PR open / prompt webhook)
   unit + integration + offline eval on prod-failures   ← regression gate
        ↓ pass
deploy to staging → online evals on live traffic (judge + code, sampled)
        ↓
failing traces → dataset/annotation;  score < threshold → alert → PagerDuty/Slack
        ↓ (gate)
promote to production + move prompt tag to "production"
```

```yaml
# .github/workflows/eval.yml — triggered by PR, or by a LangSmith prompt webhook via repository_dispatch
on: { repository_dispatch: { types: [prompt-commit] }, pull_request: { paths: ["prompts/**","src/graph/**"] } }
jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - env: { LANGCHAIN_API_KEY: "${{ secrets.LANGSMITH_API_KEY }}" }
        run: |
          pip install langsmith langchain-openai
          python scripts/run_evals.py --dataset prod-failures   # exits non-zero below threshold → blocks merge
```

> Evals can be written with normal test runners — `pytest` (Python) or `Vitest/Jest` (TS) — so
> the gate is just "a failing test blocks the merge." Path-filter the trigger; LLM-judge evals
> cost real model calls, so don't run them on every commit.

---

## 8. Version your prompts (git for prompts)

**Mental model: a prompt is source code that happens to be English.** It deserves history,
review, environments, a deploy gate, and one-click rollback. Prompt Hub is the hosted version,
plus a playground to test edits live.

### Push / pull

```python
# Python
from langsmith import Client
from langchain_core.prompts import ChatPromptTemplate
client = Client()
client.push_prompt("my-prompt", object=ChatPromptTemplate.from_messages(
    [("system", "You are helpful."), ("human", "{question}")]))

prompt = client.pull_prompt("my-prompt")              # latest
prompt = client.pull_prompt("my-prompt:a1b2c3d4")     # by commit hash — immutable, reproducible
prompt = client.pull_prompt("my-prompt:production")   # by environment tag — moving pointer
```

```typescript
// TypeScript — push via the langsmith Client; high-level pull lives in the `langchain` pkg
import { Client } from "langsmith";
await new Client().pushPrompt("my-prompt", { object: prompt });
import * as hub from "langchain/hub/node";             // NOTE: `langchain`, not `langsmith`
const p = await hub.pull("my-prompt:production");
```

### The real-life workflow, step by step

1. **Every save is an immutable commit** (`name:hash`) — like git. Old versions never disappear; you can diff any two.
2. **Code references a moving label, never a hash:** `:production` / `:staging` (reserved env tags) or a custom tag like `:v3-stricter`. You change behavior by **moving the label**, not editing code.
3. **Iterate in the playground** — a PM or domain expert tweaks wording and runs it against saved examples *in the UI*. No branch, no deploy, to try an idea.
4. **Promote to `staging`** (a button on the commit, via the Promote UI — not the freeform tag picker). Staging traffic picks it up.
5. **CI evals the new prompt** — the Hub's **prompt webhook** (one per workspace; POSTs `{prompt_name, commit_hash, ...}` on every commit) triggers your §7 pipeline. Below threshold → promotion blocked, exactly like a failing test.
6. **Promote to `production`** — the `:production` pointer moves; live traffic uses it.
7. **Rollback = move the pointer back** to the prior commit. One click, instant, no revert-PR, no redeploy.

The payoff in practice: a domain expert fixes a too-lenient rubric Friday night — tighten one
sentence, run it on the 5 examples that exposed the bug, promote to staging, let CI gate it,
promote to production — full audit trail of who-changed-what, and a one-click undo. That trail is
the real prize when a prompt change quietly tanks quality three weeks later.

### ⚠️ On serverless / edge you CANNOT runtime-pull

Steps 2–6 assume a long-lived process that pulls the prompt at runtime. On Cloudflare Workers /
edge / short-lived isolates that breaks:

- `pull_prompt` is a **blocking HTTP request** on your hot path.
- the high-level pull that returns a runnable (`langchain/hub(/node)`) needs model
  deserialization and **won't run on Workers** — and `langchain` may not even be a dependency.
- a per-isolate prompt cache doesn't survive across requests → a cold pull every request.

**Pattern: bake at build.** Treat the Hub as the version registry; in CI, pull the `:production`
commit and write the resolved text into the deploy bundle:

```bash
# CI step (Node): pull the manifest → emit a generated source file → deploy
node scripts/bake-prompts.mjs   # client.pullPromptCommit("name:production") → prompts.generated.js
```

The hot path stays a literal string (byte-identical, eval results stay valid); you keep Hub
history, diff, rollback, and the webhook → CI trigger. The label-move triggers a **build**
instead of being read live — same workflow, same audit trail.

> **JS SDK reality:** the `langsmith` `Client` exposes `pushPrompt` + `pullPromptCommit` (raw
> manifest). The high-level `pull`/`pullPrompt` that returns a runnable is in the separate
> `langchain` package, not `langsmith`. Confirm what's installed before writing the bake step.

### Prompt caching (long-lived processes only)

Built into the SDK, on by default — stale-while-revalidate (5-min TTL, 60s refresh check).
`client.pull_prompt("name", skip_cache=True)` forces fresh; `Client(disable_prompt_cache=True)`
or `configure_global_prompt_cache(ttl_seconds=...)` tune it. Irrelevant on edge (isolates die
between requests) — that's another reason to bake.

### Use prompts without LangChain

```python
from langsmith.client import Client, convert_prompt_to_openai_format   # or _anthropic_format
payload = convert_prompt_to_openai_format(client.pull_prompt("my-prompt:production").invoke({"question": "..."}))
OpenAI().chat.completions.create(**payload)
```

---

## 9. Gotchas checklist (scan before you ship)

- [ ] Masked project → online evals read `{}`. Emit a born-safe projection (§2) or they score nothing, silently.
- [ ] Online code eval signature is `(run)→{key:score}`, no network, limited libs. Offline is `(run, example)`.
- [ ] Every matched trace auto-upgrades to extended retention → cost. Filter + sample deliberately.
- [ ] Content can't leave the region? Judge in-process, persist only the score (§4).
- [ ] Judge ≠ model under test (self-preference bias). Pin a distinct judge.
- [ ] A score doesn't notify anyone until you add an **Alert** on its feedback key (§5).
- [ ] Automation rules poll independently — webhook-after-eval needs a `has(feedback_key,…)` filter, not ordering.
- [ ] `convert_runs_to_test` is Python-only. JS = `listRuns` + `createExamples`.
- [ ] Small-N gate is jittery; grow N from promoted failures, tag dataset versions.
- [ ] Serverless can't runtime-pull prompts → bake at build.
- [ ] Never hardcode a prompt commit hash in app code — reference `:production` / `:staging`.

---

## Quick Reference

```python
# Python
from langsmith import Client, traceable
from langsmith.evaluation import evaluate
client = Client()

@traceable
def app(x): ...

client.create_feedback(run_id, key="faithfulness", score=1, comment="grounded")   # §4 in-worker judge
runs = client.list_runs(project_name="prod", filter='lt(feedback_stats.k.avg,0.5)', is_root=True)
client.create_examples(inputs=[r.inputs for r in runs], outputs=[r.outputs for r in runs], dataset_name="failures")
evaluate(app, data="failures", evaluators=[eval_fn])

client.push_prompt("name", object=prompt)
client.pull_prompt("name:production")   # tag    |   client.pull_prompt("name:a1b2c3d4")  # hash
```

```typescript
// TypeScript
import { Client } from "langsmith";
import { traceable } from "langsmith/traceable";
const client = new Client({ hideInputs: () => ({}), hideOutputs: projectForEval });   // §2

await client.createFeedback(runId, { key: "faithfulness", score: 1 });
const runs = client.listRuns({ projectName: "prod", isRoot: true, filter: "lt(feedback_stats.k.avg,0.5)" });
// createExamples / pushPrompt — same API shape as Python; high-level prompt pull is in `langchain/hub`.
```

---

## References (verified against live docs, 2026-06-23)

- [Evaluation concepts (offline vs online)](https://docs.langchain.com/langsmith/evaluation-concepts)
- [Online evaluators — LLM-as-judge](https://docs.langchain.com/langsmith/online-evaluations-llm-as-judge)
- [Online evaluators — Code](https://docs.langchain.com/langsmith/online-evaluations-code)
- [Online evaluators — Composite](https://docs.langchain.com/langsmith/online-evaluations-composite)
- [Automation rules](https://docs.langchain.com/langsmith/rules)
- [Alerts](https://docs.langchain.com/langsmith/alerts)
- [Prevent logging of sensitive data (masking / anonymizer)](https://docs.langchain.com/langsmith/mask-inputs-outputs)
- [Backtesting production runs](https://docs.langchain.com/langsmith/run-backtests-new-agent)
- [Manage prompts programmatically](https://docs.langchain.com/langsmith/manage-prompts-programmatically)
- [Prompt environments & tags](https://docs.langchain.com/langsmith/manage-prompts)
- [CI/CD pipeline example](https://docs.langchain.com/langsmith/cicd-pipeline-example)
