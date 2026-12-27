// openWakeWord akışı (melspectrogram → embedding → "hey jarvis" modeli), tarayıcı ve Node ortak çekirdek.
// Girdi: 16 kHz, Int16 örnekler. 1280 örnekte (80 ms) bir skor üretir.
export class OWW {
  constructor(ort, sessions) {
    this.ort = ort; Object.assign(this, sessions);   // { mel, emb, ww }
    this.raw = new Float32Array(0);        // işlenmemiş örnekler
    this.tail = new Float32Array(480);     // mel için önceki 480 örnek (160*3)
    this.mels = [];                        // her biri Float32Array(32)
    for (let i = 0; i < 76; i++) this.mels.push(new Float32Array(32).fill(1));
    this.embs = [];                        // her biri Float32Array(96)
    this.busy = false;
  }
  push(int16, cap = true) {
    const f = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) f[i] = int16[i];
    let n = new Float32Array(this.raw.length + f.length); n.set(this.raw); n.set(f, this.raw.length);
    if (cap && n.length > 1280 * 30) n = n.slice(n.length - 1280 * 6);   // iPad yetişemezse 2,4 sn birikince eskiyi at
    this.raw = n;
  }
  // Biriken her 1280 örnek için skor döndürür (en yüksek skor).
  async run() {
    if (this.busy) return null;
    this.busy = true;
    let best = null;
    try {
      while (this.raw.length >= 1280) {
        const chunk = this.raw.subarray(0, 1280);
        const input = new Float32Array(480 + 1280); input.set(this.tail); input.set(chunk, 480);
        this.tail = input.slice(input.length - 480);
        this.raw = this.raw.slice(1280);
        const s = await this.step(input);
        if (s !== null && (best === null || s > best)) best = s;
      }
    } finally { this.busy = false; }
    return best;
  }
  async step(input) {
    const T = this.ort.Tensor;
    const mo = await this.mel.run({ [this.mel.inputNames[0]]: new T("float32", input, [1, input.length]) });
    const m = mo[this.mel.outputNames[0]];
    const frames = m.dims[m.dims.length - 2];
    for (let i = 0; i < frames; i++) {
      const fr = new Float32Array(32);
      for (let j = 0; j < 32; j++) fr[j] = m.data[i * 32 + j] / 10 + 2;
      this.mels.push(fr);
    }
    if (this.mels.length > 200) this.mels.splice(0, this.mels.length - 200);
    const win = new Float32Array(76 * 32);
    const start = this.mels.length - 76;
    for (let i = 0; i < 76; i++) win.set(this.mels[start + i], i * 32);
    const eo = await this.emb.run({ [this.emb.inputNames[0]]: new T("float32", win, [1, 76, 32, 1]) });
    this.embs.push(Float32Array.from(eo[this.emb.outputNames[0]].data));
    if (this.embs.length > 16) this.embs.shift();
    if (this.embs.length < 16) return null;
    const feat = new Float32Array(16 * 96);
    this.embs.forEach((e, i) => feat.set(e, i * 96));
    const wo = await this.ww.run({ [this.ww.inputNames[0]]: new T("float32", feat, [1, 16, 96]) });
    return wo[this.ww.outputNames[0]].data[0];
  }
}
