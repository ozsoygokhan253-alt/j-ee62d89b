// Hafıza yedeği ve tanı kaydı Netlify fonksiyonlarında; site başka yerde barınıyorsa oraya git
export const API = location.hostname.endsWith("netlify.app") || location.hostname === "127.0.0.1" ? "" : "https://j-hiv3o0gfij4d1c.netlify.app";
// Kalıcı veri cihazın localStorage'ında durur; sync.js bunu buluta (Netlify) yedekler.
export const K = { settings: "jarvis.settings", notes: "jarvis.notes", reminders: "jarvis.reminders", history: "jarvis.history", archive: "jarvis.archive", todo: "jarvis.todo" };

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => {
  localStorage.setItem(k, JSON.stringify(v));
  window.dispatchEvent(new CustomEvent("jarvis-changed", { detail: k }));   // bulut yedeği tetiklensin
};

export const settings = {
  get: () => ({ city: "İstanbul", morning: "08:30", nightDim: true, geminiModel: "", voiceMode: "gemini", geminiVoice: "Charon", liveMode: true, liveModel: "gemini-4-live", ...read(K.settings, {}) }),
  set: (s) => write(K.settings, s),
};

export const notes = {
  all: () => read(K.notes, []),
  add: (text) => { const n = notes.all(); n.push({ text, at: new Date().toISOString() }); write(K.notes, n.slice(-500)); },
  remove: (i) => { const n = notes.all(); n.splice(i, 1); write(K.notes, n); },
};

// Yapılacaklar / alışveriş listesi
export const todo = {
  all: () => read(K.todo, []),
  add: (text) => { const t = todo.all(); if (!t.some((x) => x.text.toLocaleLowerCase("tr") === text.toLocaleLowerCase("tr"))) t.push({ text, at: new Date().toISOString() }); write(K.todo, t.slice(-200)); },
  remove: (match) => {
    const t = todo.all(), m = String(match).toLocaleLowerCase("tr");
    const i = /^\d+$/.test(m) ? +m : t.findIndex((x) => x.text.toLocaleLowerCase("tr").includes(m) || m.includes(x.text.toLocaleLowerCase("tr")));
    if (i < 0 || i >= t.length) return null;
    const [r] = t.splice(i, 1); write(K.todo, t); return r.text;
  },
  clear: () => write(K.todo, []),
};

export const reminders = {
  all: () => read(K.reminders, []).sort((a, b) => a.at.localeCompare(b.at)),
  add: (at, text, kind = "reminder", repeat = null, act = null) => { const r = reminders.all(); const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 4); r.push({ id, at, text, kind, ...(repeat ? { repeat } : {}), ...(act ? { act } : {}) }); write(K.reminders, r); return id; },
  // Tekrarlayan kaydı bir sonraki uygun güne kaydır; yoksa sil.
  advance: (rec) => {
    const next = nextRepeat(rec.at, rec.repeat);
    if (!next) return reminders.remove(rec.id);
    write(K.reminders, reminders.all().map((x) => (x.id === rec.id ? { ...x, at: next } : x)));
  },
  remove: (id) => write(K.reminders, reminders.all().filter((r) => r.id !== id)),
  due: () => { const now = new Date().toISOString(); return reminders.all().filter((r) => r.at <= now); },
};

// Gemini "contents" geçmişi: son N tur.
export const history = {
  get: () => read(K.history, []),
  set: (h) => write(K.history, h.slice(-40)),
  clear: () => write(K.history, []),
};

// Uzun süreli konuşma arşivi: her soru-cevap (sadece metin). Eski konuşmaları hatırlamak için aranır.
export const archive = {
  all: () => read(K.archive, []),
  add: (user, reply) => {
    if (!user && !reply) return;
    const a = archive.all(); a.push({ at: new Date().toISOString(), u: (user || "").slice(0, 1000), j: (reply || "").slice(0, 1500) });
    write(K.archive, a.slice(-3000));
  },
  search: (q, limit = 8) => {
    const words = (q || "").toLocaleLowerCase("tr").split(/\s+/).filter((w) => w.length > 2);
    const a = archive.all();
    if (!words.length) return a.slice(-limit);
    return a.map((x) => { const t = (x.u + " " + x.j).toLocaleLowerCase("tr"); return [words.filter((w) => t.includes(w)).length, x]; })
      .filter(([n]) => n > 0).sort((p, q2) => q2[0] - p[0] || q2[1].at.localeCompare(p[1].at)).slice(0, limit).map(([, x]) => x);
  },
};

// repeat: "daily" | "weekdays" | "weekend" | [0-6] (0=Pazar)
export function nextRepeat(atIso, repeat) {
  if (!repeat) return null;
  const days = repeat === "daily" ? [0,1,2,3,4,5,6] : repeat === "weekdays" ? [1,2,3,4,5] : repeat === "weekend" ? [0,6] : Array.isArray(repeat) ? repeat.map(Number) : null;
  if (!days || !days.length) return null;
  const t = new Date(atIso), now = Date.now();
  for (let i = 1; i <= 400; i++) {
    const c = new Date(t.getTime() + i * 86400000);
    if (c.getTime() > now && days.includes(c.getDay())) return c.toISOString();
  }
  return null;
}
