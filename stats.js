// Video istatistikleri: PC'ye gerek yok (herkese açık sayfalar r.jina.ai üzerinden okunur)
const YT_CHANNEL = "UC6ywlw0ypiRjXICixUlQZOg";
const TT_USER = "90.artifutbol";
const J = (u, html) => fetch("https://r.jina.ai/" + u, { headers: { Accept: "text/plain", ...(html ? { "X-Return-Format": "html" } : {}) }, signal: AbortSignal.timeout(30000) }).then((r) => r.text());
const num = (s) => { if (!s) return null; const m = String(s).replace(",", ".").match(/([\d.]+)\s*([KMB])?/i); if (!m) return null; return Math.round(parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1)); };

async function youtube() {
  const x = await J(`https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL}`, true);
  const out = [];
  for (const e of x.split(/<entry>/i).slice(1)) {
    const g = (re) => (e.match(re) || [])[1];
    out.push({ baslik: (g(/<title>([^<]+)/) || "").replace(/\s*#Shorts\s*/gi, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim(),
      tarih: g(/<published>([^<]+)/), izlenme: +g(/views="(\d+)"/) || 0, begeni: +g(/starRating count="(\d+)"/) || 0 });
  }
  return out;
}
async function tiktok() {
  // Gömme sayfası video başına izlenmeyi de veriyor
  try {
    const h = await J(`https://www.tiktok.com/embed/@${TT_USER}`, true);
    const m = h.match(/id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
    const d = JSON.parse(m[1]).source.data;
    const x = Object.values(d).find((o) => o && o.videoList);
    const u = x.userInfo || {};
    const vids = x.videoList.map((v) => ({ id: v.id, baslik: (v.desc || "").split(/[.!?]/)[0].slice(0, 90),
      tarih: new Date(Number(BigInt(v.id) >> 32n) * 1000).toISOString(), izlenme: +v.playCount || 0 }));
    return { takipci: u.followerCount ?? null, begeni: u.heartCount ?? null, son_videolar: vids };
  } catch (e) {
    const t = await J(`https://www.tiktok.com/@${TT_USER}`);
    return { takipci: num((t.match(/\*\*([\d.,]+[KMB]?)\*\*Followers/i) || [])[1]), begeni: num((t.match(/\*\*([\d.,]+[KMB]?)\*\*Likes/i) || [])[1]) };
  }
}

export async function videoStats() {
  const [y, t] = await Promise.allSettled([youtube(), tiktok()]);
  const prev = JSON.parse(localStorage.getItem("jarvis.stats") || "null");
  const r = { zaman: new Date().toISOString() };
  if (y.status === "fulfilled" && y.value.length) {
    const v = y.value;
    r.youtube = { son_videolar: v.slice(0, 6), son24saatte_yuklenenlerin_izlenmesi: v.filter((a) => Date.now() - new Date(a.tarih) < 864e5).reduce((s, a) => s + a.izlenme, 0),
      en_iyi: [...v].sort((a, b) => b.izlenme - a.izlenme)[0] };
    if (prev?.youtube) r.youtube.onceki_kontrolden_beri = v.slice(0, 6).map((a) => { const o = prev.youtube.son_videolar.find((b) => b.baslik === a.baslik); return o ? { baslik: a.baslik, artis: a.izlenme - o.izlenme } : null; }).filter(Boolean);
  } else r.youtube = { hata: "YouTube okunamadı" };
  if (t.status === "fulfilled" && t.value.takipci != null) {
    r.tiktok = { ...t.value };
    const tv = t.value.son_videolar;
    if (tv?.length) {
      r.tiktok.son_video = tv[0];
      r.tiktok.en_iyi = [...tv].sort((a, b) => b.izlenme - a.izlenme)[0];
      r.tiktok.son24saatte_yuklenenlerin_izlenmesi = tv.filter((a) => Date.now() - new Date(a.tarih) < 864e5).reduce((s, a) => s + a.izlenme, 0);
      if (prev?.tiktok?.son_videolar) r.tiktok.onceki_kontrolden_beri = tv.slice(0, 6).map((a) => { const o = prev.tiktok.son_videolar.find((b) => b.id === a.id); return o ? { baslik: a.baslik, artis: a.izlenme - o.izlenme } : null; }).filter(Boolean);
    }
    if (prev?.tiktok?.takipci != null) { r.tiktok.takipci_artis = t.value.takipci - prev.tiktok.takipci; r.tiktok.begeni_artis = t.value.begeni - prev.tiktok.begeni; r.tiktok.onceki_kontrol = prev.zaman; }
  } else r.tiktok = { hata: "TikTok okunamadı" };
  r.instagram = "Instagram herkese açık sayılarını giriş yapmadan vermiyor; Instagram için PC açıkken Claude'a baktırılabilir.";
  if (r.youtube.son_videolar || r.tiktok.takipci != null) localStorage.setItem("jarvis.stats", JSON.stringify({ zaman: r.zaman, youtube: r.youtube.son_videolar ? { son_videolar: r.youtube.son_videolar } : prev?.youtube, tiktok: r.tiktok.takipci != null ? r.tiktok : prev?.tiktok }));
  return r;
}
