# Qwen3-ASR-Flash-Realtime — protocol reference

Verified against the official docs (Mar 2026):
https://www.alibabacloud.com/help/en/model-studio/qwen-real-time-speech-recognition
API reference: https://www.alibabacloud.com/help/en/model-studio/qwen-asr-realtime-api/

## Contents
1. Connection
2. Client → server events
3. Server → client events
4. VAD vs manual turn detection
5. Field-name quirks
6. Capabilities & limits
7. Legacy task protocol (paraformer/gummy/fun-asr) — for contrast

## 1. Connection

```
URL:    wss://dashscope-intl.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime
        (mainland: wss://dashscope.aliyuncs.com/…)
Headers:
  Authorization: Bearer <DASHSCOPE_API_KEY>     # region-scoped key!
  OpenAI-Beta: realtime=v1
```

Model is selected by the **query parameter** — there is no model field in any
message. Server immediately sends `session.created`.

## 2. Client → server events

All client messages are JSON text frames. Audio is **Base64 inside JSON** —
never raw binary frames (binary frames are silently useless on this protocol).

### session.update — configure before sending audio

```json
{
  "event_id": "event_123",
  "type": "session.update",
  "session": {
    "modalities": ["text"],
    "input_audio_format": "pcm",
    "sample_rate": 16000,
    "input_audio_transcription": { "language": "zh" },
    "turn_detection": {
      "type": "server_vad",
      "threshold": 0.0,
      "silence_duration_ms": 400
    }
  }
}
```

- `input_audio_transcription.language` is **optional** — omit the key (send
  `{}`) for auto-detection / mixed-language audio. Set it only when the
  language is known and constant.
- `sample_rate`: 8000 or 16000. `input_audio_format`: `pcm` (PCM16 mono) or `opus`.
- For manual turn detection set `"turn_detection": null` (JSON null).

### input_audio_buffer.append — stream audio

```json
{
  "event_id": "event_1718000000_42",
  "type": "input_audio_buffer.append",
  "audio": "<base64 of PCM16 mono chunk>"
}
```

~3200 bytes (100 ms at 16 kHz PCM16) per event is the documented rhythm.

### input_audio_buffer.commit — manual mode only

Required after the last append when `turn_detection` is null. In manual mode,
continuous audio must not exceed 60 seconds per commit.

### session.finish — end the session

```json
{ "event_id": "event_987", "type": "session.finish" }
```

Server replies `session.finished` (includes a `transcript` field with the
final text), then the connection can be closed.

## 3. Server → client events

| type | Meaning | Payload of interest |
|---|---|---|
| `session.created` | connection accepted | `session.id` |
| `session.updated` | config applied | — |
| `input_audio_buffer.speech_started` | VAD: speech began | — |
| `input_audio_buffer.speech_stopped` | VAD: speech ended | — |
| `conversation.item.created` | new item for incoming audio | — |
| `conversation.item.input_audio_transcription.text` | **intermediate** result | `text` (or `stash` — see §5) |
| `conversation.item.input_audio_transcription.completed` | **final** per segment | `transcript` |
| `input_audio_buffer.committed` | commit confirmed | — |
| `session.finished` | session over | `transcript` (full) |
| `error` | server error | `error.message` |

Treat `completed` as the unit of truth — one per VAD speech segment.
Intermediates rewrite freely and must be displayed as provisional.

## 4. VAD vs manual

- **Server VAD** (recommended for live capture): server segments speech;
  `threshold` 0.0–1.0, `silence_duration_ms` controls segment boundaries
  (400 ms is the documented example).
- **Manual** (`turn_detection: null`): you decide boundaries with `commit`;
  ≤60 s of audio per turn. Useful for push-to-talk UX.

## 5. Field-name quirks (cost real debugging time)

- Intermediate event: official Java sample reads `message.get("text")`, the
  Python SDK callback reads `response['stash']`. **Parse both**: prefer `text`
  (string), fall back to `stash` (string).
- Final segment text is `transcript` on the `completed` event — not `text`.
- No per-segment language field exists. If the product needs language tags,
  detect downstream (e.g., in the LLM summarization step).
- No timestamps. Derive offsets client-side (wall clock or bytes-sent).

## 6. Capabilities & limits (qwen3-asr-flash-realtime, all snapshots)

- Languages (26): zh (Mandarin + dialects), en, ja, de, ko, ru, fr, pt, ar,
  it, es, hi, id, th, tr, uk, vi, cs, da, fil, fi, is, ms, no, pl, sv
- PCM/Opus, 8/16 kHz, mono, unlimited duration, always-on punctuation + VAD +
  emotion recognition; NO timestamps, diarization, ITN, or sensitive-word filter
- 20 RPS rate limit
- Pricing: $0.00009/s intl, $0.000047/s mainland (≈ $0.32/hr vs $0.17/hr)
- Stable alias `qwen3-asr-flash-realtime` → pinned snapshots also available

## 7. Legacy task protocol (for contrast — Beijing-region models)

`/api-ws/v1/inference`, models like `paraformer-realtime-v2` / `gummy-realtime-v1`:
run-task / finish-task control frames with `payload.model`, **binary** audio
frames, results as `result-generated` events with `payload.output.sentence`.
Only relevant with a mainland (Beijing) API key. If you find yourself
implementing this with an international key, stop — you're on the wrong
protocol for models you can't access.
