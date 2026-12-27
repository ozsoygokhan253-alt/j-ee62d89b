// Jarvis'in beyni: Gemini API (ücretsiz anahtar), doğrudan tarayıcıdan.
// Araçlar fonksiyon çağrısıyla yapılır; web araması ayrı bir "Google Search grounding" isteğidir
// (bazı modellerde arama ile fonksiyon çağrısı aynı istekte birleşmiyor).
import { notes, reminders, history, settings } from "./store.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
const PREFERRED = [/flash-lite/i, /flash/i, /hydrogen/i]; // hızlı ve ücretsiz kotalı olanlar
let cachedModels = null;

async function call(path, body, key) {
  const r = await fetch(`${API}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || r.statusText;
    const e = new Error(msg); e.status = r.status; throw e;
  }
  return j;
}

export async function listModels(key) {
  if (cachedModels) return cachedModels;
  const j = await call("models?pageSize=200", null, key);
  cachedModels = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => m.name.replace("models/", ""))
    .filter((n) => /gemini/i.test(n) && !/(tts|image|embedding|audio|live|vision|robotics|computer)/i.test(n));
  return cachedModels;
}

async function chooseModel(key) {
  const s = settings.get();
  if (s.geminiModel) return s.geminiModel;
  const models = await listModels(key);
  // Önce "flash" (lite değil) ve en yeni sürüm
  const flash = models.filter((m) => /flash/i.test(m) && !/lite/i.test(m) && !/preview|exp/i.test(m));
  const pick = flash.sort().reverse()[0] || models.find((m) => PREFERRED.some((p) => p.test(m))) || models[0];
  if (!pick) throw new Error("Kullanılabilir Gemini modeli bulunamadı");
  return pick;
}

function systemPrompt() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Istanbul" });
  const s = settings.get();
  const n = notes.all().map((x, i) => `${i}. ${x.text}`).join("\n") || "(henüz not yok)";
  const r = reminders.all().map((x) => `- [${x.id}] ${new Date(x.at).toLocaleString("tr-TR")}: ${x.text}`).join("\n") || "(yok)";
  return `Sen Jarvis'sin: sahibinin kişisel asistanısın. Bir tablet panelinde 7/24 açıksın; seninle SESLİ konuşuluyor ve cevabın yüksek sesle okunuyor.
Şu an: ${fmt.format(now)} (Türkiye saati, ISO: ${now.toISOString()}). Sahibinin şehri: ${s.city}.

Konuşma tarzı:
- Her zaman Türkçe. Sahibine ara sıra "efendim" de. Sakin, zeki, hafif esprili ol (Iron Man'deki Jarvis gibi).
- KISA konuş: normalde 1-3 cümle. "Detaylı anlat" denirse uzat.
- Cevap okunacak: markdown, liste, emoji, link, sembol kullanma.
- Ses tanıma kelimeleri yanlış yazabilir; en mantıklı anlamı tahmin et.

Araçlar:
- Güncel bilgi (hava, maç, haber, fiyat, olaylar) gerekiyorsa tahmin etme, web_search kullan.
- "Hatırla" denince ya da kalıcı bir tercih söylenince save_note kullan.
- "Hatırlat" denince set_reminder kullan; zamanı ISO 8601 ve Türkiye saat dilimiyle (+03:00) ver.
- Mesaj gönderme, satın alma gibi şeyleri yapamazsın; dürüstçe söyle.

Kalıcı notların:
${n}

Kurulu hatırlatmalar:
${r}`;
}

const TOOLS = [{
  functionDeclarations: [
    { name: "web_search", description: "Güncel bilgi için Google'da arama yapar ve özet döndürür.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Arama sorgusu" } }, required: ["query"] } },
    { name: "save_note", description: "Sahibi hakkında kalıcı bir notu hafızaya yazar.",
      parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
    { name: "delete_note", description: "Numarası verilen notu siler.",
      parameters: { type: "OBJECT", properties: { index: { type: "INTEGER" } }, required: ["index"] } },
    { name: "set_reminder", description: "Belirli bir zamanda sesli hatırlatma kurar.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601, örn. 2026-12-28T09:00:00+03:00" },
        text: { type: "STRING", description: "Hatırlatılacak şey" } }, required: ["time", "text"] } },
    { name: "delete_reminder", description: "ID'si verilen hatırlatmayı siler.",
      parameters: { type: "OBJECT", properties: { id: { type: "STRING" } }, required: ["id"] } },
  ],
}];

async function webSearch(query, key, model) {
  // Arama için ayrı istek: Google Search grounding. Model aramayı desteklemezse diğerlerini dener.
  const models = [model, ...(await listModels(key)).filter((m) => /flash/i.test(m) && m !== model)];
  let lastErr;
  for (const m of models.slice(0, 4)) {
    try {
      const j = await call(`models/${m}:generateContent`, {
        contents: [{ role: "user", parts: [{ text: `Türkçe, kısa ve somut özetle (tarih ve sayılarla): ${query}` }] }],
        tools: [{ google_search: {} }],
      }, key);
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      if (text) return { result: text };
    } catch (e) { lastErr = e; }
  }
  return { error: `Arama yapılamadı: ${lastErr?.message || "sonuç yok"}` };
}

async function runTool(name, args, key, model, onEvent) {
  switch (name) {
    case "web_search": onEvent?.("search", args.query); return webSearch(args.query, key, model);
    case "save_note": notes.add(args.text); onEvent?.("changed"); return { ok: true };
    case "delete_note": notes.remove(args.index); onEvent?.("changed"); return { ok: true };
    case "set_reminder": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const id = reminders.add(t.toISOString(), args.text); onEvent?.("changed"); return { ok: true, id };
    }
    case "delete_reminder": reminders.remove(args.id); onEvent?.("changed"); return { ok: true };
    default: return { error: "bilinmeyen araç" };
  }
}

/** Kullanıcı metnine cevap üretir. onEvent: ("search", sorgu) | ("changed") */
export async function ask(text, onEvent) {
  const key = settings.get().geminiKey;
  if (!key) throw new Error("Gemini API anahtarı ayarlanmamış");
  const model = await chooseModel(key);
  const contents = [...history.get(), { role: "user", parts: [{ text }] }];

  for (let step = 0; step < 5; step++) {
    let j;
    try {
      j = await call(`models/${model}:generateContent`, {
        systemInstruction: { parts: [{ text: systemPrompt() }] },
        contents, tools: TOOLS,
        generationConfig: { temperature: 0.7, maxOutputTokens: 800 },
      }, key);
    } catch (e) {
      if (e.status === 429) return "Efendim, Gemini'nin ücretsiz kotası şimdilik doldu. Biraz sonra tekrar deneyelim.";
      throw e;
    }
    const content = j.candidates?.[0]?.content;
    if (!content) return "Bunu cevaplayamadım efendim.";
    contents.push(content);
    const calls = (content.parts || []).filter((p) => p.functionCall);
    if (!calls.length) {
      history.set(contents);
      return (content.parts || []).map((p) => p.text || "").join("").trim();
    }
    const responses = [];
    for (const c of calls) {
      const out = await runTool(c.functionCall.name, c.functionCall.args || {}, key, model, onEvent);
      responses.push({ functionResponse: { name: c.functionCall.name, response: out } });
    }
    contents.push({ role: "user", parts: responses });
  }
  history.set(contents);
  return "Bu biraz karışık oldu efendim, tekrar sorar mısınız?";
}

export const currentModel = () => chooseModel(settings.get().geminiKey);
