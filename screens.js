import { leagueTable, football } from "./brain.js";
// Ekranlar: ana HUD + futbol, haber, hava, piyasa, hafıza, müzik (Spotify), fotoğraf çerçevesi, gece saati.
// Kaydırarak ya da Jarvis'e söyleyerek (show_screen) geçilir; geçişte tek bir "tarama" animasyonu oynar.
import { settings, notes, reminders, todo } from "./store.js";
import * as spotify from "./spotify.js";
import * as yt from "./yt.js";
import * as kurs from "./kurs.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
const jina = (u) => fetch(`https://r.jina.ai/${u}`, { headers: { Accept: "text/plain" } }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))));
const tl = (v, d = 2) => v.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDay = (d, o) => d.toLocaleString("tr-TR", o);

export const SCREENS = [
  { id: "home", title: "Jarvis" }, { id: "futbol", title: "Futbol" }, { id: "haber", title: "Haberler" },
  { id: "hava", title: "Hava" }, { id: "piyasa", title: "Piyasa" }, { id: "ingilizce", title: "İngilizce" }, { id: "hafiza", title: "Hafıza" },
  { id: "muzik", title: "Müzik" }, { id: "foto", title: "Çerçeve" }, { id: "gece", title: "Gece" },
];
const loaders = {}, lastLoad = {};
let current = 0, idleTimer = null;

// ───────── Geçişler ─────────
export const currentScreen = () => SCREENS[current].id;

export function go(idOrIndex, { auto = false } = {}) {
  const i = typeof idOrIndex === "number" ? idOrIndex : SCREENS.findIndex((s) => s.id === idOrIndex);
  if (i < 0 || i >= SCREENS.length) return false;
  const prev = current;
  current = i;
  $("deck").scrollLeft = 0; $("deck").scrollTop = 0;
  $("track").style.transform = `translate3d(${-i * 100}vw,0,0)`;
  document.querySelectorAll(".screen").forEach((el, k) => {
    el.classList.toggle("active", k === i);
    if (k === i && prev !== i) { el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }
  });
  document.querySelectorAll("#dots i").forEach((d, k) => d.classList.toggle("on", k === i));
  document.body.dataset.screen = SCREENS[i].id;
  const id = SCREENS[i].id, L = loaders[id];
  if (L && Date.now() - (lastLoad[id] || 0) > (id === "muzik" ? 0 : 5 * 60000)) { lastLoad[id] = Date.now(); L().catch((e) => console.warn(id, e)); }
  if (!auto) armIdle();
  return true;
}

// Dokunulmazsa ana ekrana (gece ise gece saatine) dön. Çerçeve, müzik ve gece ekranları kalıcı.
export function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (["foto", "gece", "muzik"].includes(currentScreen())) return;
    go(isNight() ? "gece" : "home", { auto: true });
  }, 3 * 60000);
}
export function isNight() { const h = new Date().getHours(); return !!settings.get().nightDim && (h >= 23 || h < 7); }

function buildDeck() {
  const dots = $("dots");
  dots.innerHTML = SCREENS.map((s) => `<i title="${s.title}"></i>`).join("");
  dots.querySelectorAll("i").forEach((d, k) => d.addEventListener("click", () => go(k)));
  const deck = $("deck");
  let x0 = null, y0 = 0, t0 = 0;
  deck.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  deck.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 800) go(Math.max(0, Math.min(SCREENS.length - 1, current + (dx < 0 ? 1 : -1))));
  }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input,select,textarea")) return;
    if (e.key === "ArrowRight") go(Math.min(SCREENS.length - 1, current + 1));
    if (e.key === "ArrowLeft") go(Math.max(0, current - 1));
  });
  document.addEventListener("pointerdown", armIdle, { passive: true });
}

// ───────── Çizgi ikonlar (hava) ─────────
const SV = (b) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;
const CLOUD = '<path d="M14 34h21a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0 0 13z"/>';
export function wxIcon(c) {
  if (c === 0) return SV('<circle cx="24" cy="24" r="8"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = (a * Math.PI) / 180; return `<path d="M${24 + Math.cos(r) * 13} ${24 + Math.sin(r) * 13}L${24 + Math.cos(r) * 17} ${24 + Math.sin(r) * 17}"/>`; }).join(""));
  if (c <= 2) return SV('<circle cx="17" cy="17" r="6"/><path d="M17 6v2M6 17h2M9.2 9.2l1.4 1.4M24.8 9.2l-1.4 1.4"/><path d="M18 38h17a7 7 0 0 0 0-14 9.5 9.5 0 0 0-17 3 5.5 5.5 0 0 0 0 11z"/>');
  if (c === 3) return SV(CLOUD);
  if (c <= 48) return SV('<path d="M8 20h32M5 27h38M10 34h28"/>');
  if (c <= 67 || (c >= 80 && c <= 82)) return SV('<path d="M14 28h21a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0 0 13z"/><path d="M16 34l-2 6M24 34l-2 6M32 34l-2 6"/>');
  if (c <= 77 || c === 85 || c === 86) return SV('<path d="M14 28h21a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0 0 13z"/><path d="M16 36v4M14 38h4M26 36v4M24 38h4"/>');
  return SV('<path d="M14 28h21a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0 0 13z"/><path d="M25 30l-4 7h6l-4 7"/>');
}
const WMO_TXT = { 0: "Açık", 1: "Az bulutlu", 2: "Parçalı bulutlu", 3: "Kapalı", 45: "Sisli", 48: "Sisli", 51: "Çisenti", 53: "Çisenti", 55: "Çisenti", 61: "Hafif yağmurlu", 63: "Yağmurlu", 65: "Kuvvetli yağmur", 71: "Hafif karlı", 73: "Karlı", 75: "Yoğun kar", 80: "Sağanak", 81: "Sağanak", 82: "Şiddetli sağanak", 95: "Gök gürültülü" };

// ───────── Futbol ─────────
const TSDB = "https://www.thesportsdb.com/api/v1/json/123";
let teamCache = null;
const matchTime = (e) => { const s = e.strTimestamp; if (s) return new Date(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z"); return new Date(`${e.dateEvent}T${e.strTime || "00:00:00"}Z`); };
loaders.futbol = async () => {
  const el = $("s-futbol").querySelector(".content");
  const name = settings.get().team || "Galatasaray";
  const r = await football(name).catch(() => null);
  if (!r?.son_maclar) { el.innerHTML = `<p class="empty">“${esc(name)}” adında bir takım bulamadım. Ayarlardan takım adını değiştir.</p>`; return; }
  const me = normTeam(r.takim);
  const nx = r.canli?.[0] || r.siradaki_maclar?.[0];
  $("s-futbol").querySelector(".meta").textContent = nx?.turnuva || r.son_maclar?.[0]?.turnuva || "";
  const logo = (x) => (x?.logo ? `<img src="${esc(x.logo)}" alt="" onerror="this.remove()">` : "");
  let nextHtml = `<p class="empty">Takvimde yaklaşan maç yok.</p>`;
  if (nx) {
    const ms = new Date(nx.iso) - Date.now(), d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
    const [cd, cdu] = nx.canli_mi ? [`${nx.ev.skor ?? 0}–${nx.dep.skor ?? 0}`, `canlı · ${esc(nx.dakika || "")}`]
      : ms <= 0 ? ["Şimdi", "maç başlıyor"] : d > 0 ? [`${d}g ${h}s`, "maça kalan"] : [`${h}:${String(m).padStart(2, "0")}`, "saat kaldı"];
    nextHtml = `<div class="fx-next">
      <div class="fx-team">${logo(nx.ev)}<div class="n">${esc(nx.ev?.ad || "")}</div></div>
      <div class="fx-mid"><div class="cd">${cd}</div><div class="cdu">${cdu}</div><div class="when">${esc(nx.tarih_tr)}</div></div>
      <div class="fx-team away">${logo(nx.dep)}<div class="n">${esc(nx.dep?.ad || "")}</div></div>
    </div>`;
  }
  const res = (e) => {
    const home = normTeam(e.ev?.ad) === me, gf = +(home ? e.ev?.skor : e.dep?.skor), ga = +(home ? e.dep?.skor : e.ev?.skor);
    const k = gf > ga ? "G" : gf < ga ? "M" : "B";
    return `<div class="item"><span class="res ${k}">${k}</span><span>${esc(e.ev?.ad || "")} <span class="score">${e.ev?.skor ?? "–"}–${e.dep?.skor ?? "–"}</span> ${esc(e.dep?.ad || "")}</span><small>${esc(e.tarih_tr.split(" ").slice(0, 2).join(" "))}</small></div>`;
  };
  // Puan durumu: takımın çevresindeki 7 sıra
  const full = await leagueTable(r.lig).then((d) => d.gruplar?.[0]?.tablo || []).catch(() => []);
  const i = Math.max(0, full.findIndex((x) => normTeam(x.takim) === me));
  const from = Math.max(0, Math.min(i - 3, full.length - 7));
  const table = full.slice(from, from + 7);
  el.innerHTML = `${nextHtml}
    <div class="two">
      <div><p class="lbl">Son maçlar</p><div class="list">${(r.son_maclar || []).map(res).join("") || '<p class="empty">Veri yok.</p>'}</div></div>
      ${table.length ? `<div><p class="lbl">Puan durumu</p><div class="list">${table.map((x) => `<div class="item ${normTeam(x.takim) === me ? "me" : ""}"><span class="res">${x.sira}</span><span>${esc(x.takim)}</span><small>${x.puan} puan, ${x.oynanan} maç</small></div>`).join("")}</div></div>` : ""}
    </div>`;
};
const normTeam = (x) => String(x || "").toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

// ───────── Haberler: öne çıkan + başlık listesi, 10 sn'de bir sıradaki ─────────
let newsTimer = null, newsIdx = 0, newsItems = [];
function showNews(i) {
  const f = $("s-haber").querySelector(".feat"); if (!f || !newsItems.length) return;
  newsIdx = (i + newsItems.length) % newsItems.length;
  const n = newsItems[newsIdx];
  f.classList.add("swap");
  setTimeout(() => {
    f.querySelector(".img").style.backgroundImage = n.img ? `url("${n.img}")` : "none";
    f.querySelector(".cat").textContent = n.cat;
    f.querySelector("h2").textContent = n.title;
    f.querySelector("p").textContent = n.desc;
    f.classList.remove("swap");
  }, 450);
  $("s-haber").querySelectorAll(".hl").forEach((b, k) => b.classList.toggle("on", k === newsIdx));
  // Sadece başlık listesini kaydır (scrollIntoView ekran destesini de kaydırıyordu)
  const box = $("s-haber").querySelector(".headlines"), on = box?.querySelector(".hl.on");
  if (box && on) { const top = on.offsetTop - box.offsetTop; if (top < box.scrollTop || top + on.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTo({ top: Math.max(0, top - 20), behavior: "smooth" }); }
}
loaders.haber = async () => {
  const el = $("s-haber").querySelector(".content");
  const parse = (txt, cat) => txt.replace(/^[\s\S]*?Markdown Content:\s*/, "").split(/\n(?=### \[)/).map((b) => {
    const m = b.match(/### \[([^\]]+)\]\(([^)]+)\)/); if (!m) return null;
    return { title: m[1], url: m[2], img: b.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1], cat,
      desc: b.replace(/### \[[^\]]+\]\([^)]+\)/, "").replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[[^\]]*\]\([^)]+\)/g, "").trim().slice(0, 260) };
  }).filter(Boolean);
  const [g, s] = await Promise.allSettled([jina("https://www.trthaber.com/manset_articles.rss"), jina("https://www.trthaber.com/spor_articles.rss")]);
  const G = g.status === "fulfilled" ? parse(g.value, "Gündem").slice(0, 9) : [], S = s.status === "fulfilled" ? parse(s.value, "Spor").slice(0, 6) : [];
  newsItems = [];
  for (let i = 0; i < Math.max(G.length, S.length); i++) { if (G[i]) newsItems.push(G[i]); if (i % 2 === 1 && S[i >> 1]) newsItems.push(S[i >> 1]); }
  if (!newsItems.length) { el.innerHTML = '<p class="empty">Haberler şu an alınamıyor. Birkaç dakika sonra kendiliğinden tekrar denenecek.</p>'; lastLoad.haber = 0; return; }
  $("s-haber").querySelector(".meta").textContent = "TRT Haber";
  el.innerHTML = `<div class="news">
    <div class="feat"><div class="img"></div><div class="cat"></div><h2></h2><p></p></div>
    <div class="headlines">${newsItems.map((n, i) => `<button class="hl" data-i="${i}"><span class="c">${n.cat}</span>${esc(n.title)}</button>`).join("")}</div>
  </div>`;
  el.querySelectorAll(".hl").forEach((b) => b.addEventListener("click", () => { showNews(+b.dataset.i); restartNews(); }));
  showNews(0); restartNews();
};
function restartNews() { clearInterval(newsTimer); newsTimer = setInterval(() => currentScreen() === "haber" && showNews(newsIdx + 1), 10000); }
export const currentNews = () => newsItems[newsIdx] || null;

// ───────── Hava ─────────
loaders.hava = async () => {
  const el = $("s-hava").querySelector(".content");
  const city = settings.get().city || "İstanbul";
  const g = (await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`)).results?.[0];
  if (!g) { el.innerHTML = `<p class="empty">“${esc(city)}” şehrini bulamadım. Ayarlardan şehri değiştir.</p>`; return; }
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=7`);
  $("s-hava").querySelector(".meta").textContent = g.name;
  const now = Date.now();
  const hi = Math.max(0, w.hourly.time.findIndex((t) => new Date(t).getTime() >= now - 36e5));
  const hrs = w.hourly.time.slice(hi, hi + 25).map((t, k) => ({ t, temp: w.hourly.temperature_2m[hi + k], p: w.hourly.precipitation_probability[hi + k] || 0 }));
  const W = 1000, H = 190, top = 26, bot = 30;
  const mn = Math.min(...hrs.map((h) => h.temp)), mx = Math.max(...hrs.map((h) => h.temp)), span = Math.max(4, mx - mn);
  const X = (k) => (k * W) / (hrs.length - 1), Y = (v) => top + ((mx + span * 0.15 - v) * (H - top - bot)) / (span * 1.3);
  const pts = hrs.map((h, k) => [X(k), Y(h.temp)]);
  let d = `M${pts[0][0]},${pts[0][1]}`;   // yumuşak eğri
  for (let k = 1; k < pts.length; k++) { const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], cx = (x0 + x1) / 2; d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
  const iMax = hrs.reduce((b, h, k) => (h.temp > hrs[b].temp ? k : b), 0), iMin = hrs.reduce((b, h, k) => (h.temp < hrs[b].temp ? k : b), 0);
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" preserveAspectRatio="none">
    <defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fd3e6" stop-opacity=".18"/><stop offset="1" stop-color="#7fd3e6" stop-opacity="0"/></linearGradient></defs>
    <line class="axis" x1="0" x2="${W}" y1="${H - bot}" y2="${H - bot}"/>
    ${hrs.map((h, k) => (h.p > 5 ? `<rect class="rain" x="${X(k) - 7}" y="${H - bot - h.p * 0.6}" width="14" height="${h.p * 0.6}"/>` : "")).join("")}
    <path class="tarea" d="${d} L${W},${H - bot} L0,${H - bot} Z"/>
    <path class="tline" d="${d}"/>
    <line class="now" x1="${X(1)}" x2="${X(1)}" y1="${top - 10}" y2="${H - bot}"/>
    ${[iMax, iMin].filter((v, i, a) => a.indexOf(v) === i).map((k) => `<text class="tl" x="${Math.min(W - 20, Math.max(20, X(k)))}" y="${Y(hrs[k].temp) - 12}">${Math.round(hrs[k].temp)}°</text>`).join("")}
    ${hrs.map((h, k) => (k % 3 === 1 ? `<text class="hl2" x="${X(k)}" y="${H - 8}">${k === 1 ? "şimdi" : String(new Date(h.t).getHours()).padStart(2, "0")}</text>` : "")).join("")}
  </svg>`;
  const c = w.current, dd = w.daily;
  el.innerHTML = `
    <div class="wx-top">
      <div class="num">${Math.round(c.temperature_2m)}<span class="deg">°</span></div>
      ${wxIcon(c.weather_code)}
      <div><div class="desc">${WMO_TXT[c.weather_code] ?? ""}, hissedilen ${Math.round(c.apparent_temperature)}°</div>
        <div class="sub">Nem %${c.relative_humidity_2m}, rüzgâr ${Math.round(c.wind_speed_10m)} km/s<br>Gün doğumu ${dd.sunrise[0].slice(11)}, batımı ${dd.sunset[0].slice(11)}</div></div>
    </div>
    <p class="lbl">Önümüzdeki 24 saat, sıcaklık ve yağış ihtimali</p>
    ${svg}
    <div class="days">${dd.time.map((t, k) => `<div class="day"><span>${k === 0 ? "Bugün" : fmtDay(new Date(t), { weekday: "short" })}</span>${wxIcon(dd.weather_code[k])}<span class="hi">${Math.round(dd.temperature_2m_max[k])}° <span class="lo">${Math.round(dd.temperature_2m_min[k])}°</span></span><span class="p">${dd.precipitation_probability_max[k] ? `yağış %${dd.precipitation_probability_max[k]}` : "&nbsp;"}</span></div>`).join("")}</div>`;
};

// ───────── Piyasa: değer + 30 günlük iz ─────────
const spark = (arr) => {
  if (!arr || arr.length < 2) return "";
  const mn = Math.min(...arr), mx = Math.max(...arr), r = mx - mn || 1;
  return `<svg viewBox="0 0 200 46" preserveAspectRatio="none"><path d="${arr.map((v, i) => `${i ? "L" : "M"}${((i * 200) / (arr.length - 1)).toFixed(1)},${(4 + ((mx - v) * 38) / r).toFixed(1)}`).join(" ")}"/></svg>`;
};
loaders.piyasa = async () => {
  const el = $("s-piyasa").querySelector(".content");
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const cgChart = (id) => getJSON(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=30&interval=daily`).then((j) => j.prices.map((p) => p[1])).catch(() => null);
  const [series, cg, btcS, ethS, goldS] = await Promise.all([
    getJSON(`https://api.frankfurter.dev/v1/${day(32)}..?base=TRY&symbols=USD,EUR,GBP`).catch(() => null),
    getJSON("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether-gold&vs_currencies=try,usd&include_24hr_change=true").catch(() => null),
    cgChart("bitcoin"), cgChart("ethereum"), cgChart("tether-gold"),
  ]);
  const tiles = [];
  const tile = (name, val, ch, arr, sub) => {
    const dir = ch == null ? "" : ch > 0.005 ? "up" : ch < -0.005 ? "down" : "";
    tiles.push(`<div class="mkt ${dir}"><div class="name">${name}</div><div class="v num">${val}</div><div class="ch">${ch == null ? sub || "" : `${ch >= 0 ? "+" : "−"}%${tl(Math.abs(ch))} ${sub || ""}`}</div>${spark(arr)}</div>`);
  };
  if (series?.rates) {
    const days = Object.keys(series.rates).sort();
    for (const [code, name] of [["USD", "Dolar"], ["EUR", "Euro"], ["GBP", "Sterlin"]]) {
      const arr = days.map((d) => 1 / series.rates[d][code]);
      const v = arr.at(-1), p = arr.at(-2);
      tile(name, `₺${tl(v)}`, p ? ((v - p) / p) * 100 : null, arr, "dünden");
    }
  }
  if (cg?.["tether-gold"]) tile("Gram altın", `₺${tl(cg["tether-gold"].try / 31.1035, 0)}`, cg["tether-gold"].try_24h_change, goldS, "24 saat");
  if (cg?.bitcoin) tile("Bitcoin", `$${tl(cg.bitcoin.usd, 0)}`, cg.bitcoin.usd_24h_change, btcS, "24 saat");
  if (cg?.ethereum) tile("Ethereum", `$${tl(cg.ethereum.usd, 0)}`, cg.ethereum.usd_24h_change, ethS, "24 saat");
  $("s-piyasa").querySelector(".meta").textContent = `${new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} itibarıyla`;
  el.innerHTML = tiles.length
    ? `<div class="mkts">${tiles.join("")}</div><p class="foot">Çizgiler son 30 günü gösterir. Kurlar Avrupa Merkez Bankası, altın ve kripto CoinGecko verisidir. Gram altın ons fiyatından hesaplanır.</p>`
    : '<p class="empty">Piyasa verisi şu an alınamıyor.</p>';
};

// ───────── Hafıza ve ajanda ─────────
export function renderMemory() {
  const el = $("s-hafiza")?.querySelector(".content"); if (!el) return;
  const ns = notes.all(), rs = reminders.all(), td = todo.all();
  el.innerHTML = `
    ${td.length ? `<div><p class="lbl">Liste</p><div class="list">${td.map((t, i) => `<div class="item"><span class="res">○</span><span>${esc(t.text)}</span><button class="x" data-todo="${i}" aria-label="Tamamlandı">✓</button></div>`).join("")}</div></div>` : ""}
    <div><p class="lbl">Senin hakkında bildiklerim</p>
      ${ns.length ? `<div class="list">${ns.map((n, i) => ({ n, i })).reverse().map(({ n, i }) => `<div class="item"><span></span><span>${esc(n.text)}</span><button class="x" data-note="${i}" aria-label="Sil">×</button></div>`).join("")}</div>`
        : '<p class="empty">Henüz bir şey kaydetmedim. “Jarvis, şunu unutma” diyerek bana bir şey öğretebilirsin.</p>'}</div>
    <div><p class="lbl">Alarmlar ve hatırlatmalar</p>
      ${rs.length ? `<div class="list">${rs.map((r) => `<div class="item"><span class="res" style="color:var(--${r.kind === "reminder" ? "glass" : "signal"})">${r.kind === "alarm" ? "A" : r.kind === "timer" ? "Z" : r.kind === "device" ? "C" : "H"}</span><span>${esc(r.text)}<br><small>${fmtDay(new Date(r.at), { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}${r.repeat ? " · " + repLabel(r.repeat) : ""}</small></span><button class="x" data-rem="${r.id}" aria-label="Sil">×</button></div>`).join("")}</div>`
        : '<p class="empty">Kurulu alarm yok. “Jarvis, yarın yedide beni uyandır” de.</p>'}</div>`;
  el.querySelectorAll("[data-todo]").forEach((b) => b.addEventListener("click", () => { todo.remove(b.dataset.todo); renderMemory(); }));
  el.querySelectorAll("[data-note]").forEach((b) => b.addEventListener("click", () => { notes.remove(+b.dataset.note); renderMemory(); }));
  el.querySelectorAll("[data-rem]").forEach((b) => b.addEventListener("click", () => { reminders.remove(b.dataset.rem); renderMemory(); window.dispatchEvent(new Event("jarvis-reminders")); }));
}
loaders.hafiza = async () => renderMemory();

// ───────── İngilizce kursu ─────────
export function renderKurs() {
  const el = document.querySelector("#s-ingilizce .content"); if (!el) return;
  const d = kurs.data();
  if (!kurs.ready()) { el.innerHTML = `<div class="kempty"><p>İngilizce kursun bilgisayardan bir kez indirilecek.</p><p class="muted">Bilgisayar açıkken bu ekran kendiliğinden dolar; sonra PC'siz çalışır.</p><button class="kgo" id="kSync">Şimdi indir</button></div>`;
    $("kSync").onclick = async (e) => { e.target.textContent = "İndiriliyor…"; const r = await kurs.sync(); e.target.textContent = r.ok ? "Tamam" : "Bilgisayara ulaşılamadı"; renderKurs(); }; return; }
  const nx = kurs.nextLesson(d), due = kurs.dueCards(d).length, done = Object.keys(d.bitenler).length;
  const total = Math.max(d.plan.length, 1), curWeek = nx ? ((nx.hafta - 1) % total) + 1 : total;
  const pct = Math.round((Math.min(done, total * d.asama) - total * (d.asama - 1)) / total * 100);
  const act = d.aktif && d.dersler[d.aktif.no];
  const lastNo = Object.keys(d.geri).map(Number).sort((a, b) => b - a)[0];
  const R = 46, C = 2 * Math.PI * R;
  el.innerHTML = `<div class="kgrid">
    <div class="kmain">
      <div class="klevel"><span>${esc(d.profil.seviye || "")}</span><span class="muted">${d.asama}. aşama · ${esc(d.profil.hedef || "")}</span></div>
      <div class="khero">
        <svg class="kring" viewBox="0 0 110 110"><circle cx="55" cy="55" r="${R}" class="trk"/><circle cx="55" cy="55" r="${R}" class="val" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.max(0, pct) / 100)}"/><text x="55" y="52">${Math.max(0, pct)}%</text><text x="55" y="70" class="sm">${curWeek}/${total} hafta</text></svg>
        <div>
          ${nx ? `<p class="kk">${act ? "Kaldığın yer" : "Sıradaki ders"} · Ders ${nx.no}</p><h2>${esc(nx.baslik)}</h2><p class="muted">${esc(nx.konu)} · yaklaşık ${nx.sure || 40} dk${act ? ` · adım ${d.aktif.a + 1}/${act.adimlar.length}` : ""}</p>`
              : `<p class="kk">Hazır ders yok</p><h2>${kurs.isMaking() ? "Yeni ders hazırlanıyor…" : "Sıradaki dersi hazırlayalım"}</h2><p class="muted">Ders, hatalarına göre kişisel hazırlanır (yaklaşık 1 dakika).</p>`}
          <div class="kbtns">
            ${nx ? `<button class="kgo" id="kStart">${act ? "Devam et" : "Derse başla"}</button>` : `<button class="kgo" id="kMake" ${kurs.isMaking() ? "disabled" : ""}>Yeni ders hazırla</button>`}
            <button class="kgo ghost" id="kRev">Tekrar${due ? ` · ${due} kart` : ""}</button>
          </div>
        </div>
      </div>
      ${lastNo ? `<h3>Ders ${lastNo} · düzeltmelerin</h3><div class="kfix">${d.geri[lastNo].slice(0, 3).map(([a, b, c]) => `<div><s>${esc(a)}</s><b>${esc(b)}</b><span class="muted">${esc(c)}</span></div>`).join("")}</div>`
               : `<h3>Zayıf noktaların</h3><div class="kchips">${(d.profil.zayif || []).slice(0, 6).map((z) => `<span>${esc(z)}</span>`).join("")}</div>`}
    </div>
    <ol class="kplan">${d.plan.map(([a, b], i) => { const w = i + 1, st = w < curWeek || (!nx && w <= curWeek) ? "done" : w === curWeek ? "now" : ""; return `<li class="${st}"><i></i><div><b>${w}. ${esc(a)}</b><span>${esc(b)}</span></div></li>`; }).join("")}</ol>
  </div>`;
  $("kStart") && ($("kStart").onclick = () => kurs.startLesson());
  $("kRev").onclick = () => kurs.startReview();
  $("kMake") && ($("kMake").onclick = () => { kurs.makeLesson().then(renderKurs, (e) => alert(e.message)); renderKurs(); });
}
loaders.ingilizce = async () => { renderKurs(); if (Date.now() - kurs.data().sonSenk > 20 * 60000) kurs.sync().then(renderKurs, () => {}); };
kurs.setOnChange(() => { if (currentScreen() === "ingilizce") renderKurs(); });
window.addEventListener("jarvis-changed", (e) => { if (/notes|reminders|todo/.test(e.detail)) renderMemory(); });

// ───────── Müzik (Spotify) ─────────
const IC = {
  prev: SV('<path d="M14 12v24M34 12L18 24l16 12z" fill="currentColor"/>'),
  next: SV('<path d="M34 12v24M14 12l16 12-16 12z" fill="currentColor"/>'),
  play: SV('<path d="M17 11l20 13-20 13z" fill="currentColor"/>'),
  pause: SV('<path d="M16 11v26M32 11v26" stroke-width="5"/>'),
};
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
let np = null, npTimer = null;
export const nowPlayingCache = () => np;
export async function refreshMusic() {
  if (yt.active()) { np = { ...yt.nowPlaying(), src: "yt" }; renderMusic(); return; }
  if (!spotify.connected()) { np = null; renderMusic(); return; }
  try { np = await spotify.nowPlaying(); } catch (e) { np = { error: e.message }; }
  renderMusic();
}
function renderMusic() {
  const el = $("s-muzik")?.querySelector(".content"), mini = $("music-mini");
  $("s-muzik")?.classList.toggle("yt", np?.src === "yt");
  if (np?.src === "yt") {
    if (mini) mini.innerHTML = np.playing ? `<img src="https://i.ytimg.com/vi/${esc(np.id)}/mqdefault.jpg" alt=""><div><div class="t1">${esc(np.title)}</div><div class="t2">YouTube</div></div>` : "";
    if (!el) return;
    const tap = yt.tapNeeded();
    el.innerHTML = `<div class="np ytnp">
      <div>
        <div class="tt">${esc(np.title)}</div><div class="ar">${tap ? "iPad ilk şarkı için bir dokunuş istiyor: soldaki videoya bir kez dokun." : "YouTube"}</div>
        <div class="bar"><i style="width:${np.duration ? ((np.progress / np.duration) * 100).toFixed(2) : 0}%"></i></div>
        <div class="times"><span>${mmss(np.progress)}</span><span>${mmss(np.duration)}</span></div>
        <div class="ctl">
          <button data-a="previous" aria-label="Önceki">${IC.prev}</button>
          <button class="main" data-a="${np.playing ? "pause" : "resume"}" aria-label="${np.playing ? "Duraklat" : "Çal"}">${np.playing ? IC.pause : IC.play}</button>
          <button data-a="next" aria-label="Sonraki">${IC.next}</button>
        </div>
      </div></div>`;
    el.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => { yt.control(b.dataset.a); setTimeout(refreshMusic, 500); }));
    return;
  }
  if (mini) mini.innerHTML = np?.title && np.playing ? `${np.art ? `<img src="${esc(np.art)}" alt="">` : ""}<div><div class="t1">${esc(np.title)}</div><div class="t2">${esc(np.artist)}</div></div>` : "";
  if (!el) return;
  if (!spotify.connected()) {
    el.innerHTML = `<div class="connect"><h2>Spotify bağlı değil</h2><p>Bağlandıktan sonra “Jarvis, Tarkan aç” ya da “sıradaki şarkı” diyebilirsin. Müzik bu iPad'deki Spotify uygulamasından çalar.</p><button class="btn" id="spConnect">Spotify'a bağlan</button></div>`;
    $("spConnect").addEventListener("click", () => spotify.connect());
    return;
  }
  if (!np || np.error || !np.title) {
    el.innerHTML = `<div class="connect"><h2>${np?.error ? "Spotify'a ulaşılamadı" : "Şu an bir şey çalmıyor"}</h2><p>${esc(np?.error || "“Jarvis, biraz müzik aç” de ya da iPad'de Spotify uygulamasını açıp bir şarkı başlat.")}</p></div>`;
    return;
  }
  el.innerHTML = `<div class="np">
    <div class="art" style="background-image:url('${esc(np.art)}')"></div>
    <div>
      <div class="tt">${esc(np.title)}</div><div class="ar">${esc(np.artist)}</div>
      <div class="bar"><i style="width:${((np.progress / np.duration) * 100).toFixed(2)}%"></i></div>
      <div class="times"><span>${mmss(np.progress)}</span><span>${mmss(np.duration)}</span></div>
      <div class="ctl">
        <button data-a="previous" aria-label="Önceki">${IC.prev}</button>
        <button class="main" data-a="${np.playing ? "pause" : "resume"}" aria-label="${np.playing ? "Duraklat" : "Çal"}">${np.playing ? IC.pause : IC.play}</button>
        <button data-a="next" aria-label="Sonraki">${IC.next}</button>
      </div>
      ${np.device ? `<div class="dev">${esc(np.device)} üzerinde çalıyor</div>` : ""}
    </div></div>`;
  el.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", async () => { try { await spotify.control(b.dataset.a); } catch (e) { console.warn(e); } setTimeout(refreshMusic, 600); }));
}
loaders.muzik = async () => refreshMusic();

// ───────── Fotoğraf çerçevesi ─────────
let photoTimer = null, photoFlip = false;
function nextPhoto() {
  const imgs = $("s-foto").querySelectorAll(".ph");
  const nxt = imgs[photoFlip ? 0 : 1], cur = imgs[photoFlip ? 1 : 0];
  const im = new Image();
  im.onload = () => { nxt.style.backgroundImage = `url("${im.src}")`; nxt.classList.add("show"); cur.classList.remove("show"); photoFlip = !photoFlip; };
  im.src = `https://picsum.photos/${Math.round(innerWidth * devicePixelRatio)}/${Math.round(innerHeight * devicePixelRatio)}?random=${Date.now()}`;
}
loaders.foto = async () => { nextPhoto(); clearInterval(photoTimer); photoTimer = setInterval(() => currentScreen() === "foto" && nextPhoto(), 60000); };

// ───────── Gece saati ─────────
function tickNight() {
  const t = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("nightClock").textContent = t; $("fotoClock").textContent = t;
  const nx = reminders.all().find((r) => r.kind === "alarm");
  $("nightAlarm").textContent = nx ? `Alarm ${fmtDay(new Date(nx.at), { weekday: "long", hour: "2-digit", minute: "2-digit" })}` : "";
}

// ───────── Alarm ─────────
let alarmNodes = null, alarmTimeout = null;
export function ringAlarm(label, ctx) {
  stopAlarm();
  $("alarmLabel").textContent = label || "Alarm";
  $("alarmTime").textContent = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("alarm").classList.remove("hidden");
  if (ctx) {   // yükselen bip deseni, ses dosyası gerekmez
    try { ctx.resume?.(); } catch {}
    const g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination);
    const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = 880; o.connect(g); o.start();
    let vol = 0.06, k = 0;
    const iv = setInterval(() => {
      const t = ctx.currentTime;
      for (let b = 0; b < 4; b++) { g.gain.setValueAtTime(vol, t + b * 0.18); g.gain.setValueAtTime(0, t + b * 0.18 + 0.1); }
      if (++k % 5 === 0) vol = Math.min(0.4, vol * 1.4);
    }, 1200);
    alarmNodes = { o, g, iv };
  }
  alarmTimeout = setTimeout(stopAlarm, 10 * 60000);
}
export function stopAlarm() {
  clearTimeout(alarmTimeout);
  if (alarmNodes) { clearInterval(alarmNodes.iv); try { alarmNodes.o.stop(); alarmNodes.g.disconnect(); } catch {} alarmNodes = null; }
  $("alarm")?.classList.add("hidden");
}
export const alarmRinging = () => !$("alarm")?.classList.contains("hidden");

export function initScreens() {
  buildDeck();
  document.querySelectorAll(".sh").forEach((h) => h.insertAdjacentHTML("beforeend", '<span class="meta"></span>'));
  $("alarmStop").addEventListener("click", stopAlarm);
  tickNight(); setInterval(tickNight, 10000);
  go(0, { auto: true });
  setTimeout(() => ["futbol", "hava", "piyasa", "haber"].forEach((id) => { lastLoad[id] = Date.now(); loaders[id]().catch(() => {}); }), 3000);
  renderMemory();
  setTimeout(() => kurs.sync().then(() => renderKurs()).catch(() => {}), 6000);   // PC açıksa kurs eşitlenir
  setInterval(() => kurs.sync().catch(() => {}), 30 * 60000);
  yt.setOnChange(() => refreshMusic());
  refreshMusic(); clearInterval(npTimer);
  npTimer = setInterval(() => { if ((yt.active() || spotify.connected()) && (currentScreen() === "muzik" || currentScreen() === "home")) refreshMusic(); }, 5000);
}

function repLabel(r) {
  if (r === "daily") return "her gün"; if (r === "weekdays") return "hafta içi"; if (r === "weekend") return "hafta sonu";
  const n = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"]; return Array.isArray(r) ? r.map((d) => n[d]).join(", ") : "";
}
