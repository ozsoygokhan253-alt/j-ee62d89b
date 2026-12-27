// "Jarvis" uyandırma kelimesi, tamamen iPad'de: openWakeWord "hey jarvis" modeli (onnxruntime-web).
// Ortak, hep açık mikrofonu dinler; Safari ses tanıması gibi sürekli yeniden başlamadığı için
// Spotify'ı durdurmaz ve tekrar tekrar mikrofon izni istemez.
// Model: github.com/dscripka/openWakeWord (kod Apache-2.0, hazır modeller CC BY-NC-SA 4.0, kişisel kullanım).
import { getMic, onMicFrame, markWake } from "./live.js";
import { OWW } from "./wake/oww-core.js";

function loadOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "wake/ort.wasm.min.js";
    s.onload = () => res(window.ort); s.onerror = () => rej(new Error("onnxruntime yüklenemedi"));
    document.head.appendChild(s);
  });
}

export class WakeWord {
  constructor({ onWake, threshold = 0.3 }) { this.onWake = onWake; this.th = threshold; this.paused = false; this.last = 0; }
  async init() {
    const ort = await loadOrt();
    ort.env.wasm.wasmPaths = new URL("wake/", location.href).href;
    ort.env.wasm.numThreads = 1;      // çapraz köken yalıtımı yok; tek iş parçacığı yeter
    const S = (f) => ort.InferenceSession.create(`wake/${f}`, { executionProviders: ["wasm"] });
    const [mel, emb, ww] = await Promise.all([S("melspectrogram.onnx"), S("embedding_model.onnx"), S("hey_jarvis_v0.1.onnx")]);
    this.ort = ort; this.sessions = { mel, emb, ww };
    this.oww = new OWW(ort, this.sessions);
    await getMic();
    onMicFrame((buf) => this._frame(buf));
  }
  _frame(buf) {
    // Mikrofon bir süre kesildiyse (müzik) eski sesi unut; yoksa duraklatılmışken de dinlemeye devam et,
    // böylece Jarvis susar susmaz "Jarvis" dendiğinde ısınma süresi gerekmez.
    const now = Date.now();
    if (now - (this.lastFrame || 0) > 1000) this.oww = new OWW(this.ort, this.sessions);
    this.lastFrame = now;
    this.oww.push(new Int16Array(buf));
    this.oww.run().then((s) => {
      if (s === null) return;
      const t = Date.now();
      if (this.paused || t < (this.ignoreUntil || 0)) { this.recent = []; return; }
      if (s > (this.peak || 0)) this.peak = s;
      if (s > 0.15) window.__dlog?.("skor", { s: +s.toFixed(3) });
      // Tek güçlü puan ya da 1 sn içinde art arda gelen zayıf puanlar
      this.recent = (this.recent || []).filter((x) => t - x.t < 1000);
      if (s > 0.15) this.recent.push({ t, s });
      const sum = this.recent.reduce((a, x) => a + x.s, 0);
      const max = Math.max(...this.recent.map((x) => x.s), 0);
      // Zayıf puanlar dizi/TV sesinden de gelebiliyor: en az birinin belirgin olması şart
      const hit = s > this.th || (this.recent.length >= 2 && sum >= 0.45 && max >= 0.26);
      if (hit && t - this.last > 2000) { this.last = t; this.recent = []; this.paused = true; markWake(); window.__dlog?.("wake", { stage: "UYANDI", s: +s.toFixed(3), sum: +sum.toFixed(3) }); this.onWake(); }
    }).catch((e) => console.warn("wake", e));
  }
  pause() { this.paused = true; }
  resume() {
    if (!this.paused) return;
    this.ignoreUntil = Date.now() + 250;   // duraklarken biriken puanları sayma
    this.recent = [];
    this.paused = false;
  }
}
