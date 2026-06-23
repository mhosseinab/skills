# n8n Automation Builder — v2

A skill that lets Claude **build** real, importable n8n workflows for content automation (image, AI video, voiceover/faceless video, multi-platform publishing) — not just recommend template names.

## What changed from v1

v1 was an advisory skill: it recommended templates and quoted (fabricated) costs, but contained no workflow JSON, no node types, and never mentioned the **API-broker + async-poll** layer that makes these workflows actually run. v2 is build-first and grounded in real fetched templates. See `../reviews/2026-06-09_n8n_skill_gap_analysis.md` for the full diff.

Headline additions:
- **`references/workflow-json-mechanics.md`** — the workflow JSON schema, node object, the `connections` object (incl. If-branching, fan-out, merge, AI sub-node wiring), expressions, credentials, import flow. (This was entirely missing.)
- **`references/async-job-patterns.md`** — the submit → poll → wait → fetch loop, in both fal.ai and KIE.AI conventions, plus webhook-callback and binary handling. (The thing that makes generation work.)
- **`references/node-catalog.md`** — verified `type` strings + key params; explicit warning that Veo/Sora/Kling/ElevenLabs are HTTP calls, not nodes.
- **`assets/*.json`** — three importable, JSON-validated workflow skeletons.
- Honest costs, corrected/verified template stacks.

## Structure

```
n8n-automation-builder-v2/
├── SKILL.md                              # build-first entry point + decision flow
├── references/
│   ├── workflow-json-mechanics.md        # [NEW] JSON schema, connections, expressions, import
│   ├── async-job-patterns.md             # [NEW] submit/poll/wait/fetch (fal.ai + KIE.AI)
│   ├── node-catalog.md                   # [NEW] verified node type strings + params
│   ├── integration-stacks.md             # [REWRITTEN] real brokers/endpoints, honest pricing
│   ├── verified-templates.md             # [REWRITTEN] only fetched/confirmed URLs + real stacks
│   ├── build-recipes.md                  # [NEW] 4 recipes mapped to real templates
│   └── implementation-checklist.md       # [REWRITTEN] import -> credentials -> test -> scale
├── assets/
│   ├── recipe_image_gen_falai.json       # importable skeleton (template 8859 pattern)
│   ├── recipe_faceless_video.json        # importable skeleton (template 6014 pattern)
│   └── recipe_kie_veo_video.json         # importable skeleton (template 11594 pattern)
└── evals/evals.json                      # 8 build-capability evals with assertions
```

## How Claude should use it

1. Clarify trigger / generation type / destination / volume / hosting.
2. Pick a recipe (`build-recipes.md`) and the broker (`integration-stacks.md`).
3. Emit importable JSON using `workflow-json-mechanics.md` + `node-catalog.md`, with the poll loop from `async-job-patterns.md`.
4. State credentials + placeholders + "test one item first" (`implementation-checklist.md`).

## Grounding & honesty

- Node types, endpoints, and patterns were extracted from **real fetched n8n.io templates** (8859, 6014, 11594) and n8n's official docs.
- The JSON skeletons are validated (parse + all connection targets resolve) but are **scaffolds**: placeholders and provider response-field names must be confirmed against current docs before production use.
- No fabricated prices. Pricing is presented as a model + a pointer to official pages.

## Maintenance

- **Quarterly:** re-fetch a few template JSONs; refresh broker endpoints/auth; bump node `typeVersion`s if the editor advanced.
- **Watch for:** new native nodes replacing HTTP brokers; new brokers; n8n connection-format changes.

_Built June 9, 2026._
