// Spotify Web API (Premium): PKCE ile giriş (gizli anahtar yok), çalanı göster, şarkı/liste aç, durdur, geç, ses.
// Müzik iPad'deki Spotify uygulamasında (ya da başka bir Spotify cihazında) çalar; Jarvis uzaktan yönetir.
import { settings } from "./store.js";

const CLIENT_ID = "8cb4a5fc850f494196d6c98bad5692ca";
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing";
const KEY = "jarvis.spotify";
const redirect = () => location.origin + location.pathname.replace(/[^/]*$/, "");   // GitHub Pages alt klasörü dahil
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));

export const connected = () => !!load()?.refresh;
export const refreshToken = () => load()?.refresh || null;
export function setRefreshToken(rt) { save({ refresh: rt, access: null, exp: 0 }); }
export function disconnect() { localStorage.removeItem(KEY); }

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function connect() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  localStorage.setItem("jarvis.spotifyVerifier", verifier);
  const q = new URLSearchParams({ client_id: settings.get().spotifyClientId || CLIENT_ID, response_type: "code", redirect_uri: redirect(), code_challenge_method: "S256", code_challenge: challenge, scope: SCOPES });
  location.href = `https://accounts.spotify.com/authorize?${q}`;
}

async function tokenRequest(body) {
  const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: settings.get().spotifyClientId || CLIENT_ID, ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || `Spotify ${r.status}`);
  const prev = load() || {};
  save({ access: j.access_token, refresh: j.refresh_token || prev.refresh, exp: Date.now() + (j.expires_in - 60) * 1000 });
}

/** Spotify girişten dönünce (?code=...) çağrılır. true = bağlandı. */
export async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has("code") && !p.has("error")) return false;
  window.history.replaceState(null, "", location.pathname);
  if (p.get("error")) throw new Error("Spotify izni verilmedi");
  const verifier = localStorage.getItem("jarvis.spotifyVerifier");
  await tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: redirect(), code_verifier: verifier });
  localStorage.removeItem("jarvis.spotifyVerifier");
  return true;
}

async function token() {
  const t = load();
  if (!t?.refresh) throw new Error("Spotify bağlı değil");
  if (t.access && Date.now() < t.exp) return t.access;
  await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
  return load().access;
}

async function api(path, { method = "GET", body, query } = {}) {
  const url = `https://api.spotify.com/v1/${path}${query ? "?" + new URLSearchParams(query) : ""}`;
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${await token()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 204 || r.status === 202) return null;
  const txt = await r.text();
  const j = txt ? JSON.parse(txt) : null;
  if (!r.ok) {
    const msg = j?.error?.message || `Spotify ${r.status}`;
    if (r.status === 404 || /device/i.test(msg)) throw Object.assign(new Error("Açık bir Spotify cihazı yok. iPad'de Spotify uygulamasını bir kez aç."), { noDevice: true });
    if (r.status === 403) {
      const reason = j?.error?.reason;
      if (reason === "PREMIUM_REQUIRED") throw new Error("Spotify bu işlem için Premium hesap istiyor");
      if (/restriction/i.test(msg)) return null;   // ör. zaten duraklatılmışken duraklat: sorun değil
      throw new Error(`Spotify izin vermedi: ${msg}`);
    }
    throw new Error(msg);
  }
  return j;
}

export async function nowPlaying() {
  const j = await api("me/player");
  if (!j?.item) return { playing: false, device: j?.device?.name || null };
  const it = j.item;
  return {
    playing: j.is_playing, title: it.name, artist: (it.artists || []).map((a) => a.name).join(", "),
    album: it.album?.name, art: it.album?.images?.[0]?.url, progress: j.progress_ms, duration: it.duration_ms,
    device: j.device?.name, volume: j.device?.volume_percent, uri: it.uri,
  };
}

// Cihaz seçimi. Jarvis iPad/telefonda çalışıyorsa müzik HER ZAMAN o cihaza gider (başka cihazda çalıyorsa oraya aktarılır);
// iPad Spotify listesinde yoksa noDevice hatası verilir ve şarkı iPad'deki Spotify uygulamasında açılır. PC'de test ederken eski davranış.
const onMobile = /iPad|iPhone|Android/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
async function ensureDevice() {
  const d = (await api("me/player/devices"))?.devices || [];
  if (onMobile) {
    const local = d.find((x) => /tablet|smartphone/i.test(x.type) || /ipad|iphone/i.test(x.name));
    if (!local) throw Object.assign(new Error("Spotify cihazı yok"), { noDevice: true });
    return { id: local.is_active ? null : local.id, name: local.name };
  }
  const active = d.find((x) => x.is_active);
  if (active) return { id: null, name: active.name };
  const pick = d[0];
  if (!pick) throw Object.assign(new Error("Spotify cihazı yok"), { noDevice: true });
  return { id: pick.id, name: pick.name };
}

/** Arayıp çalar. type: track | artist | album | playlist */
export async function findMusic(query, type = "track") {
  const types = type === "track" ? "track" : type;
  const r = await api("search", { query: { q: query, type: types, limit: 5, market: "TR" } });
  const item = r?.[types + "s"]?.items?.find(Boolean);
  if (!item) return null;
  const label = type === "track" ? `${item.name} – ${(item.artists || []).map((a) => a.name).join(", ")}` : item.name;
  return { item, label, type };
}

export async function playFound({ item, type }) {
  let dev;
  try { dev = await ensureDevice(); }
  catch (e) { if (!e.noDevice) throw e; location.href = item.uri; return; }
  const body = type === "track" ? { uris: [item.uri] } : { context_uri: item.uri };
  await api("me/player/play", { method: "PUT", body, query: dev.id ? { device_id: dev.id } : undefined });
}

export async function playSearch(query, type = "track") {
  const types = type === "track" ? "track" : type;
  const r = await api("search", { query: { q: query, type: types, limit: 5, market: "TR" } });
  const item = r?.[types + "s"]?.items?.find(Boolean);
  if (!item) return null;
  const label = type === "track" ? `${item.name} – ${(item.artists || []).map((a) => a.name).join(", ")}` : item.name;
  let dev;
  try { dev = await ensureDevice(); }
  catch (e) {
    if (!e.noDevice) throw e;
    // iOS, arka plandaki Spotify uygulamasını uyutur; uyandırmak için uygulamada doğrudan aç
    location.href = item.uri;
    return `${label} (Spotify uygulamasında açtım, çal'a basmanız gerekebilir)`;
  }
  const body = type === "track" ? { uris: [item.uri] } : { context_uri: item.uri };
  await api("me/player/play", { method: "PUT", body, query: dev.id ? { device_id: dev.id } : undefined });
  return `${label}, ${dev.name} üzerinde`;
}

export async function control(action) {
  if (action === "resume") {
    let dev;
    try { dev = await ensureDevice(); } catch (e) { if (e.noDevice) { location.href = "spotify:"; return null; } throw e; }
    return api("me/player/play", { method: "PUT", query: dev.id ? { device_id: dev.id } : undefined });
  }
  if (action === "pause") return api("me/player/pause", { method: "PUT" });
  if (action === "next") return api("me/player/next", { method: "POST" });
  if (action === "previous") return api("me/player/previous", { method: "POST" });
  throw new Error("Bilinmeyen komut");
}

export const setVolume = (p) => api("me/player/volume", { method: "PUT", query: { volume_percent: Math.max(0, Math.min(100, Math.round(p))) } });
