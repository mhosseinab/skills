# Async Job Patterns (the part that makes generation actually work)

AI media generation is **asynchronous**. You `POST` a job, get back a **job/request ID**, and the file isn't ready yet. If you wire "submit → use result" directly, the workflow returns an empty/pending payload and produces nothing. You must **poll until done, then fetch**.

Two broker conventions dominate the real templates. Learn both.

---

## Pattern A — Poll a status endpoint with a Wait loop (fal.ai style)

Confirmed in n8n.io template **8859** (fal.ai NanoBanana image generation from Google Sheets).

```
Submit job ──> Get status ──> If (completed?) ──true──> Fetch result ──> (download binary)
                  ▲                  │
                  └──── Wait <───────┘ false
```

Node-by-node:

1. **Submit job** — `httpRequest` POST to the queue endpoint. fal.ai: `https://queue.fal.run/fal-ai/{{ $json.model }}/edit`. Response includes `request_id`, `status_url`, `response_url`.
2. **Get status** — `httpRequest` GET `={{ $json.status_url }}`. Response has a `status` field (e.g. `IN_QUEUE`, `IN_PROGRESS`, `COMPLETED`).
3. **If** — condition `={{ $json.status }}` **equals** `COMPLETED`.
   - **true (port 0)** → continue.
   - **false (port 1)** → **Wait**.
4. **Wait** — `n8n-nodes-base.wait`, resume *After Time Interval*, e.g. 5–10 seconds. Its `main` output connects **back to "Get status"** — that's the loop.
5. **Fetch result** — `httpRequest` GET `https://queue.fal.run/fal-ai/{model}/requests/{{ $json.request_id }}` to get the final image/video URL.
6. **Download binary** (optional but usual) — `httpRequest` with `responseFormat: file` on the result URL, so it's in `$binary` for upload/post.

Connections that create the loop (the key bit):

```json
"Get status": { "main": [[ { "node": "If", "type": "main", "index": 0 } ]] },
"If": {
  "main": [
    [ { "node": "Fetch result", "type": "main", "index": 0 } ],
    [ { "node": "Wait", "type": "main", "index": 0 } ]
  ]
},
"Wait": { "main": [[ { "node": "Get status", "type": "main", "index": 0 } ]] }
```

Add a **safety cap**: a counter in a `set`/`code` node, or a max-iteration guard, so a stuck job doesn't loop forever. (n8n also has an execution timeout.)

---

## Pattern B — Submit then poll a "record info" endpoint (KIE.AI style)

Confirmed in n8n.io template **11594** (KIE.AI: NanoBanana frames + Veo 3.1 video).

KIE.AI endpoints seen in the real template:
- **Create image task:** `POST https://api.kie.ai/api/v1/jobs/createTask`
- **Poll image task:** `GET https://api.kie.ai/api/v1/jobs/recordInfo?taskId=...` (loops until the record reports success + a result URL)
- **Create video:** `POST https://api.kie.ai/api/v1/veo/generate`
- Auth: **Bearer token** (`httpBearerAuth`) — `Authorization: Bearer <KIE key>`.

Flow for one media asset:

```
createTask (POST) ──> Wait ──> recordInfo (GET, poll) ──> If success? ──no──> Wait ──┐
                                      ▲                                              │
                                      └──────────────────────────────────────────────┘
                                                          │ yes
                                                          ▼
                                            extract result URL ──> download binary
```

In template 11594 the image steps (`Create Start Frame`, `Create End Frame`) each create a task, then a polling `Get ... Frame` step (`recordInfo`) with a Wait resolves it; the `Veo 3.1` step submits the video job and is likewise polled. The result URLs feed `Get ... Binary` downloads, then Telegram/Blotato.

The submit/poll/fetch shape is identical to Pattern A; only the endpoints and the field names (`taskId`, `data.state`, `data.resultUrls`) differ. **Always check the provider's actual response shape** before writing the `If` condition and the result-extraction expression.

---

## Pattern C — Synchronous / webhook-callback brokers

Some providers behave differently:
- **Synchronous** (smaller/faster jobs, some image endpoints): one `POST` returns the result inline. No loop. Simpler, but risky for long video — requests can time out.
- **Webhook callback** (Replicate, some Shotstack/Creatomate flows): you pass a `webhookUrl` at submit time; the provider POSTs the finished asset back to an n8n **Webhook** node later. Use this for long renders — no holding an execution open. Requires a publicly reachable n8n URL (Cloud gives you one; self-host needs a tunnel/domain).
- **Render APIs (Shotstack/Creatomate/JSON2Video):** submit a render → poll the render status endpoint (Pattern A/B) **or** receive a callback. Confirmed in template 6014: Shotstack render at `https://api.shotstack.io/edit/stage/render` (use `/edit/v1/render` for production).

---

## Polling building blocks (n8n specifics)

- **Wait node** (`n8n-nodes-base.wait`): resume modes — *After Time Interval*, *At Specified Time*, *On Webhook Call*, *On Form Submitted*. For polling use **After Time Interval** (seconds). For callback-style brokers use **On Webhook Call**.
- **If node** (`n8n-nodes-base.if`, typeVersion 2): build the status condition with `leftValue` = `={{ $json.status }}`, operator `equals`, `rightValue` = the success string. Boolean/exists operators also available.
- **Loop guard:** carry an attempt counter; in the `If`, also stop when `attempts > N`. Or use a separate timeout branch.
- **Rate limits / batching:** wrap per-item generation in **Loop Over Items** (`n8n-nodes-base.splitInBatches`) with a small `Wait` between batches. n8n's own docs use exactly this to dodge OpenAI rate limits.

## Binary vs URL — decide deliberately

- Many post/upload nodes accept a **public URL** directly — if so, skip the download and pass the result URL.
- If the destination needs an actual **file** (Telegram `sendVideo`, Drive upload, multipart upload to a platform), **download first** (`httpRequest`, `responseFormat: file`) so the bytes are in `$binary`, then reference that binary property in the next node.

## Quick failure-diagnosis

| Symptom | Likely cause |
|---|---|
| Workflow finishes instantly, no media | No poll loop — used the submit response as the result |
| `401/403` on submit | Wrong auth scheme (Key vs Bearer vs x-api-key) or missing credential |
| Loops forever | `If` reads the wrong status field, or status string case mismatch |
| Upload step gets empty file | Forgot to download to binary; passed a JSON object instead of `$binary` |
| Times out on long video | Used a synchronous call for a long render — switch to poll or webhook callback |
