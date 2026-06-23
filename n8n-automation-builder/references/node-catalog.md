# Node Catalog — verified `type` strings + key parameters

Use exact strings. Core nodes are `n8n-nodes-base.*`; AI/LangChain nodes are `@n8n/n8n-nodes-langchain.*`. `typeVersion` values below are those seen in current real templates — when in doubt, use the latest the editor offers.

> ⚠️ There is **no** `veo`, `sora`, `kling`, `nanobanana`, `elevenlabs`, `runway`, or `shotstack` core node. Those are **HTTP Request calls to a broker/API**. Building a "Veo node" is the classic mistake.

## Triggers

| Node | `type` | typeVersion | Notes |
|---|---|---|---|
| Manual | `n8n-nodes-base.manualTrigger` | 1 | dev/testing |
| Schedule | `n8n-nodes-base.scheduleTrigger` | 1.2 | replaces old `cron`; interval or cron |
| Webhook | `n8n-nodes-base.webhook` | 2 | external trigger; gives a callback URL |
| Telegram trigger | `n8n-nodes-base.telegramTrigger` | 1.2 | inbound messages/photos |
| Form | `n8n-nodes-base.formTrigger` | 2 | hosted form |
| Google Sheets trigger | `n8n-nodes-base.googleSheetsTrigger` | 1 | row added/updated |
| Execute Workflow trigger | `n8n-nodes-base.executeWorkflowTrigger` | 1.1 | for sub-workflows |

## AI / LangChain (modern n8n AI)

| Node | `type` | typeVersion | Role |
|---|---|---|---|
| AI Agent | `@n8n/n8n-nodes-langchain.agent` | 1.7–3 | reasoning + tools; needs a model sub-node |
| Basic LLM Chain | `@n8n/n8n-nodes-langchain.chainLlm` | 1.5 | prompt → text, no tools |
| OpenAI Chat Model | `@n8n/n8n-nodes-langchain.lmChatOpenAi` | 1 | model sub-node → `ai_languageModel` |
| Google Gemini Chat Model | `@n8n/n8n-nodes-langchain.lmChatGoogleGemini` | 1 | model sub-node |
| Anthropic Chat Model | `@n8n/n8n-nodes-langchain.lmChatAnthropic` | 1 | model sub-node |
| Structured Output Parser | `@n8n/n8n-nodes-langchain.outputParserStructured` | 1.2 | force JSON → `ai_outputParser` |
| OpenAI (assistant/image/audio) | `@n8n/n8n-nodes-langchain.openAi` | 1.8 | image gen, Whisper, vision, TTS |
| Window Buffer Memory | `@n8n/n8n-nodes-langchain.memoryBufferWindow` | 1.3 | `ai_memory` |

Sub-node wiring reminder: model/parser/memory/tool connect **into** the agent via `ai_languageModel` / `ai_outputParser` / `ai_memory` / `ai_tool` connection types (see `workflow-json-mechanics.md`).

Old generic OpenAI node `n8n-nodes-base.openAi` (typeVersion 1.x) still appears in older templates; prefer the LangChain `@n8n/...openAi` for new builds.

## The workhorse: HTTP Request

| Node | `type` | typeVersion |
|---|---|---|
| HTTP Request | `n8n-nodes-base.httpRequest` | 4.2 |

Key params: `method`, `url`, `authentication` (`none` / `predefinedCredentialType` / `genericCredentialType`), `genericAuthType` (`httpHeaderAuth`/`httpBearerAuth`), `sendHeaders` + `headerParameters`, `sendBody` + `specifyBody` (`json`/`form`/`raw`) + `jsonBody`, and `options.response.response.responseFormat` (`json`/`text`/`file`). Full submit/download examples in `workflow-json-mechanics.md`.

## Core logic & data

| Node | `type` | typeVersion | Use |
|---|---|---|---|
| Edit Fields (Set) | `n8n-nodes-base.set` | 3.4 | build/shape data; assignments with types |
| Code | `n8n-nodes-base.code` | 2 | JS/Python; arrays, custom logic |
| If | `n8n-nodes-base.if` | 2.2 | branch (port 0 true / port 1 false) |
| Switch | `n8n-nodes-base.switch` | 3 | multi-branch |
| Merge | `n8n-nodes-base.merge` | 3 | combine branches (input index matters) |
| Loop Over Items | `n8n-nodes-base.splitInBatches` | 3 | batching / rate limits |
| Split Out | `n8n-nodes-base.splitOut` | 1 | one item per array element |
| Aggregate | `n8n-nodes-base.aggregate` | 1 | items → one |
| Filter | `n8n-nodes-base.filter` | 2.2 | drop items |
| Wait | `n8n-nodes-base.wait` | 1.1 | pause/poll/callback |
| Respond to Webhook | `n8n-nodes-base.respondToWebhook` | 1.1 | reply to a webhook trigger |
| Execute Sub-workflow | `n8n-nodes-base.executeWorkflow` | 1.2 | modularize |
| Convert to File | `n8n-nodes-base.convertToFile` | 1.1 | JSON/text → binary |
| Extract from File | `n8n-nodes-base.extractFromFile` | 1 | binary → data |
| Sticky Note | `n8n-nodes-base.stickyNote` | 1 | document the canvas (use generously) |
| No Op | `n8n-nodes-base.noOp` | 1 | merge/label point |

## Storage, data sources, messaging (native)

| Node | `type` | typeVersion | Credential |
|---|---|---|---|
| Google Sheets | `n8n-nodes-base.googleSheets` | 4.5 | `googleSheetsOAuth2Api` |
| Google Drive | `n8n-nodes-base.googleDrive` | 3 | `googleDriveOAuth2Api` |
| Airtable | `n8n-nodes-base.airtable` | 2.1 | `airtableTokenApi` |
| Notion | `n8n-nodes-base.notion` | 2.2 | `notionApi` |
| Telegram | `n8n-nodes-base.telegram` | 1.2 | `telegramApi` (sendMessage/Photo/Video) |
| Gmail | `n8n-nodes-base.gmail` | 2.1 | `gmailOAuth2` |
| YouTube | `n8n-nodes-base.youTube` | 1 | `youTubeOAuth2Api` (native upload) |
| AWS S3 | `n8n-nodes-base.awsS3` | 2 | `aws` |
| Execute Command (self-host only) | `n8n-nodes-base.executeCommand` | 1 | FFmpeg etc. |

## Services without a native node → HTTP Request to a broker

These are the content-automation services. None are native nodes; all are `httpRequest` (+ poll). Endpoints/auth → `integration-stacks.md`.

- **Video gen:** Veo 3 / 3.1, Sora 2, Kling, Seedance, Hailuo, Luma, Runway — via **KIE.AI**, **fal.ai**, **Replicate**, **PiAPI**, or the provider's own API.
- **Image gen:** FLUX, NanoBanana / Nano Banana Edit, Ideogram, Recraft, Seedream, Stable Diffusion — via **fal.ai**, **Replicate**, **KIE.AI**, **Freepik**, **RapidAPI**.
- **Voice/TTS:** ElevenLabs (`api.elevenlabs.io/v1/text-to-speech/{voiceId}`), PlayHT, Azure TTS.
- **Video assembly/render:** Shotstack (`api.shotstack.io/edit/{stage|v1}/render`), Creatomate, JSON2Video.
- **Transcription:** OpenAI Whisper (via the LangChain OpenAI node or HTTP), AssemblyAI, Deepgram.
- **Multi-platform publishing:** Blotato, upload-post.com, Postiz (HTTP / community node).

## Community nodes (self-host or Cloud-verified only)

Some creators wrap brokers as community nodes (e.g. a Blotato node, an ElevenLabs node). They simplify the canvas but add an install/version dependency and aren't always available on Cloud. **Default to HTTP Request** for portability; mention the community node as an optional convenience.

## Version hygiene

- Match `typeVersion` to a node version that exists in the user's n8n; a too-new version won't import on an old instance, and a wrong major version can mismatch parameter shapes.
- When adapting a fetched template, **keep its `typeVersion`** unless you have a reason to change it.
