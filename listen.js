// Kulak: Safari/Chrome'un yerleşik Türkçe ses tanıması (Web Speech API).
// Sürekli dinler; "Jarvis" geçen bir cümle duyunca, sonrasını komut olarak verir.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// Türkçe tanıma "Jarvis"i farklı yazabiliyor.
const WAKE = /\b(?:hey\s+|hay\s+|ey\s+)?(jarvis|jarvıs|carvis|carvıs|cervis|çarvis|jarviz|jarvisi|ciarvis|javis|jervis|garvis|harvis)\b[\s,.!?]*/i;

export const supported = !!SR;

export class Ear {
  constructor({ onWake, onCommand, onInterim, onError }) {
    Object.assign(this, { onWake, onCommand, onInterim, onError });
    this.mode = "off";          // off | wake | command
    this.paused = false;
    this.commandTimer = null;
    this.rec = null;
    this.running = false;
  }

  _make() {
    const rec = new SR();
    rec.lang = "tr-TR";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => this._result(e);
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { this.mode = "off"; this.onError?.("Mikrofon izni verilmedi"); }
    };
    rec.onstart = () => { this.running = true; };
    rec.onend = () => {
      this.running = false;
      if (this.mode !== "off" && !this.paused) setTimeout(() => this._start(), 250);
    };
    return rec;
  }

  _start() {
    if (this.mode === "off" || this.paused || this.running) return;
    try { this.rec = this._make(); this.rec.start(); } catch { /* zaten çalışıyor */ }
  }

  start() { this.mode = "wake"; this.paused = false; this._start(); }

  /** Jarvis konuşurken kendini duymasın diye durdurulur. */
  pause() { this.paused = true; clearTimeout(this.commandTimer); try { this.rec?.abort(); } catch {} }

  /** follow=true: uyandırma kelimesi beklemeden birkaç saniye komut dinle (devam sorusu için). */
  resume(follow = false) {
    this.paused = false;
    this.mode = follow ? "command" : "wake";
    if (follow) this._armCommandTimeout(7000);
    this._start();
  }

  _armCommandTimeout(ms) {
    clearTimeout(this.commandTimer);
    this.commandTimer = setTimeout(() => { if (this.mode === "command") { this.mode = "wake"; this.onInterim?.(""); this.onWake?.(false); } }, ms);
  }

  _result(e) {
    let interim = "", final = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) final += t; else interim += t;
    }
    const text = (final || interim).trim();
    if (!text) return;

    if (this.mode === "wake") {
      const m = text.match(WAKE);
      if (!m) return;
      const after = text.slice(m.index + m[0].length).trim();
      if (final && after.length > 2) { this._fire(after); return; }
      this.mode = "command";
      this.onWake?.(true);
      this._armCommandTimeout(8000);
      if (after) this.onInterim?.(after);
      return;
    }

    if (this.mode === "command") {
      const cleaned = text.replace(WAKE, "").trim();
      this.onInterim?.(cleaned);
      this._armCommandTimeout(final ? 8000 : 4000);
      if (final && cleaned.length > 1) this._fire(cleaned);
    }
  }

  _fire(text) {
    clearTimeout(this.commandTimer);
    this.mode = "wake";
    this.pause();
    this.onCommand?.(text);
  }
}
