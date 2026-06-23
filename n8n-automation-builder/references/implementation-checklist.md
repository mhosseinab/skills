# Implementation Checklist — from JSON to live workflow

The old checklist had fake endpoints (`Veo 3.1: https://...`) and a 22-step march. This is the real path: build/adapt JSON → import → attach credentials → test one item → scale.

## 0. Decide hosting (changes the build)
- **Cloud:** public webhook URL provided; **no** FFmpeg/shell; render via API. Easiest start.
- **Self-hosted (Docker):** FFmpeg + community nodes available; you manage the URL/tunnel for webhooks. Cheaper at volume.

## 1. Pick + adapt a recipe
- [ ] Choose a recipe (`build-recipes.md`) closest to the goal.
- [ ] Set trigger, broker/model, destination.
- [ ] Confirm sync vs async; if async, keep the poll loop.

## 2. Get credentials (only what the recipe uses)
Each is attached in the n8n UI after import — **never** in JSON.

- [ ] **OpenAI** (`platform.openai.com`) → `openAiApi`. Used for GPT, Whisper, DALL·E, LangChain models.
- [ ] **Broker key** for your generator:
  - fal.ai → dashboard key → HTTP **Header Auth**, header `Authorization` = `Key <key>`.
  - KIE.AI → API key → HTTP **Bearer Auth**.
  - Replicate → token → Bearer.
- [ ] **ElevenLabs** (if voice) → key → Header Auth, header `xi-api-key`.
- [ ] **Render API** (if assembling video): Shotstack (`x-api-key`) or Creatomate.
- [ ] **Google** (Sheets/Drive) → OAuth2 → `googleSheetsOAuth2Api` / `googleDriveOAuth2Api`.
- [ ] **Publishing**: Blotato / upload-post key, or native (YouTube OAuth, Telegram bot via @BotFather).

Confirm the exact **auth header name and scheme per provider** — this is the #1 setup failure. Store keys in a password manager.

## 3. Import the workflow
- [ ] Canvas → **Cmd/Ctrl+V** to paste the JSON, or **Workflow menu → Import from File/URL**.
- [ ] Open each node showing a credential warning → select/create the credential.
- [ ] Replace every placeholder: `REPLACE_SHEET_ID`, `REPLACE_FOLDER_ID`, voice ID, chat ID, reference image URLs, model slugs.

## 4. Verify provider contracts (don't trust placeholders)
For each HTTP Request node:
- [ ] Submit endpoint URL + method correct for the current provider API.
- [ ] Request body field names match the provider (e.g. `prompt`, `image_url`, `imageUrl`).
- [ ] **Status field + success value** in the `If` match the provider (`status==COMPLETED`, `data.state==success`, `response.status==done`).
- [ ] Result path correct (`images[0].url`, `data.resultUrls[0]`, `response.url`).

## 5. Test on ONE item
- [ ] Put a single row / send one message / set one idea.
- [ ] **Execute Workflow** manually. Watch each node's output panel.
- [ ] Fix the first node that errors before moving on. Common: 401 (auth scheme), empty result (missing poll), empty file (didn't download to binary).
- [ ] Confirm the final asset is real and correct.

## 6. Harden
- [ ] Wrap per-item work in **Loop Over Items** (`splitInBatches`) for batches.
- [ ] Add a **max-attempts guard** on each poll loop (counter in Set/Code; If also exits when attempts > N).
- [ ] Add an **error path**: on failure, write `status=failed` + the error to the sheet, and/or notify.
- [ ] Add **write-back**: update the source row with result URL, status, timestamp.

## 7. Schedule + scale
- [ ] Swap Manual trigger → Schedule/Webhook/Telegram.
- [ ] Start small (5–10/run), watch executions, then raise batch size.
- [ ] Mind **rate limits** (provider + n8n plan) and **cost** (verify live pricing, `integration-stacks.md`).
- [ ] Keep a copy of the working JSON in version control (e.g. the "Back up workflows to GitHub" template).

## Fast triage

| Symptom | Fix |
|---|---|
| Imports but nodes lack credentials | Attach each credential in the UI |
| 401/403 on a broker call | Wrong auth scheme/header (Key vs Bearer vs x-api-key) |
| Finishes instantly, no media | Missing poll loop — submit response isn't the result |
| Poll loops forever | `If` reads wrong status field or case mismatch |
| Upload/post gets empty file | Download to binary first (`responseFormat: file`) |
| Long video times out | Use poll or webhook-callback, not a synchronous call |
| Expression shows literal `{{ }}` | Value didn't start with `=` |
