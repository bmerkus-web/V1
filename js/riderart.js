// Renners uit het spel als bewegend plaatje in de menu's (welkomstscherm en renner kiezen), met trappende benen.
import { drawRider } from './sprites.js';

// layout(W, H) geeft per renner { x, y, u, color }: y = waar het wiel de grond raakt, u = pixels per meter.
// start() tekent zolang het canvas in beeld is en stopt daarna vanzelf (geen werk tijdens een rit).
export function riderShow(cv, layout) {
  const riders = [];
  let raf = 0, t0 = 0;
  function frame(now) {
    raf = 0;
    if (!cv.getClientRects().length) return;
    const k = Math.min(2, devicePixelRatio || 1), W = Math.round(cv.clientWidth * k), H = Math.round(cv.clientHeight * k);
    if (W && H && (cv.width !== W || cv.height !== H)) { cv.width = W; cv.height = H; }
    const t = (now - t0) / 1000, c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    const list = layout(cv.width, cv.height).sort((a, b) => a.y - b.y);
    list.forEach((p, i) => {
      const r = (riders[i] ||= { mask: 0, steer: 0, _ph: i * 1.7 });
      r.color = p.color;
      r._ph = t * 9 + i * 1.7;
      r.steer = Math.sin(t * 0.9 + i) * 0.08;
      drawRider(c, p.x, p.y, p.u, r, t, {});
    });
    raf = requestAnimationFrame(frame);
  }
  return { start() { if (!raf) { t0 ||= performance.now(); raf = requestAnimationFrame(frame); } } };
}
