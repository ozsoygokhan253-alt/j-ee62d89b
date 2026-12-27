// Jarvis küresi: sese tepki veren, ince çizgili bir "dalga halkası" (canvas).
// Seviye: mikrofon (dinlerken) ya da Jarvis'in kendi sesi (konuşurken). setLevel(0..1) ile beslenir.
let cv, cx, W = 0, H = 0, dpr = 1;
let state = "off", level = 0, target = 0, lastFeed = 0, t0 = performance.now();
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function setLevel(v) { target = Math.max(target, Math.min(1, v)); lastFeed = performance.now(); }
export function setOrbState(s) { state = s; }

function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  const r = cv.getBoundingClientRect();
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Düzgün, tekrarlamayan dalga için birkaç sinüsün toplamı
const wave = (a, t, k) => Math.sin(a * 3 + t * 1.3 + k) * 0.5 + Math.sin(a * 5 - t * 0.9 + k * 2) * 0.3 + Math.sin(a * 9 + t * 2.1 + k * 3) * 0.2;

function frame(now) {
  requestAnimationFrame(frame);
  if (!W || document.hidden) return;
  const t = (now - t0) / 1000;
  // Seviye: hızlı yüksel, yavaş düş
  if (now - lastFeed > 180) target *= 0.9;
  level += (target - level) * (target > level ? 0.35 : 0.08);
  target *= 0.94;

  let amp, alpha, spin = 0;
  switch (state) {
    case "listening": amp = 0.10 + level * 0.9; alpha = 1; break;
    case "speaking": amp = 0.12 + (now - lastFeed < 400 ? level : 0.35 + 0.25 * Math.sin(t * 9)) * 0.9; alpha = 1; break;
    case "thinking": amp = 0.06; alpha = 0.95; spin = t * 2.4; break;
    case "error": amp = 0.04; alpha = 0.7; break;
    case "idle": amp = 0.05 + 0.02 * Math.sin(t * 0.8); alpha = 0.55; break;
    default: amp = 0.03; alpha = 0.22;
  }
  if (reduce) amp = Math.min(amp, 0.08);

  cx.clearRect(0, 0, W, H);
  const cxp = W / 2, cyp = H / 2, R = Math.min(W, H) * 0.30;
  const glass = state === "error" ? "242,165,65" : "127,211,230";

  // Çekirdek ışığı
  const g = cx.createRadialGradient(cxp, cyp, 0, cxp, cyp, R * 1.2);
  g.addColorStop(0, `rgba(${glass},${0.10 * alpha + level * 0.18})`);
  g.addColorStop(1, `rgba(${glass},0)`);
  cx.fillStyle = g; cx.beginPath(); cx.arc(cxp, cyp, R * 1.2, 0, Math.PI * 2); cx.fill();

  // Dalga halkaları: 5 ince çizgi, farklı faz
  const N = 180;
  for (let k = 0; k < 5; k++) {
    cx.beginPath();
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const d = wave(a, t * (state === "speaking" ? 2.2 : 1), k * 0.7) * amp * R * (1 - k * 0.12);
      const r = R * (0.82 + k * 0.045) + d;
      const x = cxp + Math.cos(a + spin * (k % 2 ? -1 : 1) * 0.15) * r, y = cyp + Math.sin(a + spin * (k % 2 ? -1 : 1) * 0.15) * r;
      i ? cx.lineTo(x, y) : cx.moveTo(x, y);
    }
    cx.strokeStyle = `rgba(${glass},${alpha * (0.85 - k * 0.14)})`;
    cx.lineWidth = k === 0 ? 1.6 : 1;
    cx.stroke();
  }

  // Düşünürken: dönen kısa yay parçaları
  if (state === "thinking") {
    cx.lineWidth = 2; cx.strokeStyle = `rgba(${glass},.9)`;
    for (let j = 0; j < 3; j++) {
      const s = spin + (j * Math.PI * 2) / 3;
      cx.beginPath(); cx.arc(cxp, cyp, R * 1.12, s, s + 0.5); cx.stroke();
    }
  }
  // Dış ölçek çizgileri (ince, sabit): küreyi bir alet kadranı gibi çerçeveler
  cx.strokeStyle = `rgba(233,238,241,${0.10 + 0.08 * alpha})`; cx.lineWidth = 1;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, long = i % 6 === 0;
    const r1 = R * 1.28, r2 = r1 + (long ? 10 : 5);
    cx.beginPath(); cx.moveTo(cxp + Math.cos(a) * r1, cyp + Math.sin(a) * r1); cx.lineTo(cxp + Math.cos(a) * r2, cyp + Math.sin(a) * r2); cx.stroke();
  }
}

export function initOrb(canvas) {
  cv = canvas; cx = cv.getContext("2d");
  resize(); addEventListener("resize", resize);
  new ResizeObserver(resize).observe(cv);
  requestAnimationFrame(frame);
}
