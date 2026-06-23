# Integration Stacks — brokers, endpoints, and honest cost

The old version listed precise per-image/per-video prices and called tools "freemium." **Those numbers were fabricated and brokers reprice constantly.** This version gives you the *architecture* (which broker, which endpoint, which auth, sync vs async) and points to official pricing to confirm. Quote pricing **models**, not invented figures.

## How generation actually reaches the model

You rarely hit Google/OpenAI/Kuaishou directly. You go through an **API broker** that exposes many models behind one HTTP API and one billing account:

| Broker | What it fronts | Base pattern | Auth (confirm) |
|---|---|---|---|
| **fal.ai** | FLUX, NanoBanana, many image/video models | `POST https://queue.fal.run/fal-ai/{model}` → poll `status_url` → GET `/requests/{id}` | Header `Authorization: Key <key>` (`httpHeaderAuth`) |
| **KIE.AI** | Veo 3/3.1, Nano Banana Edit, others | `POST /api/v1/jobs/createTask` & `/api/v1/veo/generate` → poll `/api/v1/jobs/recordInfo` | Bearer token (`httpBearerAuth`) |
| **Replicate** | huge model zoo | `POST https://api.replicate.com/v1/predictions` → poll `/v1/predictions/{id}` or webhook | `Authorization: Bearer <token>` |
| **PiAPI** | Midjourney, Kling, Faceswap, etc. | task create → fetch task | header key |
| **RapidAPI / Freepik** | FLUX & misc image APIs | per-API endpoints | `x-rapidapi-key` / provider key |

> Endpoints above for fal.ai and KIE.AI are taken from **real fetched templates** (8859, 11594). Replicate/PiAPI/Freepik shapes are from their public docs — verify the current path before relying on it.

## Image generation

| Model / service | Reach it via | Best at |
|---|---|---|
| **FLUX** (dev/pro/schnell) | fal.ai, Replicate, RapidAPI | sharp, realistic, fast; e-commerce product shots |
| **Nano Banana / Nano Banana Edit** (Google Gemini image) | fal.ai, KIE.AI | reference-based **consistency** (lock a character/product across frames) |
| **Ideogram** | fal.ai, native-ish via HTTP | text-in-image, posters |
| **Seedream / Recraft** | fal.ai, Replicate | aesthetic/style |
| **DALL·E / GPT-image** | OpenAI (`@n8n/n8n-nodes-langchain.openAi`) | quick, native node, no broker |
| **Stable Diffusion 3** | Replicate, self-host ComfyUI | open-source, local control |

Pricing model: usually **per image** (cents). Confirm: fal.ai pricing page, OpenAI image pricing, Replicate model page.

## Video generation

| Model | Reach it via | Best at |
|---|---|---|
| **Veo 3 / 3.1** (Google) | KIE.AI, fal.ai, Vertex AI | photorealism, lighting, product; native audio in v3 |
| **Sora 2** (OpenAI) | OpenAI API, brokers | narrative coherence, storytelling |
| **Kling** | PiAPI, fal.ai | motion/action, extend & merge clips |
| **Seedance / Hailuo / Luma / Runway** | fal.ai, Replicate, native | volume, image-to-video, effects |

Pricing model: usually **per second or per clip**, and it's the dominant cost. Video is async — **always poll** (`async-job-patterns.md`). Confirm on each provider's pricing page.

## Voiceover / TTS

| Service | Reach it via | Notes |
|---|---|---|
| **ElevenLabs** | `POST https://api.elevenlabs.io/v1/text-to-speech/{voiceId}` (`httpHeaderAuth` with `xi-api-key`) — endpoint confirmed in template 6014 | best naturalness + voice cloning; per-character pricing |
| **OpenAI TTS** | `@n8n/n8n-nodes-langchain.openAi` (audio) | native node, simple |
| **Azure / Google TTS** | HTTP | multilingual, SSML, cheap |
| **PlayHT** | HTTP | streaming |

## Video assembly / render (turn assets into a finished video)

This stage is **mandatory for faceless videos** (script → voice → images/clips → one MP4). On **Cloud** you must use a render API; on **self-host** you can use FFmpeg.

| Tool | Reach it via | Notes |
|---|---|---|
| **Shotstack** | `POST https://api.shotstack.io/edit/{stage|v1}/render` → poll render status (`httpHeaderAuth`) — confirmed in template 6014 | JSON "edit" timeline; captions, transitions |
| **Creatomate** | HTTP render API | template-based; overlays, captions |
| **JSON2Video** | HTTP | scene JSON → video |
| **FFmpeg** (self-host) | `executeCommand` | free, full control; crop 9:16, concat, burn captions |

## Distribution / publishing

| Tool | Reach it via | Coverage |
|---|---|---|
| **Blotato** | HTTP / community node (`blotatoApi`) | TikTok, IG, YouTube, FB, LinkedIn, Threads, X, Pinterest, Bluesky |
| **upload-post.com** | HTTP | reliable multi-platform |
| **Postiz** | HTTP / community | scheduling + analytics |
| **Native nodes** | `youTube`, `telegram`, etc. | direct, maximum control |

## Data orchestration

| Tool | Native node | Use |
|---|---|---|
| **Google Sheets** | yes | non-technical "mission control"; queue + write-back status |
| **Airtable** | yes | structured status workflows |
| **Notion** | yes | content DB |

A typical loop: **Sheet (queue) → n8n (generate + poll + assemble) → publish → Sheet (write back URL/status/cost)**.

## Costing — do this, don't fabricate

1. Identify the cost drivers: video seconds, image count, TTS characters, render minutes, publishing plan.
2. Pull **current** unit prices from each provider's official pricing page (link them for the user).
3. Multiply by expected volume; add the n8n plan (executions) and any monthly tool subscriptions.
4. Present a **range** and label assumptions. Note that brokers add a margin over the raw model price.
5. If you can't verify a number, say so and tell the user to confirm — never invent.

Official pricing references to check (verify live): n8n pricing (`n8n.io/pricing`), fal.ai, KIE.AI, Replicate, OpenAI, ElevenLabs, Shotstack, Creatomate, Blotato.
