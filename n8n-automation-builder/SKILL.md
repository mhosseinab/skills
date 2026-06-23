---
name: n8n-automation-builder
description: Build, read, edit, and debug real n8n workflows for content automation — image generation, AI video, voiceover/faceless video, and multi-platform publishing. Use whenever the user wants to create or modify an n8n workflow, produce importable workflow JSON, wire AI-generation APIs (Veo, Sora, Kling, NanoBanana, FLUX, ElevenLabs) through the HTTP Request node, set up async job polling, or scale content production. Trigger on any mention of n8n, n8n workflow JSON, workflow templates, content automation, faceless video, AI video pipeline, or "automate X in n8n."
---

# n8n Automation Builder

This skill makes you able to **build** n8n workflows, not just recommend them. The deliverable is almost always **importable workflow JSON** the user pastes into the n8n canvas (Cmd/Ctrl+V) or imports via *Workflow → Import from File/URL*.

Most content-automation workflows are NOT made of native "Veo" or "Sora" nodes — those nodes don't exist. They are made of **HTTP Request nodes calling an API broker** (KIE.AI, fal.ai, Replicate, PiAPI, RapidAPI) plus an **async poll-and-download loop**, glued together with LangChain AI nodes and core utility nodes. If you don't know this, you cannot build a working workflow. This is the single biggest thing the old version of this skill got wrong.

## How to use this skill (default flow)

1. **Clarify the job** — trigger, generation type (image / video / voice / repurpose), destination, volume. If the user role isn't obvious, ask (Hossein's CLAUDE.md rule).
2. **Pick a recipe** — start from a verified pattern in `references/build-recipes.md`, not a blank canvas.
3. **Confirm the broker + model** — which API actually renders the media, and does it return synchronously or as an async job? See `references/async-job-patterns.md`.
4. **Emit JSON** — produce a valid, importable workflow (or a node-by-node build) using `references/workflow-json-mechanics.md` and `references/node-catalog.md`.
5. **State setup steps** — exact credentials, where to paste API keys, what to replace. See `references/implementation-checklist.md`.
6. **Tell them how to verify** — import, set credentials, run once on one item, watch the execution, then scale.

Never hand the user a workflow without telling them (a) which credentials it needs, (b) which fields are placeholders, and (c) how to test it on one item first.

## The honest mental model: 6 stages, brokered execution

Every content workflow is some subset of these stages. The middle three are almost always **HTTP Request → API broker → poll → binary**.

| Stage | What it is | Typical n8n nodes |
|------|-----------|-------------------|
| 1. Trigger | How it starts | `scheduleTrigger`, `manualTrigger`, `webhook`, `telegramTrigger`, `formTrigger`, `googleSheetsTrigger` |
| 2. Prompt build | Turn input → model-ready prompt | `@n8n/n8n-nodes-langchain.chainLlm` or `.agent` + `.lmChatOpenAi` + `.outputParserStructured`; `set`; `code` |
| 3. Generate media | Image/video/audio via broker | `httpRequest` (POST submit) → broker API (KIE.AI / fal.ai / Replicate) |
| 4. Poll + fetch | Wait for async job, get result URL/binary | `httpRequest` (GET status) → `if` → `wait` → loop; then `httpRequest` (download binary) |
| 5. Assemble/post-process | Stitch audio+image+captions into final video | `httpRequest` → Shotstack / Creatomate / JSON2Video; `ffmpeg` via `executeCommand` (self-host) |
| 6. Distribute + log | Publish + record status | `httpRequest` → Blotato / upload-post; native `youTube`/`telegram`; `googleSheets` write-back |

→ Full detail and the verified node strings: `references/node-catalog.md`
→ The async loop (the part that breaks if you skip it): `references/async-job-patterns.md`

## Reference map — read what you need, when you need it

| You're doing this | Read this |
|---|---|
| Writing/repairing workflow JSON | `references/workflow-json-mechanics.md` |
| Wiring an AI-generation API (video/image/audio) | `references/async-job-patterns.md` |
| Looking up a node's exact `type` string + key params | `references/node-catalog.md` |
| Choosing a broker/model/tool + cost reality | `references/integration-stacks.md` |
| Picking a proven starting point | `references/build-recipes.md` (+ JSON in `assets/`) |
| Citing a real template to the user | `references/verified-templates.md` |
| Walking the user from import → live | `references/implementation-checklist.md` |

## Ready-to-adapt recipes (verified against real templates)

Each recipe in `references/build-recipes.md` maps to a real, fetched n8n.io template and ships a node-by-node structure. The importable skeletons live in `assets/`.

1. **Image batch from Google Sheets (fal.ai, with polling)** — `assets/recipe_image_gen_falai.json`. Source pattern: n8n.io template 8859.
2. **Faceless voiceover video (ElevenLabs + Shotstack render)** — `assets/recipe_faceless_video.json`. Source pattern: template 6014.
3. **Character-consistent AI video (KIE.AI: NanoBanana frames + Veo 3.1) → publish** — `assets/recipe_kie_veo_video.json`. Source pattern: template 11594.
4. **Long video → vertical shorts (transcribe → pick highlights → crop)** — described in recipes; assembly via FFmpeg (self-host) or a render API.

## Build rules (non-negotiable)

1. **No invented node types.** If a service has no native node, it's an `httpRequest`. Verify type strings against `references/node-catalog.md`.
2. **Async generation needs a poll loop.** Video/most image APIs return a job ID, not the file. Submit → poll status → wait → fetch. Skipping this is the #1 reason a generated workflow "does nothing." See `references/async-job-patterns.md`.
3. **Expressions start with `=`.** A field becomes dynamic only if its value string begins with `=`, e.g. `"url": "={{ $json.status_url }}"`. Reference earlier nodes by name: `={{ $('Get row(s) in sheet').item.json.prompt }}`.
4. **Credentials are referenced, never embedded.** The JSON carries a credential *type* + name (e.g. `httpHeaderAuth`, `openAiApi`); the user attaches the real secret in the UI. Never put an API key in workflow JSON.
5. **Don't fabricate pricing or "freemium" claims.** Brokers reprice constantly. Quote the model (per-image / per-second) and link the official pricing page; tell the user to confirm. See `references/integration-stacks.md`.
6. **Binary handling is explicit.** To send a generated file onward, download it (`httpRequest` with `responseFormat: file`) so it lands in the item's binary, then reference that binary in the upload/post node.
7. **Test on one item before scaling.** Always.

## What to ask before building

- **Trigger?** Sheet row, schedule, Telegram message, webhook, manual?
- **What gets generated?** Image, video, voiceover, or repurpose existing media?
- **Broker preference / existing keys?** KIE.AI and fal.ai cover most video/image; ElevenLabs for voice; Shotstack/Creatomate for assembly. Use what they already pay for.
- **Where does output go?** Drive/storage only, or auto-publish (which platforms)?
- **Volume + budget?** Drives batching (`splitInBatches`), rate-limit waits, and model choice.
- **n8n flavor?** Cloud (no FFmpeg/shell) vs self-hosted (FFmpeg, community nodes available). This changes the assembly stage materially.

## Self-hosted vs Cloud (affects what you can build)

- **n8n Cloud:** no `executeCommand`/FFmpeg, no arbitrary binaries. Do video assembly via a render API (Shotstack, Creatomate, JSON2Video). Community nodes limited.
- **Self-hosted:** `executeCommand` + FFmpeg available for cropping/concat/captions; community nodes installable. Cheaper at volume, more moving parts.

State which assumption you're building for.

---

**Remember:** the value you add is a *correct, importable workflow* with the broker + poll loop wired right and honest setup instructions — not a tour of template names.
