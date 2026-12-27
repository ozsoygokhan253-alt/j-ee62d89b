// İngilizce kursu (masaüstündeki "ingilizce-kursu" projesi), Jarvis'in içinde ve PC'siz.
// PC açıkken içerik + ilerleme bir kez iner (sesler cihaza önbelleğe alınır); sonra her şey iPad'de çalışır.
// iPad'deki ilerleme PC açılınca projeye geri yazılır. Yeni dersler ve ödev düzeltmeleri PC'siz, Gemini ile hazırlanır.
// Kişisel veriler (profil, yazdıkların) herkese açık siteye değil, yalnız bu cihaza kaydedilir.
import { pcCommand, pcFileUrl } from "./pc.js";

const K = "jarvis.kurs";
const ARALIK = [1, 3, 7, 16, 35, 90];
const SES_CACHE = "kurs-ses-v1";
const GAPI = "https://generativelanguage.googleapis.com/v1beta";
const MODELS = ["gemini-4-hydrogen", "gemini-4-helium", "gemini-helium", "gemini-3.8-flash", "gemini-3.1-flash-lite"];

const today = () => new Date().toLocaleDateString("sv-SE");   // YYYY-MM-DD (yerel)
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const shuffle = (l) => { const a = [...l]; for (let i = a.length; i > 1;) { const j = (Math.random() * i--) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const KISA = [["won't", "will not"], ["can't", "cannot"], ["n't", " not"], ["'m", " am"], ["'re", " are"], ["'ve", " have"], ["'ll", " will"]];
const sade = (t) => { t = String(t).replace(/[İı]/g, "i").toLowerCase().replace(/[’‘`]/g, "'"); for (const [a, b] of KISA) t = t.replaceAll(a, b); return t.replace(/[.,!?]/g, "").replace(/\s+/g, " ").trim(); };

// ───────── Veri ─────────
const empty = () => ({ plan: [], profil: {}, dersler: {}, bitenler: {}, geri: {}, tekrar: {}, aktif: null, asama: 1, asamalar: [], sonSenk: 0, sesler: {} });
export const data = () => { try { return { ...empty(), ...JSON.parse(localStorage.getItem(K) || "{}") }; } catch { return empty(); } };
const save = (d) => { localStorage.setItem(K, JSON.stringify(d)); window.dispatchEvent(new CustomEvent("jarvis-changed", { detail: K })); onChange?.(); };
let onChange = null;
export const setOnChange = (f) => (onChange = f);
export const ready = () => Object.keys(data().dersler).length > 0;

const lessonNos = (d) => Object.keys(d.dersler).map(Number).sort((a, b) => a - b);
export function nextLesson(d = data()) { return lessonNos(d).map((n) => d.dersler[n]).find((x) => !d.bitenler[x.no]) || null; }
export function dueCards(d = data()) {
  const t = today();
  return Object.entries(d.tekrar).filter(([, v]) => v.sonraki <= t).sort((a, b) => a[1].sonraki.localeCompare(b[1].sonraki)).slice(0, 25).map(([id, v]) => ({ id, ...v }));
}
const weekOf = (d, no) => d.dersler[no]?.hafta || no;

// Jarvis'in sistem talimatına giren kısa özet: "nerede kaldım" hep bilinir
export function summary() {
  const d = data();
  if (!ready()) return "İngilizce kursu: henüz Jarvis'e yüklenmedi (PC açıkken otomatik iner).";
  const s = nextLesson(d), done = Object.keys(d.bitenler).length, due = dueCards(d).length;
  const a = d.aktif && d.dersler[d.aktif.no] ? `Yarım kalan: Ders ${d.aktif.no} (${d.dersler[d.aktif.no].konu}), adım ${d.aktif.a + 1}/${d.dersler[d.aktif.no].adimlar.length}.` : "";
  const last = Object.entries(d.bitenler).sort((x, y) => String(y[1].tarih).localeCompare(String(x[1].tarih)))[0];
  const yanlis = last ? (last[1].yanlislar || []).slice(0, 4).join(" | ") : "";
  return (ov ? "ŞU AN EKRANDA İNGİLİZCE DERS/TEKRAR PENCERESİ AÇIK. " : "") + `İngilizce kursu (sahibinin kendi projesi): seviye ${d.profil.seviye || "?"}, hedef ${d.profil.hedef || "?"}, ${d.asama}. aşama. Biten ders: ${done}. ` +
    (s ? `Sıradaki: Ders ${s.no} "${s.baslik}" (${s.konu}, hafta ${s.hafta}/${d.plan.length}). ` : "Hazır ders kalmadı (yenisi hazırlanabilir). ") + a +
    ` Bugün tekrar bekleyen kart: ${due}. Zayıf noktalar: ${(d.profil.zayif || []).slice(0, 5).join(", ")}.` +
    (last ? ` Son biten ders ${last[0]} (${String(last[1].tarih).slice(0, 10)}); yanlış yaptıkları: ${yanlis || "yok"}.` : "") +
    (d.sonCalisma ? ` Son çalışma: ${new Date(d.sonCalisma).toLocaleString("tr-TR")}.` : "");
}

// ───────── PC ile eşitleme ─────────
let syncing = null;
export function sync({ quiet = true } = {}) {
  syncing ||= (async () => {
    const p = await pcCommand("kurs_paket", {}, 25000);
    if (!p || p.error || !p.dersler) return { error: p?.error || "Bilgisayara ulaşılamadı" };
    const d = data();
    d.plan = d.asama > 1 && d.plan.length ? d.plan : p.plan;
    d.profil = { ...p.profil, ...(d.profil?.jarvis ? d.profil : {}) };
    for (const x of p.dersler) if (!d.dersler[x.no] || d.dersler[x.no].kaynak !== "jarvis" || !d.bitenler[x.no]) d.dersler[x.no] = x;
    for (const [n, v] of Object.entries(p.bitenler || {})) d.bitenler[n] ||= v;
    for (const [n, v] of Object.entries(p.geri || {})) d.geri[n] = v;
    for (const [k, c] of Object.entries(p.tekrar || {})) if (!d.tekrar[k] || String(c.sonraki) > String(d.tekrar[k].sonraki)) d.tekrar[k] = c;
    // iPad'de bitenleri ve kartları projeye geri yaz
    const pcHas = new Set(Object.keys(p.bitenler || {}));
    const yeni = Object.fromEntries(Object.entries(d.bitenler).filter(([n]) => !pcHas.has(n)));
    const k = await pcCommand("kurs_kaydet", { bitenler: yeni, tekrar: d.tekrar }, 25000);
    if (k?.tekrar) d.tekrar = k.tekrar;
    d.sesYolu = p.sesYolu; d.sonSenk = Date.now();
    save(d);
    cacheAudio(d).catch(() => {});
    return { ok: true, ders: Object.keys(d.dersler).length, biten: Object.keys(d.bitenler).length, kart: Object.keys(d.tekrar).length };
  })().finally(() => (syncing = null));
  return syncing;
}
// Ders seslerini cihaza indir (PC kapalıyken de çalsın)
async function cacheAudio(d) {
  if (!("caches" in window) || !d.sesYolu) return;
  const c = await caches.open(SES_CACHE);
  const names = new Set();
  for (const x of Object.values(d.dersler)) for (const v of Object.values(x.sesler || {})) if (v) names.add(String(v).split("/").pop());
  for (const v of Object.values(d.tekrar)) if (v.ses) names.add(String(v.ses).split("/").pop());
  for (const n of names) {
    if (await c.match("/kurs-ses/" + n)) continue;
    const u = await pcFileUrl(d.sesYolu + n); if (!u) return;
    try { const r = await fetch(u); if (r.ok) await c.put("/kurs-ses/" + n, r); } catch {}
  }
}

// ───────── Ses ─────────
let player = null, playUrl = null;
export async function play(text, file) {
  stopAudio();
  if (file && "caches" in window) {
    const r = await (await caches.open(SES_CACHE)).match("/kurs-ses/" + String(file).split("/").pop()).catch(() => null);
    if (r) { playUrl = URL.createObjectURL(await r.blob()); player = new Audio(playUrl); return player.play().catch(() => {}); }
  }
  if (!text || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text); u.lang = "en-US"; u.rate = 0.92;
  const v = speechSynthesis.getVoices().find((x) => /^en[-_]US/i.test(x.lang) && /Samantha|Ava|Allison|Google US/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en[-_]/i.test(x.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
export function stopAudio() { player?.pause(); player = null; if (playUrl) URL.revokeObjectURL(playUrl); playUrl = null; try { speechSynthesis.cancel(); } catch {} }

// ───────── Aralıklı tekrar ─────────
export function review(id, ok) {
  const d = data(), c = d.tekrar[id]; if (!c) return;
  c.kutu = ok ? Math.min((c.kutu || 0) + 1, ARALIK.length - 1) : 0;
  c.sonraki = addDays(ARALIK[c.kutu]);
  d.sonCalisma = Date.now(); save(d);
}
function finishLesson(no, st) {
  const d = data(), D = d.dersler[no];
  d.bitenler[no] = { tarih: new Date().toISOString().slice(0, 19), odev: st.odev, yanlislar: st.yanlislar, dakika: Math.round(st.dakika), kaynak: "jarvis" };
  const yarin = addDays(1);
  for (const a of D.adimlar) {
    for (const [en, tr, cumle] of a.kelimeler || []) d.tekrar[en] ||= { soru: tr, cevap: [en], ornek: cumle, ses: D.sesler?.[en] || null, kutu: 0, sonraki: yarin };
    for (const q of a.sorular || []) if (q.c && st.yanlislar.includes(q.s)) d.tekrar[q.s] ||= { soru: q.s, cevap: q.c, ornek: q.n, ses: null, kutu: 0, sonraki: yarin };
  }
  d.aktif = null; d.sonCalisma = Date.now(); save(d);
  sync().catch(() => {});
  correctHomework(no).catch(() => {});
  if (!nextLesson()) makeLesson().catch(() => {});   // sıradaki ders hazır olsun
}

// ───────── Gemini: ödev düzeltme, yeni ders, yeni aşama (PC'siz) ─────────
const key = () => { try { return JSON.parse(localStorage.getItem("jarvis.settings") || "{}").geminiKey; } catch { return null; } };
async function gemini(prompt, { json = true, models = MODELS } = {}) {
  let err = "";
  for (const m of models) {
    try {
      const r = await fetch(`${GAPI}/models/${m}:generateContent?key=${encodeURIComponent(key())}`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: json ? { responseMimeType: "application/json" } : {} }), signal: AbortSignal.timeout(150000) });
      const j = await r.json();
      const t = j?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      if (r.ok && t) return json ? JSON.parse(t.replace(/^```(?:json)?\s*|\s*```$/g, "")) : t;
      err = j?.error?.message || r.status;
    } catch (e) { err = e.message; }
  }
  throw new Error("Gemini: " + String(err).slice(0, 100));
}
async function correctHomework(no) {
  const d = data(), b = d.bitenler[no]; if (!b?.odev?.trim() || d.geri[no]) return;
  const g = await gemini(`Sen sabırlı bir İngilizce öğretmenisin. Öğrencinin seviyesi ${d.profil.seviye}. Ödev görevi: "${d.dersler[no].adimlar.find((a) => a.tip === "odev")?.gorev || ""}".
Öğrencinin yazdığı metin:\n"""${b.odev}"""\nHataları düzelt. JSON dizi döndür: [["öğrencinin cümlesi", "doğru hali", "kısa Türkçe açıklama"]]. En fazla 8 madde; hatasız cümleleri koyma. Hiç hata yoksa [["${"Harika"}", "Hatasız yazdın.", "Böyle devam."]] döndür.`);
  if (Array.isArray(g)) { const d2 = data(); d2.geri[no] = g.slice(0, 8); save(d2); }
}
let making = null;
export function makeLesson() {
  making ||= (async () => {
    let d = data();
    const nos = lessonNos(d), no = (nos.at(-1) || 0) + 1;
    if (no > d.plan.length * d.asama && d.plan.length) { await newStage(); d = data(); }
    const hafta = ((no - 1) % Math.max(d.plan.length, 1)) + 1, P = d.plan[hafta - 1] || ["Genel tekrar", "Karışık", "Günlük konuşma"];
    const ornek = { ...d.dersler[nos[0]] }; delete ornek.sesler;
    const son = Object.entries(d.bitenler).slice(-3).map(([n, v]) => ({ ders: n, yanlislar: v.yanlislar, odev: (v.odev || "").slice(0, 400), duzeltme: d.geri[n] }));
    const L = await gemini(`Sen deneyimli bir İngilizce öğretmenisin ve Türk bir yetişkine birebir kurs hazırlıyorsun. Bütün açıklamalar Türkçe, örnekler İngilizce.
Öğrenci profili: ${JSON.stringify(d.profil)}
Bu ders: ${no}. ders, ${hafta}. hafta. Başlık konusu: "${P[0]}". Dilbilgisi: "${P[1]}". Ders sonunda yapabileceği: "${P[2]}".
Son derslerdeki hataları ve ödevleri (bunları tekrar ettir, aynı kelimeleri tekrar verme): ${JSON.stringify(son)}
Aşağıdaki ÖRNEK DERSİN birebir aynı JSON şemasını kullan (alan adları, adım tipleri, sıra ve yaklaşık uzunluk aynı olsun; "soru" adımında doğru şık her zaman "o" dizisinin İLK elemanı; "yaz" adımında "c" kabul edilen cevaplar; "kelime" adımında 10 adet [ingilizce, türkçe, örnek cümle]; "dinle" adımında 120-160 kelimelik metin ve 4 soru). "sesler" alanını koyma. "no": ${no}, "hafta": ${hafta}.
ÖRNEK DERS: ${JSON.stringify(ornek)}`);
    if (!L?.adimlar?.length) throw new Error("Ders hazırlanamadı");
    L.no = no; L.hafta = hafta; L.kaynak = "jarvis"; L.sesler = {};
    const d2 = data(); d2.dersler[no] = L; save(d2);
    return L;
  })().finally(() => (making = null));
  return making;
}
export const isMaking = () => !!making;
async function newStage() {
  const d = data();
  const bit = Object.values(d.bitenler);
  const R = await gemini(`Bir Türk yetişkin, iş İngilizcesi için 12 haftalık planı bitirdi. Eski profil: ${JSON.stringify(d.profil)}. Eski plan: ${JSON.stringify(d.plan)}.
Son derslerdeki hatalar: ${JSON.stringify(bit.slice(-6).map((b) => b.yanlislar))}.
Bir sonraki seviye için yeni 12 haftalık plan ve güncel profil üret. JSON: {"plan": [["başlık","dilbilgisi","bu hafta sonunda yapabileceği"], ...12 adet], "profil": {"seviye":"B1 → B2" gibi, "ozet":"...", "hedef":"İş", "sure":"30-45 dakika", "zayif":["..."]}}`);
  if (!R?.plan?.length) throw new Error("Yeni aşama hazırlanamadı");
  d.asamalar.push({ plan: d.plan, profil: d.profil, bitis: new Date().toISOString() });
  d.plan = R.plan; d.profil = { ...R.profil, jarvis: true }; d.asama += 1; save(d);
}

// Konuşma adımında kaydı Gemini dinleyip geri bildirim verir (PC'siz)
async function speakingFeedback(blob, task) {
  const b64 = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(",")[1]); f.readAsDataURL(blob); });
  for (const m of ["gemini-3.8-flash", "gemini-3.1-flash-lite"]) {
    try {
      const r = await fetch(`${GAPI}/models/${m}:generateContent?key=${encodeURIComponent(key())}`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ inlineData: { mimeType: blob.type.split(";")[0] || "audio/mp4", data: b64 } },
          { text: `Bu, İngilizce öğrenen bir Türk'ün konuşma kaydı. Görev: "${task}". Önce söylediğini İngilizce yaz (Transcript:), sonra Türkçe, kısa ve cesaret verici geri bildirim ver: 2-4 dilbilgisi/kelime düzeltmesi (yanlış → doğru), telaffuzda dikkat edeceği 1 şey, ve bir sonraki sefer kullanabileceği 1 doğal cümle. Düz metin, en fazla 120 kelime.` }] }] }) });
      const j = await r.json(); const t = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
      if (t) return t;
    } catch {}
  }
  return "Kaydı değerlendiremedim, internet bağlantısını kontrol edip tekrar dene.";
}

// ───────── Ders oynatıcı (tam ekran) ─────────
let ov = null;
const h = (t, cls, html) => { const e = document.createElement(t); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
function shell(title, pct) {
  ov?.remove(); ov = h("div", "", ""); ov.id = "kursov";
  ov.innerHTML = `<header><span class="kw">${esc(title)}</span><div class="kbar"><i style="width:${pct}%"></i></div><button class="kx">Kapat</button></header><main class="km"></main>`;
  ov.querySelector(".kx").onclick = closePlayer;
  document.body.appendChild(ov);
  return ov.querySelector(".km");
}
export function closePlayer() { stopAudio(); ov?.remove(); ov = null; onChange?.(); }
export const playerOpen = () => !!ov;
const btn = (t, f, cls = "kgo") => { const b = h("button", cls, esc(t)); b.onclick = f; return b; };
const line = (en, tr, file) => { const r = h("div", "kex"); const b = btn("▶", () => play(en, file), "kplay"); r.append(b, h("b", "", esc(en)), h("span", "soft", esc(tr))); return r; };
function feedback(m, ok, note, right, next) {
  const f = h("div", "knote " + (ok ? "ok" : "no"), `<b>${ok ? "Doğru" : right ? "Doğrusu: " + esc(right) : "Yanlış"}</b>${note ? `<p>${esc(note)}</p>` : ""}`);
  const b = btn("Devam", next); m.append(f, b); b.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function choice(m, q, extra, next) {
  m.replaceChildren(...extra, h("h2", "", esc(q.s)));
  const o = shuffle(q.o), box = h("div", "kopts");
  o.forEach((t) => { const b = btn(t, () => { box.querySelectorAll("button").forEach((x) => { x.disabled = true; if (x.textContent === q.o[0]) x.classList.add("ok"); }); const ok = t === q.o[0]; if (!ok) b.classList.add("no"); feedback(m, ok, q.n, q.o[0], () => next(ok)); }, "kopt"); box.append(b); });
  m.append(box);
}
function written(m, q, extra, next) {
  m.replaceChildren(...extra, h("h2", "", esc(q.s)));
  const i = h("input", "kin"); i.autocomplete = "off"; i.spellcheck = false; i.setAttribute("autocapitalize", "off"); i.setAttribute("autocorrect", "off");
  const k = btn("Kontrol et", () => { if (!i.value.trim() && !k.dataset.bos) { k.dataset.bos = 1; k.textContent = "Bilmiyorum, göster"; return; }
    i.disabled = true; k.remove(); const ok = q.c.some((c) => sade(c) === sade(i.value)); i.classList.add(ok ? "ok" : "no"); if (q.ses !== undefined) play(q.c[0], q.ses); feedback(m, ok, q.n, q.c[0], () => next(ok)); });
  i.oninput = () => { delete k.dataset.bos; k.textContent = "Kontrol et"; };
  i.onkeydown = (e) => { if (e.key === "Enter") k.click(); };
  m.append(i, k); setTimeout(() => i.focus(), 50);
}
export function startReview() {
  const cards = dueCards(); let n = 0, ok = 0;
  if (!cards.length) { const m = shell("Tekrar", 100); m.append(h("h1", "", "Bugün tekrar yok"), h("p", "", "Bütün kartların güncel. Yarın yeni kartlar gelecek."), btn("Kapat", closePlayer)); return; }
  const step = () => {
    if (n >= cards.length) { const m = shell("Tekrar", 100); m.append(h("h1", "", "Tekrar bitti"), h("p", "", `${cards.length} karttan ${ok} tanesini bildin. Bilemediklerin yarın yine gelecek.`), btn("Kapat", closePlayer)); return; }
    const c = cards[n], m = shell(`Tekrar ${n + 1}/${cards.length}`, (100 * n) / cards.length);
    written(m, { s: c.soru, c: c.cevap, n: c.ornek, ses: c.ses }, [h("p", "soft", "İngilizcesini yaz")], (r) => { review(c.id, r); ok += r; n++; step(); });
  };
  step();
}
export function startLesson(no) {
  const d = data(); no = no || d.aktif?.no || nextLesson(d)?.no;
  const D = d.dersler[no]; if (!D) return false;
  let S = d.aktif?.no === no ? { ...d.aktif } : { no, a: 0, yanlislar: [], odev: "", dakika: 0 };
  let t0 = Date.now();
  const keep = () => { S.dakika += (Date.now() - t0) / 6e4; t0 = Date.now(); const x = data(); x.aktif = S; x.sonCalisma = Date.now(); localStorage.setItem(K, JSON.stringify(x)); };
  const next = () => { stopAudio(); S.a++; keep(); step(); };
  const sf = (en) => D.sesler?.[en];
  const qs = (list, fn, extra, done, m) => { const q = list.map((x) => ({ x, first: true })); let n = 0; const go = () => { if (n >= q.length) return done(); const c = q[n]; fn(m, c.x, [...extra(), c.first ? null : h("p", "soft", "Bunu bir daha deneyelim")].filter(Boolean), (ok) => { if (!ok && c.first) { if (!S.yanlislar.includes(c.x.s)) S.yanlislar.push(c.x.s); q.push({ x: c.x, first: false }); } n++; go(); }); }; go(); };
  const T = {
    anlat: (a, m) => { m.append(h("h1", "", esc(a.baslik)), ...a.metin.map((x) => h("p", "", esc(x))), ...(a.ornek || []).map(([e, t]) => line(e, t, sf(e))), h("p", "soft", "Her cümleyi dinle, sonra sesli tekrar et."), btn("Devam", next)); },
    soru: (a, m) => qs(a.sorular, choice, () => [h("p", "soft", esc(a.baslik))], next, m),
    yaz: (a, m) => qs(a.sorular, written, () => [h("p", "soft", esc(a.baslik))], next, m),
    kelime: (a, m) => { let n = 0; const go = () => { if (n >= a.kelimeler.length) return qs(shuffle(a.kelimeler).map(([e, t, c]) => ({ s: t, c: [e], n: c, ses: sf(e) })), written, () => [h("p", "soft", "İngilizcesini yaz")], next, m);
      const [e, t, c] = a.kelimeler[n]; m.replaceChildren(h("p", "soft", `${esc(a.baslik)}, ${n + 1}/${a.kelimeler.length}`), line(e, t, sf(e)), line(c, "Örnek cümle", sf(c)), btn("Sıradaki", () => { n++; go(); })); play(e, sf(e)); }; go(); },
    dinle: (a, m) => { const pl = () => btn("▶ Kaydı dinle", () => play(a.metin, sf(a.metin) || a.ses), "kplay wide");
      m.append(h("h1", "", esc(a.baslik)), h("p", "", "Önce metne bakmadan dinle. İstediğin kadar tekrar edebilirsin."), pl(), btn("Sorulara geç", () => qs(a.sorular, choice, () => [pl()], () => { stopAudio(); m.replaceChildren(h("h2", "", "Şimdi metinle birlikte dinle"), h("p", "", "Okurken sesle aynı anda sen de sesli oku."), pl(), h("div", "ktext", esc(a.metin)), btn("Devam", next)); }, m))); },
    konus: (a, m) => {
      const out = h("div", "ktext soft", ""), b = btn("● Kaydı başlat", null), jv = btn("Jarvis'le konuşarak çalış", () => { closePlayer(); window.__startLive?.(`[Ders] Sahibinle İngilizce konuşma pratiği yap. Görev: ${a.gorev} İpuçları: ${(a.ipucu || []).join(" / ")}. Sen İngilizce soru sor, o cevaplasın; her cevabından sonra hatası varsa kısaca Türkçe düzelt ve doğru cümleyi İngilizce söylet. 4-5 tur sonra bitir ve "derse dönmek için İngilizce ekranındaki Devam'a bas" de.`); }, "kgo ghost");
      let rec = null, timer;
      b.onclick = async () => {
        if (rec?.state === "recording") return rec.stop();
        let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { out.textContent = "Mikrofona ulaşılamadı. Jarvis'le konuşarak çalışmayı dene."; return; }
        const parts = []; rec = new MediaRecorder(st); rec.ondataavailable = (e) => parts.push(e.data);
        rec.onstop = async () => { clearInterval(timer); st.getTracks().forEach((t) => t.stop()); b.textContent = "● Yeniden kaydet"; out.textContent = "Dinliyorum, değerlendiriyorum…"; out.textContent = await speakingFeedback(new Blob(parts, { type: rec.mimeType }), a.gorev); };
        rec.start(); const t = Date.now(); b.textContent = "■ Kaydı bitir"; timer = setInterval(() => { const s = Math.round((Date.now() - t) / 1000); out.textContent = `Kaydediliyor: ${s} sn`; if (s >= 120) rec.stop(); }, 500);
      };
      m.append(h("h1", "", esc(a.baslik)), h("p", "", esc(a.gorev)), h("div", "ktext", (a.ipucu || []).map((x) => `<div>${esc(x)}</div>`).join("")), b, jv, out, btn("Devam", () => { if (rec?.state === "recording") rec.stop(); next(); }, "kgo ghost"));
    },
    odev: (a, m) => {
      const n = h("p", "soft", ""), y = h("textarea", "kta"); y.value = S.odev; y.spellcheck = false; y.lang = "en";
      const cnt = () => (n.textContent = `${S.odev.trim() ? S.odev.trim().split(/\s+/).length : 0} kelime`); cnt();
      y.oninput = () => { S.odev = y.value; keep(); cnt(); };
      m.append(h("h1", "", esc(a.baslik)), h("p", "", esc(a.gorev)), y, n, btn("Dersi bitir", () => { if (!S.odev.trim()) { n.textContent = "Önce ödevini yaz. Kısa da olsa olur."; return y.focus(); } keep(); finishLesson(no, S); const mm = shell("Ders bitti", 100); mm.append(h("h1", "", "Tebrikler, ders bitti"), h("p", "", "Ödevini düzeltiyorum; düzeltmeler İngilizce ekranında görünecek. Kelimeler yarından itibaren tekrar kartı olarak gelecek."), btn("Kapat", closePlayer)); }));
    },
  };
  const step = () => {
    const a = D.adimlar[S.a];
    if (!a) { closePlayer(); return; }
    const m = shell(`Ders ${no} · adım ${S.a + 1}/${D.adimlar.length}`, (100 * S.a) / D.adimlar.length);
    (T[a.tip] || ((x, mm) => mm.append(h("p", "", "Bu adım tipi desteklenmiyor."), btn("Devam", next))))(a, m);
  };
  keep(); step();
  return true;
}
