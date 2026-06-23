---
name: llm-pipeline-quality
description: >-
  Design prompts and quality controls for multi-stage LLM pipelines
  (extract → verify → generate): preventing over-extraction noise, verdict
  rubrics, steelman counterarguments, downstream backstops, and metrics as
  continuous evals. Use this skill whenever the user is building or fixing a
  pipeline where one LLM's output feeds another or becomes user-facing items
  (claim extraction, fact-checking, classification, alerting, content
  moderation, insight/notification generation), or complains that an LLM
  stage produces noise, spam, hallucinated items, or ignores prompt rules —
  regardless of which model provider they use.
---

# Quality engineering for multi-stage LLM pipelines

Context: these patterns came from a live meeting fact-checker whose extraction
stage turned "the office espresso machine is broken" into a fact-check card —
twice, after explicit prompt bans. Every principle below earned its place.

## 1. Over-extraction is the default failure — design against it explicitly

Extraction-type stages (find claims/tasks/entities/violations worth acting on)
over-fire because models are trained to be helpful: asked to find things, they
find things. Three prompt mechanisms, in order of power:

1. **"Empty output is success."** Say it verbatim and explain the asymmetry:
   *"Empty arrays are the EXPECTED result for most inputs. A wrong item
   interrupts real people; a skipped borderline item costs nothing. When
   unsure, skip."* Without an explicit success-state for zero, the model
   invents items to feel useful.
2. **A litmus test beats a ban list.** Ban lists get ignored under pressure;
   a portable test gets applied. Example: *"Could a journalist with no access
   to these speakers verify this from public sources? 'Our kitchen's espresso
   machine is broken' fails (private, local, trivial). 'The EU AI Act caps
   fines at 2%' passes."* Include one failing and one passing example.
3. **Stakes-grounding.** Make the stage judge relevance against the actual
   context of the input, never in a vacuum — phrase it as "would materially
   affect a decision in THIS <meeting/document/ticket/conversation>", binding
   the test to whatever unit your pipeline processes. If the pipeline consumes
   a stream, feed the stage a rolling context summary so "relevant" has a
   referent.

## 2. Don't trust the stage you prompted — add a downstream backstop

Prompt instructions degrade with model size and input weirdness. Assume the
extraction stage WILL leak and catch leaks at the next stage, where evidence
makes the error mechanically obvious: the verifier can see that search
results are generic/off-topic for a claim; the extractor cannot.

Pattern: give the verifier an escape hatch field —
`"checkable": false` (or `"actionable": false`, etc.) with instructions like
*"set false when this could never be settled by public sources: private or
local matters, trivia with no stakes, or results entirely off-topic. False
means the item should never have been extracted; dropping it is the correct
outcome. Do not stretch off-topic evidence into a verdict."*
Drop the item, emit a metric. Defense in depth beats prompt perfectionism.

## 3. Judgment stages need rubrics, not adjectives

"Be rigorous" does nothing. Quantify every boundary:
- Verdicts: *supported = ≥2 independent credible sources agree, none credible
  contradicts; contradicted = clear disagreement with the core assertion — a
  number off by ≥2× counts; genuinely split → contested.*
- Confidence: *high = primary/official sources; medium = consistent quality
  secondary; low = thin or indirect.*
- The escape route matters most: *"insufficient or off-topic evidence →
  contested + low. NEVER guess from memory — the provided evidence is the
  only admissible input."* Without it, models substitute training data for
  evidence and look right until they aren't.
- Quoting: *"quote ≤25 words, verbatim from provided text only, never inside
  paraphrase"* — fabricated quotes are the most damaging hallucination class.

## 4. Generative stages need a quality bar AND a refusal path

For counterarguments/suggestions/critiques: name the failure mode (the mirror:
"do X" → "do not-X"), ban it with a concrete bad-vs-good example pair, require
the output to introduce a NEW consideration (risk, cost, data point,
second-order effect), and allow `null`: *"if no substantive counterargument
exists, return null — manufactured disagreement wastes attention."* Models
fulfill requests; without a refusal path they fabricate substance.

## 5. Metrics are your eval harness

Each backstop/drop/refusal emits a counter (e.g. `dropped_uncheckable`,
`counterpoint_null`). Read them weekly:
- Backstop counter persistently >0 → the upstream stage is leaking: iterate
  its prompt or upgrade its model (upstream quality ceiling usually deserves
  the bigger model; see cost-allocation in your platform skill).
- Counter at zero for weeks → consider downgrading the upstream model and
  watching whether it stays zero. The counter is a free, continuous A/B.
Add a user feedback action ("mark irrelevant") early — it's the ground truth
your prompts will be tuned against later.

## 6. Prompts are load-bearing — document them like architecture

Keep a design-rationale comment above the prompts: which incident each rule
exists for, in one line each. Two reasons: future editors (human or AI) will
"simplify" prompts and silently reintroduce solved failures; and the rationale
forces you to delete rules that no longer earn their tokens. Test prompt
changes against a seeded regression input (one noisy small-talk sample, one
dense factual sample) before deploying.
