/**
 * Cloudflare Worker: WebSocket relay for Qwen3-ASR-Flash-Realtime.
 *
 * client app ⇄ this Worker (/v1/asr) ⇄ DashScope realtime endpoint
 *
 * Why a relay: the API key stays server-side, and the model can be swapped by
 * redeploying the Worker (ASR_MODEL var) without touching the client.
 *
 * wrangler.toml:
 *   [vars]
 *   DASHSCOPE_WS_URL = "wss://dashscope-intl.aliyuncs.com/api-ws/v1/realtime"
 *   ASR_MODEL = "qwen3-asr-flash-realtime"
 *   # secret: npx wrangler secret put DASHSCOPE_API_KEY
 *
 * Traps this file already handles (don't re-learn them):
 *  1. Workers' fetch() REJECTS ws(s):// — dial the https:// URL with an
 *     Upgrade header; the scheme is normalized below.
 *  2. A thrown exception inside the WS path hangs the request — the router
 *     wraps the relay in try/catch and returns 502.
 *  3. Logs show event TYPES only, never transcript content (privacy), and
 *     high-volume frames are counted, not printed.
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname === "/v1/asr") {
      try {
        return await relayASR(request, env);
      } catch (e) {
        console.log(`ASR relay threw: ${e.message}`);
        return new Response(`relay error: ${e.message}`, { status: 502 });
      }
    }
    return new Response("not found", { status: 404 });
  },
};

async function relayASR(request, env) {
  if (request.headers.get("Upgrade") !== "websocket")
    return new Response("expected websocket", { status: 426 });

  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();

  const model = env.ASR_MODEL || "qwen3-asr-flash-realtime";
  const upstreamURL =
    `${env.DASHSCOPE_WS_URL.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://")}` +
    `?model=${encodeURIComponent(model)}`;
  console.log(`ASR relay: dialing ${upstreamURL}`);

  const upstreamResp = await fetch(upstreamURL, {
    headers: {
      Upgrade: "websocket",
      Authorization: `Bearer ${env.DASHSCOPE_API_KEY}`,
      "OpenAI-Beta": "realtime=v1",
    },
  });
  const upstream = upstreamResp.webSocket;
  if (!upstream) {
    console.log(`ASR relay: upstream REFUSED, status=${upstreamResp.status}`);
    return new Response("upstream refused websocket", { status: 502 });
  }
  upstream.accept();
  console.log("ASR relay: upstream connected, piping");

  let appended = 0, results = 0, traced = 0;
  const trace = (dir, data) => {
    if (typeof data !== "string") return;
    try {
      const t = JSON.parse(data);
      const kind = t.type || "?";
      if (kind === "input_audio_buffer.append") {
        if (++appended % 200 === 1) console.log(`ASR ${dir}: audio appends x${appended}`);
        return;
      }
      if (kind.startsWith("conversation.item.input_audio_transcription")) {
        if (++results % 20 === 1) console.log(`ASR ${dir}: transcription events x${results}`);
        return;
      }
      if (traced++ > 60) return;
      const err = t.error ? ` error=${JSON.stringify(t.error).slice(0, 200)}` : "";
      console.log(`ASR ${dir}: ${kind}${err}`);
    } catch { console.log(`ASR ${dir}: unparseable frame (${data.length}ch)`); }
  };

  upstream.addEventListener("message", (e) => { trace("upstream→app", e.data); trySend(server, e.data); });
  upstream.addEventListener("close", (e) => { console.log(`upstream closed ${e.code}`); server.close(); });
  upstream.addEventListener("error", () => server.close(1011, "upstream error"));
  server.addEventListener("message", (e) => { trace("app→upstream", e.data); trySend(upstream, e.data); });
  server.addEventListener("close", () => upstream.close());
  server.addEventListener("error", () => upstream.close());

  return new Response(null, { status: 101, webSocket: client });
}

function trySend(ws, data) {
  try { ws.send(data); } catch { /* closed */ }
}
