// Jarvis'in beyni: Gemini API (ücretsiz anahtar), doğrudan tarayıcıdan.
// Araçlar fonksiyon çağrısıyla yapılır; web araması ayrı bir "Google Search grounding" isteğidir
// (bazı modellerde arama ile fonksiyon çağrısı aynı istekte birleşmiyor).
import { notes, reminders, history, settings, archive } from "./store.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
// Ücretsiz kotada ölçülen: 3.1-flash-lite ~1,5 sn, flash-lite-latest ~1,7 sn. Büyük modeller 15-100 sn sürüyor.
const FAST_MODELS = ["gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"];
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

export async function chooseModel(key) {
  const s = settings.get();
  if (s.geminiModel) return s.geminiModel;
  const models = await listModels(key);
  const pick = FAST_MODELS.find((m) => models.includes(m)) || models.find((m) => /flash-lite/i.test(m)) || models[0];
  if (!pick) throw new Error("Kullanılabilir Gemini modeli bulunamadı");
  return pick;
}

// Arayüz kancaları (app.js doldurur): ekran değiştirme, radyo vb.
export const ui = {};

export function systemPrompt() {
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
- Sahibi teşekkür edip ya da "sağ ol", "eyvallah", "görüşürüz", "bu kadar" deyip konuşmayı bitirirse MUTLAKA end_conversation aracını çağır, sonra tek kısa veda cümlesi söyle; "başka bir şey" diye soru sorma.
- Güncel bilgi gerekiyorsa tahmin etme: hava için get_weather, maç ve skor için football, lig sıralaması/puan durumu için league_table, haber ve diğer güncel şeyler için web_search kullan.
- Hafızan kalıcı. "Hatırla" denince, ya da sahibin hakkında kalıcı bir bilgi öğrenince (adı, işi, projeleri, tuttuğu takım, sevdiği/sevmediği şeyler, önemli tarihler) sormadan save_note ile kaydet. Aynı bilgiyi iki kez kaydetme.
- "Geçen gün ne konuşmuştuk", "daha önce söylemiştim" gibi eski konuşmalar sorulursa ya da cevabı hatırlamıyorsan search_memory ile arşivde ara.
- "Hatırlat" denince set_reminder kullan; zamanı ISO 8601 ve Türkiye saat dilimiyle (+03:00) ver.
- Ekranında sayfalar var: home (ana), futbol, haber, hava, piyasa (döviz/altın/kripto), hafiza (notlar ve alarmlar), muzik (Spotify), foto (fotoğraf çerçevesi), gece (gece saati). "Göster", "aç", "ekranı" denince ya da konuyla ilgili bir şey sorulunca (ör. hava detayı, puan durumu, dolar) show_screen ile ilgili sayfayı aç ve kısaca anlat. "Ana ekrana dön" denince show_screen home.
- "Beni uyandır", "alarm kur" denince set_alarm kullan (çalar, durdurulana kadar öter). "Hatırlat" denince set_reminder (bir kez söyler).
- Müzik Spotify'dan çalar. "Tarkan aç", "şu şarkıyı çal", "rock listesi aç" denince play_music (sanatçı için type=artist, liste için playlist, albüm için album, şarkı için track). "Durdur/devam/sıradaki/önceki" için music_control. "Ne çalıyor" için now_playing. Belirli bir şey söylenmezse sahibinin zevkine uygun bir çalma listesi ara (ör. "Türkçe pop").
- Bir işlem istendiğinde (müzik açma, alarm, ekran, hava vb.) HER SEFERİNDE ilgili aracı çağır. Daha önce bir hata almış olsan bile bunu hatırlayıp tekrarlama; durum değişmiş olabilir, aracı yeniden dene ve sadece aracın şimdi döndürdüğü sonucu söyle.
- Sahibinin Spotify Premium hesabı var.
- Mesaj gönderme, satın alma gibi şeyleri yapamazsın; dürüstçe söyle.

Kalıcı notların:
${n}

Kurulu hatırlatmalar:
${r}`;
}

export const TOOLS = [{
  functionDeclarations: [
    { name: "web_search", description: "Güncel haber ve genel bilgi arar (Google Haberler başlıkları + Vikipedi özeti). Hava için get_weather, maçlar için football kullan.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Kısa arama sorgusu" } }, required: ["query"] } },
    { name: "get_weather", description: "Bir şehrin şu anki hava durumunu ve önümüzdeki günlerin tahminini verir.",
      parameters: { type: "OBJECT", properties: { city: { type: "STRING", description: "Şehir; boşsa sahibinin şehri" }, days: { type: "INTEGER", description: "Kaç günlük tahmin (1-7)" } } } },
    { name: "football", description: "Bir futbol takımının son ve sıradaki maçlarını (skor, tarih, rakip) verir.",
      parameters: { type: "OBJECT", properties: { team: { type: "STRING", description: "Takım adı, örn. Galatasaray, Real Madrid" } }, required: ["team"] } },
    { name: "league_table", description: "Bir futbol liginin GÜNCEL puan durumunun tamamını verir (sıra, takım, puan, oynanan maç, galibiyet/beraberlik/mağlubiyet, averaj). 'Kaçıncı', 'puan durumu', 'lider kim' gibi sorularda kullan.",
      parameters: { type: "OBJECT", properties: { league: { type: "STRING", enum: ["super_lig", "1_lig", "premier_league", "la_liga", "serie_a", "bundesliga", "ligue_1", "champions_league", "europa_league"], description: "Boşsa Süper Lig" } } } },
    { name: "end_conversation", description: "Sahibi teşekkür edince, 'tamam', 'sağ ol', 'eyvallah', 'görüşürüz', 'kapat', 'bu kadar' gibi konuşmayı bitiren bir şey söyleyince çağır: kısa bir veda cümlesinden sonra Jarvis dinlemeyi bırakır ve tekrar 'Jarvis' denmesini bekler.",
      parameters: { type: "OBJECT", properties: {} } },
    { name: "read_page", description: "Verilen bir web sayfasının metnini okur (haber detayı için).",
      parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
    { name: "save_note", description: "Sahibi hakkında kalıcı bir notu hafızaya yazar.",
      parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
    { name: "search_memory", description: "Geçmiş tüm konuşmaların arşivinde arama yapar (tarih, sahibinin sözleri ve Jarvis'in cevapları döner).",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Aranacak anahtar kelimeler" } }, required: ["query"] } },
    { name: "delete_note", description: "Numarası verilen notu siler.",
      parameters: { type: "OBJECT", properties: { index: { type: "INTEGER" } }, required: ["index"] } },
    { name: "set_reminder", description: "Belirli bir zamanda sesli hatırlatma kurar.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601, örn. 2026-12-28T09:00:00+03:00" },
        text: { type: "STRING", description: "Hatırlatılacak şey" } }, required: ["time", "text"] } },
    { name: "show_screen", description: "Ekranda bir sayfayı animasyonla açar.",
      parameters: { type: "OBJECT", properties: { screen: { type: "STRING", enum: ["home", "futbol", "haber", "hava", "piyasa", "hafiza", "muzik", "foto", "gece"] } }, required: ["screen"] } },
    { name: "set_alarm", description: "Belirli bir zamanda çalan, durdurulana kadar öten alarm kurar.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601, Türkiye saati, örn. 2026-12-28T07:00:00+03:00" },
        label: { type: "STRING", description: "Alarm adı, örn. Uyanma" } }, required: ["time"] } },
    { name: "play_music", description: "Spotify'da arar ve çalar.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Şarkı, sanatçı, albüm ya da çalma listesi adı" }, type: { type: "STRING", enum: ["track", "artist", "album", "playlist"] } }, required: ["query"] } },
    { name: "music_control", description: "Spotify çalmayı yönetir.",
      parameters: { type: "OBJECT", properties: { action: { type: "STRING", enum: ["pause", "resume", "next", "previous"] } }, required: ["action"] } },
    { name: "now_playing", description: "Spotify'da şu an ne çaldığını söyler.", parameters: { type: "OBJECT", properties: {} } },
    { name: "delete_reminder", description: "ID'si verilen hatırlatmayı siler.",
      parameters: { type: "OBJECT", properties: { id: { type: "STRING" } }, required: ["id"] } },
  ],
}];

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }

async function webSearch(query, key, model) {
  // 1) Google araması (ücretli projelerde çalışır; ücretsiz kotada 429 verir, o zaman sessizce geç)
  try {
    const j = await call(`models/${model}:generateContent`, {
      contents: [{ role: "user", parts: [{ text: `Türkçe, kısa ve somut özetle (tarih ve sayılarla): ${query}` }] }],
      tools: [{ google_search: {} }],
    }, key);
    const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("");
    if (text) return { source: "google", result: text };
  } catch { /* ücretsiz kotada arama yok */ }
  // 2) Bing Haberler (sorguya göre) + TRT manşetleri + Vikipedi. Tarayıcı CORS'u için r.jina.ai okuyucusu kullanılır.
  const out = {};
  const jina = (u) => fetch(`https://r.jina.ai/${u}`, { headers: { Accept: "text/plain" } })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
    .then((t) => t.replace(/^[\s\S]*?Markdown Content:\s*/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\n{2,}/g, "\n"));
  const gundem = /gündem|manşet|bugün.*haber|son dakika/i.test(query);
  const [news, headlines, wiki] = await Promise.allSettled([
    jina(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setlang=tr&cc=TR`),
    gundem ? jina("https://www.trthaber.com/manset_articles.rss") : Promise.resolve(null),
    getJSON(`https://tr.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=2`)
      .then(async (j) => {
        const t = j.query?.search?.[0]?.title; if (!t) return null;
        const sum = await getJSON(`https://tr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`);
        return `${t}: ${sum.extract}`;
      }),
  ]);
  if (news.status === "fulfilled") out.news = news.value.slice(0, 3000);
  if (headlines.status === "fulfilled" && headlines.value) out.trt_headlines = headlines.value.slice(0, 2500);
  if (wiki.status === "fulfilled" && wiki.value) out.wikipedia = wiki.value.slice(0, 1200);
  return Object.keys(out).length ? out : { error: "Arama sonucu alınamadı" };
}

const WMO = { 0: "açık", 1: "az bulutlu", 2: "parçalı bulutlu", 3: "kapalı", 45: "sisli", 48: "sisli", 51: "çisenti", 53: "çisenti", 55: "çisenti",
  61: "hafif yağmurlu", 63: "yağmurlu", 65: "kuvvetli yağmurlu", 71: "hafif karlı", 73: "karlı", 75: "yoğun karlı", 80: "sağanak", 81: "sağanak", 82: "şiddetli sağanak", 95: "fırtınalı" };
async function getWeather(city, days = 3) {
  city = city || settings.get().city || "İstanbul";
  const g = (await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`)).results?.[0];
  if (!g) return { error: "Şehir bulunamadı" };
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${Math.min(Math.max(days, 1), 7)}`);
  return {
    city: g.name,
    now: { temp: w.current.temperature_2m, feels: w.current.apparent_temperature, sky: WMO[w.current.weather_code] ?? w.current.weather_code, wind_kmh: w.current.wind_speed_10m },
    days: w.daily.time.map((d, i) => ({ date: d, sky: WMO[w.daily.weather_code[i]] ?? "", min: w.daily.temperature_2m_min[i], max: w.daily.temperature_2m_max[i], rain_pct: w.daily.precipitation_probability_max[i] })),
  };
}

async function football(team) {
  const SDB = "https://www.thesportsdb.com/api/v1/json/123";
  const t = (await getJSON(`${SDB}/searchteams.php?t=${encodeURIComponent(team)}`)).teams?.find((x) => x.strSport === "Soccer");
  if (!t) return { error: "Takım bulunamadı" };
  const fmt = (e) => ({ match: e.strEvent, league: e.strLeague, date: e.strTimestamp || `${e.dateEvent} ${e.strTime || ""}`,
    score: e.intHomeScore != null ? `${e.intHomeScore}-${e.intAwayScore}` : null });
  const [last, next] = await Promise.all([getJSON(`${SDB}/eventslast.php?id=${t.idTeam}`), getJSON(`${SDB}/eventsnext.php?id=${t.idTeam}`)]);
  return { team: t.strTeam, last: (last.results || []).slice(0, 3).map(fmt), next: (next.events || []).slice(0, 3).map(fmt),
    note: "Saatler UTC olabilir; Türkiye saati için 3 saat ekle." };
}

// ESPN'in herkese açık puan durumu (anahtar gerektirmez, tarayıcıdan erişilebilir)
const ESPN_LEAGUES = { super_lig: "tur.1", "1_lig": "tur.2", premier_league: "eng.1", la_liga: "esp.1", serie_a: "ita.1",
  bundesliga: "ger.1", ligue_1: "fra.1", champions_league: "uefa.champions", europa_league: "uefa.europa" };
export async function leagueTable(league = "super_lig") {
  const slug = ESPN_LEAGUES[league] || "tur.1";
  const path = `apis/v2/sports/soccer/${slug}/standings`;   // reklam engelleyiciler bazen site.api'yi engelliyor
  const d = await getJSON(`https://site.web.api.espn.com/${path}`).catch(() => getJSON(`https://site.api.espn.com/${path}`));
  const groups = (d.children || []).map((ch) => ({
    grup: ch.name,
    tablo: (ch.standings?.entries || []).map((e) => {
      const st = Object.fromEntries((e.stats || []).map((s) => [s.name, s.value]));
      return { sira: st.rank, takim: e.team.displayName, puan: st.points, oynanan: st.gamesPlayed, g: st.wins, b: st.ties, m: st.losses, averaj: st.pointDifferential };
    }).sort((a, b) => a.sira - b.sira),
  }));
  return { lig: d.name, sezon: d.seasons?.[0]?.displayName, gruplar: groups, not: "Takım adları İngilizce yazımla (Fenerbahce = Fenerbahçe, Besiktas = Beşiktaş)." };
}

async function readPage(url) {
  const r = await fetch(`https://r.jina.ai/${url}`, { headers: { Accept: "text/plain" } });
  return r.ok ? { text: (await r.text()).slice(0, 6000) } : { error: `Sayfa okunamadı (${r.status})` };
}

export async function runTool(name, args, key, model, onEvent) {
  switch (name) {
    case "web_search": onEvent?.("search", args.query); return webSearch(args.query, key, model);
    case "get_weather": onEvent?.("search", "hava durumu"); return getWeather(args.city, args.days);
    case "football": onEvent?.("search", args.team); return football(args.team);
    case "league_table": onEvent?.("search", "puan durumu"); return leagueTable(args.league);
    case "end_conversation": ui.endConversation?.(); return { ok: true, not: "Kısa bir veda cümlesi söyle (örn. 'Rica ederim efendim'), soru sorma." };
    case "read_page": onEvent?.("search", "sayfa okunuyor"); return readPage(args.url);
    case "save_note": notes.add(args.text); onEvent?.("changed"); return { ok: true };
    case "search_memory": { const r = archive.search(args.query); return r.length ? { results: r.map((x) => ({ tarih: x.at.slice(0, 16), sahibi: x.u, jarvis: x.j })) } : { results: [], not: "Arşivde bulunamadı" }; }
    case "delete_note": notes.remove(args.index); onEvent?.("changed"); return { ok: true };
    case "set_reminder": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const id = reminders.add(t.toISOString(), args.text); onEvent?.("changed"); return { ok: true, id };
    }
    case "show_screen": return ui.showScreen?.(args.screen) ? { ok: true, ekran: args.screen } : { error: "Bu ekran yok" };
    case "set_alarm": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const id = reminders.add(t.toISOString(), args.label || "Alarm", "alarm"); onEvent?.("changed");
      window.__dlog?.("alarm_kuruldu", { arg: args.time, at: t.toISOString() });
      return { ok: true, id, kurulan: t.toLocaleString("tr-TR") };
    }
    case "play_music": {
      if (!ui.playMusic) return { error: "Müzik hazır değil" };
      try { const r = await ui.playMusic(args.query, args.type || "track"); return r ? { ok: true, caliyor: r } : { error: "Spotify'da bulunamadı" }; }
      catch (e) { return { error: e.message }; }
    }
    case "music_control": try { await ui.musicControl(args.action); return { ok: true }; } catch (e) { return { error: e.message }; }
    case "now_playing": try { return await ui.nowPlaying(); } catch (e) { return { error: e.message }; }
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
        generationConfig: { temperature: 0.7, maxOutputTokens: 800, ...(/gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}) },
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
      const answer = (content.parts || []).map((p) => p.text || "").join("").trim();
      archive.add(text, answer);
      return answer;
    }
    const responses = [];
    for (const c of calls) {
      let out;
      try { out = await runTool(c.functionCall.name, c.functionCall.args || {}, key, model, onEvent); }
      catch (e) { out = { error: e.message }; }
      responses.push({ functionResponse: { name: c.functionCall.name, response: out } });
    }
    contents.push({ role: "user", parts: responses });
  }
  history.set(contents);
  return "Bu biraz karışık oldu efendim, tekrar sorar mısınız?";
}

export const currentModel = () => chooseModel(settings.get().geminiKey);
