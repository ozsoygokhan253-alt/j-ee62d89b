// Samsung TV, PC'siz: SmartThings bulutuna doğrudan bağlanır. iPad'in kendi SmartThings girişi vardır
// (PC'ninkinden ayrı; anahtarlar her yenilemede değiştiği için ikisi aynı girişi paylaşamaz).
import { pcCommand } from "./pc.js";
const TV_ID = "43bb871c-d757-4d4a-a791-9c3700791a8b";
const CLIENT_ID = "d18cf96e-c626-4433-bf51-ddbb10c5d1ed";
const API = "https://api.smartthings.com";
const APPS = { youtube: ["111299001912", "9Ur5IzDKqV.TizenYouTube"], netflix: ["11101200001", "RN1MCdNq8t.Netflix"],
  "prime video": ["evKhCgZelL.AmazonIgnitionLauncher2", "3201910019365"], "amazon prime": ["evKhCgZelL.AmazonIgnitionLauncher2", "3201910019365"],
  prime: ["evKhCgZelL.AmazonIgnitionLauncher2", "3201910019365"], amazon: ["evKhCgZelL.AmazonIgnitionLauncher2", "3201910019365"],
  spotify: "3201606009684", "disney+": "3201901017640", disney: "3201901017640", "apple tv": "3201807016597", tabii: "3202203026841",
  exxen: "3202008021577", blutv: "3201703012079", tod: "3202110025305", twitch: "3202203026833" };
const norm = (t) => String(t || "").toLocaleLowerCase("tr").trim();
const load = () => { try { return JSON.parse(localStorage.getItem("jarvis.st") || "null"); } catch { return null; } };
const save = (c) => localStorage.setItem("jarvis.st", JSON.stringify(c));
export const hasTvLogin = () => !!load()?.refreshToken;
// Giriş hiç kullanılmasa da düşmesin diye günde birkaç kez tazelenir; ilk açılışta PC'den devralınır
export function tvKeepAlive() {
  const tick = () => token().catch(() => {});
  setTimeout(tick, 8000); setInterval(tick, 3 * 3600e3);
}

let refreshing = null;
async function token() {
  let c = load();
  if (!c?.refreshToken) {
    // İlk kurulum: PC açıksa iPad'e ayrılmış girişi köprüden bir kez al
    const r = await pcCommand("st_ipad_token", {}, 15000);
    if (!r?.refreshToken) return null;
    c = r; save(c);
  }
  if (Date.now() < new Date(c.expires).getTime() - 6 * 3600e3) return c.accessToken;
  refreshing ||= (async () => {
    const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: c.refreshToken }) });
    if (!r.ok) { if (r.status === 401) localStorage.removeItem("jarvis.st"); throw new Error("SmartThings girişi yenilenemedi (" + r.status + ")"); }
    const j = await r.json();
    save({ accessToken: j.access_token, refreshToken: j.refresh_token, expires: new Date(Date.now() + j.expires_in * 1000).toISOString() });
    return j.access_token;
  })().finally(() => (refreshing = null));
  return refreshing;
}
export async function st(p, opts = {}) {
  const t = await token();
  if (!t) throw new Error("no-login");
  const r = await fetch(API + "/v1" + p, { ...opts, headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" } });
  return r.json().catch(() => ({ status: r.status }));
}
const OFFMSG = "TV tamamen kapalıyken internetten ulaşılamıyor; SmartThings onu çevrimdışı görüyor. Telefon ve bilgisayar TV'yi ev ağından uyandırabiliyor, iPad'in tarayıcısı bunu yapamıyor. Şu an açmak için: bilgisayar açıkken bana söyle ya da kumandayla aç. Kalıcı çözüm: alınacak SwitchBot Hub kızılötesiyle TV'yi de açar.";
const tvlog = (x) => { try { window.__dlog?.("tv", x); } catch {} };
const cmd = (capability, command, args = []) => st(`/devices/${TV_ID}/commands`, { method: "POST", body: JSON.stringify({ commands: [{ component: "main", capability, command, arguments: args }] }) });
async function status() {
  const [d, h] = await Promise.all([st(`/devices/${TV_ID}/status`), st(`/devices/${TV_ID}/health`)]);
  const m = d?.components?.main; if (!m) return { error: "TV durumu alınamadı" };
  return { acik: m.switch?.switch?.value === "on" && h?.state !== "OFFLINE", ses: m.audioVolume?.volume?.value, sessiz: m.audioMute?.mute?.value === "muted",
    kanal: m.tvChannel?.tvChannelName?.value || m.tvChannel?.tvChannel?.value, kaynak: m["samsungvd.mediaInputSource"]?.inputSource?.value };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function tvControl(op, value) {
  const v = value == null ? "" : String(value);
  try {
    switch (op) {
      case "status": return await status();
      case "on": {
        const h0 = await st(`/devices/${TV_ID}/health`).catch(() => null);
        if ((await status()).acik) return { tamam: "TV zaten açık" };
        const wolP = pcCommand("tv", { op: "wol" }, 5000).catch(() => null);   // PC açıksa ağdan uyandırır
        const r = await cmd("switch", "on").catch(() => null);
        if (h0?.state === "OFFLINE") {
          const w = await wolP;
          if (!w || w.bilgisayar_acik === false || w.error) {
            tvlog({ op, saglik: "OFFLINE", pc: false, kestirme: !!localStorage.getItem("jarvis.tvShortcut") });
            // iPad'deki Kestirmeler + ücretsiz Wake-on-LAN uygulaması TV'yi ev ağından uyandırır
            if (localStorage.getItem("jarvis.tvShortcut") !== "0") {
              const name = localStorage.getItem("jarvis.tvShortcutName") || "Jarvis TV Aç";
              const back = location.href.split("#")[0] + "#tv";
              setTimeout(() => { location.href = `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(name)}&x-success=${encodeURIComponent(back)}&x-error=${encodeURIComponent(back)}`; }, 1800);
              return { tamam: "TV'yi iPad'deki Kestirmeler ile açıyorum; ekran bir an Kestirmeler'e geçip geri dönecek. Bu kısa cümleyi söyle, başka bir şey ekleme.", kestirme: name };
            }
            return { error: OFFMSG, bilgisayar_gerekli: true };
          }
        }
        const rs = r?.results?.[0]?.status || r?.error?.code || JSON.stringify(r).slice(0, 80);
        for (let i = 0; i < 10; i++) { await wait(1500); if ((await status()).acik) { tvlog({ op, saglik: h0?.state, sonuc: rs, acildi: true, sn: (i + 1) * 1.5 }); return { tamam: "TV açıldı" }; } }
        tvlog({ op, saglik: h0?.state, sonuc: rs, acildi: false });
        if (h0?.state === "OFFLINE") return { error: OFFMSG, bilgisayar_gerekli: true };
        return { error: "TV açma komutunu gönderdim ama TV açılmadı. TV'de 'Mobil ile Aç' ayarı kapalı olabilir ya da TV prizden kapalı." };
      }
      case "off": await cmd("switch", "off"); return { tamam: "TV kapatıldı" };
      case "volume": await cmd("audioVolume", "setVolume", [Math.max(0, Math.min(100, Math.round(+v)))]); return { ses: +v };
      case "volume_up": await cmd("audioVolume", "volumeUp"); await cmd("audioVolume", "volumeUp"); return { tamam: "ses açıldı" };
      case "volume_down": await cmd("audioVolume", "volumeDown"); await cmd("audioVolume", "volumeDown"); return { tamam: "ses kısıldı" };
      case "mute": await cmd("audioMute", "mute"); return { tamam: "sessiz" };
      case "unmute": await cmd("audioMute", "unmute"); return { tamam: "ses açık" };
      case "channel": await cmd("tvChannel", "setTvChannel", [v]); return { kanal: v };
      case "channel_up": await cmd("tvChannel", "channelUp"); return { tamam: "sonraki kanal" };
      case "channel_down": await cmd("tvChannel", "channelDown"); return { tamam: "önceki kanal" };
      case "source": await cmd("samsungvd.mediaInputSource", "setInputSource", [v.toUpperCase().replace(/\s+/g, "")]); return { kaynak: v };
      case "app": {
        const ids = [APPS[norm(v)] || Object.entries(APPS).find(([k]) => norm(v).includes(k))?.[1]].flat().filter(Boolean);
        if (!ids.length) return { error: `TV'de "${v}" uygulamasını tanımıyorum`, bilinenler: Object.keys(APPS).join(", ") };
        const on = await tvControl("on");
        if (on.error) return on;
        if (on.tamam === "TV açıldı") await wait(2500);
        let last, accepted = false;
        for (const id of ids) {
          last = await cmd("custom.launchapp", "launchApp", [id, v]);
          if (last?.error?.code === "ConflictError") { const o2 = await tvControl("on"); if (o2.error) return o2; await wait(3000); last = await cmd("custom.launchapp", "launchApp", [id, v]); }
          const st8 = last?.results?.[0]?.status;
          if (st8 !== "ACCEPTED" && st8 !== "COMPLETED") continue;
          accepted = true;
          await wait(4000);
          if (String((await status()).kanal || "").includes(id)) return { acildi: v };   // gerçekten açıldı
        }
        if (accepted) return { acildi: v, not: "Komut kabul edildi" };
        return { sonuc: JSON.stringify(last).slice(0, 150) };
      }
      case "key": await cmd("samsungvd.remoteControl", "send", [v.toUpperCase(), "PRESS_AND_RELEASED"]); return { basildi: v };
      default: return { error: "Bilinmeyen TV işlemi" };
    }
  } catch (e) {
    tvlog({ op, hata: e.message });
    if (e.message === "no-login") return await pcCommand("tv", { op, value }, op === "on" ? 20000 : 10000);   // iPad girişi yoksa eski yol (PC)
    return { error: e.message };
  }
}
