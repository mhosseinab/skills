---
name: workers-ai-llm-pipelines
description: >-
  Build LLM-powered backends on Cloudflare Workers AI (env.AI.run): response
  shapes per model family, model-role allocation and cost math, KV state
  scoping, async agent stages with waitUntil, and Analytics Engine metrics.
  Use this skill whenever the user is calling Workers AI / env.AI.run, choosing
  between @cf/ models (gpt-oss, llama, qwen), debugging an LLM call that
  "returns nothing" or empty results on Cloudflare, adding observability to a
  Worker, building agent pipelines or background research/processing stages in
  Workers, or pricing a Workers AI workload — even if they don't say
  "Workers AI" but mention Cloudflare + LLM/AI together.
---

# LLM pipelines on Cloudflare Workers AI

Field-tested patterns. The #1 failure mode on this platform is SILENT: the
model answers perfectly and your code reads the wrong field, ships an empty
string downstream, and every later stage "works" on nothing. Read §1 first.

## 1. Response shapes — the silent killer

`env.AI.run()` return shape varies BY MODEL FAMILY. Never read one field.

| Family | Shape | Text lives at |
|---|---|---|
| **gpt-oss** (20b/120b) | full OpenAI `chat.completion` object | `res.choices[0].message.content` (reasoning is separate in `reasoning_content` — do not parse it) |
| llama / qwen / mistral | simple object | `res.response` |
| Responses-style models | output array | `res.output[…].content[…].text` / `res.output_text` |

Route every call through ONE function with tolerant extraction — check
`choices[0].message.content`, then `response`, then `output_text`/`output[]`,
then `JSON.stringify(res)` as a last resort (and log when you hit it: the
stringify fallback "succeeding" means you're parsing the envelope, not the
answer — that exact bug shipped an entire pipeline that returned empty arrays
while every model call succeeded).

More call-level rules:
- gpt-oss are reasoning models: reasoning consumes output tokens. Floor
  `max_tokens` at ~1024 even for small expected outputs.
- Schema variance: most models take `{messages:[...]}`; some take
  Responses-style `{instructions, input}`. Wrap in try/fallback inside the
  one function; never scatter `env.AI.run` calls.
- Don't trust `response_format: json_object` support. Demand JSON in the
  system prompt AND parse defensively: strip code fences, find the first
  `{`, walk brace depth to the matching `}` (tolerates reasoning preambles
  and trailing junk). Retry once on garbage, then throw loudly.
- A `/debug` endpoint that runs each model role with a trivial prompt and
  returns RAW results (not your parsed version) turns "why is it empty" from
  hours into one curl. Keep it deployed.

## 2. Model allocation — pay where errors are user-visible

Don't pick one model; assign roles by error cost:
- The stage whose mistakes reach users directly (e.g. extraction/classification
  that creates user-facing items) is the QUALITY CEILING → biggest model you
  can afford (gpt-oss-120b: $0.35/$0.75 per M).
- High-volume low-stakes stages (summarize-for-context, rank URLs) → small
  model (gpt-oss-20b: $0.20/$0.30; qwen3-30b-a3b: $0.051/$0.335).
- Make each role an env var (`MODEL_EXTRACT`, `MODEL_FAST`, `MODEL_SMART`) so
  reallocation is a redeploy, not a refactor.

Cost math template: (calls/hour) × (tokens in/out per call) × price. Check the
result against the workload's other costs — LLM lanes are often dwarfed by
ASR/search/egress, in which case upgrade quality freely. Free tier: 10k
neurons/day ≈ entire dev-phase usage. Verify prices at
developers.cloudflare.com/workers-ai/platform/pricing/ — they move.

GDPR/residency: standard Workers AI runs wherever GPU capacity exists — NO EU
guarantee. If the product promises regional processing, either route that data
to a region-pinned provider or disclose. Don't discover this at launch.

## 3. Async agent stages (waitUntil + KV)

Pattern for "respond fast, research deep" pipelines:
- Inline stage answers the request; queue expensive follow-up via
  `ctx.waitUntil(asyncStage(...))` — zero added latency, ~30s budget.
- Async results land in KV; the NEXT poll/tick of the same client picks them
  up (piggyback delivery — no push channel needed if the client already polls).
- Always: TTL on every key; a dedupe guard key (short TTL) before launching
  duplicate async work; failures swallowed by design must still `console.log`
  and emit a metric — invisible failure is how pipelines rot.

KV scoping discipline:
- Key ALL per-client state by an identity the client sends
  (`X-App-User` header or similar). **Reject requests missing identity with
  400 — a `|| "anon"` fallback silently merges all users into one namespace**
  and you will not notice until it's a privacy incident.
- Scope by session/meeting/job too (`user:session`) when state must not bleed
  across a user's consecutive runs.

## 4. Observability (built-in, free, do it on day one)

```toml
[observability]
enabled = true                       # persistent queryable Workers Logs

[[analytics_engine_datasets]]
binding = "METRICS"
dataset = "my_pipeline"
```

```js
export function metric(env, stage, blobs = [], doubles = []) {
  try {
    env.METRICS?.writeDataPoint({
      blobs: [stage, ...blobs].slice(0, 9).map(String),
      doubles: doubles.slice(0, 9).map(Number),
      indexes: [stage],
    });
  } catch { /* observability must never break the pipeline */ }
}
```

Emit at every stage: latency, counts, outcome labels, model used. Design one
metric per known failure mode (e.g. `items_dropped_by_backstop`) — it becomes
a free continuous eval: that counter staying near zero IS your quality test.
`wrangler tail` for live debugging; log event types/counts, never payload
content if payloads are user data. Optional: route `env.AI.run` through an AI
Gateway (`options.gateway = {id}`) for caching + per-model request analytics.

## 5. Worker platform traps (cost a debugging round each)

- `fetch()` REJECTS `ws://`/`wss://` URLs. Outbound WebSocket = fetch the
  `https://` URL with `Upgrade: websocket` header, take `resp.webSocket`.
- An exception thrown inside a WebSocket/streaming path can HANG the request
  ("Worker's code had hung") instead of erroring. try/catch the entry point,
  return a 502 with the message.
- External API rate limits compound across pipeline stages (3 stages × 2
  calls each can hit a 1 rps free-tier search API instantly). Centralize each
  external API in one function with its own 429-retry.
