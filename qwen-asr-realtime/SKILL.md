---
name: qwen-asr-realtime
description: >-
  Integrate Alibaba Cloud Model Studio streaming speech recognition
  (Qwen3-ASR-Flash-Realtime) over WebSocket, including proxying it through a
  Cloudflare Worker so API keys never reach the client. Use this skill whenever
  the user mentions Alibaba/DashScope/Model Studio speech-to-text, qwen3-asr,
  paraformer, gummy, fun-asr, realtime transcription with Alibaba Cloud,
  ModelNotFound or AccessDenied errors from dashscope endpoints, relaying
  WebSocket audio through Cloudflare Workers, or live multilingual (German/
  Spanish/etc.) transcription — even if they don't name the exact model. Also
  use it to debug an existing DashScope ASR integration that returns errors or
  produces no transcripts.
---

# Qwen ASR Realtime (Alibaba Model Studio streaming speech-to-text)

Hard-won integration knowledge. The errors this service returns are misleading
(`ModelNotFound` and `AccessDenied` usually mean *wrong region*, not wrong
model or bad key), and there are TWO different WebSocket protocols on similar
paths. Read the decision table first; it prevents hours of guessing.

## 1. Pick the right model — region decides everything

API keys are region-scoped. **Singapore (international) keys and Beijing
(mainland) keys unlock different model catalogs on different hosts.**

| You have | Realtime models available | Multilingual? |
|---|---|---|
| Singapore key (`modelstudio.console.alibabacloud.com`) | `qwen3-asr-flash-realtime`, `fun-asr-realtime`, `qwen3.5-omni-*-realtime` | qwen3-asr: **26 languages incl. EN/DE/ES**; fun-asr: zh/en/ja only |
| Beijing key (`bailian.console.alibabacloud.com`) | All of the above **plus** legacy `paraformer-realtime-*`, `gummy-*` | paraformer-v2: zh/en/ja/ko/de/fr/ru |

Critical gotchas, in error-message form:

- **`ModelNotFound` / `AccessDenied` for paraformer or gummy with an intl key**
  → those are Beijing-only legacy models. Not an auth problem. Use
  `qwen3-asr-flash-realtime`.
- **A `ws-….<region>.maas.aliyuncs.com` host from the console** is a
  workspace-scoped gateway serving only models deployed to it — catalog models
  return `ModelNotFound` there. Use the public endpoints below instead.
- Default to `qwen3-asr-flash-realtime` (stable alias): 26 languages, 16 kHz
  PCM/Opus mono, server VAD, punctuation, $0.00009/s intl ($0.000047/s
  mainland), 20 RPS limit. No timestamps, no diarization, no per-segment
  language tags — plan around that.

## 2. Two protocols — do not mix them

| | Legacy task protocol | **Qwen realtime protocol (use this)** |
|---|---|---|
| Path | `/api-ws/v1/inference` | `/api-ws/v1/realtime?model=<id>` |
| Models | paraformer, gummy, fun-asr | qwen3-asr-flash-realtime, omni |
| Model selection | `payload.model` in run-task frame | **URL query param** |
| Audio | raw binary WS frames | **Base64 inside JSON** `input_audio_buffer.append` |
| Headers | `Authorization` | `Authorization` + **`OpenAI-Beta: realtime=v1`** |
| Events | run-task / result-generated | session.update / conversation.item.input_audio_transcription.* |

Endpoints: intl `wss://dashscope-intl.aliyuncs.com/api-ws/v1/realtime`,
mainland `wss://dashscope.aliyuncs.com/api-ws/v1/realtime`.

Session flow: connect → receive `session.created` → send `session.update`
(format, sample rate, VAD mode) → stream `input_audio_buffer.append` →
receive intermediate `…transcription.text` / final `…transcription.completed`
→ send `session.finish` → receive `session.finished`.

Full message schemas, field-name quirks (intermediate text arrives as `text`
in some SDK paths and `stash` in others — parse both), VAD vs manual mode,
and a complete event table: **read `references/protocol.md`** before writing
protocol code.

Mixed-language audio: **omit the language hint entirely** — the model
auto-detects per utterance. Set `language` only for known single-language audio.

## 3. Proxying through a Cloudflare Worker (keep keys off the client)

The standard production shape: client ⇄ Worker relay ⇄ DashScope. The Worker
injects `Authorization` and the `?model=` param; the client never holds the key
and the model can be changed by redeploying the Worker — no app update.

Worker-specific traps (each cost a debugging round):

1. **`fetch()` rejects `ws(s)://` URLs.** Outbound WebSocket = fetch the
   `https://` URL with `Upgrade: websocket` header. Normalize any configured
   wss:// value to https:// before dialing.
2. **A thrown exception in a WS handler hangs the request** ("Worker's code
   had hung"). Wrap the relay entry point in try/catch returning a 502 with
   the message.
3. Pipe with `WebSocketPair`; `server.accept()` both sides; forward messages
   bidirectionally; close each side when the other closes.
4. Log protocol **event types only** (never transcript content — privacy), and
   count high-volume frames (audio appends, transcription events) instead of
   logging each. `wrangler tail` is the debugging window.

A working, annotated relay is at `scripts/relay-worker.js` — start from it
rather than rewriting.

## 4. Debugging methodology (the error ladder)

Errors appear in a fixed order; each one names the next layer to fix. Instrument
BOTH ends first (client logs + `wrangler tail`), then climb:

1. **Client handshake fails (-1011 "bad response")** → relay/proxy broken:
   wrong scheme (trap #1), thrown exception (trap #2), or upstream refused.
2. **`upstream refused websocket, status=4xx`** → URL/path/key problem at
   DashScope. 401/403 = key or wrong-region key; 404 = wrong path.
3. **`ModelNotFound`** → region/catalog mismatch (§1), or workspace gateway.
4. **`AccessDenied`** → also usually region mismatch for legacy models; less
   often, key from a different workspace.
5. **Connected, `session.created`, but no transcripts** → audio path: verify
   bytes are actually flowing (count frames at every hop), 16 kHz mono PCM16,
   Base64-in-JSON not binary, and VAD threshold/silence settings.
6. **Works in EN, fails in DE/ES** → wrong model (fun-asr) or a language hint
   pinning the wrong language — remove the hint.

To verify credentials/endpoint/model **independently of any app code**, run
`scripts/test_asr.js` (Node, needs `ws`): it connects, streams a PCM file or
2 s of silence, and prints every event. If it transcribes, the service side is
proven and the bug is in the app.

## 5. Client implementation notes (any language)

- Send ~100 ms audio chunks (3200 bytes at 16 kHz PCM16); pace file replays to
  stay under 20 RPS (audio appends are messages, not requests, but bursty
  replays should still throttle ~60 ms/chunk).
- Treat `…transcription.completed` as the final text per speech segment
  (server VAD segments for you); intermediates may rewrite freely.
- The service provides no timestamps: derive offsets from your own clock or
  byte counts if your product needs them.
- ASR failure must degrade visibly but non-fatally: keep recording locally,
  queue the file, replay it through the same provider when the service is
  reachable (deferred transcription) — never lose the user's audio because
  transcription was down.

## References

- `references/protocol.md` — full event reference, JSON schemas, both protocols
- `scripts/relay-worker.js` — annotated Cloudflare Worker relay (deployable)
- `scripts/test_asr.js` — standalone Node connection/credentials tester
