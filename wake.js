// "Jarvis" uyandırma kelimesi, tamamen iPad'de: openWakeWord "hey jarvis" modeli (onnxruntime-web).
// Ortak, hep açık mikrofonu dinler; Safari ses tanıması gibi sürekli yeniden başlamadığı için
// Spotify'ı durdurmaz ve tekrar tekrar mikrofon izni istemez.
// Model: github.com/dscripka/openWakeWord (kod Apache-2.0, hazır modeller CC BY-NC-SA 4.0, kişisel kullanım).
import { getMic, onMicFrame } from "./live.js";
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
  constructor({ onWake, threshold = 0.35 }) { this.onWake = onWake; this.th = threshold; this.paused = false; this.last = 0; }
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
    if (this.paused) return;
    this.oww.push(new Int16Array(buf));
    this.oww.run().then((s) => {
      if (s === null || this.paused) return;
      if (s > (this.peak || 0)) this.peak = s;
      if (s > 0.15) window.__dlog?.("skor", { s: +s.toFixed(3) });
      if (s > this.th && Date.now() - this.last > 2000) { this.last = Date.now(); this.paused = true; this.onWake(); }
    }).catch((e) => console.warn("wake", e));
  }
  pause() { this.paused = true; }
  resume() {
    if (!this.paused) return;
    this.oww = new OWW(this.ort, this.sessions);   // eski sesten kalan izleri sil
    this.paused = false;
  }
}
