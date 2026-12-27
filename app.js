import { settings, reminders, history } from "./store.js";
import { ask, currentModel, ui } from "./brain.js";
import { speak, unlock, stopSpeaking, voiceError } from "./voice.js";
import { Ear, supported as earSupported } from "./listen.js";
import { WakeWord } from "./wake.js";
import { micHealth, repairMic, holdMic, micIsHeld, getMic } from "./live.js";
import { dlog } from "./diag.js";
import { tickClock, refreshWeather, renderReminders, setSys } from "./hud.js";
import { LiveSession, initAudio } from "./live.js";
import { pull as pullMemory } from "./sync.js";
import { initScreens, go, ringAlarm, stopAlarm, alarmRinging, isNight, currentScreen, refreshMusic, nowPlayingCache } from "./screens.js";
import * as spotify from "./spotify.js";
import * as yt from "./yt.js";
import * as kurs from "./kurs.js";
import { initOrb, setOrbState } from "./orb.js";

const $ = (id) => document.getElementById(id);
const orb = $("orb");
let busy = false;
let ear = null;
let live = null;

// Ana ekran dışındayken altyazı kutusu
let capTimer;
function caption(heard, reply) {
  const c = $("caption");
  if (heard !== undefined) c.querySelector(".h").textContent = heard;
  if (reply !== undefined) c.querySelector(".r").textContent = reply;
  c.classList.add("show");
  clearTimeout(capTimer);
}
function state(s, label) {
  orb.dataset.state = s;
  setOrbState(s);
  $("mini").dataset.state = s;
  if (label !== undefined) $("status").textContent = label;
  if (s !== "idle") wakeScreen();
  if (s === "listening" && ["gece", "foto"].includes(currentScreen())) go("home");
  if (currentScreen() !== "home" && s !== "idle" && s !== "off") caption(undefined, undefined);
  if (s === "idle") { clearTimeout(capTimer); capTimer = setTimeout(() => $("caption").classList.remove("show"), 5000); }
}

// Jarvis'in araçlarının arayüze dokunduğu yerler
// Sayfa değişince önde açık kalan tam ekran pencereler (ders, video) kapanır; yoksa arkada değişir, görünmez
ui.closeOverlays = () => { let n = 0; if (kurs.playerOpen()) { kurs.closePlayer(); n++; } const v = document.getElementById("vidov"); if (v) { v.querySelector(".vx")?.click(); n++; } return n; };
ui.showScreen = (id) => { ui.closeOverlays(); return go(id); };
// iOS'ta mikrofon açılınca/yeniden açılınca diğer uygulamaların sesi (Spotify) durur ve
// Spotify çalınca Jarvis'in sesi kesilir. Bu yüzden: önce Jarvis konuşur, oturum kapanır, sonra müzik başlar.
let pendingPlay = null;
let endAfter = false, goodbyeHeard = false;
// Kısa bir teşekkür/veda cümlesi: cevaptan sonra dinlemeyi bırak
function isGoodbye(t) {
  const s = String(t).toLocaleLowerCase("tr").replace(/[.,!?]/g, " ").trim();
  if (s.split(/\s+/).length > 5) return false;
  return /(teşekkür|tesekkur|sağ ?ol|sagol|eyvallah|tamamdır|görüşürüz|kapat|bu kadar|iyi geceler|hoşça kal|sağlıcakla)/.test(s);
}     // "teşekkürler" denince veda edip dinlemeyi bırak
ui.endConversation = () => { endAfter = true; };
// "Sus", "sessiz ol": cevabı beklemeden hemen sus ve dinlemeyi bırak
function isHush(t) {
  const s = String(t).toLocaleLowerCase("tr").replace(/[.,!?']/g, " ").replace(/^(\s*(hey|hay|hi|ey)?\s*(jarvis|cervis|carvis|ciarvis|jarvıs)\s*)+/, "").replace(/\s+/g, " ").trim();
  if (!s || s.split(" ").length > 6) return false;
  const w = s.replace(/(^|\s)(lütfen|artık|biraz|bi|bir|tamam|ya|be|şimdi|hadi)(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  return /^(sus|sussana|susar mısın|susun|sessiz ol|sessiz olur musun|sessiz|sesini kes|kes sesini|yeter|kapa çeneni|konuşma|dur|sus artık)$/.test(w);
}
// Müzik varsayılan olarak Jarvis'in içinde YouTube'dan çalar (uygulama değişmez, mikrofon açık kalır).
ui.playMusic = async (q, type, useSpotify) => {
  if (!useSpotify || !spotify.connected()) {
    const res = await yt.search(type === "artist" ? `${q} en sevilen şarkılar` : type === "playlist" ? `${q} mix` : q);
    if (!res.length) return null;
    pendingPlay = { yt: res }; ytResumeAfter = false; resumeAfter = false;
    return `"${res[0].title}" bulundu; konuşman biter bitmez Jarvis'in içinde çalmaya başlayacak. Kısaca tek cümleyle söyle, soru sorma.`;
  }
  const f = await spotify.findMusic(q, type);
  if (!f) return null;
  pendingPlay = f; resumeAfter = false;
  return `${f.label} bulundu; konuşman biter bitmez çalmaya başlayacak. Kısaca tek cümleyle söyle, soru sorma.`;
};
async function runPendingPlay() {
  if (!pendingPlay) return false;
  const f = pendingPlay; pendingPlay = null;
  if (f.yt || f.ytAct) {
    try { if (f.yt) await yt.playResults(f.yt); else await yt.control(f.ytAct); go("muzik"); }
    catch (e) { console.warn(e); setSys(`YouTube: ${e.message}`); }
    return true;
  }
  musicHold = true; ear?.pause(); holdMic(true);          // önce mikrofonu bırak, yoksa Spotify çalamaz
  await new Promise((r) => setTimeout(r, 400));
  try { if (f.resume) await spotify.control("resume"); else await spotify.playFound(f); musicHold = true; go("muzik"); setTimeout(refreshMusic, 1500); }
  catch (e) { console.warn(e); setSys(`Spotify: ${e.message}`); }
  return true;
}
// Müzik çalarken "Jarvis" dinlemesi kapalı (açılırsa iOS müziği durdurur); küreye dokunarak konuşulur.
let musicHold = false;
// Claude Code işleri: bilgisayarda bitince Jarvis sonucu kendisi söyler
const claudeJobs = new Map();
ui.watchClaude = (id, proje) => { claudeJobs.set(id, proje); dlog("claude_is", { id, proje }); };
setInterval(async () => {
  if (!claudeJobs.size) return;
  try {
    const { pcCommand } = await import("./pc.js");
    const r = await pcCommand("claude_status", {});
    for (const j of r.isler || []) {
      if (!claudeJobs.has(j.id) || j.durum === "calisiyor") continue;
      claudeJobs.delete(j.id);
      if (j.video) ui.showVideo(j.video, j.proje);
      ui.announce(`[Duyuru] Bilgisayardaki Claude Code işi ${j.durum === "bitti" ? "bitti" : "hata verdi"} (proje: ${j.proje}, ${j.dakika} dk, iş id: ${j.id}).${j.video ? " Hazırlanan video tablette açıldı, sen konuşmanı bitirince oynayacak; bunu kısaca söyle, sonra sus." : ""} Claude'un cevabı: ${j.sonuc}\nBunu sahibine doğal Türkçeyle söyle (başlıkları ve işaretleri okuma). Claude seçenek sunduysa her seçeneği numarasıyla tek tek oku; onaylanacak bir metin verdiyse metni kısaltmadan aynen oku. Sonra ne istediğini sor; cevabını claude_code op=reply ile iletirsin. Sahibi hemen cevap vermezse sonra "Jarvis, ikinciyi seç" gibi söyleyebileceğini belirt.`);
    }
  } catch (e) { console.warn("claude durum", e); }
}, 20000);
// Bitmiş videoyu tablette tam ekran oynatır (Jarvis konuşurken bekler)
ui.showVideo = async (p, title = "") => {
  const { pcFileUrl } = await import("./pc.js");
  const url = /^https?:/.test(p) ? p : await pcFileUrl(p);
  if (!url) return { error: "Bilgisayara ulaşılamadı" };
  document.getElementById("vidov")?.remove();
  const ov = document.createElement("div");
  ov.id = "vidov";
  ov.innerHTML = `<video playsinline preload="auto"></video><div class="vbar"><span class="vt"></span><button class="vx" aria-label="Kapat">Kapat</button></div><button class="vplay">Oynat</button>`;
  ov.querySelector(".vt").textContent = title;
  const v = ov.querySelector("video");
  v.src = url;
  const close = () => { clearInterval(waitT); v.pause(); v.removeAttribute("src"); v.load(); ov.remove(); };
  ov.querySelector(".vx").onclick = close;
  const play = () => v.play().then(() => ov.classList.add("playing")).catch(() => ov.classList.add("needtap"));
  ov.querySelector(".vplay").onclick = () => { ov.classList.remove("needtap"); play(); };
  v.onclick = () => (v.paused ? play() : v.pause());
  v.onpause = () => ov.classList.remove("playing");
  v.onended = () => setTimeout(close, 4000);
  v.onerror = () => { ov.querySelector(".vt").textContent = "Video açılamadı (bilgisayar kapalı olabilir)"; };
  document.body.appendChild(ov);
  try { if (yt.isPlaying()) yt.control("pause"); } catch {}
  // Jarvis konuşmasını bitirene kadar bekle, sonra oynat
  const t0 = Date.now();
  const waitT = setInterval(() => { if ((!busy && !live && !announceQ.length && Date.now() - t0 > 2500) || Date.now() - t0 > 60000) { clearInterval(waitT); play(); } }, 700);
  dlog("video", { title });
  return { ok: true };
};
// Arka planda hazırlanan cevaplar (derin düşünme): Jarvis boşa çıkınca kendisi söyler
const announceQ = [];
ui.announce = (prompt) => { announceQ.push(prompt); dlog("duyuru", { n: announceQ.length }); };
setInterval(() => {
  if (!announceQ.length || busy || live || musicHold) return;
  startLive(announceQ.shift(), { oneShot: true });
}, 3000);
function idleOrHold() {
  if (localWake) {
    if (musicHold) { ear?.pause(); state("idle", "Müzik çalıyor · konuşmak için küreye dokun"); return; }
    state("idle", "“Jarvis” de");
    if (micIsHeld()) getMic().then(() => ear?.resume()).catch((e) => setSys(`Mikrofon açılamadı<br><small>${e.message}</small>`));
    else ear?.resume();
    return;
  }
  if (musicHold) { state("idle", "Müzik çalıyor · konuşmak için küreye dokun"); ear?.pause(); }
  else { state("idle", "“Jarvis” de"); ear?.resume(false); }
}
setInterval(() => {
  if (!musicHold || busy || live) return;
  const n = nowPlayingCache();
  if (n && n.playing === false) { musicHold = false; idleOrHold(); }
}, 5000);
let ytResumeAfter = false;
ui.musicControl = async (a) => {
  if (yt.active()) {
    if (a === "pause") { ytResumeAfter = false; pendingPlay = null; return; }   // zaten konuşma sırasında duraklatılmış durumda
    pendingPlay = { ytAct: a }; ytResumeAfter = false; return;                 // devam/sonraki/önceki: konuşma bitince
  }
  if (a === "resume") { pendingPlay = { resume: true }; resumeAfter = false; return; }   // konuşma bitince devam
  await spotify.control(a);
  if (a === "pause") { resumeAfter = false; musicHold = false; }
  if (a === "next" || a === "previous") resumeAfter = true;
  setTimeout(refreshMusic, 800);
};
ui.nowPlaying = async () => {
  if (yt.active()) { const n = yt.nowPlaying(); return { calan: n.title, kaynak: "YouTube", caliyor_mu: n.playing || ytResumeAfter }; } const n = await spotify.nowPlaying(); return n.title ? { calan: n.title, sanatci: n.artist, caliyor_mu: n.playing } : { calan: null }; };

// Jarvis dinlerken/konuşurken Spotify'ı duraklat, bitince devam ettir
let resumeAfter = false;
async function duck(on) {
  if (yt.active() || (pendingPlay && (pendingPlay.yt || pendingPlay.ytAct))) {
    if (on) { if (yt.isPlaying()) { await yt.control("pause"); ytResumeAfter = true; } }
    else if (await runPendingPlay()) ytResumeAfter = false;
    else if (ytResumeAfter) { ytResumeAfter = false; await yt.control("resume"); }
    return;
  }
  if (!spotify.connected()) return;
  try {
    if (on) { if (nowPlayingCache()?.playing || musicHold) { await spotify.control("pause"); resumeAfter = true; } }
    else if (await runPendingPlay()) { resumeAfter = false; }
    else if (resumeAfter) {
      resumeAfter = false; musicHold = true; ear?.pause(); holdMic(true);
      await new Promise((r) => setTimeout(r, 400));
      await spotify.control("resume");
    }
  } catch (e) { console.warn("spotify duck", e); }
}

// Gece karartmasını konuşma sırasında geçici olarak kaldır.
let awakeTimer;
function wakeScreen() {
  document.body.dataset.awake = "1";
  document.body.classList.remove("night");
  clearTimeout(awakeTimer);
  awakeTimer = setTimeout(() => { delete document.body.dataset.awake; tickClock(); }, 60000);
}

async function handle(text, { follow = true } = {}) {
  if (busy) return;
  busy = true;
  $("heard").textContent = `“${text}”`;
  $("reply").textContent = "";
  caption(`“${text}”`, "");
  duck(true);
  state("thinking", "Düşünüyorum");
  let answer;
  try {
    answer = await ask(text, (ev, arg) => {
      if (ev === "search") state("thinking", `Arıyorum: ${arg}`);
      if (ev === "changed") renderReminders();
    });
  } catch (e) {
    console.error(e);
    answer = `Bir sorun çıktı efendim: ${e.message}`;
    state("error");
  }
  $("reply").textContent = answer;
  caption(undefined, answer);
  state("speaking", "Konuşuyorum");
  await speak(answer);
  await duck(false);
  if (voiceError()) setSys(`Ses: Gemini sesi çalışmadı, iPad sesi kullanıldı<br><small>${voiceError()}</small>`);
  busy = false;
  if (musicHold) idleOrHold();
  else if (ear) { state("listening", "Dinliyorum…"); ear.resume(follow); }
  else state("idle", "Hazır");
}

// Hızlı mod: Gemini Live (ses → ses). Bağlanamazsa eski yola (yazı → cevap → ses) düşer.
window.__startLive = (t) => startLive(t);
async function startLive(text, { oneShot = false } = {}) {
  if (live || busy) return;
  if (settings.get().liveMode === false) { if (text) return handle(text); ear?.resume(true); return; }
  busy = true; endAfter = false; goodbyeHeard = false;
  ear?.pause();
  stopSpeaking();
  duck(true);
  $("heard").textContent = text ? `“${text}”` : "";
  $("reply").textContent = "";
  caption(text ? `“${text}”` : "", "");
  live = new LiveSession({
    onState: (st, label) => state(st, label),
    onHeard: (t) => { $("heard").textContent = `“${t}”`; caption(`“${t}”`); goodbyeHeard = isGoodbye(t);
      if (isHush(t)) { dlog("sus", { t }); live?._stopPlayback(); live?.end(null); } },
    onSaid: (t) => { $("reply").textContent = t; caption(undefined, t); },
    onHush: () => { dlog("bitir", {}); $("reply").textContent = ""; caption("", ""); },
    onChanged: () => renderReminders(),
    onSpoke: () => { if (pendingPlay || endAfter || goodbyeHeard) live?.end(null); },
    onEnd: async (err) => {
      live = null;
      if (err) { console.warn(err); setSys(`Live hatası:<br><small>${err.message}</small>`); }
      await duck(false);
      busy = false;
      idleOrHold();
    },
  });
  try {
    await live.start(text);
    if (oneShot) endAfter = true;     // duyuru: söyleyip dinlemeyi bırak
  } catch (e) {
    console.warn(e);
    setSys(`Hızlı mod açılamadı, normal moda geçildi<br><small>${e.message}</small>`);
    try { live?.end(null); } catch {}
    live = null; busy = false; duck(false);
    if (text) handle(text); else { state("idle", "“Jarvis” de"); ear?.resume(false); }
  }
}

// Hızlı modda yerel uyandırma kelimesi; olmazsa Safari ses tanımasına düş.
let localWake = false, wakeObj = null;
// Mikrofon gözcüsü: kare gelmiyorsa onar, durumu Sistem panelinde göster
let micDead = 0;
setInterval(async () => {
  if (!localWake || micIsHeld()) {
    if (Date.now() - (window.__lastMicLog || 0) > 30000) { window.__lastMicLog = Date.now(); dlog("durum", { localWake, held: micIsHeld(), music: musicHold, status: $("status").textContent }); }
    return;
  }
  const h = micHealth();
  if (Date.now() - (window.__lastMicLog || 0) > 30000 || h.fps < 5) { window.__lastMicLog = Date.now(); dlog("mic", { ...h, peak: +(wakeObj?.peak ?? 0).toFixed(3), wake: wakeObj?.paused ? "bekle" : "dinle", busy, live: !!live, status: $("status").textContent }); }
  if (h.fps < 5) { micDead++; await repairMic(micDead >= 2 ? 2 : 1); if (micDead >= 2) { dlog("mic_onar", { seviye: 2 }); micDead = 0; } } else micDead = 0;
  const m = $("micdiag") || Object.assign(document.createElement("div"), { id: "micdiag" });
  if (!m.parentNode) $("sys").appendChild(m);
  m.innerHTML = `<small>Mikrofon: ${h.fps > 5 ? "çalışıyor" : "SES GELMİYOR"} · ${h.fps}/sn · ses: ${h.ctx} · iz: ${h.track} · uyandırma: ${wakeObj?.paused ? "beklemede" : "dinliyor"} · en yüksek: ${(wakeObj?.peak ?? 0).toFixed(2)}</small>`;
  if (wakeObj) wakeObj.peak = 0;
}, 2000);
async function startEar() {
  if (settings.get().liveMode !== false) {
    try {
      state("idle", "Uyandırma kelimesi yükleniyor…"); dlog("wake", { stage: "basladi" });
      const w = new WakeWord({ onWake: () => {
        if (alarmRinging()) { stopAlarm(); idleOrHold(); return; }
        startLive(null);
      } });
      await Promise.race([w.init(), new Promise((_, rej) => setTimeout(() => rej(new Error("model 30 sn'de yüklenmedi")), 30000))]);
      wakeObj = w; dlog("wake", { stage: "hazir" });
      ear = { pause: () => w.pause(), resume: () => { if (!busy && !live) w.resume(); } };
      localWake = true;
      idleOrHold();
      return;
    } catch (e) { console.warn(e); setSys(`Yerel uyandırma açılamadı, Safari ses tanıması kullanılıyor<br><small>${e.message}</small>`); }
  }
  startWebSpeech();
}
function startWebSpeech() {
  if (!earSupported) { state("idle", "Bu tarayıcı ses tanımayı desteklemiyor · küreye dokun"); return; }
  ear = new Ear({
    onWake: (awake) => {
      if (awake && alarmRinging()) { stopAlarm(); state("idle", "“Jarvis” de"); ear.resume(false); return; }   // "Jarvis" demek alarmı susturur
      if (awake) {
        if (settings.get().liveMode !== false) { ear.pause(); startLive(null); return; }
        stopSpeaking(); state("listening", "Dinliyorum…"); $("heard").textContent = "";
      } else state("idle", "“Jarvis” de");
    },
    onInterim: (t) => { $("heard").textContent = t; },
    onCommand: (t) => (settings.get().liveMode !== false ? startLive(t) : handle(t)),
    onError: (msg) => state("error", msg),
  });
  ear.start();
  state("idle", "“Jarvis” de");
}

// Küreye dokununca: uyandırma kelimesi olmadan dinle.
$("mini").addEventListener("click", () => orb.click());
orb.addEventListener("click", () => {
  if (live) { live.end(null); return; }          // konuşurken dokunmak: kapat
  if (busy) return;
  if (settings.get().liveMode !== false) return startLive(null);
  if (!ear) return;
  stopSpeaking(); ear.pause(); state("listening", "Dinliyorum…"); ear.resume(true);
});

// --- Hatırlatmalar, alarmlar ve sabah özeti ---
let nightAuto = false;
async function checkSchedule() {
  for (const r of reminders.due()) {
    if (r.repeat) reminders.advance(r); else reminders.remove(r.id);
    renderReminders();
    dlog("zaman", { kind: r.kind, text: r.text, at: r.at });
    if (r.kind === "device" && r.act) {
      (async () => {
        let res;
        try {
          if (r.act.target === "tv") res = await (await import("./tv.js")).tvControl(r.act.op, r.act.value);
          else res = await (await import("./home.js")).homeControl({ op: r.act.op, device: r.act.device, value: r.act.value, deviceId: r.act.deviceId });
        } catch (e) { res = { error: e.message }; }
        dlog("zamanli_cihaz", { text: r.text, sonuc: JSON.stringify(res).slice(0, 200) });
        const msg = res?.error ? `Efendim, zamanlı komut çalışmadı: ${r.text}. ${res.error}` : `Efendim, zamanlı komut: ${r.text}, tamam.`;
        $("reply").textContent = msg;
        if (!busy && !live && !isNight()) { busy = true; ear?.pause(); state("speaking", "Zamanlı komut"); await speak(msg); busy = false; idleOrHold(); }
      })();
      continue;
    }
    if (r.kind === "alarm" || r.kind === "timer") { if (live) live.end(null); go("home", { auto: true }); ringAlarm(r.text, initAudio()); continue; }
    if (busy) continue;
    busy = true; ear?.pause();
    $("reply").textContent = `Hatırlatma: ${r.text}`;
    state("speaking", "Hatırlatma");
    await speak(`Efendim, hatırlatma: ${r.text}`);
    busy = false; idleOrHold();
  }
  // Gece olunca boştayken gece saatine geç, sabah geri dön
  if (isNight() && currentScreen() === "home" && !busy && !document.body.dataset.awake) { go("gece", { auto: true }); nightAuto = true; }
  if (!isNight() && nightAuto && currentScreen() === "gece") { go("home", { auto: true }); nightAuto = false; }
  const s = settings.get();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const hm = now.toTimeString().slice(0, 5);
  if (s.morning && hm === s.morning && localStorage.getItem("jarvis.morningDone") !== today && !busy) {
    localStorage.setItem("jarvis.morningDone", today);
    ear?.pause();
    const prompt = "Günaydın. Bana kısa bir sabah özeti ver: bugünün tarihi, şehrimin hava durumu ve bugünkü hatırlatmalarım. En fazla dört cümle.";
    if (settings.get().liveMode !== false) startLive(prompt, { oneShot: true }); else await handle(prompt, { follow: false });
  }
}

// --- Ekranı açık tut ---
let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  keepAwake();
  // Başka uygulamadan (Spotify) dönüldü: müzik bitmişse mikrofonu baştan aç
  if (!musicHold && !busy && !live) { if (!micIsHeld()) repairMic(2).then(() => ear?.resume(false)); else ear?.resume(false); }
});

// --- Ayarlar ---
const form = $("settingsForm");
function openSettings() {
  const s = settings.get();
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") el.checked = !!s[el.name]; else el.value = s[el.name] ?? "";
  }
  $("settings").classList.remove("hidden");
}
$("gear").addEventListener("click", openSettings);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const s = settings.get();
  for (const el of form.elements) {
    if (!el.name) continue;
    s[el.name] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  if (s.geminiKey) s.geminiKey = s.geminiKey.replace(/\s+/g, "");   // Metni Tara boşluk/satır ekleyebiliyor
  settings.set(s);
  $("settings").classList.add("hidden");
  refreshWeather(); showModel(); pullMemory().then((got) => got && renderReminders());
});
$("testVoice").addEventListener("click", async () => {
  form.requestSubmit();
  unlock();
  await speak("Merhaba efendim, ben Jarvis. Sesim böyle.");
  if (voiceError()) alert(`Gemini sesi çalışmadı, iPad sesi kullanıldı:\n${voiceError()}`);
});
$("forget").addEventListener("click", () => { history.clear(); alert("Sohbet geçmişi silindi (notlar duruyor)."); });

async function showModel() {
  const s = settings.get();
  if (!s.geminiKey) { setSys("Gemini anahtarı yok · ⚙ ayarlar"); return; }
  try {
    const m = await currentModel();
    setSys(`Mod: ${s.liveMode === false ? "normal" : "hızlı (Gemini Live)"}<br>Beyin: ${m}<br>Ses: ${s.voiceMode === "ipad" ? "iPad sesi" : "Gemini " + (s.geminiVoice || "Charon")}<br>Kulak: ${earSupported ? "Safari ses tanıma" : "yok"}`);
  } catch (e) { setSys(`Gemini hatası:<br><small>${e.message}</small>`); }
}

// --- Başlat ---
// QR ile anahtar aktarımı: ...netlify.app/#k=ANAHTAR (# sonrası sunucuya gitmez), kaydedip adresten sil
if (location.hash === "#tv") { setTimeout(() => dlog("tv_kestirme_donus", {}), 3000); history.replaceState(null, "", location.pathname + location.search); }
window.addEventListener("hashchange", () => { if (location.hash === "#tv") { dlog("tv_kestirme_donus", {}); history.replaceState(null, "", location.pathname + location.search); } });
if (location.hash.startsWith("#k=")) {
  const hp = new URLSearchParams(location.hash.slice(1));
  const k = (hp.get("k") || "").trim();
  if (hp.get("s")) spotify.setRefreshToken(hp.get("s"));
  if (k.length > 20) settings.set({ ...settings.get(), geminiKey: k });
  window.history.replaceState(null, "", location.pathname);
}

$("startBtn").addEventListener("click", async () => {
  unlock();
  try { initAudio(); } catch (e) { console.warn(e); }
  $("start").classList.add("hidden");
  await keepAwake();
  if (!settings.get().geminiKey) { openSettings(); }
  startEar();
});

initScreens();
import("./tv.js").then((m) => m.tvKeepAlive()).catch(() => {});
import("./home.js").then((m) => { m.warmDevices(); setInterval(m.warmDevices, 30 * 60000); }).catch(() => {});
import("./backup.js").then((m) => m.initBackup()).catch(() => {});
initOrb($("orbCanvas"));
spotify.handleRedirect().then((ok) => { if (ok) { setSys("Spotify bağlandı"); go("muzik"); refreshMusic(); } }).catch((e) => setSys(`Spotify: ${e.message}`));
window.addEventListener("jarvis-reminders", renderReminders);
tickClock(); setInterval(tickClock, 10000);
refreshWeather(); setInterval(refreshWeather, 15 * 60000);
renderReminders();
showModel();
pullMemory().then((got) => { if (got) { renderReminders(); setSys("Hafıza buluttan geri yüklendi ✓"); } });
setInterval(checkSchedule, 15000);

// --- Maç bildirimi: tuttuğun takımın maçına 30 dk kala haber ver, bitince skoru söyle ---
import("./brain.js").then(({ espnFootball }) => {
  const DONE = "jarvis.announced";
  const done = () => JSON.parse(localStorage.getItem(DONE) || "[]");
  const mark = (k) => localStorage.setItem(DONE, JSON.stringify([...done(), k].slice(-50)));
  async function watchMatch() {
    const h = new Date().getHours();
    if (h < 9 || busy || live || musicHold || !settings.get().geminiKey) return;
    const team = settings.get().team || "Galatasaray";
    const r = await espnFootball(team).catch(() => null);
    if (!r) return;
    const now = Date.now();
    const nx = r.siradaki_maclar?.[0];
    if (nx && new Date(nx.iso) - now > 0 && new Date(nx.iso) - now <= 30 * 60000 && !done().includes("pre:" + nx.iso)) {
      mark("pre:" + nx.iso);
      dlog("mac", { tur: "once", mac: nx.mac });
      return startLive(`(Otomatik duyuru) Sahibine kısaca ve heyecanla haber ver: ${nx.mac} maçı ${nx.turnuva} kapsamında yarım saat sonra, ${nx.tarih_tr} saatinde başlıyor. Tek cümle, soru sorma.`, { oneShot: true });
    }
    const last = r.son_maclar?.[0];
    if (last?.skor && now - new Date(last.iso) < 4 * 3600e3 && !done().includes("post:" + last.iso)) {
      mark("post:" + last.iso);
      dlog("mac", { tur: "sonra", mac: last.mac, skor: last.skor });
      return startLive(`(Otomatik duyuru) Sahibine maç sonucunu kısaca söyle: ${last.mac} maçı ${last.skor} bitti (${r.takim} takımını tutuyor; sonuca göre sevin ya da teselli et). En fazla iki cümle, soru sorma.`, { oneShot: true });
    }
  }
  setTimeout(watchMatch, 60000);
  setInterval(watchMatch, 5 * 60000);
});


// ── Uygulama içi QR okuyucu (ana ekran uygulamasının kayıtları Safari'den ayrı olduğu için) ──
let scanStream = null;
function stopScan() {
  scanStream?.getTracks().forEach((t) => t.stop()); scanStream = null;
  $("scanner").classList.add("hidden");
}
$("scanClose").addEventListener("click", stopScan);
$("scanKey").addEventListener("click", async () => {
  const video = $("scanVideo"), msg = $("scanMsg");
  $("scanner").classList.remove("hidden"); msg.textContent = "Kamera açılıyor…";
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch (e) { msg.textContent = "Kamera açılamadı: " + e.message; return; }
  video.srcObject = scanStream; await video.play().catch(() => {});
  msg.textContent = "QR aranıyor…";
  const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
  const tick = () => {
    if (!scanStream) return;
    if (video.videoWidth) {
      cv.width = video.videoWidth; cv.height = video.videoHeight;
      cx.drawImage(video, 0, 0);
      const r = window.jsQR?.(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
      if (r?.data) {
        const sp = r.data.match(/[#&]s=([^&\s]+)/);
        if (sp) spotify.setRefreshToken(decodeURIComponent(sp[1]));   // Spotify bağlantısı da aktarılır
        const m = r.data.match(/#k=([^&\s]+)/);
        const k = (m ? decodeURIComponent(m[1]) : r.data).replace(/\s+/g, "");
        if (k.length > 20) {
          settings.set({ ...settings.get(), geminiKey: k });
          form.elements.geminiKey.value = k;
          stopScan(); showModel();
          pullMemory().then((got) => { if (got) { renderReminders(); setSys("Anahtar kaydedildi ✓<br>Hafıza buluttan geri yüklendi ✓"); } });
          setSys("Anahtar kaydedildi ✓");
          return;
        }
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
});
