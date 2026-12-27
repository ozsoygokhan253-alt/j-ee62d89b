// Gemini Live API: mikrofon sesi doğrudan modele akar, model doğrudan sesle cevap verir.
// Ölçülen (ücretsiz anahtar): konuşma bitişinden ilk sese ~0,9 sn, araç çağrısı dahil ~0,7 sn.
import { settings, history, archive } from "./store.js";
import { systemPrompt, TOOLS, runTool } from "./brain.js";
import { setLevel } from "./orb.js";

const WS = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
export const LIVE_MODELS = ["gemini-4-live", "gemini-live-1", "gemini-3.8-live"];
const IDLE_MS = 10000;      // cevap bittikten sonra bu kadar sessizlikte oturumu kapat
const IN_RATE = 16000;     // Live'a giden ses
const OUT_RATE = 24000;    // Live'dan gelen ses

let ctx = null;            // iOS'ta AudioContext ancak dokunuşla açılır: bir kere oluşturup saklıyoruz
let workletReady = null;

/** Başlat butonunda (dokunuşla) çağrılır. */
export function initAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    // iOS mikrofon açılınca ya da başka uygulama ses çalınca bağlamı "interrupted"/"suspended" yapar;
    // o hâlde mikrofon karesi gelmez. Her durumda tekrar çalıştırmayı dene.
    ctx.onstatechange = () => { if (!micHeld && ctx.state !== "running" && ctx.state !== "closed") setTimeout(() => ctx.resume().catch(() => {}), 300); };
    const kick = () => { if (!micHeld && ctx.state !== "running") ctx.resume().catch(() => {}); };
    document.addEventListener("touchend", kick, true);
    document.addEventListener("click", kick, true);
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  if (!workletReady) workletReady = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
  return ctx;
}

// --- Ortak mikrofon: bir kere açılır, hiç kapanmaz ---
// iOS ana ekran uygulaması her yeni mikrofon isteğinde izin sorar ve mikrofon her
// yeniden açıldığında Spotify'ı durdurur. Bu yüzden tek akış, tüm dinleyiciler ona abone.
let mic = null;
let micHeld = false;
// Jarvis'in ses seviyesi (ayar, 0-100) — gece 23:00-08:00 arası yarıya iner
let gainNode = null;
export function volumeLevel() {
  const v = (settings.get().volume ?? 100) / 100, h = new Date().getHours();
  return settings.get().nightQuiet !== false && (h >= 23 || h < 8) ? v * 0.5 : v;
}
function outGain() {
  if (!gainNode) { gainNode = ctx.createGain(); gainNode.connect(ctx.destination); }
  gainNode.gain.value = volumeLevel();
  return gainNode;
}
let wakeFrame = -1e9;
export const markWake = () => { wakeFrame = micFrames; };
export const recentMic = () => ring.slice();
const ring = [];           // son ~1,6 sn mikrofon sesi: "Jarvis, hava nasıl" tek nefeste söylenince baş kısmı kaybolmasın       // müzik çalarken mikrofon bırakılır (iOS ikisine aynı anda izin vermiyor)
const micSubs = new Set();
/** Müzik için mikrofonu ve ses bağlamını bırak (on) — Spotify ancak böyle çalabiliyor. */
export function holdMic(on) {
  micHeld = on;
  if (!on) return;
  if (mic) {
    try { mic.src.disconnect(); mic.node.disconnect(); mic.mute.disconnect(); } catch {}
    mic.stream.getTracks().forEach((t) => t.stop());
    mic = null;
  }
  ctx?.suspend().catch(() => {});
}
export const micIsHeld = () => micHeld;
export async function getMic() {
  micHeld = false;
  initAudio();
  await workletReady;
  if (mic && mic.stream.getAudioTracks().some((t) => t.readyState === "live")) return mic;
  if (mic) { try { mic.src.disconnect(); mic.node.disconnect(); mic.mute.disconnect(); } catch {} }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "down-16k");
  node.port.onmessage = (e) => { micFrames++; ring.push(e.data); if (ring.length > 40) ring.shift(); for (const f of micSubs) { try { f(e.data); } catch (err) { console.warn(err); } } };
  src.connect(node);
  const mute = ctx.createGain(); mute.gain.value = 0;      // worklet çalışsın diye çıkışa bağlı ama sessiz
  node.connect(mute).connect(ctx.destination);
  mic = { stream, src, node, mute };
  ctx.resume().catch(() => {});
  return mic;
}
let micFrames = 0, lastFrames = 0, lastT = Date.now();
/** Mikrofonun gerçekten ses verip vermediği (ekranda gösterilir, takılırsa onarılır). */
export function micHealth() {
  const now = Date.now(), fps = Math.round((micFrames - lastFrames) * 1000 / Math.max(1, now - lastT));
  lastFrames = micFrames; lastT = now;
  const t = mic?.stream.getAudioTracks()[0];
  return { ctx: ctx?.state || "yok", track: t ? (t.readyState + (t.muted ? "/sessiz" : "")) : "yok", fps };
}
// level 1: ses motorunu dürt; level 2: mikrofonu tamamen kapatıp yeniden aç
// (Spotify gibi başka bir uygulamadan dönünce iOS mikrofonu "açık" gösterip hiç ses vermeyebiliyor)
export async function repairMic(level = 1) {
  if (!ctx || micHeld) return;
  if (level >= 2 && mic) {
    try { mic.src.disconnect(); mic.node.disconnect(); mic.mute.disconnect(); } catch {}
    mic.stream.getTracks().forEach((t) => t.stop());
    mic = null;
    await ctx.resume().catch(() => {});
    return getMic();
  }
  if (ctx.state !== "running") await ctx.resume().catch(() => {});
  else { await ctx.suspend().catch(() => {}); await ctx.resume().catch(() => {}); }
  const t = mic?.stream.getAudioTracks()[0];
  if (mic && (!t || t.readyState !== "live")) await getMic();
}
export function onMicFrame(fn) { micSubs.add(fn); return () => micSubs.delete(fn); }

// Mikrofon örneklerini 16 kHz'e indirip 16-bit PCM olarak ~40 ms'lik parçalarla gönderir.
const WORKLET = `
class Down extends AudioWorkletProcessor {
  constructor(o) { super(); this.ratio = sampleRate / ${IN_RATE}; this.acc = 0; this.n = 0; this.pos = 0; this.buf = new Int16Array(640); this.i = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (!ch) return true;
    for (let k = 0; k < ch.length; k++) {
      this.acc += ch[k]; this.n++; this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const v = Math.max(-1, Math.min(1, this.acc / this.n));
        this.buf[this.i++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        this.acc = 0; this.n = 0;
        if (this.i === this.buf.length) { this.port.postMessage(this.buf.buffer.slice(0)); this.i = 0; }
      }
    }
    return true;
  }
}
registerProcessor("down-16k", Down);`;

const b64 = (buf) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

function recentContext() {
  const h = history.get().slice(-12);
  const lines = h.map((c) => `${c.role === "user" ? "Sahibi" : "Jarvis"}: ${(c.parts || []).map((p) => p.text || "").join(" ").trim()}`).filter((l) => !l.endsWith(": "));
  return lines.length ? `\n\nSon konuşmalar (bağlam için):\n${lines.join("\n")}` : "";
}

export class LiveSession {
  /** cb: { onState(s, label), onHeard(text), onSaid(text), onEnd(err) } */
  constructor(cb) { this.cb = cb; this.closed = false; this.sources = []; this.nextTime = 0; this.inText = ""; this.outText = ""; this.pending = []; }

  async start(initialText) {
    this.t0 = Date.now();
    const s = settings.get();
    if (!s.geminiKey) throw new Error("Gemini anahtarı yok");
    initAudio();
    ctx.resume?.().catch(() => {});      // beklemiyoruz: dokunuş yoksa söz hiç dönmeyebilir
    await workletReady;
    this.cb.onState?.("listening", "Bağlanıyor…");

    // Ortak mikrofon (yankı engelleme açık, Jarvis kendi sesini duymasın)
    await getMic();
    // Uyanma kelimesinden hemen sonraki sözler: son 1 sn'yi baştan gönder (sessizse model yok sayar)
    // Uyandıktan sonra söylenenleri kaçırma, ama "Jarvis" kelimesinin kendisini gönderme
    if (!initialText) { const since = Math.min(25, Math.max(0, micFrames - wakeFrame - 1)); for (const d of ring.slice(ring.length - since)) this._sendAudio(d); }
    this.unsub = onMicFrame((d) => this._sendAudio(d));

    this.initialText = initialText;
    await this._connect(LIVE_MODELS.indexOf(s.liveModel) >= 0 ? LIVE_MODELS.indexOf(s.liveModel) : 0);
  }

  _connect(mi) {
    const s = settings.get();
    this.model = LIVE_MODELS[mi];
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS}?key=${encodeURIComponent(s.geminiKey)}`);
      this.ws = ws; this.ready = false;
      ws.onopen = () => ws.send(JSON.stringify({ setup: {
        model: `models/${this.model}`,
        generationConfig: { responseModalities: ["AUDIO"],
          speechConfig: { languageCode: "tr-TR", voiceConfig: { prebuiltVoiceConfig: { voiceName: s.geminiVoice || "Charon" } } } },
        systemInstruction: { parts: [{ text: systemPrompt() + recentContext() +
          "\n\nŞu an canlı sesli görüşmedesin: cevaplarını kısa tut, sahibin sözünü keserse hemen sus." +
          "\nOrtamda televizyon, dizi, video ya da başka insanların konuşması olabilir. Sadece sahibin SANA söylediklerine cevap ver; diziden, TV'den ya da başkalarının birbirine söylediği sözlere asla cevap verme, sessiz kal. Emin değilsen sessiz kal." +
          "\nSahibi 'sus', 'sessiz ol', 'yeter', 'dur' derse ya da teşekkür edip konuşmayı bitirirse HİÇBİR ŞEY söyleme, sadece end_conversation çağır." +
          "\nSahibinin söylediğini net duymadıysan ya da anlamsız bir parça duyduysan konu uydurma; kısaca 'Efendim?' de." }] },
        proactivity: { proactiveAudio: true },
        tools: TOOLS,
        inputAudioTranscription: {}, outputAudioTranscription: {},
        realtimeInputConfig: { automaticActivityDetection: {
          startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
          endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
          prefixPaddingMs: 200, silenceDurationMs: 1500 } },
      } }));
      ws.onmessage = async (ev) => {
        const m = JSON.parse(typeof ev.data === "string" ? ev.data : await ev.data.text());
        if (m.setupComplete) {
          this.ready = true; resolve();
          this.cb.onState?.("listening", "Dinliyorum…");
          if (this.initialText) ws.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: this.initialText }] }], turnComplete: true } }));
          for (const p of this.pending.splice(0)) ws.send(p);  // bağlanırken söylenenler
          this._armIdle();
        }
        this._message(m);
      };
      ws.onclose = (e) => {
        if (!this.ready && !this.closed && mi + 1 < LIVE_MODELS.length && /model|not found|supported|quota|exceeded|exhausted|unavailable|overloaded/i.test(e.reason)) {
          return this._connect(mi + 1).then(resolve, reject);   // model yoksa sıradakini dene
        }
        if (!this.ready) reject(new Error(`Live bağlantısı kurulamadı (${e.code}) ${e.reason || ""}`.trim()));
        this.end(this.closed ? null : (e.code === 1000 ? null : new Error(`Live kapandı (${e.code}) ${e.reason || ""}`.trim())));
      };
    });
  }

  _sendAudio(buf) {
    if (this.closed) return;
    if (!this.sources.length) {   // dinlerken küre mikrofona tepki versin
      const v = new Int16Array(buf); let sum = 0;
      for (let i = 0; i < v.length; i += 4) sum += v[i] * v[i];
      const rms = Math.sqrt(sum / (v.length / 4));
      setLevel(rms / 6000);
      // Sahibi konuşuyorsa oturumu kapatma (yazıya çevirme geç geldiği için sese bakıyoruz)
      this.floor = this.floor == null ? rms : rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * 0.998 + rms * 0.002;
      if (!this.answered && rms > Math.max(250, this.floor * 3) && Date.now() - (this.lastVoiceArm || 0) > 500 && Date.now() - (this.lastEvent || this.t0 || 0) < 45000) { this.lastVoiceArm = Date.now(); this._armIdle(); }
    }
    const msg = JSON.stringify({ realtimeInput: { audio: { data: b64(buf), mimeType: `audio/pcm;rate=${IN_RATE}` } } });
    if (this.ready && this.ws.readyState === 1) this.ws.send(msg);
    else if (this.pending.length < 150) this.pending.push(msg);  // ~6 sn
  }

  async _message(m) {
    if (m.serverContent || m.toolCall) this.lastEvent = Date.now();
    const sc = m.serverContent;
    if (m.toolCall) {
      clearTimeout(this.idleTimer);
      const fc = m.toolCall.functionCalls || [];
      if (fc.length && fc.every((f) => f.name === "end_conversation")) {
        // Konuşmayı bitir: veda için model konuşmasın, sessizce kapan (uydurma cevap riski yok)
        this.cb.onHush?.();
        this._stopPlayback(); this.end(null); return;
      }
      this.toolBusy = true;
      this.cb.onState?.("thinking", "Bakıyorum…");
      const s = settings.get();
      const functionResponses = await Promise.all(m.toolCall.functionCalls.map(async (f) => {
        let response;
        try { response = await runTool(f.name, f.args || {}, s.geminiKey, "gemini-3.1-flash-lite", (ev, arg) => {
          if (ev === "search") this.cb.onState?.("thinking", `Bakıyorum: ${arg}`);
          if (ev === "changed") this.cb.onChanged?.();
        }); } catch (e) { response = { error: e.message }; }
        return { id: f.id, name: f.name, response };
      }));
      this.toolBusy = false;
      if (!this.closed) { this.ws.send(JSON.stringify({ toolResponse: { functionResponses } })); this._armIdle(); }
    }
    if (!sc) return;
    if (sc.inputTranscription?.text) { this.inText += sc.inputTranscription.text; this.cb.onHeard?.(this.inText.trim()); this._armIdle(); }
    if (sc.outputTranscription?.text) { this.outText += sc.outputTranscription.text; this.cb.onSaid?.(this.outText.trim()); }
    if (sc.interrupted) { this.turnDone = false; this._stopPlayback(); }
    if (sc.modelTurn) this.turnDone = false;
    for (const p of sc.modelTurn?.parts || []) {
      if (p.inlineData?.data) this._play(unb64(p.inlineData.data), Number(/rate=(\d+)/.exec(p.inlineData.mimeType)?.[1] || OUT_RATE));
    }
    if (sc.turnComplete) {
      this.turnDone = true;
      if (this.outText.trim()) { this.answered = true; this.askedQ = /\?\s*["”']?\s*$/.test(this.outText.trim()); }
      if (!this.sources.length) this.cb.onSpoke?.();
      this._saveTurn();
      this._armIdle();
    }
  }

  _play(bytes, rate) {
    const n = bytes.length >> 1, dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const buf = ctx.createBuffer(1, n, rate), ch = buf.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < n; i++) { ch[i] = dv.getInt16(i * 2, true) / 0x8000; sum += ch[i] * ch[i]; }
    const rms = Math.sqrt(sum / n);
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(outGain());
    const at = Math.max(ctx.currentTime + 0.02, this.nextTime);
    src.start(at);
    setTimeout(() => setLevel(rms * 4), Math.max(0, (at - ctx.currentTime) * 1000));   // küre Jarvis'in sesine tepki versin
    this.nextTime = at + buf.duration;
    this.sources.push(src);
    src.onended = () => { this.sources = this.sources.filter((x) => x !== src); if (!this.sources.length) { this.cb.onState?.("listening", "Dinliyorum…"); this._armIdle(); if (this.turnDone) this.cb.onSpoke?.(); } };
    if (this.sources.length === 1) this.cb.onState?.("speaking", "Konuşuyorum");
    clearTimeout(this.idleTimer);
  }

  _stopPlayback() {
    for (const s of this.sources) { s.onended = null; try { s.stop(); } catch {} }
    this.sources = []; this.nextTime = 0;
    this.cb.onState?.("listening", "Dinliyorum…");
  }

  _armIdle() {
    clearTimeout(this.idleTimer);
    if (this.toolBusy) return;
    // Kalan ses süresi + bekleme; ses motoru askıda kalsa bile oturum sonsuza kadar açık kalmaz
    const left = Math.max(0, this.nextTime - ctx.currentTime) * 1000;
    this.idleTimer = setTimeout(() => this.end(null), left + (!this.answered ? IDLE_MS : this.askedQ ? 8000 : 3000));
  }

  _saveTurn() {
    const u = this.inText.trim() || this.initialText, a = this.outText.trim();
    if (u || a) history.set([...history.get(), { role: "user", parts: [{ text: u || "(ses)" }] }, { role: "model", parts: [{ text: a }] }]);
    if (u || a) archive.add(u, a);
    this.inText = ""; this.outText = ""; this.initialText = null;
  }

  /** Oturumu kapatır, mikrofonu bırakır. */
  end(err) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idleTimer);
    this._saveTurn();
    try { this.ws?.close(1000); } catch {}
    this.unsub?.();      // mikrofon açık kalır, sadece aboneliği bırak
    this._stopPlayback();
    this.cb.onEnd?.(err);
  }
}
