// Tüm kalıcı veri bu cihazın localStorage'ında durur.
const K = { settings: "jarvis.settings", notes: "jarvis.notes", reminders: "jarvis.reminders", history: "jarvis.history" };

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const settings = {
  get: () => ({ city: "İstanbul", morning: "08:30", nightDim: true, geminiModel: "", voiceMode: "gemini", geminiVoice: "Charon", liveMode: true, liveModel: "gemini-4-live", ...read(K.settings, {}) }),
  set: (s) => write(K.settings, s),
};

export const notes = {
  all: () => read(K.notes, []),
  add: (text) => { const n = notes.all(); n.push({ text, at: new Date().toISOString() }); write(K.notes, n.slice(-200)); },
  remove: (i) => { const n = notes.all(); n.splice(i, 1); write(K.notes, n); },
};

export const reminders = {
  all: () => read(K.reminders, []).sort((a, b) => a.at.localeCompare(b.at)),
  add: (at, text) => { const r = reminders.all(); const id = Date.now().toString(36); r.push({ id, at, text }); write(K.reminders, r); return id; },
  remove: (id) => write(K.reminders, reminders.all().filter((r) => r.id !== id)),
  due: () => { const now = new Date().toISOString(); return reminders.all().filter((r) => r.at <= now); },
};

// Gemini "contents" geçmişi: son N tur.
export const history = {
  get: () => read(K.history, []),
  set: (h) => write(K.history, h.slice(-40)),
  clear: () => write(K.history, []),
};
