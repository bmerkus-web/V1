// Draaiende vloer voor banen op een plattegrond (veldrit). De grond is één platte kaart die we per beeldlijn
// terugrekenen naar de wereld (het "Mode 7"-trucje); renners, decor en obstakels staan er als platte plaatjes
// of eenvoudige blokken op. Zo kan de camera echt draaien: haarspelden, zigzaggen en kruisingen.
// Hoogte (talud, brug) faken we met een dek dat boven de vloer zweeft, en de camera gaat mee omhoog.
import { SEG, ROAD_W } from './track.js';
import { SCENERY } from './sprites.js';
import { mod, clamp } from './util.js';

const DEPTH = 1 / Math.tan((80 * Math.PI) / 360);
const PX = 5; // pixels per meter op de kaart
const CAM_H = 3.4, NEAR = 0.3, FAR = 190;
const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

// Hoe scherp het parcours hier is (rad/m): de scherpste knik van net achter tot 15 m voor je. Rechtdoor = 0.
export function bend7(tr, dist) {
  let k = 0;
  for (let d = dist - 5; d <= dist + 15; d += SEG) { const s = tr.segAt(d), q = tr.segs[(s.i + 1) % tr.n]; k = Math.max(k, Math.abs(wrap(q.hd - s.hd)) / tr.step); }
  return k;
}
// Camera bij zijwaarts bewegen: op rechte stukken en in flauwe bochten draait hij nauwelijks mee en volgt hij rustig
// (anders zwiept het beeld bij elk klein stuurtje), in scherpe bochten volledig en snel (anders lijkt het of je glijdt).
// lat = deel van de stuurhoek dat de camera meedraait, rate = hoe snel hij volgt (1/s).
export function swing7(k) {
  const b = clamp((k - 0.03) / 0.07, 0, 1);
  return { lat: 0.25 + 0.75 * b, rate: 4 + 6 * b };
}

export const M7 = {
  // Kaart van de grond tekenen (één keer per baan): gras, parcours met ondergrond, plassen, turbostroken, finishlijn.
  _tex7(tr) {
    const th = tr.theme, b = tr.bounds, W = Math.ceil((b.maxX - b.minX) * PX), H = Math.ceil((b.maxY - b.minY) * PX);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const TX = (x) => (x - b.minX) * PX, TY = (y) => (b.maxY - y) * PX;
    const poly = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(TX(x), TY(y)) : c.moveTo(TX(x), TY(y)))); c.closePath(); c.fill(); };
    // gemaaid gras in banen, met wat plekken
    for (let x = 0; x < W; x += 8 * PX) { c.fillStyle = th.grass[(x / (8 * PX)) & 1]; c.fillRect(x, 0, 8 * PX, H); }
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.06})`; c.beginPath(); c.ellipse(rnd() * W, rnd() * H, 6 + rnd() * 30, 4 + rnd() * 18, rnd() * 3, 0, 7); c.fill(); }
    // open water (de Bosbaan): twee tinten in banen, met lichte golfjes en een donkere oever
    for (const [x0, y0, x1, y1] of tr.water || []) {
      const wc = th.water || ['#2b5670', '#244a62'];
      c.fillStyle = 'rgba(20,30,20,.55)'; c.fillRect(TX(x0) - 4, TY(y1) - 4, (x1 - x0) * PX + 8, (y1 - y0) * PX + 8);
      for (let y = y0; y < y1; y += 4) { c.fillStyle = wc[Math.round((y - y0) / 4) & 1]; c.fillRect(TX(x0), TY(Math.min(y1, y + 4)), (x1 - x0) * PX, Math.min(4, y1 - y) * PX); }
      c.fillStyle = 'rgba(255,240,210,.22)';
      for (let i = 0; i < ((x1 - x0) * (y1 - y0)) / 25; i++) c.fillRect(TX(x0 + rnd() * (x1 - x0)), TY(y0 + rnd() * (y1 - y0)), 4 + rnd() * 14, 1.5);
    }
    const at = (d, lat) => { const p = tr.world(d, lat); return [p.x, p.y]; };
    const quad = (d0, d1, l0, l1, col) => poly([at(d0, l0), at(d0, l1), at(d1, l1), at(d1, l0)], col);
    for (const s of tr.segs) {
      const d0 = s.i * SEG, d1 = d0 + SEG + 0.4;
      if (s.open) { if (!s.gap) quad(d0, d1, -s.wA - 0.08, s.wA + 0.08, 'rgba(0,0,0,.35)'); continue; } // schaduw onder de brug (niet onder het gat)
      if (Math.max(s.y1, s.y2) > 0.4 || Math.min(s.y1, s.y2) < -0.4 || s.camber) continue; // talud, kuil en schuine kant tekenen we als dek
      const col = th.surf[s.surf] || th.road[0];
      quad(d0, d1, -s.wA, s.wA, col);
      if (s.i % 2) quad(d0, d1, -s.wA, s.wA, 'rgba(0,0,0,.07)');
      // details per ondergrond
      if (s.surf === 'grass' || s.surf === 'mud') for (const l of [-0.2, 0.2]) quad(d0, d1 - 0.4, l * s.wA - 0.035, l * s.wA + 0.035, s.surf === 'mud' ? 'rgba(20,10,5,.5)' : 'rgba(60,45,25,.45)'); // bandensporen
      if (s.surf === 'mud' || s.surf === 'sand') for (let i = 0; i < 18; i++) { const [x, y] = at(d0 + rnd() * SEG, (rnd() * 2 - 1) * s.wA * 0.9); c.fillStyle = s.surf === 'mud' ? `rgba(15,8,4,${0.3 + rnd() * 0.3})` : rnd() < 0.5 ? 'rgba(255,240,200,.35)' : 'rgba(120,90,40,.35)'; c.beginPath(); c.arc(TX(x), TY(y), 1 + rnd() * 2.5, 0, 7); c.fill(); }
      if (s.cobble) for (const sd of [-1, 1]) quad(d0, d1, sd * (s.wA - 0.14), sd * s.wA, th.road[0]); // glad gootje langs de rand
      if (s.surf === 'ponton') { // drijvende kunststof blokken: een raster van naden, donkere randen waar het water klotst
        for (let r = 0; r < 5; r++) quad(d0 + r, d0 + r + 0.08, -s.wA, s.wA, 'rgba(40,50,70,.45)');
        for (const l of [-0.5, 0, 0.5]) quad(d0, d1, l * s.wA - 0.012, l * s.wA + 0.012, 'rgba(40,50,70,.45)');
        for (const sd of [-1, 1]) quad(d0, d1, sd * (s.wA - 0.05), sd * (s.wA + 0.04), 'rgba(20,40,60,.6)');
      }
      if (s.surf === 'cobble') for (let r = 0; r < 5; r++) for (let q = -3; q < 3; q++) if ((r + q) & 1) quad(d0 + r, d0 + r + 1, (q / 3) * s.wA, ((q + 1) / 3) * s.wA, 'rgba(255,255,255,.12)');
      if (s.surf === 'asphalt' && s.i % 2 === 0) quad(d0, d0 + 2.5, -0.012, 0.012, th.lane);
      if (s.pad) { quad(d0, d1, s.pad.x - s.pad.w, s.pad.x + s.pad.w, '#16c98a'); quad(d0 + 1, d0 + 2.5, s.pad.x - s.pad.w * 0.7, s.pad.x + s.pad.w * 0.7, '#39ffb0'); }
    }
    for (const o of tr.obstacles) if (o.type === 'puddle') { // plassen: donker water met een glimmend randje
      for (let d = o.at; d < o.at + o.len; d += 0.5) { const k = Math.sin(((d - o.at) / o.len) * Math.PI); quad(d, d + 0.6, o.x - o.w * k, o.x + o.w * k, '#1d2234'); }
      quad(o.at + o.len * 0.3, o.at + o.len * 0.5, o.x - o.w * 0.3, o.x + o.w * 0.1, 'rgba(160,200,255,.35)');
    }
    for (const o of tr.obstacles) if (o.type === 'rail') { // tramspoor: steenstrook, donkere groef en een glimmende rail
      const line = (lw, col) => { c.strokeStyle = col; c.lineWidth = lw; c.lineCap = 'butt'; c.beginPath(); for (let s = 0; s <= o.len + 0.01; s += 1) { const [x, y] = at(o.at + s, o.x0 + o.k * s); s ? c.lineTo(TX(x), TY(y)) : c.moveTo(TX(x), TY(y)); } c.stroke(); };
      line(0.9 * PX, '#6a6662'); line(0.3 * PX, '#3a3836'); // steenstrook; de groef en de rail zelf tekenen we scherp in beeld (_rails7)
    }
    for (let q = -6; q < 6; q++) for (let r = 0; r < 2; r++) quad(r * 0.6, r * 0.6 + 0.6, (q / 6) * tr.segs[0].wA, ((q + 1) / 6) * tr.segs[0].wA, (q + r) & 1 ? '#111' : '#f5f5ff'); // finishlijn
    // Twee resoluties: fijn dichtbij, grof in de verte (minder geflikker)
    const lo = document.createElement('canvas'); lo.width = Math.ceil(W / 4); lo.height = Math.ceil(H / 4);
    lo.getContext('2d').drawImage(cv, 0, 0, lo.width, lo.height);
    const fogC = (() => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = th.fog; k.fillRect(0, 0, 1, 1); return k.getImageData(0, 0, 1, 1).data; })();
    const grass = (() => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = th.grass[1]; k.fillRect(0, 0, 1, 1); return new Uint32Array(k.getImageData(0, 0, 1, 1).data.buffer)[0]; })();
    const starts = new Map(); for (const o of tr.obstacles) (starts.get(o.k0) || starts.set(o.k0, []).get(o.k0)).push(o);
    this.t7 = {
      tr, b, grass, fogC, starts,
      hi: { d: new Uint32Array(c.getImageData(0, 0, W, H).data.buffer), w: W, h: H, px: PX },
      lo: { d: new Uint32Array(lo.getContext('2d').getImageData(0, 0, lo.width, lo.height).data.buffer), w: lo.width, h: lo.height, px: PX / 4 },
    };
  },

  // Camera, lucht, bergen en de vloer.
  _floor7(race, dt, frame) {
    const tr = race.track, th = tr.theme, me = race.me, c = this.c, W = this.W, H = this.H;
    if (!this.t7 || this.t7.tr !== tr) {
      this._tex7(tr); this.yaw7 = null;
      // Alle plaatjes nu al één keer (onzichtbaar klein) tekenen: een telefoon zet ze pas bij de eerste keer klaar op de
      // grafische kaart, en dat gaf midden in de eerste ronde een hapering (de lucht tekent er zo overheen).
      c.globalAlpha = 0.01; for (const k in SCENERY) c.drawImage(SCENERY[k].cv, 0, 0, 1, 1); c.globalAlpha = 1;
    }
    const T = this.t7, f = (W / 2) * DEPTH, hz0 = this.bg.hz;
    const back = (CAM_H * f) / (H * 0.85 - hz0);
    // Achtervolgcamera: recht achter de renner, in de richting waarin hij écht rijdt. Dat is de richting van het
    // parcours waar hij nú is (een klein stukje vooruitkijken), plus de hoek van zijn eigen zijwaartse beweging:
    // stuur je naar binnen of buiten, dan draait het beeld mee.
    const rp = tr.world(me.dist, me.x), ahead = tr.world(me.dist + 4, me.x);
    const lv = (me.steer || 0) * 1.15 * clamp(me.v / 4, 0.25, 1) * ROAD_W; // zijwaartse snelheid door jouw sturen (niet het wiebelen op zand)
    this.lv7 = (this.lv7 || 0) + (lv - (this.lv7 || 0)) * Math.min(1, dt * 6);
    const sw = swing7(bend7(tr, me.dist));
    this.sw7 = this.sw7 ? { lat: this.sw7.lat + (sw.lat - this.sw7.lat) * Math.min(1, dt * 4), rate: this.sw7.rate + (sw.rate - this.sw7.rate) * Math.min(1, dt * 4) } : sw;
    const ty = rp.h + (me.cxd || 0) + wrap(ahead.h - rp.h) * 0.35 + Math.atan2(this.lv7, Math.max(2.5, me.v)) * this.sw7.lat;
    // in een scherpe bocht snel volgen (anders lijkt het of je door de bocht glijdt), rechtdoor rustig
    this.yaw7 = this.yaw7 == null ? ty : this.yaw7 + wrap(ty - this.yaw7) * Math.min(1, dt * this.sw7.rate);
    const yaw = this.yaw7, fx = Math.sin(yaw), fy = Math.cos(yaw);
    const zt = Math.max(rp.z, tr.yAt(me.dist - back) + 0.9 - CAM_H); // afdalen van de brug: net boven het dek blijven (niet erdoorheen), maar niet hoger dan nodig
    this.camZ7 = this.camZ7 == null ? zt : this.camZ7 + (zt - this.camZ7) * Math.min(1, dt * 6);
    const g = tr.segAt(me.dist + 4).grade;
    this.pitch7 = (this.pitch7 || 0) + (clamp(g / 100, -0.3, 0.3) * 0.45 * f - (this.pitch7 || 0)) * Math.min(1, dt * 3); // klimmen: je kijkt omhoog
    const hz = (this.hz = hz0 + this.pitch7);
    const bob = tr.segAt(me.dist).surf === 'ponton' ? Math.sin(race.clock * 2.6) * 0.07 + Math.sin(race.clock * 4.1) * 0.03 : 0; // op de pontons: deinen
    const cam = (this.cam7 = { x: rp.x - fx * back, y: rp.y - fy * back, h: CAM_H + this.camZ7 + bob, fx, fy, rx: fy, ry: -fx, f, hz, W });
    this.tr7 = tr; this.dt7 = dt;
    // lucht, zon en bergen draaien mee
    if (this.pitch7 > 0) { c.fillStyle = th.sky[0]; c.fillRect(0, 0, W, this.pitch7 + 1); }
    c.drawImage(this.bg.sky, 0, this.pitch7);
    const sunA = wrap(2.4 - yaw);
    if (Math.abs(sunA) < 1.2) c.drawImage(this.bg.sun, W / 2 + Math.tan(sunA) * f - this.bg.sun.width / 2, this.bg.sunY + this.pitch7 - this.bg.sun.height / 2);
    this.bg.layers.forEach((cv, i) => {
      const off = mod(yaw * f * (i ? 1 : 0.85), cv.width);
      c.drawImage(cv, -off, hz - cv.height + 2); c.drawImage(cv, cv.width - off, hz - cv.height + 2);
    });
    // in de kuil: de camera zit onder het maaiveld, dus je ziet geen vloer maar de wanden rondom
    this.pit7 = null; // in de kuil zelf: niet knippen (je ziet de wanden van binnen)
    if (cam.h < 0.6) { c.fillStyle = (th.bank || th.grass)[1]; c.fillRect(0, Math.max(0, hz), W, H); for (const s of tr.segs) { const z = (s.wx - cam.x) * fx + (s.wy - cam.y) * fy; s.scr.z1 = s.scr.z2 = z; s.scr.clip = H; s.scr.frame = frame; s.scr.n = 0; } return; }
    // vloer op halve resolutie
    const y0 = Math.max(0, Math.ceil(hz)), w2 = W >> 1, h2 = Math.max(1, (H - y0) >> 1);
    // Eén keer per schermformaat aanmaken (op volle hoogte). Steeds opnieuw aanmaken als de horizon verschuift
    // (klimmen, brug) gaf haperingen op een iPhone: dan moet hij telkens geheugen opruimen.
    if (!this.f7 || this.f7.width !== w2 || this.f7.height !== (H >> 1) + 1) {
      this.f7 = document.createElement('canvas'); this.f7.width = w2; this.f7.height = (H >> 1) + 1;
      this.f7ctx = this.f7.getContext('2d'); this.f7img = this.f7ctx.createImageData(w2, this.f7.height); this.f7D = new Uint32Array(this.f7img.data.buffer);
    }
    const D = this.f7D, b = T.b, fc = T.fogC;
    for (let j = 0; j < h2; j++) {
      const sy = y0 + j * 2 + 1 - hz, z = (cam.h * f) / Math.max(0.5, sy), fog = clamp((z - 70) / 130, 0, 1);
      const k = (z / f) * 2, L = k * PX > 1.6 ? T.lo : T.hi, px = L.px, TD = L.d, TW = L.w, TH = L.h;
      const bx = cam.x + fx * z, by = cam.y + fy * z;
      for (let i = 0; i < w2; i++) {
        const o = (i - w2 / 2 + 0.5) * k, wx = bx + cam.rx * o, wy = by + cam.ry * o;
        const tx = ((wx - b.minX) * px) | 0, ty = ((b.maxY - wy) * px) | 0;
        let col = tx >= 0 && ty >= 0 && tx < TW && ty < TH ? TD[ty * TW + tx] : T.grass;
        if (fog > 0) { const r0 = col & 255, g0 = (col >> 8) & 255, b0 = (col >> 16) & 255; col = 0xff000000 | ((b0 + (fc[2] - b0) * fog) << 16) | ((g0 + (fc[1] - g0) * fog) << 8) | (r0 + (fc[0] - r0) * fog); }
        D[j * w2 + i] = col;
      }
    }
    this.f7ctx.putImageData(this.f7img, 0, 0, 0, 0, w2, h2);
    c.imageSmoothingEnabled = true; c.drawImage(this.f7, 0, 0, w2, h2, 0, y0, W, H - y0 + 1);
    // diepte per segment (voor de volgorde van tekenen)
    for (const s of tr.segs) { const z = (s.wx - cam.x) * fx + (s.wy - cam.y) * fy; s.scr.z1 = s.scr.z2 = z; s.scr.clip = H; s.scr.frame = frame; s.scr.n = 0; }
    this.pit7 = this._pitPath7(tr);
  },

  // Hoe schuin een renner in de bocht hangt (eenheden zoals sturen: 1 = 0,2 rad): eigen sturen plus de bocht zelf.
  // Hellen in de bocht: alleen als reactie op je eigen sturen. Stuur je de bocht in, dan hang je schuiner naarmate
  // de bocht scherper is (zacht opgebouwd, dus niet plotseling). Niet sturen = rechtop, zoals op de wegbanen.
  _lean7(r) {
    const tr = this.tr7, s = tr.segAt(r.dist), q = tr.segs[(s.i + 1) % tr.n], kap = wrap(q.hd - s.hd) / tr.step;
    r._kap7 = (r._kap7 ?? kap) + (kap - (r._kap7 ?? kap)) * Math.min(1, (this.dt7 || 0.016) * 4);
    const st = r.steer || 0, into = Math.sign(st) === Math.sign(r._kap7) ? Math.min(1.2, Math.abs(r._kap7) * 5) : 0;
    return clamp(st * (1 + into), -1.8, 1.8);
  },

  // Vallende sneeuw (schermruimte, met wat diepte); schuift mee als de camera draait.
  _snow7(dt) {
    const c = this.c, W = this.W, H = this.H, yaw = this.yaw7 || 0;
    if (!this.flakes7) { this.flakes7 = Array.from({ length: 160 }, () => ({ x: Math.random() * W, y: Math.random() * H, d: 0.3 + Math.random() * 0.7, ph: Math.random() * 6 })); this.snowYaw = yaw; }
    const dy = wrap(yaw - this.snowYaw) * (W / 2) * DEPTH; this.snowYaw = yaw;
    c.fillStyle = '#fff';
    for (const f of this.flakes7) {
      f.y += (25 + 55 * f.d) * dt; f.x += Math.sin((f.ph += dt * 1.3)) * 12 * dt - dy * f.d;
      if (f.y > H) { f.y = -5; f.x = Math.random() * W; } if (f.x < -10) f.x += W + 20; else if (f.x > W + 10) f.x -= W + 20;
      c.globalAlpha = 0.35 + 0.5 * f.d; c.beginPath(); c.arc(f.x, f.y, 0.8 + 2.2 * f.d, 0, 7); c.fill();
    }
    c.globalAlpha = 1;
  },

  // Wereldpunt → scherm
  _p7(x, y, h) {
    const C = this.cam7, dx = x - C.x, dy = y - C.y, z = dx * C.fx + dy * C.fy;
    if (z < NEAR) return { X: -1e5, Y: -1e5, u: 0, z };
    return { X: C.W / 2 + ((dx * C.rx + dy * C.ry) / z) * C.f, Y: C.hz + ((C.h - h) / z) * C.f, u: C.f / z, z };
  },
  _pt7(seg, t, lat, lift = 0) { const p = this.tr7.world(seg.i * SEG + t * SEG, lat); return this._p7(p.x, p.y, p.z + lift / 2.3); },
  // Vlak in de wereld (punten [x, y, h]), geknipt aan de voorkant van de camera.
  // Vlak in de wereld → schermpunten, geknipt aan de voorkant van de camera (null als er niets overblijft).
  _proj7(pts) {
    const C = this.cam7, cs = pts.map(([x, y, h]) => { const dx = x - C.x, dy = y - C.y; return [dx * C.rx + dy * C.ry, dx * C.fx + dy * C.fy, h]; });
    const out = [];
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i], b = cs[(i + 1) % cs.length];
      if (a[1] >= NEAR) out.push(a);
      if ((a[1] >= NEAR) !== (b[1] >= NEAR)) { const k = (NEAR - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * k, NEAR, a[2] + (b[2] - a[2]) * k]); }
    }
    return out.length < 3 ? null : out.map(([l, z, h]) => [C.W / 2 + (l / z) * C.f, C.hz + ((C.h - h) / z) * C.f]);
  },
  _poly7(pts, col) {
    const sp = this._proj7(pts);
    if (!sp) return;
    const c = this.c; c.fillStyle = col; c.beginPath();
    sp.forEach(([X, Y], i) => (i ? c.lineTo(X, Y) : c.moveTo(X, Y)));
    c.closePath(); c.fill();
  },
  // Kuil: alles onder het maaiveld zie je van buitenaf alleen door de opening (anders bedekt de kuil de grond ervóór).
  // Het knippad is de omtrek van die opening: per segment de buitenrand van de wanden, op hoogte 0.
  _pitPath7(tr) {
    const path = new Path2D(); let any = false;
    for (const s of tr.segs) {
      if (Math.min(s.y1, s.y2) > -0.05 || s.scr.z1 > FAR + 20 || s.scr.z1 < -SEG * 3) continue;
      const d0 = s.i * SEG, d1 = d0 + SEG + 0.3, l0 = s.wA + 0.1 + (Math.abs(s.y1) * 1.1) / ROAD_W, l1 = s.wB + 0.1 + (Math.abs(s.y2) * 1.1) / ROAD_W;
      const a = tr.world(d0, -l0), b = tr.world(d0, l0), c2 = tr.world(d1, l1), d = tr.world(d1, -l1);
      const sp = this._proj7([[a.x, a.y, 0], [b.x, b.y, 0], [c2.x, c2.y, 0], [d.x, d.y, 0]]);
      if (!sp) continue;
      sp.forEach(([X, Y], i) => (i ? path.lineTo(X, Y) : path.moveTo(X, Y))); path.closePath(); any = true;
    }
    return any ? path : null;
  },
  // Blok op het parcours: van afstand d0 tot d1, van lat0 tot lat1 (halve wegbreedtes), hoogte hh.
  _box7(d0, d1, l0, l1, hh, side, top) {
    const tr = this.tr7, C = this.cam7, P = (d, l) => tr.world(d, l);
    const a = P(d0, l0), b = P(d0, l1), cc = P(d1, l1), d = P(d1, l0), bot = [a, b, cc, d];
    const faces = [[0, 1], [1, 2], [2, 3], [3, 0]].map(([i, j]) => {
      const p = bot[i], q = bot[j], z = ((p.x + q.x) / 2 - C.x) * C.fx + ((p.y + q.y) / 2 - C.y) * C.fy;
      return { z, pts: [[p.x, p.y, p.z], [q.x, q.y, q.z], [q.x, q.y, q.z + hh], [p.x, p.y, p.z + hh]] };
    }).sort((u, v) => v.z - u.z);
    if (faces[3].z < 1.5) return; // vlak onder de camera: niet tekenen (geeft rare vlakken)
    for (const fc of faces) this._poly7(fc.pts, side);
    this._poly7(bot.map((p) => [p.x, p.y, p.z + hh]), top);
  },

  // Extra's per segment: talud en brug, linten, obstakels.
  _seg7(seg, t) {
    const tr = this.tr7, th = tr.theme, z = seg.scr.z1, nx = tr.segs[(seg.i + 1) % tr.n], d0 = seg.i * SEG, d1 = d0 + SEG;
    if (z > FAR || z < -SEG * 2) return;
    const W = (d, l) => tr.world(d, l), e = 0.1;
    if (Math.abs(seg.y1) > 0.05 || Math.abs(seg.y2) > 0.05 || seg.camber) {
      const w0 = seg.wA + e, w1 = seg.wB + e, bank = th.bank || ['#1f4a2a', '#173a20'];
      // Van de rand naar de grond (hoogte 0): een talud omhoog of de wand van een kuil omlaag.
      const toGround = (l0, l1, sd, col) => { const a = W(d0, l0), b = W(d1, l1), c2 = W(d1, l1 + (sd * Math.abs(b.z) * 1.1) / ROAD_W), d = W(d0, l0 + (sd * Math.abs(a.z) * 1.1) / ROAD_W); this._poly7([[a.x, a.y, a.z], [b.x, b.y, b.z], [c2.x, c2.y, 0], [d.x, d.y, 0]], col); };
      if (seg.open) { // brug: pilaren onder het dek
        if (seg.i % 2 === 0 && seg.pillar !== false) for (const sd of [-1, 1]) { const p = W(d0, sd * w0), q = W(d0 + 0.4, sd * w0); this._poly7([[p.x, p.y, 0], [q.x, q.y, 0], [q.x, q.y, p.z], [p.x, p.y, p.z]], '#3a2a20'); }
      } else for (const sd of [-1, 1]) {
        if (seg.camber) { // schuine kant: de helling loopt naast de baan door (een heuvelflank), dan naar de grond
          const ext = 6 / ROAD_W, a = W(d0, sd * w0), b = W(d1, sd * w1), a2 = W(d0, sd * (w0 + ext)), b2 = W(d1, sd * (w1 + ext));
          this._poly7([[a.x, a.y, a.z], [b.x, b.y, b.z], [b2.x, b2.y, b2.z], [a2.x, a2.y, a2.z]], bank[sd < 0 ? 0 : 1]);
          toGround(sd * (w0 + ext), sd * (w1 + ext), sd, bank[1]);
        } else toGround(sd * w0, sd * w1, sd, bank[sd < 0 ? 0 : 1]); // talud omhoog of de wand van de kuil
      }
      if (seg.gap) return; // gat in de brug: geen dek, geen leuning (je kijkt zo het water in)
      const a = W(d0, -w0), b = W(d0, w0), c2 = W(d1 + 0.3, w1), d = W(d1 + 0.3, -w1);
      this._poly7([[a.x, a.y, a.z], [b.x, b.y, b.z], [c2.x, c2.y, c2.z], [d.x, d.y, d.z]], seg.open ? (this.cam7.h < a.z ? '#21140c' : '#3a2416') : bank[0]);
      if (seg.stairs) this._stairs7(seg, d0, d1); // echte treden
      else if (this.cam7.h > Math.max(a.z, c2.z) + 0.05) { // van onderen zie je alleen de onderkant van de brug
      const a2 = W(d0, -seg.wA), b2 = W(d0, seg.wA), c3 = W(d1 + 0.3, seg.wB), d3 = W(d1 + 0.3, -seg.wB);
      this._poly7([[a2.x, a2.y, a2.z + 0.01], [b2.x, b2.y, b2.z + 0.01], [c3.x, c3.y, c3.z + 0.01], [d3.x, d3.y, d3.z + 0.01]], th.surf[seg.surf] || th.road[0]);
      if (seg.open && seg.i % 2 === 0) for (let q = 0; q < 5; q++) { const s0 = d0 + q, p = W(s0, -seg.wA), r = W(s0, seg.wA), p2 = W(s0 + 0.12, seg.wA), r2 = W(s0 + 0.12, -seg.wA); this._poly7([[p.x, p.y, p.z + 0.02], [r.x, r.y, r.z + 0.02], [p2.x, p2.y, p2.z + 0.02], [r2.x, r2.y, r2.z + 0.02]], 'rgba(0,0,0,.25)'); }
      }
      if (seg.kick) this._kick7(seg, d0, d1); // schansje voor het gat (op het dek)
    }
    this._rails7(seg, d0, d1); // plat op de grond: vóór het lint, de paaltjes staan erbovenop
    // linten (op de finishstraat en de brug: hekken)
    if (z < 95) {
      const c = this.c, hek = seg.surf === 'asphalt' || seg.open, ht = hek ? 1.05 : 0.85;
      for (const sd of [-1, 1]) {
        const p = W(d0, sd * (seg.wA + 0.06)), q = W(d1, sd * (nx.wA + 0.06));
        const A = this._p7(p.x, p.y, p.z), B = this._p7(p.x, p.y, p.z + ht), C2 = this._p7(q.x, q.y, q.z + ht), D2 = this._p7(q.x, q.y, q.z);
        if (!A.u || A.z < (seg.y1 > 0.3 ? 7 : 2.5)) continue; // vlak voor de camera (en op het talud of de brug wat ruimer): weglaten
        c.fillStyle = hek ? '#b9bccb' : '#e8e8f0'; c.fillRect(A.X - Math.max(1, A.u * 0.03), B.Y, Math.max(2, A.u * 0.06), A.Y - B.Y);
        if (!C2.u || C2.z < (seg.y1 > 0.3 ? 7 : 2.5)) continue;
        if (hek) { c.fillStyle = 'rgba(200,204,216,.55)'; c.beginPath(); c.moveTo(A.X, A.Y); c.lineTo(B.X, B.Y); c.lineTo(C2.X, C2.Y); c.lineTo(D2.X, D2.Y); c.fill(); }
        c.strokeStyle = (th.tape || ['#ff3fa4', '#fff'])[seg.i & 1]; c.lineWidth = Math.max(1, A.u * 0.05);
        c.beginPath(); c.moveTo(B.X, B.Y + A.u * 0.08); c.lineTo(C2.X, C2.Y + C2.u * 0.08); c.stroke();
      }
    }
    if (seg.stage) this._stage7(seg, d0);
    for (const tm of tr.trams || []) if (Math.floor(((tm.d0 + tm.d1) / 2) / SEG) % tr.n === seg.i) this._tram7(tm);
    // obstakels die hier beginnen
    for (const o of this.t7.starts.get(seg.i) || []) {
      if (o.type === 'plank') this._box7(o.at, o.at + 0.15, -seg.wA, seg.wA, 0.4, '#d8d4e4', '#ffffff');
      else if (o.type === 'bale') { for (let q = 0; q < o.len; q += 1.3) this._box7(o.at + q, o.at + Math.min(o.len, q + 1.2), o.x - o.w, o.x + o.w, 0.55, '#c9a23e', '#ecd06a'); }
      else if (o.type === 'log') this._box7(o.at, o.at + o.len, o.x - o.w, o.x + o.w, 0.45, '#5a3a22', '#8a6040');
      else if (o.type === 'toerist') { // toeristen: een plaatje (groepje) op de plek van het obstakel
        const q = tr.world(o.at + o.len / 2, o.x), p = this._p7(q.x, q.y, q.z), def = SCENERY.toerist;
        if (def && p.u && p.z > 3) this.c.drawImage(def.cv, p.X - (def.w * p.u) / 2, p.Y - def.h * p.u, def.w * p.u, def.h * p.u);
      }
      else if (o.type === 'tyres') this._box7(o.at, o.at + o.len, o.x - o.w, o.x + o.w, 0.75, '#1c1c22', '#3a3a44');
    }
  },

  // Toneelboog bovenaan de trap van het Bostheater: zwarte lijst, rode gordijnen die opzij gebonden zijn, een
  // rode valletje met gouden rand en de naam erop. Je rijdt eronderdoor het podium op.
  _stage7(seg, d) {
    const tr = this.tr7, C = this.cam7, c = this.c, w = seg.wA + 0.12, H = 3.4, z0 = tr.world(d, 0).z, P = (l, h) => { const p = tr.world(d, l); return [p.x, p.y, z0 + h]; };
    const p0 = tr.world(d, 0), zc = (p0.x - C.x) * C.fx + (p0.y - C.y) * C.fy;
    if (zc < 3) return; // er vlak onder: niet tekenen (anders vult hij het hele beeld)
    const a = clamp((zc - 3) / 4, 0, 1); c.save(); c.globalAlpha = a;
    for (const sd of [-1, 1]) {
      this._poly7([P(sd * w, 0), P(sd * (w + 0.22), 0), P(sd * (w + 0.22), H + 0.5), P(sd * w, H + 0.5)], '#1c1418'); // zijkant van de lijst
      this._poly7([P(sd * w, H), P(sd * w * 0.42, H), P(sd * w * 0.86, 1.25), P(sd * w * 0.9, 0), P(sd * w, 0)], '#b5121a'); // gordijn, opzij gebonden
      for (const f of [0.55, 0.7, 0.85]) this._poly7([P(sd * w * f, H), P(sd * w * (f + 0.04), H), P(sd * w * Math.max(f + 0.04, 0.9), 1.1), P(sd * w * Math.max(f, 0.88), 1.1)], '#e0333a'); // plooien
      this._poly7([P(sd * w * 0.84, 1.35), P(sd * w * 0.95, 1.35), P(sd * w * 0.95, 1.15), P(sd * w * 0.84, 1.15)], '#ffd166'); // koord
    }
    this._poly7([P(-w - 0.22, H - 0.05), P(w + 0.22, H - 0.05), P(w + 0.22, H + 0.5), P(-w - 0.22, H + 0.5)], '#1c1418'); // bovenkant van de lijst
    this._poly7([P(-w, H - 0.55), P(w, H - 0.55), P(w, H), P(-w, H)], '#c0161b'); // valletje
    this._poly7([P(-w, H - 0.62), P(w, H - 0.62), P(w, H - 0.55), P(-w, H - 0.55)], '#ffd166'); // gouden rand
    const T = this._p7(...P(0, H + 0.22));
    if (T.u > 6) { c.fillStyle = '#ffd166'; c.font = `900 ${Math.min(60, T.u * 0.32)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(seg.stage.text, T.X, T.Y); c.textBaseline = 'alphabetic'; }
    c.restore();
  },

  // Schansje voor het gat in de brug: een oranje wig over de laatste 2,5 m, 0,5 m hoog aan de rand.
  _kick7(seg, d0, d1) {
    const tr = this.tr7, w = seg.wA * 0.8, s0 = d1 - 2.5, H = 0.5, P = (d, l, h) => { const p = tr.world(d, l); return [p.x, p.y, p.z + h]; };
    const C = this.cam7, zc = (d) => { const p = tr.world(d, 0); return (p.x - C.x) * C.fx + (p.y - C.y) * C.fy; };
    if (zc(d1) < 2) return;
    for (const sd of [-1, 1]) this._poly7([P(s0, sd * w, 0.01), P(d1, sd * w, 0.01), P(d1, sd * w, H)], '#8a3a10'); // zijkanten
    this._poly7([P(s0, -w, 0.01), P(s0, w, 0.01), P(d1, w, H), P(d1, -w, H)], '#ff7b1c'); // schuine bovenkant
    for (let k = 0; k < 3; k++) { const a = s0 + 0.4 + k * 0.7, b = a + 0.25, h = (x) => ((x - s0) / 2.5) * H + 0.02; this._poly7([P(a, -w, h(a)), P(a, w, h(a)), P(b, w, h(b)), P(b, -w, h(b))], '#fff4dd'); } // strepen
    this._poly7([P(d1, -w, 0), P(d1, w, 0), P(d1, w, H), P(d1, -w, H)], '#5a2208'); // voorkant (aan de rand van het gat)
  },

  // Tramrails scherp in beeld (niet in de grove grondkaart): per segment het stukje rail, in stapjes van een meter.
  // Een zwarte groef met daarnaast de glimmende stalen kop, zodat je echt een spleet in de grond ziet.
  _rails7(seg, d0, d1) {
    const tr = this.tr7, c = this.c;
    for (const o of tr.obstacles) {
      if (o.type !== 'rail') continue;
      const s0 = Math.max(0, d0 - o.at), s1 = Math.min(o.len, d1 - o.at);
      if (s1 <= s0) continue;
      const side = -(o.sd || 1); // groef aan de binnenkant van het spoor
      const strip = (off, wM, col, minW) => {
        c.strokeStyle = col; c.lineCap = 'round';
        for (let s = s0; s < s1 - 0.01; s += 1) {
          const e = Math.min(s1, s + 1.02), p = tr.world(o.at + s, o.x0 + o.k * s + off), q = tr.world(o.at + e, o.x0 + o.k * e + off);
          const A = this._p7(p.x, p.y, p.z + 0.01), B = this._p7(q.x, q.y, q.z + 0.01);
          if (!A.u || !B.u || A.z < 1.2 || B.z < 1.2) continue;
          c.lineWidth = Math.max(minW, ((A.u + B.u) / 2) * wM); c.beginPath(); c.moveTo(A.X, A.Y); c.lineTo(B.X, B.Y); c.stroke();
        }
      };
      const g = 0.06 / ROAD_W;
      strip(side * g * 1.2, 0.1, '#0b0a0a', 1.5); // groef: smal en pikzwart
      strip(-side * g * 0.4, 0.075, '#f4f6fb', 1.2); // stalen kop, glimt
      strip(-side * g * 1.4, 0.03, 'rgba(0,0,0,.45)', 0.8); // schaduwrandje
    }
  },

  // Tram (lijn 2) als echt blok op de rails: wit met een blauwe en rode band, ramen en een stroomafnemer.
  _tram7(tm) {
    const tr = this.tr7, C = this.cam7, hw = 1.2 / ROAD_W, H0 = 0.35, H1 = 3.3;
    const P = (d, l) => tr.world(d, l), a = P(tm.d0, tm.x0 - hw), b = P(tm.d0, tm.x0 + hw), cc = P(tm.d1, tm.x1 + hw), d = P(tm.d1, tm.x1 - hw);
    const bot = [a, b, cc, d], zc = (p, q) => ((p.x + q.x) / 2 - C.x) * C.fx + ((p.y + q.y) / 2 - C.y) * C.fy;
    if (Math.min(...bot.map((p) => (p.x - C.x) * C.fx + (p.y - C.y) * C.fy)) < 2) return; // vlak voor de camera: weglaten
    const lerp3 = (p, q, t, h) => [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, h];
    const band = (p, q, t0, t1, h0, h1, col) => this._poly7([lerp3(p, q, t0, h0), lerp3(p, q, t1, h0), lerp3(p, q, t1, h1), lerp3(p, q, t0, h1)], col);
    const faces = [[0, 1, 'end'], [1, 2, 'side'], [2, 3, 'end'], [3, 0, 'side']].map(([i, j, k]) => ({ p: bot[i], q: bot[j], k, z: zc(bot[i], bot[j]) })).sort((u, v) => v.z - u.z);
    for (const f of faces) {
      const { p, q } = f;
      band(p, q, 0, 1, H0, H1, f.k === 'side' ? '#f2f3f5' : '#e4e6ec');
      band(p, q, 0, 1, H0, H0 + 0.35, '#1f4fa8'); band(p, q, 0, 1, H0 + 0.35, H0 + 0.47, '#c0161b'); // banden onderaan
      if (f.k === 'side') for (let w = 0; w < 7; w++) band(p, q, 0.06 + w * 0.13, 0.15 + w * 0.13, 1.45, 2.55, '#25324a'); // ramen
      else { band(p, q, 0.12, 0.88, 1.4, 2.7, '#25324a'); band(p, q, 0.38, 0.62, 2.8, 3.15, '#ffd166'); } // voorruit en lijnnummer
    }
    this._poly7(bot.map((p) => [p.x, p.y, H1]), '#c9ccd6');
    const m = P((tm.d0 + tm.d1) / 2, (tm.x0 + tm.x1) / 2), m2 = P((tm.d0 + tm.d1) / 2 + 2, (tm.x0 + tm.x1) / 2), A = this._p7(m.x, m.y, H1), B = this._p7(m2.x, m2.y, H1 + 1.1);
    if (A.u && B.u) { const c = this.c; c.strokeStyle = '#2a2a33'; c.lineWidth = Math.max(1.5, A.u * 0.06); c.beginPath(); c.moveTo(A.X, A.Y); c.lineTo(B.X, B.Y); c.stroke(); } // stroomafnemer
  },

  // Trap: treden van 0,5 m met een houten balk als stootbord, en een leuning aan de linkerkant.
  _stairs7(seg, d0, d1) {
    const tr = this.tr7, th = tr.theme, C = this.cam7, W = (d, l) => tr.world(d, l), L = 0.5, w = seg.wA, wood = th.stairRiser || '#5e3f26', beam = th.stairBeam || '#8d6a46';
    const tread = th.stairTread || th.surf[seg.surf] || th.road[0], steps = [];
    for (let s0 = d0; s0 < d1 - 0.01; s0 += L) {
      const s1 = Math.min(d1 + 0.02, s0 + L), zA = W(s0, 0).z, zB = W(s1, 0).z, p = W(s0 + L / 2, 0);
      steps.push({ s0, s1, zA, zB, zc: (p.x - C.x) * C.fx + (p.y - C.y) * C.fy });
    }
    steps.sort((a, b) => b.zc - a.zc);
    for (const st of steps) {
      const up = st.zB >= st.zA, zt = Math.max(st.zA, st.zB), zl = Math.min(st.zA, st.zB);
      const a = W(st.s0, -w), b = W(st.s0, w), c = W(st.s1, w), d = W(st.s1, -w);
      const dz = (P, Q) => [P.x, P.y]; // alleen x, y; de hoogte zetten we zelf (vlakke treden)
      const ri = up ? [a, b] : [d, c]; // stootbord vooraan bij bergop, achteraan bij bergaf
      this._poly7([[...dz(ri[0]), zl], [...dz(ri[1]), zl], [...dz(ri[1]), zt], [...dz(ri[0]), zt]], wood);
      this._poly7([[...dz(a), zt], [...dz(b), zt], [...dz(c), zt], [...dz(d), zt]], tread);
      const e0 = up ? a : d, e1 = up ? b : c, f0 = W(up ? st.s0 + 0.08 : st.s1 - 0.08, -w), f1 = W(up ? st.s0 + 0.08 : st.s1 - 0.08, w);
      this._poly7([[...dz(e0), zt + 0.01], [...dz(e1), zt + 0.01], [...dz(f1), zt + 0.01], [...dz(f0), zt + 0.01]], beam); // bovenkant van de balk
    }
    // leuning links: paaltjes met een ligger
    const c = this.c; let prev = null;
    for (let s0 = d0; s0 <= d1 + 0.01; s0 += 1.25) {
      const p = W(s0, -(w + 0.08)), z = Math.max(W(s0, 0).z, W(Math.min(d1, s0 + L), 0).z);
      const A = this._p7(p.x, p.y, z), B = this._p7(p.x, p.y, z + 0.95);
      if (!A.u || A.z < 2.5) { prev = null; continue; }
      c.strokeStyle = beam; c.lineWidth = Math.max(1.5, A.u * 0.07); c.beginPath(); c.moveTo(A.X, A.Y); c.lineTo(B.X, B.Y); c.stroke();
      if (prev) { c.lineWidth = Math.max(1.5, A.u * 0.05); c.beginPath(); c.moveTo(prev.X, prev.Y); c.lineTo(B.X, B.Y); c.stroke(); }
      prev = B;
    }
  },

  // Alles wat rechtop staat, van ver naar dichtbij: segmenten (met hun renners en objecten) en los decor.
  _sprites7(race, drawSeg) {
    const tr = race.track, C = this.cam7, c = this.c, items = [];
    for (const s of tr.segs) { const z = s.scr.z1; if (z > -SEG * 2 && z < FAR + 20 && Math.abs((s.wx - C.x) * C.rx + (s.wy - C.y) * C.ry) < z * 1.5 + 30) items.push({ z, s }); }
    for (const fr of tr.free) { const z = (fr.x - C.x) * C.fx + (fr.y - C.y) * C.fy; if (z > NEAR && z < FAR) items.push({ z, fr }); }
    items.sort((a, b) => b.z - a.z);
    for (const it of items) {
      if (it.s) {
        const pit = this.pit7 && Math.min(it.s.y1, it.s.y2) < -0.05; // in de kuil: alleen door de opening te zien
        if (pit) { c.save(); c.clip(this.pit7); }
        drawSeg(it.s);
        if (pit) c.restore();
        continue;
      }
      const def = SCENERY[it.fr.k]; if (!def) continue;
      const p = this._p7(it.fr.x, it.fr.y, it.fr.z || 0), w = def.w * p.u, h = def.h * p.u;
      if (h < 2 || it.z < 4 || p.X + w < 0 || p.X - w > this.W) continue; // vlak voor de camera: weglaten, anders zie je niks
      if (it.z < 9) c.globalAlpha = (it.z - 4) / 5;
      c.drawImage(def.cv, p.X - w / 2, p.Y - h, w, h);
      c.globalAlpha = 1;
    }
  },
};
