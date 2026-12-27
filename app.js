import { settings, reminders, history } from "./store.js";
import { ask, currentModel } from "./brain.js";
import { speak, unlock, stopSpeaking, voiceError } from "./voice.js";
import { Ear, supported as earSupported } from "./listen.js";
import { tickClock, refreshWeather, renderReminders, setSys } from "./hud.js";
import { LiveSession, initAudio } from "./live.js";
import { pull as pullMemory } from "./sync.js";

const $ = (id) => document.getElementById(id);
const orb = $("orb");
let busy = false;
let ear = null;
let live = null;

function state(s, label) {
  orb.dataset.state = s;
  if (label !== undefined) $("status").textContent = label;
  if (s !== "idle") wakeScreen();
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
  state("speaking", "Konuşuyorum");
  await speak(answer);
  if (voiceError()) setSys(`Ses: Gemini sesi çalışmadı, iPad sesi kullanıldı<br><small>${voiceError()}</small>`);
  busy = false;
  if (ear) { state("listening", "Dinliyorum…"); ear.resume(follow); }
  else state("idle", "Hazır");
}

// Hızlı mod: Gemini Live (ses → ses). Bağlanamazsa eski yola (yazı → cevap → ses) düşer.
async function startLive(text) {
  if (live || busy) return;
  if (settings.get().liveMode === false) { if (text) return handle(text); ear?.resume(true); return; }
  busy = true;
  ear?.pause();
  stopSpeaking();
  $("heard").textContent = text ? `“${text}”` : "";
  $("reply").textContent = "";
  live = new LiveSession({
    onState: (st, label) => state(st, label),
    onHeard: (t) => { $("heard").textContent = `“${t}”`; },
    onSaid: (t) => { $("reply").textContent = t; },
    onChanged: () => renderReminders(),
    onEnd: (err) => {
      live = null; busy = false;
      if (err) { console.warn(err); setSys(`Live hatası:<br><small>${err.message}</small>`); }
      state("idle", "“Jarvis” de");
      ear?.resume(false);
    },
  });
  try {
    await live.start(text);
  } catch (e) {
    console.warn(e);
    setSys(`Hızlı mod açılamadı, normal moda geçildi<br><small>${e.message}</small>`);
    try { live?.end(null); } catch {}
    live = null; busy = false;
    if (text) handle(text); else { state("idle", "“Jarvis” de"); ear?.resume(false); }
  }
}

function startEar() {
  if (!earSupported) { state("idle", "Bu tarayıcı ses tanımayı desteklemiyor · küreye dokun"); return; }
  ear = new Ear({
    onWake: (awake) => {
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
orb.addEventListener("click", () => {
  if (live) { live.end(null); return; }          // konuşurken dokunmak: kapat
  if (busy) return;
  if (settings.get().liveMode !== false) return startLive(null);
  if (!ear) return;
  stopSpeaking(); ear.pause(); state("listening", "Dinliyorum…"); ear.resume(true);
});

// --- Hatırlatmalar ve sabah özeti ---
async function checkSchedule() {
  for (const r of reminders.due()) {
    reminders.remove(r.id);
    renderReminders();
    if (busy) continue;
    busy = true; ear?.pause();
    $("reply").textContent = `Hatırlatma: ${r.text}`;
    state("speaking", "Hatırlatma");
    await speak(`Efendim, hatırlatma: ${r.text}`);
    busy = false; ear?.resume(false); state("idle", "“Jarvis” de");
  }
  const s = settings.get();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const hm = now.toTimeString().slice(0, 5);
  if (s.morning && hm === s.morning && localStorage.getItem("jarvis.morningDone") !== today && !busy) {
    localStorage.setItem("jarvis.morningDone", today);
    ear?.pause();
    const prompt = "Günaydın. Bana kısa bir sabah özeti ver: bugünün tarihi, şehrimin hava durumu ve bugünkü hatırlatmalarım. En fazla dört cümle.";
    if (settings.get().liveMode !== false) startLive(prompt); else await handle(prompt, { follow: false });
  }
}

// --- Ekranı açık tut ---
let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { keepAwake(); ear?.resume(false); } });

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
if (location.hash.startsWith("#k=")) {
  const k = decodeURIComponent(location.hash.slice(3)).trim();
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

tickClock(); setInterval(tickClock, 10000);
refreshWeather(); setInterval(refreshWeather, 15 * 60000);
renderReminders();
showModel();
pullMemory().then((got) => { if (got) { renderReminders(); setSys("Hafıza buluttan geri yüklendi ✓"); } });
setInterval(checkSchedule, 15000);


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
