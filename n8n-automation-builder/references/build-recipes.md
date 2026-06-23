# Build Recipes

Start from one of these, don't build blank. Each maps to a real fetched template and ships an importable JSON skeleton in `assets/`. The skeletons are **structurally correct** (verified node `type` strings, valid `connections`, real endpoints, the poll loop) but carry **placeholders** (`REPLACE`, voice IDs, sheet IDs) and provider response-field names you must confirm against current docs. Treat them as scaffolds, not finished products.

Tell the user, every time: which credentials to attach, which placeholders to fill, and to run on one item first.

---

## Recipe 1 — Image batch from Google Sheets (fal.ai + poll)

**File:** `assets/recipe_image_gen_falai.json` · **Source pattern:** n8n.io template 8859.

**Use when:** a sheet of prompts/products → a batch of images in Drive, logged back to the sheet.

**Flow:** Manual/Schedule → Get rows → Build prompt → **Submit job (fal.ai)** → Get status → **Completed?** → (false) Wait → loop; (true) Fetch result → Download image → Upload to Drive.

**Fill in:** Google Sheets doc/sheet IDs and Drive folder; fal.ai model slug (`fal-ai/nano-banana`, `fal-ai/flux/dev`, …); fal.ai header credential (`Authorization: Key <key>`). Confirm fal.ai response fields (`status_url`, `response_url`, `images[0].url`).

**Scale it:** wrap per-row in **Loop Over Items** (`splitInBatches`) with a small Wait between batches; write status/URL back with a Google Sheets *update* node; add a max-attempts guard on the poll.

---

## Recipe 2 — Faceless voiceover video (LLM → ElevenLabs → Shotstack)

**File:** `assets/recipe_faceless_video.json` · **Source pattern:** template 6014.

**Use when:** an idea → 60-sec script → narration → rendered vertical MP4 (no face on camera).

**Flow:** Trigger → Set Idea → **Script Writer (chainLlm)** [model + parser attached via `ai_languageModel` / `ai_outputParser`] → **ElevenLabs TTS** → Upload audio (get a public URL) → **Shotstack render** → Get render status → **Render done?** → (false) Wait → loop; (true) Download final video.

**This recipe teaches AI sub-node wiring:** `OpenAI Chat Model` and `Structured Output Parser` connect **into** `Script Writer` with non-main connection types. Get this wrong and the chain has "no model."

**Fill in:** ElevenLabs voice ID + header key (`xi-api-key`); Shotstack key (`x-api-key`) and the `timeline.tracks[].clips` (image/scene sources + timing); a way to expose the audio as a public URL (Drive share / S3). Source scene images with a separate image step (Recipe 1, Leonardo, FLUX, or Pixabay stock).

**Cloud vs self-host:** on Cloud, render via Shotstack/Creatomate (as here). Self-hosted, you can replace the render with `executeCommand` + FFmpeg to concat images + audio + burn captions.

---

## Recipe 3 — Character/Veo video via KIE.AI (bearer + recordInfo poll)

**File:** `assets/recipe_kie_veo_video.json` · **Source pattern:** template 11594.

**Use when:** reference image(s) → consistent-character scene frame → Veo motion video → deliver/publish.

**Flow:** Schedule → Build prompt → **Create frame task (KIE.AI Nano Banana)** → Wait → **Poll frame (recordInfo)** → Frame ready? → **Create Veo job** → Wait → **Poll video** → Video ready? → Download video → Send to Telegram (swap for Blotato to auto-publish).

**This recipe teaches the KIE.AI bearer pattern:** every asset is `createTask`/`generate` → poll `recordInfo?taskId=…` until `data.state == "success"`, then read `data.resultUrls[0]`. Auth is `httpBearerAuth`.

**Fill in:** 1–5 reference image URLs; Telegram chat ID + bot; KIE.AI bearer token. Confirm KIE.AI's current model IDs (`veo3_1`, `google/nano-banana-edit`) and response shape.

**Upgrade to the full 11594 pattern:** generate a start frame AND an end frame (two `createTask`/poll pairs), feed both into Veo for a smooth transition, then generate title/description/hashtags with GPT-4o and fan-out to Blotato (TikTok + Instagram) with an AI-disclosure label.

---

## Recipe 4 — Long video → vertical shorts (repurpose)

**Source pattern:** template 9867 (Whisper + Gemini). No `assets/` skeleton — assembly differs by hosting.

**Flow:** Trigger (video URL) → download audio → **Whisper transcribe** (OpenAI, with timestamps) → **Gemini/GPT picks highlight segments** (return array of `{start, end, caption}` via a Structured Output Parser) → **Split Out** segments → per segment **crop to 9:16** → schedule/publish.

**Cropping:**
- **Self-host:** `executeCommand` + FFmpeg (`ffmpeg -ss {start} -to {end} -vf "crop=..." ...`). Cheapest, full control.
- **Cloud:** a render/clip API (Shotstack, or a dedicated clipping API) since FFmpeg isn't available.

**Why it's cheap:** no generation — you're repurposing existing footage; cost is transcription + the LLM pass + render/publish.

---

## Adapting any recipe — the checklist

1. **Trigger** — swap Manual for Schedule / Webhook / Telegram / Form / Sheet-trigger as needed (`node-catalog.md`).
2. **Broker + model** — pick from `integration-stacks.md`; set the submit URL, auth scheme, and body.
3. **Poll** — keep submit → status → If → Wait → loop; fix the status field + success value to the provider's shape (`async-job-patterns.md`).
4. **Binary vs URL** — download only if the destination needs a file.
5. **Distribute** — fan-out to multiple publish nodes from one port; log to a sheet.
6. **Harden** — Loop Over Items for volume, max-attempt guard, an error branch (Error Trigger / a failure path that writes status=failed).

## When NOT to start from a recipe

If the task is mostly non-media (CRM sync, scraping, RAG, notifications), these recipes don't apply — build from the relevant native nodes and the JSON mechanics directly.
