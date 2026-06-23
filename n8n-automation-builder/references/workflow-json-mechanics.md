# Workflow JSON Mechanics

This is the part the old skill was missing entirely. To **build** an n8n workflow you produce JSON the user pastes onto the canvas. Get the structure right and it imports cleanly; get a `type` string or a connection wrong and it fails silently or drops nodes.

All structures below are confirmed against n8n's own docs and real fetched templates (n8n.io 8859, 6014, 11594).

## Top-level shape

A pasteable / importable workflow is one JSON object:

```json
{
  "name": "My Workflow",
  "nodes": [ ... ],
  "connections": { ... },
  "settings": { "executionOrder": "v1" },
  "pinData": {},
  "meta": { "templateCredsSetupCompleted": false }
}
```

- **Required for the public API (PUT/POST):** `name`, `nodes`, `connections`, `settings`.
- **For copy-paste onto the canvas:** `nodes` + `connections` are what matter; `meta`/`pinData` are optional. `settings.executionOrder: "v1"` is the modern default.
- Read-only / server-managed (don't author): `id`, `active`, `createdAt`, `updatedAt`, `tags`.

## A node object

```json
{
  "parameters": { },
  "id": "a1b2c3d4-0000-0000-0000-000000000001",
  "name": "Get row(s) in sheet",
  "type": "n8n-nodes-base.googleSheets",
  "typeVersion": 4,
  "position": [820, 400],
  "credentials": {
    "googleSheetsOAuth2Api": { "id": "REPLACE", "name": "Google Sheets account" }
  }
}
```

Field rules:
- **`name`** — must be **unique**; it is the key used in `connections` and in `$('Node Name')` expressions. Renaming a node means updating every reference.
- **`type`** — exact namespaced string. Core nodes: `n8n-nodes-base.<node>`. AI/LangChain nodes: `@n8n/n8n-nodes-langchain.<node>`. Never guess — see `node-catalog.md`.
- **`typeVersion`** — integer or decimal (e.g. `4`, `2.1`, `4.2`). Use the version the real templates use; wrong major versions can change parameter shape.
- **`position`** — `[x, y]` pixels. Only affects layout. Space nodes ~220px apart on x so the import is readable.
- **`id`** — a UUID. n8n regenerates IDs on import, so any unique placeholder is fine; just keep them distinct within the file.
- **`credentials`** — maps a **credential type** to a reference (`id` + `name`). The user re-selects the actual credential after import. **Never embed secrets.**

## The `connections` object (this is where builds break)

Keyed by **source node name**. Each output type (`main`, or AI types) is an **array of outputs**, and each output is an **array of connection targets**.

```json
"connections": {
  "Get row(s) in sheet": {
    "main": [
      [ { "node": "Build prompt", "type": "main", "index": 0 } ]
    ]
  }
}
```

Decode the nesting `main[ outputIndex ][ connectionN ]`:
- Outer array = **output ports** of the source node. A normal node has one (`index 0`). An `If` node has two: port 0 = **true**, port 1 = **false**. A `Switch` has one per branch.
- Inner array = **fan-out**: multiple targets from the same port (parallel branches).
- Each target: `{ "node": "<target name>", "type": "main", "index": <input port of target> }`.

### If-node branching (true vs false)

```json
"If status complete?": {
  "main": [
    [ { "node": "Download image", "type": "main", "index": 0 } ],   // port 0 = TRUE
    [ { "node": "Wait", "type": "main", "index": 0 } ]              // port 1 = FALSE
  ]
}
```

### Fan-out (publish to several places at once)

```json
"Final video": {
  "main": [
    [
      { "node": "Post to TikTok", "type": "main", "index": 0 },
      { "node": "Post to Instagram", "type": "main", "index": 0 },
      { "node": "Log to Sheet", "type": "main", "index": 0 }
    ]
  ]
}
```

### Merge node (multiple inputs)

Targets carry a non-zero input `index` to land on the right input port:

```json
"Source A": { "main": [[ { "node": "Merge", "type": "main", "index": 0 } ]] },
"Source B": { "main": [[ { "node": "Merge", "type": "main", "index": 1 } ]] }
```

### AI sub-node wiring (LangChain)

Models, parsers, memory, and tools attach to an Agent/Chain through **non-main connection types**, and the arrow points **from the sub-node to the root**:

```json
"OpenAI Chat Model": {
  "ai_languageModel": [[ { "node": "AI Agent", "type": "ai_languageModel", "index": 0 } ]]
},
"Structured Output Parser": {
  "ai_outputParser": [[ { "node": "AI Agent", "type": "ai_outputParser", "index": 0 } ]]
},
"Some Tool": {
  "ai_tool": [[ { "node": "AI Agent", "type": "ai_tool", "index": 0 } ]]
}
```

Connection types you'll use: `main`, `ai_languageModel`, `ai_outputParser`, `ai_memory`, `ai_tool`, `ai_embedding`, `ai_document`, `ai_vectorStore`.

## Expressions

A parameter value is **static text** unless the string **starts with `=`**, which turns the whole value into an expression context where `{{ ... }}` is evaluated.

```json
"url": "={{ $json.status_url }}",
"text": "=New video: {{ $('Build prompt').item.json.title }}"
```

Core expression variables (verified in real templates):
- `$json` — the current item's JSON (e.g. `$json.request_id`, `$json["orderStatus"]`).
- `$('Node Name').item.json.<field>` — pull from a specific upstream node's current item.
- `$('Node Name').first().json.<field>` / `.all()` — first / all items of an upstream node.
- `$binary` — current item's binary data; `$node`, `$now`, `$runIndex`, `$itemIndex` also available.
- `$input.item.json` — the input item to the current node.

Common mistakes: forgetting the leading `=` (value stays literal); a trailing dot inside `{{ }}` (`{{ $json. }}`) is a syntax error; referencing a renamed node.

## Credentials — types you'll reference most

The JSON names a **credential type**; the secret is attached in the UI after import.

| Service | Credential type | Notes |
|---|---|---|
| OpenAI (GPT, Whisper, DALL·E, LangChain) | `openAiApi` | |
| Generic API key in a header (fal.ai, KIE.AI, Shotstack, ElevenLabs, most brokers) | `httpHeaderAuth` | Header name + value, e.g. `Authorization: Key <token>` or `x-api-key` |
| Generic bearer token | `httpBearerAuth` | Sets `Authorization: Bearer <token>` |
| Google Sheets | `googleSheetsOAuth2Api` | |
| Google Drive | `googleDriveOAuth2Api` | |
| Telegram bot | `telegramApi` | |
| Blotato publishing | `blotatoApi` | community/HTTP depending on version |
| ElevenLabs (if using community node) | `elevenLabsApi` | otherwise call via `httpHeaderAuth` |

On the HTTP Request node, pick **Authentication → Generic Credential Type → Header Auth / Bearer Auth**, which maps to `httpHeaderAuth` / `httpBearerAuth`. Brokers differ on the header name — fal.ai uses `Authorization: Key <key>`, many use `Authorization: Bearer <key>` or `x-api-key`. Confirm per provider.

## HTTP Request node — the workhorse (typeVersion 4.x)

Submit a JSON job:

```json
{
  "parameters": {
    "method": "POST",
    "url": "https://queue.fal.run/fal-ai/nano-banana/edit",
    "authentication": "genericCredentialType",
    "genericAuthType": "httpHeaderAuth",
    "sendHeaders": true,
    "headerParameters": { "parameters": [ { "name": "Content-Type", "value": "application/json" } ] },
    "sendBody": true,
    "specifyBody": "json",
    "jsonBody": "={\n  \"prompt\": \"{{ $json.prompt }}\",\n  \"image_url\": \"{{ $json.image_url }}\"\n}",
    "options": {}
  },
  "type": "n8n-nodes-base.httpRequest",
  "typeVersion": 4.2,
  "name": "Submit image job",
  "credentials": { "httpHeaderAuth": { "id": "REPLACE", "name": "fal.ai key" } }
}
```

Download a binary result (so it lands in `$binary` for the next node):

```json
{
  "parameters": {
    "url": "={{ $json.video_url }}",
    "options": { "response": { "response": { "responseFormat": "file" } } }
  },
  "type": "n8n-nodes-base.httpRequest",
  "typeVersion": 4.2,
  "name": "Download video"
}
```

## Importing (what to tell the user)

1. Copy the JSON. In the n8n canvas press **Cmd/Ctrl+V** (paste imports it), or **Workflow menu → Import from File / Import from URL**.
2. Open each node with a credential warning and **select/create the credential** (keys are never in the JSON).
3. Replace every `REPLACE`/placeholder (sheet IDs, chat IDs, voice IDs, reference image URLs).
4. **Execute once on a single item.** Watch each node's output. Fix the first node that errors before moving on.
5. Only then switch the trigger to schedule/webhook and raise batch size.

## Minimal valid example (copy-paste smoke test)

```json
{
  "name": "Smoke test",
  "nodes": [
    { "parameters": {}, "id": "11111111-1111-1111-1111-111111111111", "name": "Manual Trigger", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "position": [240, 300] },
    { "parameters": { "assignments": { "assignments": [ { "id": "a", "name": "hello", "value": "world", "type": "string" } ] }, "options": {} }, "id": "22222222-2222-2222-2222-222222222222", "name": "Edit Fields", "type": "n8n-nodes-base.set", "typeVersion": 3, "position": [460, 300] }
  ],
  "connections": {
    "Manual Trigger": { "main": [[ { "node": "Edit Fields", "type": "main", "index": 0 } ]] }
  },
  "settings": { "executionOrder": "v1" },
  "pinData": {}
}
```

If this imports and runs, the user's paste path works — then deliver the real recipe.
