// Jarvis'in sesi: Gemini TTS (aynı ücretsiz anahtar), kotası biterse ya da hata verirse iPad'in kendi Türkçe sesi.
import { settings } from "./store.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
const TTS_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"]; // ölçülen: ~2,6 sn
export const VOICES = ["Charon", "Orus", "Fenrir", "Puck", "Kore", "Aoede", "Zephyr", "Iapetus", "Algenib", "Schedar"];

const audio = new Audio();
audio.preload = "auto";
let unlocked = false;
let ttsModel = TTS_MODELS[0];
let ttsBlockedUntil = 0; // kota dolunca bir süre iPad sesine geç

/** iOS sesi ancak bir dokunuştan sonra çalar: başlat butonunda bir kere çağrılır. */
export function unlock() {
  if (unlocked) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
    src.buffer = b; src.connect(ctx.destination); src.start(0);
  } catch {}
  audio.play().catch(() => {});
  speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
  unlocked = true;
}

function splitSentences(text) {
  return text.replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

// Ham PCM (L16) gelirse başına WAV başlığı ekle.
function pcmToWav(bytes, rate = 24000) {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); h.setUint32(4, 36 + bytes.length, true); w(8, "WAVE"); w(12, "fmt ");
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  w(36, "data"); h.setUint32(40, bytes.length, true);
  return new Blob([h.buffer, bytes], { type: "audio/wav" });
}

async function geminiTTS(text, s) {
  for (let i = TTS_MODELS.indexOf(ttsModel); i < TTS_MODELS.length; i++) {
    const r = await fetch(`${API}/models/${TTS_MODELS[i]}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": s.geminiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Sakin, kendinden emin ve hafif resmi bir İngiliz uşağı tonunda, Türkçe oku: ${text}` }] }],
        generationConfig: { responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.geminiVoice || "Charon" } } } },
      }),
    });
    if (r.status === 429) { ttsBlockedUntil = Date.now() + 10 * 60000; throw new Error("Gemini ses kotası doldu, 10 dakika iPad sesi kullanılacak"); }
    if (r.status === 404) { ttsModel = TTS_MODELS[i + 1] || ttsModel; continue; }
    if (!r.ok) throw new Error(`Gemini TTS ${r.status}: ${(await r.text()).slice(0, 160)}`);
    const part = (await r.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
    if (!part) throw new Error("Gemini TTS ses döndürmedi");
    ttsModel = TTS_MODELS[i];
    const bytes = Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0));
    const blob = /wav/i.test(part.mimeType) ? new Blob([bytes], { type: "audio/wav" })
      : pcmToWav(bytes, Number(/rate=(\d+)/.exec(part.mimeType)?.[1] || 24000));
    return URL.createObjectURL(blob);
  }
  throw new Error("Gemini TTS modeli bulunamadı");
}

function playUrl(url) {
  return new Promise((resolve) => {
    audio.onended = audio.onerror = () => { URL.revokeObjectURL(url); resolve(); };
    audio.src = url;
    audio.play().catch(() => resolve());
  });
}

function systemVoice(text) {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "tr-TR";
    const voices = speechSynthesis.getVoices().filter((x) => x.lang?.startsWith("tr"));
    // iPad'de Ayarlar > Erişilebilirlik > Seslendirilen İçerik'ten indirilen "Gelişmiş" ses varsa onu seç
    u.voice = voices.find((v) => /enhanced|premium|gelişmiş/i.test(v.name)) || voices[0] || null;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

let lastError = null;
export const voiceError = () => lastError;

/** Metni seslendirir; bitince döner. İlk parça çalarken sonraki parça hazırlanır. */
export async function speak(text) {
  const s = settings.get();
  if (!text) return;
  if (s.voiceMode === "ipad" || !s.geminiKey || Date.now() < ttsBlockedUntil) return systemVoice(text);
  // Kısa cümleleri birleştir: her istek ayrı gecikme demek
  const chunks = [];
  for (const p of splitSentences(text)) {
    if (chunks.length && chunks.at(-1).length < 80) chunks[chunks.length - 1] += " " + p;
    else chunks.push(p);
  }
  let i = 0;
  try {
    let next = geminiTTS(chunks[0], s);
    for (; i < chunks.length; i++) {
      const url = await next;
      if (i + 1 < chunks.length) next = geminiTTS(chunks[i + 1], s);
      await playUrl(url);
    }
    lastError = null;
  } catch (e) {
    console.warn(e);
    lastError = e.message;
    await systemVoice(chunks.slice(i).join(" ")); // kalan kısmı iPad sesiyle oku
  }
}

export function stopSpeaking() {
  audio.pause();
  speechSynthesis.cancel();
}
