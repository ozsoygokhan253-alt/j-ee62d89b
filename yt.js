// Jarvis'in içinde müzik: şarkıyı YouTube'da bulur, Müzik ekranındaki gömülü oynatıcıda çalar.
// Uygulama değişmez, mikrofon açık kalır ("Jarvis" müzik çalarken de duyulur).

const $ = (id) => document.getElementById(id);
let player = null, readyP = null, list = [], idx = 0, wanted = false, needsTap = false, onChange = () => {};
export const setOnChange = (fn) => { onChange = fn; };

function loadApi() {
  if (readyP) return readyP;
  readyP = new Promise((res, rej) => {
    window.onYouTubeIframeAPIReady = () => res();
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api"; s.onerror = () => rej(new Error("YouTube yüklenemedi"));
    document.head.appendChild(s);
  });
  return readyP;
}

export async function ensurePlayer() {
  if (player) return player;
  await loadApi();
  let host = $("yt-host");
  if (!host) {
    host = Object.assign(document.createElement("div"), { id: "yt-host" });
    host.innerHTML = `<div id="yt-frame"></div>`;
    const sec = $("s-muzik") || document.body;
    sec.insertBefore(host, sec.querySelector(".content"));
  }
  await new Promise((res) => {
    player = new YT.Player("yt-frame", {
      width: "100%", height: "100%",
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 1, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => res(),
        onStateChange: (e) => {
          if (e.data === YT.PlayerState.PLAYING) { needsTap = false; document.body.classList.remove("yt-tap"); }
          if (e.data === YT.PlayerState.ENDED) wanted = false;
          onChange();
        },
        onError: (e) => { console.warn("youtube hata", e.data); if (wanted && idx + 1 < list.length) { idx++; load(); } else onChange(); },
      },
    });
  });
  return player;
}

// Arama: YouTube sonuç sayfasını okunabilir metin olarak çeker (anahtar gerekmez)
export async function search(q) {
  const r = await fetch(`https://r.jina.ai/https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    { headers: { Accept: "text/plain" }, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  const out = [], seen = new Set();
  for (const m of t.matchAll(/\[([^\]]{3,160})\]\(https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})[^)]*\)/g)) {
    const title = m[1].replace(/!\[.*?\]/g, "").replace(/\s+/g, " ").trim(), id = m[2];
    if (seen.has(id) || !title || /^\d+:\d+/.test(title)) continue;
    seen.add(id); out.push({ id, title });
  }
  if (!out.length) for (const m of t.matchAll(/watch\?v=([A-Za-z0-9_-]{11})/g)) if (!seen.has(m[1])) { seen.add(m[1]); out.push({ id: m[1], title: q }); }
  return out.slice(0, 8);
}

function load() {
  const it = list[idx]; if (!it) return;
  wanted = true;
  player.loadVideoById(it.id);
  onChange();
  // iPad bazen ilk şarkı için bir dokunuş ister; 4 sn içinde başlamazsa ekranda söyle
  setTimeout(() => {
    if (wanted && player.getPlayerState?.() !== YT.PlayerState.PLAYING) { needsTap = true; document.body.classList.add("yt-tap"); onChange(); }
  }, 4000);
}

export async function playResults(results) {
  await ensurePlayer();
  list = results; idx = 0; load();
}

export async function control(a) {
  if (!player) return;
  if (a === "pause") { wanted = false; player.pauseVideo(); }
  else if (a === "resume") { wanted = true; player.playVideo(); }
  else if (a === "next") { if (idx + 1 < list.length) { idx++; load(); } }
  else if (a === "previous") { if (player.getCurrentTime() > 5 || idx === 0) player.seekTo(0); else { idx--; load(); } }
  else if (a === "stop") { wanted = false; player.stopVideo(); list = []; }
  onChange();
}
export const setVolume = (v) => player?.setVolume(Math.max(0, Math.min(100, v)));
export const active = () => !!player && list.length > 0;
export const isPlaying = () => !!player && player.getPlayerState?.() === YT.PlayerState.PLAYING;
export const tapNeeded = () => needsTap;
export function nowPlaying() {
  if (!active()) return null;
  const it = list[idx] || {};
  return { title: player.getVideoData?.().title || it.title, playing: isPlaying(), progress: (player.getCurrentTime?.() || 0) * 1000, duration: (player.getDuration?.() || 0) * 1000, id: it.id };
}
