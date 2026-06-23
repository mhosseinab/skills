#!/usr/bin/env node
/**
 * Standalone Qwen3-ASR-Flash-Realtime connection tester.
 * Proves credentials + endpoint + model independently of any app code.
 *
 *   npm install ws
 *   DASHSCOPE_API_KEY=sk-xxx node test_asr.js [audio.pcm]
 *
 * With a PCM file (16 kHz mono PCM16): streams it and prints transcripts.
 * Without: sends 2 s of silence — enough to verify the full handshake
 * (session.created → session.updated → session.finished).
 *
 * Region note: this uses the INTERNATIONAL endpoint. Keys are region-scoped;
 * a Beijing key here returns 401/403. Legacy models (paraformer/gummy) do not
 * exist on this endpoint at all.
 */
import WebSocket from "ws";
import fs from "fs";

const API_KEY = process.env.DASHSCOPE_API_KEY;
if (!API_KEY) { console.error("Set DASHSCOPE_API_KEY"); process.exit(1); }

const MODEL = process.env.ASR_MODEL || "qwen3-asr-flash-realtime";
const BASE = process.env.DASHSCOPE_WS_URL || "wss://dashscope-intl.aliyuncs.com/api-ws/v1/realtime";
const url = `${BASE}?model=${MODEL}`;
const audioPath = process.argv[2];

console.log(`Connecting: ${url}`);
const ws = new WebSocket(url, {
  headers: { Authorization: `Bearer ${API_KEY}`, "OpenAI-Beta": "realtime=v1" },
});

ws.on("open", () => {
  console.log("✓ connected");
  ws.send(JSON.stringify({
    event_id: "event_setup",
    type: "session.update",
    session: {
      modalities: ["text"],
      input_audio_format: "pcm",
      sample_rate: 16000,
      input_audio_transcription: {},          // omit language → auto-detect
      turn_detection: { type: "server_vad", threshold: 0.0, silence_duration_ms: 400 },
    },
  }));
  streamAudio();
});

ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  switch (msg.type) {
    case "conversation.item.input_audio_transcription.text":
      console.log(`  …intermediate: ${msg.text ?? msg.stash ?? ""}`);
      break;
    case "conversation.item.input_audio_transcription.completed":
      console.log(`✓ FINAL: ${msg.transcript}`);
      break;
    case "session.finished":
      console.log(`✓ session finished. transcript: ${msg.transcript ?? "(empty)"}`);
      ws.close(1000);
      break;
    case "error":
      console.error(`✗ server error: ${JSON.stringify(msg.error ?? msg)}`);
      break;
    default:
      console.log(`  event: ${msg.type}`);
  }
});

ws.on("close", (code, reason) => { console.log(`closed ${code} ${reason}`); process.exit(0); });
ws.on("error", (e) => { console.error(`✗ ${e.message}`); process.exit(1); });

async function streamAudio() {
  const buffer = audioPath
    ? fs.readFileSync(audioPath)
    : Buffer.alloc(2 * 16000 * 2); // 2 s of 16 kHz PCM16 silence
  console.log(`streaming ${buffer.length} bytes${audioPath ? ` from ${audioPath}` : " (silence)"}`);

  const CHUNK = 3200; // 100 ms
  for (let off = 0; off < buffer.length; off += CHUNK) {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({
      event_id: `event_${Date.now()}_${off}`,
      type: "input_audio_buffer.append",
      audio: buffer.subarray(off, off + CHUNK).toString("base64"),
    }));
    await new Promise((r) => setTimeout(r, 100)); // realtime pacing
  }
  ws.send(JSON.stringify({ event_id: "event_finish", type: "session.finish" }));
  console.log("sent session.finish, awaiting results…");
}
