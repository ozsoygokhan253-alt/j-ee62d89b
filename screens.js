// Ekranlar: ana HUD + futbol, haber, hava, piyasa, hafıza, fotoğraf, radyo, gece saati.
// Ekranlar arasında kaydırarak ya da Jarvis'e söyleyerek (show_screen aracı) animasyonlu geçiş yapılır.
import { settings, notes, reminders } from "./store.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
const jina = (u) => fetch(`https://r.jina.ai/${u}`, { headers: { Accept: "text/plain" } }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))));

export const SCREENS = [
  { id: "home", title: "Jarvis" },
  { id: "futbol", title: "Futbol" },
  { id: "haber", title: "Haberler" },
  { id: "hava", title: "Hava" },
  { id: "piyasa", title: "Piyasa" },
  { id: "hafiza", title: "Hafıza" },
  { id: "radyo", title: "Radyo" },
  { id: "foto", title: "Çerçeve" },
  { id: "gece", title: "Gece" },
];
const loaders = {};          // id -> async yenileyici
const lastLoad = {};
let current = 0;
let idleTimer = null;

// ───────── Geçişler ─────────
export function currentScreen() { return SCREENS[current].id; }

export function go(idOrIndex, { auto = false } = {}) {
  const i = typeof idOrIndex === "number" ? idOrIndex : SCREENS.findIndex((s) => s.id === idOrIndex);
  if (i < 0 || i >= SCREENS.length) return false;
  const prev = current;
  current = i;
  const track = $("track");
  track.style.transform = `translate3d(${-i * 100}vw,0,0)`;
  document.querySelectorAll(".screen").forEach((el, k) => {
    el.classList.toggle("active", k === i);
    if (k === i && prev !== i) { el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }
  });
  document.querySelectorAll("#dots i").forEach((d, k) => d.classList.toggle("on", k === i));
  document.body.dataset.screen = SCREENS[i].id;
  const L = loaders[SCREENS[i].id];
  if (L && Date.now() - (lastLoad[SCREENS[i].id] || 0) > 5 * 60000) { lastLoad[SCREENS[i].id] = Date.now(); L().catch((e) => console.warn(SCREENS[i].id, e)); }
  if (!auto) armIdle();
  return true;
}

// Bir süre dokunulmazsa ana ekrana (gece ise gece saatine) dön. Fotoğraf, radyo ve gece ekranları kalıcı.
export function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const id = currentScreen();
    if (["foto", "gece", "radyo"].includes(id)) return;
    go(isNight() ? "gece" : "home", { auto: true });
  }, 3 * 60000);
}

export function isNight() {
  const h = new Date().getHours(), s = settings.get();
  return !!s.nightDim && (h >= 23 || h < 7);
}

function buildDeck() {
  const dots = $("dots");
  dots.innerHTML = SCREENS.map((s) => `<i title="${s.title}"></i>`).join("");
  dots.querySelectorAll("i").forEach((d, k) => d.addEventListener("click", () => go(k)));
  // Kaydırma
  const deck = $("deck");
  let x0 = null, y0 = null, t0 = 0;
  deck.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  deck.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 800) go(Math.max(0, Math.min(SCREENS.length - 1, current + (dx < 0 ? 1 : -1))));
  }, { passive: true });
  // Masaüstü testi için ok tuşları
  window.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input,select,textarea")) return;
    if (e.key === "ArrowRight") go(Math.min(SCREENS.length - 1, current + 1));
    if (e.key === "ArrowLeft") go(Math.max(0, current - 1));
  });
  document.addEventListener("pointerdown", armIdle, { passive: true });
}

// ───────── Futbol (TheSportsDB, ücretsiz anahtar "123") ─────────
const TSDB = "https://www.thesportsdb.com/api/v1/json/123";
let teamCache = null;
const matchTime = (e) => new Date(e.strTimestamp ? (e.strTimestamp.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(e.strTimestamp) ? e.strTimestamp : e.strTimestamp + "Z") : `${e.dateEvent}T${e.strTime || "00:00:00"}Z`);
loaders.futbol = async () => {
  const el = $("s-futbol");
  const name = settings.get().team || "Galatasaray";
  if (!teamCache || teamCache.q !== name) {
    const t = (await getJSON(`${TSDB}/searchteams.php?t=${encodeURIComponent(name)}`)).teams?.find((x) => x.strSport === "Soccer");
    if (!t) { el.querySelector(".content").innerHTML = `<p class="muted">“${esc(name)}” bulunamadı · ⚙ ayarlardan takımı yaz</p>`; return; }
    teamCache = { q: name, t };
  }
  const t = teamCache.t;
  const [last, next, league] = await Promise.all([
    getJSON(`${TSDB}/eventslast.php?id=${t.idTeam}`).then((j) => j.results || []).catch(() => []),
    getJSON(`${TSDB}/eventsnext.php?id=${t.idTeam}`).then((j) => j.events || []).catch(() => []),
    getJSON(`${TSDB}/lookupleague.php?id=${t.idLeague}`).then((j) => j.leagues?.[0]).catch(() => null),
  ]);
  const table = league?.strCurrentSeason ? await getJSON(`${TSDB}/lookuptable.php?l=${t.idLeague}&s=${league.strCurrentSeason}`).then((j) => j.table || []).catch(() => []) : [];
  const res = (e) => {
    const home = e.idHomeTeam === t.idTeam, gf = +(home ? e.intHomeScore : e.intAwayScore), ga = +(home ? e.intAwayScore : e.intHomeScore);
    const r = gf > ga ? "G" : gf < ga ? "M" : "B";
    return `<div class="row"><b class="res ${r}">${r}</b><span>${esc(e.strHomeTeam)} <b>${e.intHomeScore ?? "-"} - ${e.intAwayScore ?? "-"}</b> ${esc(e.strAwayTeam)}</span><small>${matchTime(e).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}</small></div>`;
  };
  const nx = next[0];
  let countdown = "";
  if (nx) {
    const ms = matchTime(nx) - Date.now(), d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5);
    countdown = ms > 0 ? (d > 0 ? `${d} gün ${h} saat` : `${h} saat ${Math.floor((ms % 36e5) / 6e4)} dk`) : "başladı";
  }
  el.querySelector(".content").innerHTML = `
    <div class="col">
      <div class="card2 hero">
        <img src="${esc(t.strBadge)}/small" alt="" onerror="this.remove()">
        <div><h2>${esc(t.strTeam)}</h2><div class="muted">${esc(t.strLeague || "")}</div></div>
      </div>
      ${nx ? `<div class="card2"><h3>Sıradaki maç</h3><div class="big2">${esc(nx.strHomeTeam)} – ${esc(nx.strAwayTeam)}</div>
        <div class="muted">${matchTime(nx).toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</div>
        <div class="count">${countdown}</div></div>` : ""}
      ${next.slice(1, 3).map((e) => `<div class="card2 small"><span>${esc(e.strHomeTeam)} – ${esc(e.strAwayTeam)}</span><small>${matchTime(e).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></div>`).join("")}
    </div>
    <div class="col">
      <div class="card2"><h3>Son maçlar</h3>${last.slice(0, 5).map(res).join("") || '<p class="muted">Veri yok</p>'}</div>
      ${table.length ? `<div class="card2"><h3>Puan durumu (ilk ${table.length})</h3>${table.map((r) => `<div class="row ${r.idTeam === t.idTeam ? "me" : ""}"><b>${r.intRank}</b><span>${esc(r.strTeam)}</span><small>${r.intPlayed} maç · <b>${r.intPoints}</b> p</small></div>`).join("")}</div>` : ""}
    </div>`;
};

// ───────── Haberler (TRT RSS, r.jina.ai üzerinden) ─────────
let newsTimer = null;
loaders.haber = async () => {
  const el = $("s-haber").querySelector(".content");
  const parse = (txt, cat) => txt.replace(/^[\s\S]*?Markdown Content:\s*/, "").split(/\n(?=### \[)/).map((b) => {
    const m = b.match(/### \[([^\]]+)\]\(([^)]+)\)/); if (!m) return null;
    const img = b.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1];
    const desc = b.replace(/### \[[^\]]+\]\([^)]+\)/, "").replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[[^\]]*\]\([^)]+\)/g, "").trim().slice(0, 240);
    return { title: m[1], url: m[2], img, desc, cat };
  }).filter(Boolean);
  const [g, s] = await Promise.allSettled([jina("https://www.trthaber.com/manset_articles.rss"), jina("https://www.trthaber.com/spor_articles.rss")]);
  const items = [...(g.status === "fulfilled" ? parse(g.value, "Gündem").slice(0, 10) : []), ...(s.status === "fulfilled" ? parse(s.value, "Spor").slice(0, 8) : [])];
  if (!items.length) { el.innerHTML = '<p class="muted">Haberler alınamadı</p>'; return; }
  window.__news = items;
  el.innerHTML = `<div class="news">${items.map((n, i) => `
    <article class="card2 n" style="--d:${i * 60}ms">
      ${n.img ? `<img src="${esc(n.img)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      <div><span class="tag">${n.cat}</span><h4>${esc(n.title)}</h4><p>${esc(n.desc)}</p></div>
    </article>`).join("")}</div>`;
  clearInterval(newsTimer);
  const box = el.querySelector(".news");
  newsTimer = setInterval(() => {   // kendiliğinden yavaşça kaydır
    if (currentScreen() !== "haber") return;
    const max = box.scrollHeight - box.clientHeight;
    box.scrollTo({ top: box.scrollTop + box.clientHeight * 0.5 > max ? 0 : box.scrollTop + box.clientHeight * 0.5, behavior: "smooth" });
  }, 9000);
};

// ───────── Detaylı hava (Open-Meteo) ─────────
const WMO_ICON = (c) => (c === 0 ? "☀️" : c <= 2 ? "⛅" : c === 3 ? "☁️" : c <= 48 ? "🌫️" : c <= 67 || (c >= 80 && c <= 82) ? "🌧️" : c <= 77 || c === 85 || c === 86 ? "❄️" : "⛈️");
const WMO_TXT = { 0: "Açık", 1: "Az bulutlu", 2: "Parçalı bulutlu", 3: "Kapalı", 45: "Sisli", 48: "Sisli", 51: "Çisenti", 53: "Çisenti", 55: "Çisenti", 61: "Hafif yağmur", 63: "Yağmur", 65: "Kuvvetli yağmur", 71: "Hafif kar", 73: "Kar", 75: "Yoğun kar", 80: "Sağanak", 81: "Sağanak", 82: "Şiddetli sağanak", 95: "Fırtına" };
loaders.hava = async () => {
  const el = $("s-hava").querySelector(".content");
  const city = settings.get().city || "İstanbul";
  const g = (await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`)).results?.[0];
  if (!g) { el.innerHTML = '<p class="muted">Şehir bulunamadı</p>'; return; }
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=7`);
  const now = Date.now();
  const hi = w.hourly.time.findIndex((t) => new Date(t).getTime() >= now - 36e5);
  const hrs = w.hourly.time.slice(hi, hi + 24).map((t, k) => ({ t, temp: w.hourly.temperature_2m[hi + k], p: w.hourly.precipitation_probability[hi + k], c: w.hourly.weather_code[hi + k] }));
  // Sıcaklık çizgisi + yağış çubukları (SVG)
  const W = 900, H = 170, min = Math.min(...hrs.map((h) => h.temp)) - 1, max = Math.max(...hrs.map((h) => h.temp)) + 1;
  const X = (k) => 20 + (k * (W - 40)) / (hrs.length - 1), Y = (v) => 20 + ((max - v) * (H - 60)) / (max - min || 1);
  const line = hrs.map((h, k) => `${k ? "L" : "M"}${X(k).toFixed(1)},${Y(h.temp).toFixed(1)}`).join(" ");
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="chart">
    ${hrs.map((h, k) => `<rect x="${X(k) - 9}" y="${H - 20 - (h.p || 0) * 0.5}" width="18" height="${(h.p || 0) * 0.5}" rx="3" class="rain"/>`).join("")}
    <path d="${line}" class="tline"/>
    ${hrs.map((h, k) => (k % 3 === 0 ? `<text x="${X(k)}" y="${Y(h.temp) - 10}" class="tl">${Math.round(h.temp)}°</text><text x="${X(k)}" y="${H - 4}" class="hl">${new Date(h.t).getHours()}:00</text>` : "")).join("")}
  </svg>`;
  const c = w.current, d = w.daily;
  el.innerHTML = `
    <div class="card2 hero wx">
      <div class="wxicon">${WMO_ICON(c.weather_code)}</div>
      <div><div class="huge">${Math.round(c.temperature_2m)}°</div><div>${WMO_TXT[c.weather_code] ?? ""} · ${esc(g.name)}</div>
      <div class="muted">Hissedilen ${Math.round(c.apparent_temperature)}° · Nem %${c.relative_humidity_2m} · Rüzgâr ${Math.round(c.wind_speed_10m)} km/s</div>
      <div class="muted">Gün doğumu ${d.sunrise[0].slice(11)} · Gün batımı ${d.sunset[0].slice(11)}</div></div>
    </div>
    <div class="card2"><h3>24 saat · sıcaklık ve yağış ihtimali</h3>${svg}</div>
    <div class="days">${d.time.map((t, k) => `<div class="card2 day" style="--d:${k * 70}ms"><b>${k === 0 ? "Bugün" : new Date(t).toLocaleDateString("tr-TR", { weekday: "short" })}</b><div class="di">${WMO_ICON(d.weather_code[k])}</div><div>${Math.round(d.temperature_2m_max[k])}° <span class="muted">${Math.round(d.temperature_2m_min[k])}°</span></div><small>☔ %${d.precipitation_probability_max[k] ?? 0}</small></div>`).join("")}</div>`;
};

// ───────── Piyasa (Frankfurter + CoinGecko) ─────────
loaders.piyasa = async () => {
  const el = $("s-piyasa").querySelector(".content");
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const [fx, fxOld, cg] = await Promise.all([
    getJSON("https://api.frankfurter.dev/v1/latest?base=TRY&symbols=USD,EUR,GBP"),
    getJSON(`https://api.frankfurter.dev/v1/${day(4)}..${day(1)}?base=TRY&symbols=USD,EUR,GBP`).catch(() => null),
    getJSON("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether-gold&vs_currencies=try,usd&include_24hr_change=true").catch(() => null),
  ]);
  const prevRates = fxOld ? Object.values(fxOld.rates).at(-2) || Object.values(fxOld.rates).at(-1) : null;
  const tl = (v, dig = 2) => v.toLocaleString("tr-TR", { minimumFractionDigits: dig, maximumFractionDigits: dig });
  const tile = (name, val, ch, sub = "") => `<div class="card2 tile"><h3>${name}</h3><div class="huge2">${val}</div>${ch == null ? "" : `<div class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "▲" : "▼"} %${tl(Math.abs(ch))}</div>`}<small class="muted">${sub}</small></div>`;
  const fxTile = (code, name) => {
    const v = 1 / fx.rates[code], p = prevRates?.[code] ? 1 / prevRates[code] : null;
    return tile(name, `₺${tl(v)}`, p ? ((v - p) / p) * 100 : null, `Merkez bankası kuru · ${fx.date}`);
  };
  const gram = cg?.["tether-gold"] ? cg["tether-gold"].try / 31.1035 : null;
  el.innerHTML = `<div class="tiles">
    ${fxTile("USD", "Dolar")}${fxTile("EUR", "Euro")}${fxTile("GBP", "Sterlin")}
    ${gram ? tile("Gram altın", `₺${tl(gram, 0)}`, cg["tether-gold"].try_24h_change, "ons fiyatından yaklaşık") : ""}
    ${cg?.bitcoin ? tile("BITCOIN", `$${tl(cg.bitcoin.usd, 0)}`, cg.bitcoin.usd_24h_change, `₺${tl(cg.bitcoin.try, 0)}`) : ""}
    ${cg?.ethereum ? tile("ETHEREUM", `$${tl(cg.ethereum.usd, 0)}`, cg.ethereum.usd_24h_change, `₺${tl(cg.ethereum.try, 0)}`) : ""}
  </div><p class="muted center">Güncelleme: ${new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} · yatırım tavsiyesi değildir</p>`;
};

// ───────── Hafıza ve ajanda ─────────
export function renderMemory() {
  const el = $("s-hafiza")?.querySelector(".content"); if (!el) return;
  const ns = notes.all(), rs = reminders.all();
  el.innerHTML = `
    <div class="col"><div class="card2"><h3>Jarvis'in bildikleri (${ns.length})</h3>
      ${ns.length ? ns.map((n, i) => `<div class="row"><span>${esc(n.text)}</span><button class="x" data-note="${i}">✕</button></div>`).reverse().join("") : '<p class="muted">Henüz not yok. “Jarvis, şunu unutma: …” de.</p>'}
    </div></div>
    <div class="col"><div class="card2"><h3>Alarmlar ve hatırlatmalar</h3>
      ${rs.length ? rs.map((r) => `<div class="row"><b>${r.kind === "alarm" ? "⏰" : "🔔"}</b><span>${new Date(r.at).toLocaleString("tr-TR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${esc(r.text)}</span><button class="x" data-rem="${r.id}">✕</button></div>`).join("") : '<p class="muted">Kurulu alarm yok. “Jarvis, yarın 7’de beni uyandır” de.</p>'}
    </div></div>`;
  el.querySelectorAll("[data-note]").forEach((b) => b.addEventListener("click", () => { notes.remove(+b.dataset.note); renderMemory(); }));
  el.querySelectorAll("[data-rem]").forEach((b) => b.addEventListener("click", () => { reminders.remove(b.dataset.rem); renderMemory(); window.dispatchEvent(new Event("jarvis-reminders")); }));
}
loaders.hafiza = async () => renderMemory();
window.addEventListener("jarvis-changed", (e) => { if (/notes|reminders/.test(e.detail)) renderMemory(); });

// ───────── Fotoğraf çerçevesi (picsum.photos) ─────────
let photoTimer = null, photoFlip = false;
function nextPhoto() {
  const box = $("s-foto"); if (!box) return;
  const imgs = box.querySelectorAll(".ph");
  const nxt = imgs[photoFlip ? 0 : 1], cur = imgs[photoFlip ? 1 : 0];
  const url = `https://picsum.photos/${Math.round(innerWidth * devicePixelRatio)}/${Math.round(innerHeight * devicePixelRatio)}?random=${Date.now()}`;
  const im = new Image();
  im.onload = () => { nxt.style.backgroundImage = `url("${im.src}")`; nxt.classList.add("show"); cur.classList.remove("show"); photoFlip = !photoFlip; };
  im.src = url;
}
loaders.foto = async () => { nextPhoto(); clearInterval(photoTimer); photoTimer = setInterval(() => currentScreen() === "foto" && nextPhoto(), 60000); };

// ───────── Radyo (radio-browser.info, sadece https yayınlar) ─────────
const RB = "https://de1.api.radio-browser.info/json";
let stations = [], nowPlaying = null;
export const radio = {
  el: null,
  async list() {
    if (stations.length) return stations;
    const s = await getJSON(`${RB}/stations/search?countrycode=TR&order=votes&reverse=true&limit=80&hidebroken=true`);
    stations = s.filter((x) => x.url_resolved?.startsWith("https")).slice(0, 24);
    return stations;
  },
  async find(name) {
    const q = (name || "").toLocaleLowerCase("tr");
    const local = (await radio.list()).find((s) => s.name.toLocaleLowerCase("tr").includes(q));
    if (local) return local;
    const s = await getJSON(`${RB}/stations/search?name=${encodeURIComponent(name)}&order=votes&reverse=true&limit=15&hidebroken=true`);
    return s.find((x) => x.url_resolved?.startsWith("https")) || null;
  },
  async play(st) {
    if (!st) return false;
    radio.el.src = st.url_resolved; radio.el.volume = 1;
    nowPlaying = st;
    try { await radio.el.play(); } catch (e) { console.warn("radyo", e); nowPlaying = null; renderRadio(); return false; }
    renderRadio(); return true;
  },
  stop() { radio.el.pause(); radio.el.removeAttribute("src"); radio.el.load(); nowPlaying = null; renderRadio(); },
  duck(on) { if (radio.el) radio.el.volume = on ? 0.12 : 1; },
  get playing() { return nowPlaying?.name || null; },
};
function renderRadio() {
  const el = $("s-radyo")?.querySelector(".content"); if (!el) return;
  el.innerHTML = `
    <div class="card2 hero np">${nowPlaying ? `<img src="${esc(nowPlaying.favicon)}" alt="" onerror="this.remove()"><div><div class="muted">Çalıyor</div><h2>${esc(nowPlaying.name)}</h2><div class="eq"><i></i><i></i><i></i><i></i><i></i></div></div><button class="stop">■ Durdur</button>`
      : `<div><h2>Radyo</h2><div class="muted">Bir istasyona dokun ya da “Jarvis, Kral FM aç” de.</div></div>`}</div>
    <div class="stations">${stations.map((s, i) => `<button class="card2 st ${nowPlaying?.stationuuid === s.stationuuid ? "on" : ""}" data-i="${i}" style="--d:${i * 30}ms">${s.favicon ? `<img src="${esc(s.favicon)}" alt="" loading="lazy" onerror="this.remove()">` : ""}<span>${esc(s.name)}</span></button>`).join("")}</div>`;
  el.querySelector(".stop")?.addEventListener("click", () => radio.stop());
  el.querySelectorAll(".st").forEach((b) => b.addEventListener("click", () => radio.play(stations[+b.dataset.i])));
}
loaders.radyo = async () => { await radio.list(); renderRadio(); };

// ───────── Gece saati ─────────
function tickNight() {
  const el = $("nightClock"); if (!el) return;
  const now = new Date();
  el.textContent = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const nx = reminders.all().find((r) => r.kind === "alarm");
  $("nightAlarm").textContent = nx ? `⏰ ${new Date(nx.at).toLocaleString("tr-TR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  $("fotoClock") && ($("fotoClock").textContent = el.textContent);
}

// ───────── Alarm çalması ─────────
let alarmNodes = null, alarmTimeout = null;
export function ringAlarm(label, ctx) {
  stopAlarm();
  $("alarmLabel").textContent = label || "Alarm";
  $("alarmTime").textContent = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("alarm").classList.remove("hidden");
  // Yükselen bip deseni (AudioContext; ses dosyası gerekmez)
  if (ctx) {
    try { ctx.resume?.(); } catch {}
    const g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination);
    const o = ctx.createOscillator(); o.type = "square"; o.frequency.value = 880; o.connect(g); o.start();
    let vol = 0.05, k = 0;
    const iv = setInterval(() => {
      const t = ctx.currentTime;
      for (let b = 0; b < 4; b++) { g.gain.setValueAtTime(vol, t + b * 0.18); g.gain.setValueAtTime(0, t + b * 0.18 + 0.1); }
      if (++k % 5 === 0) vol = Math.min(0.35, vol * 1.4);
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
export const alarmRinging = () => !!alarmNodes || !$("alarm")?.classList.contains("hidden");

export function initScreens() {
  radio.el = $("radioEl");
  buildDeck();
  $("alarmStop").addEventListener("click", stopAlarm);
  tickNight(); setInterval(tickNight, 10000);
  go(0, { auto: true });
  // Arka planda hafif ön yükleme
  setTimeout(() => ["futbol", "hava", "piyasa"].forEach((id) => { lastLoad[id] = Date.now(); loaders[id]().catch(() => {}); }), 4000);
  renderMemory();
}
