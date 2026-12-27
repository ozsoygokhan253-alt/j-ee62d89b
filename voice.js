// Jarvis'in sesi: ElevenLabs (anahtar ve ses ID varsa), yoksa iPad'in kendi Türkçe sesi.
import { settings } from "./store.js";

const audio = new Audio();
audio.preload = "auto";
let unlocked = false;

/** iOS sesi ancak bir dokunuştan sonra çalar: başlat butonunda bir kere çağrılır. */
export function unlock() {
  if (unlocked) return;
  audio.src = "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4LjI5LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz280948NMBWInljyzsNRFLPWdnZGWrddDsjK1unuSrVN9jJsK8KuQtQCtMBjCEtImISdNKJOopIpBFpNSMbIHCSRpRR5iakjTiyzLhchUUBwCgyKiweBv/7UsQbg8isVNoMPMjAAAA0gAAABEVFGmgqK////9bP/6XCykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
  audio.play().catch(() => {});
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  unlocked = true;
}

function splitSentences(text) {
  return text.replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

async function eleven(text, s) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(s.elevenVoice)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": s.elevenKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", language_code: "tr",
      voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return URL.createObjectURL(await r.blob());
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
    const v = speechSynthesis.getVoices().find((x) => x.lang?.startsWith("tr"));
    if (v) u.voice = v;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

let lastError = null;
export const voiceError = () => lastError;

/** Metni seslendirir; bitince döner. İlk cümle hazırlanırken diğerleri arkadan istenir. */
export async function speak(text) {
  const s = settings.get();
  if (!text) return;
  if (!(s.elevenKey && s.elevenVoice)) return systemVoice(text);
  const parts = splitSentences(text);
  // Kısa cümleleri birleştir (her istek ayrı gecikme demek)
  const chunks = [];
  for (const p of parts) {
    if (chunks.length && (chunks.at(-1).length < 60)) chunks[chunks.length - 1] += " " + p;
    else chunks.push(p);
  }
  try {
    let next = eleven(chunks[0], s);
    for (let i = 0; i < chunks.length; i++) {
      const url = await next;
      if (i + 1 < chunks.length) next = eleven(chunks[i + 1], s);
      await playUrl(url);
    }
    lastError = null;
  } catch (e) {
    console.warn(e);
    lastError = e.message;
    await systemVoice(text); // ElevenLabs çalışmazsa sessiz kalma
  }
}

export function stopSpeaking() {
  audio.pause();
  speechSynthesis.cancel();
}
