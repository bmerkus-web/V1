// Veldrit: een baan op een plattegrond. Het parcours is een lus van hoekpunten met afgeronde bochten
// (x = oost, y = noord, in meter). Elk wegsegment krijgt een plek en richting op de kaart; de render
// tekent dan een draaiende vloer (zie render.js) in plaats van de gewone weg. Voor de rest van het spel
// is het een gewone baan: afstand langs het parcours plus positie links/rechts.
import { mulberry, hashStr, mod } from './util.js';

const SEG = 5, ROAD_W = 4.5; // zelfde als track.js (niet importeren: dat zou een kringverwijzing geven)
export const SURF = { // weerstand (x de gewone rolweerstand), extra gevoel op de trainer, wiebelen van het stuur
  asphalt: { k: 1, feel: 0, wob: 0, slip: 0.5 },
  cobble: { k: 1.6, feel: 2, wob: 0.12, slip: 0.8 },
  grass: { k: 2.4, feel: 1, wob: 0.03, slip: 1 },
  mud: { k: 3.6, feel: 2.5, wob: 0.16, slip: 1.6 },
  sand: { k: 4.4, feel: 3.5, wob: 0.22, slip: 1.3 },
  wood: { k: 1.2, feel: 0, wob: 0, slip: 0.7 },
  ponton: { k: 1.5, feel: 1, wob: 0.14, slip: 1.1 }, // drijvende pontons: vlot, maar ze deinen en zijn nat
};
export const CX_TURN = 1.6; // veldrit: zo snel draait volle stuuruitslag je richting (rad/s)
export const CAMBER_PUSH = 0.7; // schuine kant: zo hard trekt de helling je opzij (halve wegbreedtes per seconde per eenheid helling, x de gladheid)
export const STAIRS_V = 2.4; // trappen: lopen met de fiets op de schouder (m/s)
export const PLANK_V = 4.2; // (niet meer gebruikt voor de speler: zie springen/afstappen)
// Springen en afstappen (één knop): snel genoeg bij een balk = springen; langzamer, of bij een trap = afstappen
// en rennen; nog een keer drukken = weer opstappen. Zonder te drukken tegen een balk of de trap op = een klap.
export const JUMP_V = 4.2; // vanaf ~15 km/u kun je springen
export const AIR = 0.45; // zo lang ben je in de lucht (s)
export const RUN_V = 2.78; // rennen met de fiets op je schouder: hooguit 10 km/u
export const RUN_P = 220; // rennen: met zoveel watt haal je 10 km/u, met de helft ga je half zo snel (op de trap 1,5× zoveel nodig)
export const RUN_FEEL = 6; // extra helling op de trainer tijdens het rennen (%)
export const RAIL_ANGLE = (15 * Math.PI) / 180; // tramspoor: onder een kleinere hoek kruisen = je wiel schiet in de groef
export const AIR_KICK = 0.95; // vanaf het schansje voor het gat in de brug ben je zo lang in de lucht (s)
export const CX_LOOK = 14; // zo ver vooruit kijkt de knop naar een balk of trap (m)

const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const smooth = (k) => k * k * (3 - 2 * k);

export const CX_DEF = {
  id: 'modder',
  name: 'Moddermolen',
  desc: 'Veldrit: smal, bochtig, zand, modder, balken, een trap en een brug.',
  cx: true,
  music: 'kosmo',
  theme: {
    sky: ['#070512', '#1d1240', '#6a2a6a', '#ff9a5a'],
    sun: '#ffcf6b',
    stars: true,
    bg: 'mountains',
    bgColor: ['#1b1838', '#100d24'],
    grass: ['#173d25', '#14361f'],
    road: ['#2e2a3a', '#292534'],
    rumble: ['#ff3fa4', '#f5f5ff'],
    lane: '#ffd166',
    fog: '#3a2a5a',
    tape: ['#ff3fa4', '#f5f5ff'],
    surf: { asphalt: '#2e2a3a', cobble: '#5d566c', grass: '#3f6a2c', mud: '#4a3022', sand: '#c8a466', wood: '#8a5a3a' },
  },
  // [x, y, straal, {s: ondergrond, w: halve breedte}] – de ondergrond geldt vanaf de uitgang van deze bocht.
  wp: [
    [-5, 0, 5, { s: 'asphalt', w: 0.75 }], // 0: finishstraat naar het oosten
    [140, 0, 8, { s: 'grass', w: 0.42 }], // 1: noord, met de trap en het talud
    [140, 76, 6, { s: 'grass', w: 0.4 }], // 2: haarspeld
    [128, 76, 6, { s: 'mud', w: 0.33 }], // 3: zuid door de modder
    [128, 26, 6, { s: 'grass', w: 0.4 }],
    [116, 26, 6, { s: 'sand', w: 0.36 }], // 5: noord door de zandbak
    [116, 76, 6, { s: 'grass', w: 0.4 }],
    [104, 76, 6, { s: 'grass', w: 0.36 }], // 7: zuid over de balken
    [104, 26, 6, { s: 'grass', w: 0.4 }],
    [92, 26, 6, { s: 'grass', w: 0.42 }], // 9: noord langs de strobalen
    [92, 100, 7, { s: 'grass', w: 0.45 }], // 10: west
    [60, 100, 5, { s: 'mud', w: 0.36 }], // 11: zuid door de plassen
    [60, 30, 5, { s: 'cobble', w: 0.4 }], // 12: west over de kasseien
    [40, 30, 5, { s: 'grass', w: 0.4 }], // 13: noord over de boomstam
    [40, 55, 4, { s: 'grass', w: 0.36 }], // 14: oost over de brug
    [78, 55, 4, { s: 'sand', w: 0.36 }], // 15: zuid door het zand
    [78, 15, 5, { s: 'grass', w: 0.4 }], // 16: west door de bandenchicane
    [20, 15, 5, { s: 'grass', w: 0.38 }], // 17: noord, slalom
    [24, 32, 4], [16, 46, 4], [24, 60, 4], [16, 74, 4],
    [20, 100, 6, { s: 'asphalt', w: 0.45 }], // 22: west over een stukje weg
    [-5, 100, 6, { s: 'grass', w: 0.45 }], // 23: zuid terug naar de finish
  ],
  // Hoogte: per been (vanaf de uitgang van de bocht), stukken [van, tot, hoogte aan het eind]. open = brug (je kunt eronderdoor).
  heights: [
    { leg: 1, pts: [[13, 0], [21, 2.6], [29, 2.6], [43, 0]], name: 'Trappenmuur' },
    { leg: 14, pts: [[0, 0], [11, 4.2], [21, 4.2], [30, 0]], open: [11, 21], name: 'De Brug' }, // hoog genoeg om eronderdoor te kijken
  ],
  // Obstakels per been: at = meter vanaf de uitgang van de bocht; x en w in halve wegbreedtes.
  obs: [
    { leg: 1, at: 13, len: 8, type: 'stairs' },
    { leg: 3, at: 10, len: 6, type: 'puddle', x: -0.08, w: 0.22 }, { leg: 3, at: 26, len: 5, type: 'puddle', x: 0.1, w: 0.2 },
    { leg: 7, at: 12, type: 'plank' }, { leg: 7, at: 16, type: 'plank' },
    { leg: 9, at: 15, len: 4, type: 'bale', x: 0, w: 0.13 }, { leg: 9, at: 42, len: 4, type: 'bale', x: -0.2, w: 0.14 },
    { leg: 11, at: 12, len: 6, type: 'puddle', x: 0.05, w: 0.24 }, { leg: 11, at: 30, len: 7, type: 'puddle', x: -0.1, w: 0.22 }, { leg: 11, at: 46, len: 5, type: 'puddle', x: 0.08, w: 0.2 },
    { leg: 13, at: 8, len: 1.2, type: 'log', x: 0.16, w: 0.2 },
    { leg: 16, at: 12, len: 2.5, type: 'tyres', x: -0.2, w: 0.16 }, { leg: 16, at: 22, len: 2.5, type: 'tyres', x: 0.2, w: 0.16 }, { leg: 16, at: 32, len: 2.5, type: 'tyres', x: -0.2, w: 0.16 },
    { leg: 23, at: 30, len: 4, type: 'bale', x: 0.18, w: 0.14 }, { leg: 23, at: 55, type: 'plank' },
  ],
  decor: { crowd: [[1, 6, 30], [14, 2, 28], [7, 4, 22], [3, 4, 30], [11, 4, 50], [9, 6, 60], [16, 4, 46]], props: [[0, 30, 1, 'frites', 3], [23, 70, -1, 'frites', 2]] },
  boxes: [[0, 92], [9, 28], [16, 42], [23, 14]],
  bolts: [[0, 75], [17, 4], [23, 64]],
  pads: [[0, 58, 0], [9, 54, 0.15], [23, 78, 0]],
  start: 45,
  sprint: { leg: 0, from: 55, to: 125, name: 'Finishstraat' },
};

// Hoekpunten met afgeronde bochten → stukken (rechte lijnen en bogen).
function pieces(wp) {
  const m = wp.length, P = (i) => wp[mod(i, m)];
  const corners = [];
  for (let i = 0; i < m; i++) {
    const [ax, ay] = P(i - 1), [bx, by, r] = P(i), [cx, cy] = P(i + 1);
    let d1x = bx - ax, d1y = by - ay, d2x = cx - bx, d2y = cy - by;
    const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
    d1x /= l1; d1y /= l1; d2x /= l2; d2y /= l2;
    const h1 = Math.atan2(d1x, d1y), turn = wrap(Math.atan2(d2x, d2y) - h1); // > 0 = rechtsaf
    const t = r * Math.tan(Math.abs(turn) / 2);
    corners.push({ h1, turn, r, t1: [bx - d1x * t, by - d1y * t], t2: [bx + d2x * t, by + d2y * t] });
  }
  const out = [];
  for (let i = 0; i < m; i++) {
    const a = corners[i], b = corners[(i + 1) % m];
    const len = Math.hypot(b.t1[0] - a.t2[0], b.t1[1] - a.t2[1]);
    out.push({ leg: i, kind: 'line', p: a.t2, h: a.h1 + a.turn, len });
    out.push({ leg: i, kind: 'arc', p: b.t1, h: b.h1, turn: b.turn, r: b.r, len: Math.abs(b.turn) * b.r });
  }
  return out;
}
// Punt op een stuk: plek en richting (0 = noord, met de klok mee).
function at(pc, s) {
  if (pc.kind === 'line') return { x: pc.p[0] + Math.sin(pc.h) * s, y: pc.p[1] + Math.cos(pc.h) * s, h: pc.h };
  const sg = Math.sign(pc.turn), a = s / pc.r, h = pc.h + sg * a;
  const cx = pc.p[0] + Math.cos(pc.h) * pc.r * sg, cy = pc.p[1] - Math.sin(pc.h) * pc.r * sg; // middelpunt (rechts of links van de richting)
  return { x: cx - Math.cos(h) * pc.r * sg, y: cy + Math.sin(h) * pc.r * sg, h };
}

export function buildCx(def) {
  const rng = mulberry(hashStr(def.id));
  const pcs = pieces(def.wp);
  const L = pcs.reduce((s, p) => s + p.len, 0);
  const n = Math.round(L / SEG), step = L / n, total = n * SEG;
  const legStart = [];
  { let s = 0; for (const p of pcs) { if (p.kind === 'line' && legStart[p.leg] == null) legStart[p.leg] = s; s += p.len; } }
  const toD = (s) => (s * SEG) / step; // wereldmeters → afstand in het spel
  const off = def.start || 0; // de start/finishlijn ligt zoveel meter na het begin van been 0 (dan staat het startvak op het rechte stuk)
  const legD = (leg, m) => mod(toD(legStart[leg] - off + m), total);
  // Monsterpunten
  const pts = [];
  for (let k = 0; k <= n; k++) { const s = mod(k * step + off, L); let pi = 0, acc = 0; while (pi < pcs.length - 1 && s > acc + pcs[pi].len) { acc += pcs[pi].len; pi++; } pts.push({ ...at(pcs[pi], Math.min(pcs[pi].len, s - acc)), leg: pcs[pi].leg }); }
  // Ondergrond en breedte per been (geldt tot de volgende instelling)
  const legProps = []; let cur = { s: 'grass', w: 0.4 };
  for (let i = 0; i < def.wp.length; i++) { if (def.wp[i][3]) cur = { ...cur, ...def.wp[i][3] }; legProps[i] = cur; }
  if (!def.wp[0][3]) legProps[0] = cur;
  let width = pts.map((p) => legProps[p.leg].w);
  // Breder stuk (de tribune): per been van-tot in meters vanaf de uitgang van de bocht, met een zachte overgang
  for (const wd of def.wide || []) { const d0 = legD(wd.leg, wd.from), d1 = legD(wd.leg, wd.to); for (let k = Math.floor(d0 / SEG); k <= Math.ceil(d1 / SEG); k++) if (k * SEG >= d0 && k * SEG <= d1) width[k % n] = wd.w; }
  for (let pass = 0; pass < 3; pass++) width = width.map((w, k) => (width[mod(k - 1, n)] + w + width[mod(k + 1, n)]) / 3); // zachte overgang
  // Hoogte
  const y = new Float32Array(n + 1), open = new Uint8Array(n);
  // Een trap is één rechte helling (~45%) die precies op hele segmenten valt: dan zijn alle treden even hoog.
  const STAIR_SLOPE = 0.45, stairPlan = new Map();
  for (const o of def.obs || []) {
    if (o.type !== 'stairs') continue;
    for (const hf of def.heights || []) for (let j = 1; j < hf.pts.length; j++) {
      const [s0, h0] = hf.pts[j - 1], [s1, h1] = hf.pts[j];
      if (hf.leg !== o.leg || h0 === h1 || o.at + (o.len || 0) <= s0 || o.at >= s1) continue;
      const len = Math.max(1, Math.round(Math.abs(h1 - h0) / STAIR_SLOPE / SEG)) * SEG, mid = Math.round(legD(hf.leg, (s0 + s1) / 2) / SEG) * SEG;
      const d0s = h1 > h0 ? Math.round(legD(hf.leg, s0) / SEG) * SEG : mid - len / 2; // bergop: de trap begint onderaan; bergaf: in het midden
      stairPlan.set(hf, { j, d0s: h1 > h0 ? d0s : Math.round(d0s / SEG) * SEG, len, o });
    }
  }
  for (const hf of def.heights || []) {
    const sp = stairPlan.get(hf);
    for (let j = 1; j < hf.pts.length; j++) {
      const [s0, h0] = hf.pts[j - 1], [s1, h1] = hf.pts[j];
      let d0 = legD(hf.leg, s0), d1 = legD(hf.leg, s1);
      if (sp && sp.j === j) { // trap: vlak – rechte helling – vlak
        const a = sp.d0s, b = sp.d0s + sp.len;
        for (let k = Math.floor(Math.min(d0, a) / SEG); k <= Math.ceil(Math.max(d1, b) / SEG); k++) { const d = k * SEG; y[k % n] = d <= a ? h0 : d >= b ? h1 : h0 + ((h1 - h0) * (d - a)) / (b - a); }
        continue;
      }
      for (let k = Math.floor(d0 / SEG); k <= Math.ceil(d1 / SEG); k++) { const d = k * SEG; if (d < d0 || d > d1) continue; y[k % n] = h0 + (h1 - h0) * smooth((d - d0) / (d1 - d0)); }
    }
    if (hf.open) for (let k = Math.floor(legD(hf.leg, hf.open[0]) / SEG); k < Math.ceil(legD(hf.leg, hf.open[1]) / SEG); k++) open[k % n] = 1; // elk segment dat (deels) boven het lagere stuk ligt
  }
  y[n] = y[0];
  // Schuine kant: dwarshelling per segment (meter per meter; > 0 = rechts ligt lager), met een zachte in- en uitloop.
  const camber = new Float32Array(n);
  for (const cf of def.camber || []) {
    const d0 = legD(cf.leg, cf.from), d1 = legD(cf.leg, cf.to);
    for (let k = Math.floor(d0 / SEG); k < Math.ceil(d1 / SEG); k++) { const d = k * SEG + SEG / 2, e = Math.min(1, (d - d0) / 10, (d1 - d) / 10); if (e > 0) camber[k % n] = cf.s * smooth(e); }
  }
  const segs = [];
  for (let k = 0; k < n; k++) {
    const p = pts[k], q = pts[k + 1];
    const kap = wrap(q.h - p.h) / step; // kromming (1/m), > 0 = rechtsaf
    segs.push({
      i: k, curve: Math.max(-3, Math.min(3, kap * 19)), grade: Math.max(-10, Math.min(10, ((y[k + 1] - y[k]) / step) * 100)), y1: y[k], y2: y[k + 1], // steile stukjes: op de trainer hooguit 10%
      sprites: [], objs: [], zone: null, pad: null, arch: null, scr: {}, wA: width[k], wB: width[(k + 1) % n], cobble: false,
      surf: open[k] ? 'wood' : legProps[p.leg].s, wx: p.x, wy: p.y, hd: p.h, open: !!open[k], leg: p.leg, camber: camber[k],
    });
  }
  // Gat in de brug: precies één segment zonder dek, met een schansje in het segment ervoor
  const gaps = [];
  for (const hf of def.heights || []) if (hf.gap != null) { const k = Math.round(legD(hf.leg, hf.gap) / SEG) % n; segs[k].gap = true; segs[(k - 1 + n) % n].kick = true; gaps.push({ at: k * SEG, len: SEG }); }
  // Brug: geen pilaar waar er een ander stuk parcours onderdoor loopt (anders staat hij midden op het pad)
  for (const s of segs) if (s.open) s.pillar = !segs.some((o) => Math.min(Math.abs(o.i - s.i), n - Math.abs(o.i - s.i)) > 4 && Math.hypot(o.wx - s.wx, o.wy - s.wy) < o.wA * ROAD_W + s.wA * ROAD_W + 3);
  // Zones en bogen
  const zones = [];
  if (def.sprint) { const s = def.sprint; zones.push({ id: s.name.toLowerCase(), type: 'sprint', name: s.name, start: Math.round(legD(s.leg, s.from) / SEG) * SEG, end: Math.round(legD(s.leg, s.to) / SEG) * SEG }); }
  for (const hf of def.heights || []) if (hf.name && !hf.open) { const [z0, z1] = hf.zone || [hf.pts[0][0], hf.pts[2][0]], sp = hf.zone && stairPlan.get(hf); zones.push({ id: hf.name.toLowerCase(), type: 'climb', name: hf.name, start: sp ? sp.d0s : Math.round(legD(hf.leg, z0) / SEG) * SEG, end: sp ? sp.d0s + sp.len : Math.round(legD(hf.leg, z1) / SEG) * SEG }); } // de Kuil: het klassement is de trap
  for (const z of zones) {
    for (let k = z.start / SEG; k < z.end / SEG; k++) segs[k % n].zone = z.type;
    segs[(z.start / SEG) % n].arch = { text: z.name.toUpperCase(), color: z.type === 'sprint' ? '#39ffb0' : '#ff7b1c' };
    if (z.type === 'sprint') segs[(z.end / SEG - 1) % n].arch = { text: 'EINDE SPRINT', color: '#f5f5ff' };
  }
  // Toneelboog: bovenaan de trap rij je door de gordijnen het podium op (in plaats van een gewone boog onderaan)
  for (const hf of def.heights || []) { const sp = hf.stage && stairPlan.get(hf); if (!sp) continue; segs[(sp.d0s / SEG) % n].arch = null; segs[((sp.d0s + sp.len) / SEG) % n].stage = { text: hf.name.toUpperCase() }; }
  // Kasseienstroken zoals op de wegbanen: glad gootje langs de randen, eigen klassement (Gouden Kassei) en bogen.
  const cobbles = (def.cobbles || []).map((c) => { const start = Math.round(legD(c.leg, c.from) / SEG) * SEG, end = Math.round(legD(c.leg, c.to) / SEG) * SEG; return { name: c.name, start, end, len: end - start, stars: c.stars || 3 }; });
  for (const c of cobbles) {
    for (let k = c.start / SEG; k < c.end / SEG; k++) { const s = segs[k % n]; s.cobble = true; s.surf = 'cobble'; s.zone = 'cobble'; }
    zones.push({ id: c.name.toLowerCase(), type: 'cobble', name: c.name, start: c.start, end: c.end, stars: c.stars });
    segs[(c.start / SEG) % n].arch = { text: `KASSEIEN · ${c.name.toUpperCase()} ${'★'.repeat(c.stars)}`, color: '#d9d2e6' };
    segs[(c.end / SEG - 1) % n].arch = { text: 'EINDE KASSEIEN', color: '#f5f5ff' };
  }
  for (const hf of def.heights || []) if (hf.open && hf.name && hf.gap != null) segs[Math.round(legD(hf.leg, hf.pts[0][0]) / SEG) % n].arch = { text: hf.name.toUpperCase(), color: '#ff7b1c' }; // boog aan de voet van de brug
  segs[0].arch = { text: 'START · FINISH', color: '#ff3fa4' };
  // Obstakels (zelfde vorm als bij de gewone banen; block = je kunt er niet doorheen)
  const stairOf = new Map([...stairPlan.values()].map((p) => [p.o, p]));
  const obstacles = (def.obs || []).flatMap((o) => {
    if (o.type === 'rails') { // tramspoor op een recht stuk: van from naar to (halve wegbreedtes, het midden van het spoor) over len meter
      const d = legD(o.leg, o.at), len = toD(o.len), k = (o.to - o.from) / len, g = 1.435 / 2 / ROAD_W; // spoorbreedte 1435 mm
      return [-1, 1].map((sd) => ({ type: 'rail', at: d, len, x: 0, w: 1.2, x0: o.from + sd * g, k, sd, block: false })); // sd: welke van de twee rails (-1 links, 1 rechts)
    }
    const sp = stairOf.get(o), d = sp ? sp.d0s : legD(o.leg, o.at), len = sp ? sp.len - 0.01 : toD(o.len ?? 0.6); // de trap valt precies op de rechte helling
    const block = !['plank', 'stairs', 'puddle', 'bump'].includes(o.type); // toeristen e.d. zijn een blokkade
    return [{ type: o.type, at: d, len, x: o.x ?? 0, w: o.w ?? 1.2, block }];
  });
  for (const o of obstacles) {
    const k0 = Math.floor(o.at / SEG), k1 = Math.max(k0 + 1, Math.ceil((o.at + o.len) / SEG));
    o.k0 = k0 % n;
    if (o.type === 'rail') continue; // de rails liggen plat op de grond (zie de vloer), het spel kijkt naar de schuine lijn
    for (let k = k0; k < k1; k++) { const s = segs[k % n]; if (o.type === 'stairs') s.stairs = true; else if (o.type === 'puddle') s.puddle = o; else if (!s.obs || o.block) s.obs = o; }
  }
  const trams = (def.obs || []).filter((o) => o.type === 'rails' && o.tram).map((o) => {
    const d0 = legD(o.leg, o.at), len = toD(o.len), lat = (s) => o.from + ((o.to - o.from) * s) / len, a = len - toD(o.tram) - toD(1);
    return { d0: d0 + a, d1: d0 + len - toD(1), x0: lat(a), x1: lat(len - toD(1)) }; // aan het eind van het spoor, net naast het pad
  });
  const inObs = (d, x, m = 0.1) => obstacles.some((o) => d > o.at - 6 && d < o.at + o.len + 6 && (o.type === 'stairs' || (o.block && Math.abs(x - o.x) < o.w + m)));
  // Items: rijtjes boxen, blitzjes in slalom, turbostroken
  const objects = [];
  const wAt = (d) => { const m = mod(d, total), s = segs[Math.floor(m / SEG) % n]; return s.wA + (s.wB - s.wA) * ((m % SEG) / SEG); };
  const add = (type, d, x) => { d = mod(d, total); if (segs[Math.floor(d / SEG) % n].cobble || inObs(d, x) || segs[Math.floor(d / SEG) % n].y1 > 0.2) return; const o = { id: objects.length, type, d, x }; objects.push(o); segs[Math.floor(d / SEG) % n].objs.push(o); };
  for (const [leg, m] of def.boxes || []) { const d = legD(leg, m), w = wAt(d) * 0.7; for (const f of [-1, -1 / 3, 1 / 3, 1]) add('box', d, f * w); }
  for (const [leg, m] of def.bolts || []) { const d0 = legD(leg, m), side = rng() < 0.5 ? 1 : -1; for (let b = 0; b < 5; b++) { const d = d0 + b * 9; add('bolt', d, side * (b % 2 ? -1 : 1) * wAt(d) * 0.55); } }
  for (const [leg, m, x] of def.pads || []) {
    const d = legD(leg, m), s = Math.floor(d / SEG);
    for (let k = 0; k < 3; k++) segs[(s + k) % n].pad = { x, w: 0.12 };
    objects.push({ id: objects.length, type: 'pad', d: s * SEG, x, len: 3 * SEG, w: 0.12 });
  }
  // Decor op de kaart: alleen waar het niet op (of vlak naast) het parcours staat
  const water = def.water || []; // [x0, y0, x1, y1]: open water (de Bosbaan)
  const wet = (x, yy, m = 0) => water.some(([x0, y0, x1, y1]) => x > x0 - m && x < x1 + m && yy > y0 - m && yy < y1 + m);
  const tramAt = trams.map((t) => { const p = (dd, l) => { const s = segs[Math.floor(mod(dd, total) / SEG) % n]; return [s.wx + Math.cos(s.hd) * l * ROAD_W, s.wy - Math.sin(s.hd) * l * ROAD_W]; }; const a = p(t.d0, t.x0), b = p(t.d1, t.x1); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
  const clear = (x, yy, m) => !wet(x, yy, m * 0.5) && tramAt.every(([tx, ty]) => Math.hypot(tx - x, ty - yy) > 9 + m) && segs.every((s) => Math.hypot(s.wx - x, s.wy - yy) > s.wA * ROAD_W + m);
  const free = [];
  const world = (d, lat) => { const m = mod(d, total), k = Math.floor(m / SEG) % n, t = (m % SEG) / SEG, s = segs[k], q = segs[(k + 1) % n], h = s.hd + wrap(q.hd - s.hd) * t, o = lat * ROAD_W; return { x: s.wx + (q.wx - s.wx) * t + Math.cos(h) * o, y: s.wy + (q.wy - s.wy) * t - Math.sin(h) * o, z: s.y1 + (s.y2 - s.y1) * t }; };
  // Plaatjes draaien altijd naar je toe: houd de hele breedte (plus wat ruimte) vrij van élk stuk parcours.
  const SIZE = { crowd: 3, billboard: 9, frites: 6, snowman: 2, pine: 5, patat: 6, grachten: 12, tower: 4, goat: 1.2, kids: 3, goat2: 1.2, fans: 1.6, amfi: 12, podium: 10, molen: 9, struis: 1.7, ei: 0.7, wallen: 4, dam: 3.2, tram: 12, paal: 0.4, blossom: 6, bikes: 4, heron: 1.2 };
  const minX0 = Math.min(...segs.map((s) => s.wx)), maxX0 = Math.max(...segs.map((s) => s.wx)), minY0 = Math.min(...segs.map((s) => s.wy)), maxY0 = Math.max(...segs.map((s) => s.wy));
  const near = (k, side, sp, extra = 0, high = false) => {
    if (!SIZE[sp]) SIZE[sp] = 3;
    const s = segs[k % n], half = SIZE[sp] / 2, o = side * (s.wA * ROAD_W + 0.9 + half + extra), x = s.wx + Math.cos(s.hd) * o, yy = s.wy - Math.sin(s.hd) * o;
    if ((s.y1 < 0.2 || high) && clear(x, yy, half + 0.7)) free.push({ k: sp, x, y: yy, z: high ? s.y1 : 0 }); // high: op de hoogte van het pad ernaast
  };
  const legK = (leg, m) => Math.floor(legD(leg, m) / SEG);
  const D = def.decor || {};
  for (let m = 4; m < (D.straight ?? 125); m += 4) { near(legK(0, m), -1, 'crowd'); if (m % 8 === 4) near(legK(0, m), 1, m % 32 === 4 ? 'billboard' : 'crowd'); }
  for (const [leg, a, b, side] of D.crowd || []) for (let m = a; m < b; m += 4) near(legK(leg, m), side ?? (leg % 2 ? 1 : -1), 'crowd');
  for (const [leg, m, side, k, extra] of D.props || []) near(legK(leg, m), side, k, extra);
  for (const [leg, a, b, every, k, extra] of D.rows || []) for (let m = a; m < b; m += every) for (const side of [-1, 1]) near(legK(leg, m), side, k, extra); // rijtjes aan beide kanten (paaltjes, geitjes)
  for (const [leg, a, b, every, k, extra] of D.rowsHigh || []) for (let m = a; m < b; m += every) for (const side of [-1, 1]) near(legK(leg, m), side, k, extra, true); // naast een verhoogd stuk: op de grond ernaast, even hoog als het
  // Publiek op een verhoogd stuk (de trap en het plateau van het Bostheater): staat ìn het pad, aan de rand, op de hoogte van de treden
  for (const [leg, a, b, every, k] of D.onDeck || []) for (let m = a; m <= b; m += every) for (const sd of [-1, 1]) {
    const d = legD(leg, m), sg = segs[Math.floor(d / SEG) % n], lat = sd * (sg.wA - 0.075), p = world(d, lat);
    free.push({ k, x: p.x, y: p.y, z: p.z });
  }
  for (const [x, yy, k] of D.free || []) free.push({ k, x, y: yy }); // op een vaste plek (bootjes op het water)
  const trees = D.trees || ['oak'];
  for (let i = 0; i < (D.n ?? 260); i++) { // bomen en lichtmasten verspreid over het veld en eromheen
    const x = minX0 - 40 + rng() * (maxX0 - minX0 + 80), yy = minY0 - 30 + rng() * (maxY0 - minY0 + 60), k = rng() < (D.lamps ?? 0.12) ? 'lamp' : trees[Math.floor(rng() * trees.length)];
    if (clear(x, yy, 6)) free.push({ k, x, y: yy });
  }
  const minX = Math.min(...segs.map((s) => s.wx)) - 50, maxX = Math.max(...segs.map((s) => s.wx)) + 50;
  const minY = Math.min(...segs.map((s) => s.wy)) - 50, maxY = Math.max(...segs.map((s) => s.wy)) + 50;
  return {
    id: def.id, name: def.name, desc: def.desc, theme: def.theme, music: def.music,
    segs, n, length: total, zones, objects, cut: null, cobbles, obstacles, m7: true, free, water, trams, gaps, bounds: { minX, maxX, minY, maxY }, step,
    obsAt(d, x) { const o = this.segAt(d).obs; return o && o.block && Math.abs(x - o.x) < o.w ? o : null; },
    wAt,
    segAt(d) { return segs[Math.floor(mod(d, total) / SEG) % n]; },
    yAt(d) { const m = mod(d, total), s = segs[Math.floor(m / SEG) % n]; return s.y1 + (s.y2 - s.y1) * ((m % SEG) / SEG); },
    // Plek op de kaart: afstand + positie links/rechts (halve wegbreedtes) → x, y (meter), hoogte en richting
    world(d, lat = 0) {
      const m = mod(d, total), k = Math.floor(m / SEG) % n, t = (m % SEG) / SEG, s = segs[k], q = segs[(k + 1) % n];
      const h = s.hd + wrap(q.hd - s.hd) * t, o = lat * ROAD_W;
      return { x: s.wx + (q.wx - s.wx) * t + Math.cos(h) * o, y: s.wy + (q.wy - s.wy) * t - Math.sin(h) * o, z: s.y1 + (s.y2 - s.y1) * t - (s.camber + (q.camber - s.camber) * t) * o, h }; // schuine kant: rechts lager bij camber > 0
    },
    climbTotal: segs.reduce((s, g) => s + Math.max(0, g.y2 - g.y1), 0),
  };
}

// Maanhoven: nachtcross in de sneeuw, met witte duinen, de Kuil en een schuine kant langs de bosrand.
export const SNOW_DEF = {
  id: 'maanhoven',
  name: 'Maanhoven',
  desc: 'Nachtcross in de sneeuw: witte duinen, de Kuil in en uit, en een gladde schuine kant langs het bos.',
  cx: true,
  music: 'kosmo',
  theme: {
    sky: ['#01020a', '#08112b', '#16264d', '#2f4a78'],
    sun: '#eef4ff', // de maan
    stars: true,
    snow: true,
    bg: 'mountains',
    bgColor: ['#5d6d90', '#3c4a6b'],
    grass: ['#cdd6e6', '#c2ccde'],
    road: ['#3a3f50', '#34394a'],
    rumble: ['#ff3fa4', '#f5f5ff'],
    lane: '#ffd166',
    fog: '#22305a',
    tape: ['#ff3fa4', '#7df9ff'],
    bank: ['#bac5d9', '#a6b2ca'], // sneeuwhellingen en de wanden van de kuil
    surf: { asphalt: '#3a3f50', cobble: '#7a8296', grass: '#9aa4b8', mud: '#5d544c', sand: '#cdb88f', wood: '#7a5a42' },
  },
  wp: [
    [-5, 0, 6, { s: 'asphalt', w: 0.75 }], // 0: Maanstraat, onder de lichtmasten
    [140, 0, 8, { s: 'sand', w: 0.45 }], // 1: Witte Duinen, noord
    [140, 72, 6, { s: 'grass', w: 0.4 }],
    [128, 72, 6, { s: 'sand', w: 0.38 }], // 3: duinen, zuid
    [128, 20, 6, { s: 'grass', w: 0.4 }],
    [116, 20, 6, { s: 'sand', w: 0.42 }], // 5: het lange duin, noord
    [116, 95, 7, { s: 'grass', w: 0.42 }], // 6: west, de Kuil in en uit
    [20, 95, 6, { s: 'grass', w: 0.38 }], // 7: zuid, de schuine kant langs het bos
    [20, 30, 6, { s: 'grass', w: 0.4 }],
    [45, 30, 5, { s: 'mud', w: 0.36 }], // 9: slingers door de sneeuwbrij
    [45, 80, 5, { s: 'grass', w: 0.4 }],
    [57, 80, 5, { s: 'grass', w: 0.36 }], // 11: de balken
    [57, 30, 5, { s: 'grass', w: 0.4 }],
    [69, 30, 5, { s: 'mud', w: 0.36 }],
    [69, 80, 5, { s: 'grass', w: 0.4 }],
    [81, 80, 5, { s: 'grass', w: 0.38 }],
    [81, 30, 5, { s: 'grass', w: 0.4 }],
    [93, 30, 5, { s: 'mud', w: 0.36 }],
    [93, 80, 5, { s: 'grass', w: 0.4 }],
    [105, 80, 5, { s: 'grass', w: 0.42 }], // 19: lang naar het zuiden
    [105, 15, 6, { s: 'grass', w: 0.42 }], // 20: west terug, slalom
    [62, 11, 4], [44, 18, 4], [26, 11, 4],
    [-5, 15, 6, { s: 'grass', w: 0.45 }], // 24: naar de finish
  ],
  heights: [
    { leg: 1, pts: [[6, 0], [11, 1.8], [15, 1.8], [20, 0], [26, 0], [31, 2.2], [34, 2.2], [39, 0], [46, 0], [50, 1.5], [53, 1.5], [57, 0]] }, // duintoppen
    { leg: 5, pts: [[8, 0], [16, 2.6], [22, 2.6], [30, 0], [38, 0], [44, 1.6], [48, 1.6], [54, 0]], name: 'Witte Duinen' },
    { leg: 6, pts: [[24, 0], [33, -4.5], [45, -4.5], [53, 0]], name: 'De Kuil', zone: [45, 53] }, // steil naar beneden, de trap weer op (klassement: de trap)
  ],
  camber: [{ leg: 7, from: 6, to: 50, s: 0.45 }], // links hoger, rechts (oost) lager
  cobbles: [{ leg: 19, from: 3, to: 53, name: 'Maankeien', stars: 3 }], // ijzige keien, met een glad gootje langs de rand
  obs: [
    { leg: 6, at: 45, len: 8, type: 'stairs' },
    { leg: 6, at: 37, len: 5, type: 'puddle', x: 0.05, w: 0.22 },
    { leg: 7, at: 28, len: 6, type: 'puddle', x: 0.1, w: 0.2 },
    { leg: 11, at: 14, type: 'plank' }, { leg: 11, at: 18, type: 'plank' },
    { leg: 13, at: 12, len: 4, type: 'bale', x: 0.12, w: 0.13 },
    { leg: 17, at: 20, len: 4, type: 'bale', x: -0.12, w: 0.13 },
    { leg: 20, at: 10, len: 2.5, type: 'tyres', x: -0.2, w: 0.16 }, { leg: 20, at: 22, len: 2.5, type: 'tyres', x: 0.2, w: 0.16 },
    { leg: 22, at: 6, len: 1.2, type: 'log', x: -0.16, w: 0.2 },
  ],
  decor: {
    trees: ['pine', 'pine', 'pine', 'snowman'], lamps: 0.18, n: 320,
    crowd: [[1, 4, 60], [6, 18, 60, -1], [6, 18, 60, 1], [7, 4, 50, -1], [11, 6, 40], [19, 6, 50, 1], [20, 6, 36, 1]],
    props: [[0, 30, 1, 'frites', 3], [0, 80, 1, 'frites', 3], [6, 30, -1, 'snowman', 4], [19, 30, 1, 'snowman', 3]],
  },
  start: 45,
  boxes: [[0, 92], [5, 60], [15, 24], [9, 6]],
  bolts: [[0, 72], [15, 4], [17, 30]],
  pads: [[0, 58, 0], [14, 20, 0], [24, 2, 0]],
  sprint: { leg: 0, from: 55, to: 125, name: 'Maanstraat' },
};

// Cross in het Bos: middagcross in het Amsterdamse Bos. De Sprong over 't Ij over de Bosbaan (met een gat erin), pontons over het water
// (en onder de brug door), de Hazenheuvel, het strandje van de Grote Vijver, de geitenboerderij, grachtenklinkers
// tussen de Amsterdammertjes en het Bloesempark. Aan de horizon de torens van de Zuidas.
export const BOS_DEF = {
  id: 'bos',
  name: 'Cross in het Bos',
  desc: "Amsterdamse Bos: de Sprong over 't Ij (met een gat!), pontons onder de brug door, geitjes, tramrails en grachtenklinkers.",
  cx: true,
  music: 'polder',
  theme: {
    sky: ['#1b2447', '#3d4f86', '#d98a6a', '#ffd08a'],
    sun: '#fff0b8',
    bg: 'city', // de Zuidas
    bgColor: ['#4a5683', '#2f3a62'],
    grass: ['#2f5a2c', '#2a5228'],
    road: ['#3a3a44', '#34343e'],
    rumble: ['#ff3b3b', '#f5f5ff'],
    lane: '#ffd166',
    fog: '#8a8fb0',
    tape: ['#ff3b3b', '#f5f5ff'], // rood-wit, zoals de stad
    bank: ['#3c6a34', '#335c2d'],
    water: ['#2b5670', '#244a62'],
    surf: { asphalt: '#3a3a44', cobble: '#7a4a3a', grass: '#4b7a34', mud: '#4a3424', sand: '#d8c08a', wood: '#7a5a3e', ponton: '#c9ced6' },
    stairTread: '#b6b8c4', stairRiser: '#7d7f8e', stairBeam: '#d3d5de', // stenen tribune in plaats van houten trap
  },
  water: [[-150, 40, 290, 64]], // de Bosbaan (een stuk ervan)
  wp: [
    [-80, 20, 6, { s: 'asphalt', w: 0.75 }], // 0: Bosbaanboulevard, langs het water en de finishtoren
    [100, 20, 7, { s: 'grass', w: 0.42 }], // 1: noord, de Sprong over 't Ij over de Bosbaan
    [100, 104, 6, { s: 'grass', w: 0.42 }], // 2: west langs het Bostheater
    [40, 104, 5, { s: 'mud', w: 0.36 }], // 3: zuid, de natte oever
    [40, 72, 4, { s: 'ponton', w: 0.36 }], // 4: de steiger af, het water op
    [52, 52, 5, { s: 'ponton', w: 0.36 }], // 5: Pontonpad, oost over het water en onder de brug door
    [200, 52, 5, { s: 'ponton', w: 0.36 }], // 6: terug naar de zuidoever
    [212, 30, 6, { s: 'grass', w: 0.4 }], // 7: zuid, de Hazenheuvel
    [212, -50, 6, { s: 'grass', w: 0.4 }],
    [194, -50, 5, { s: 'mud', w: 0.36 }], // 9: noord door de modder
    [194, 4, 5, { s: 'grass', w: 0.4 }],
    [176, 4, 5, { s: 'sand', w: 0.4 }], // 11: zuid over het strandje van de Grote Vijver
    [176, -50, 6, { s: 'grass', w: 0.4 }], // 12: west door de Ridammerhoeve (geitjes!)
    [40, -50, 5, { s: 'cobble', w: 0.42 }], // 13: noord over de grachtenklinkers
    [40, 0, 5, { s: 'grass', w: 0.4 }], // 14: west
    [-30, 0, 5, { s: 'grass', w: 0.38 }], // 15: zuid door het Bloesempark, slingers
    [-22, -16, 4], [-38, -30, 4], [-30, -50, 5, { s: 'grass', w: 0.4 }],
    [-100, -50, 6, { s: 'grass', w: 0.42 }], // 19: noord terug naar de finish
    [-100, 20, 6],
  ],
  wide: [{ leg: 2, from: 3, to: 44, w: 0.8 }], // de tribune: breed, je rent over de hele trap omhoog
  heights: [
    { leg: 1, pts: [[0, 0], [10, 4.5], [56, 4.5], [66, 0]], open: [10, 56], name: "Sprong over 't Ij", gap: 30 }, // hoog genoeg om er met de pontons onderdoor te rijden; gap: hier zit een gat (met een schansje ervoor)
    { leg: 7, pts: [[4, 0], [24, 3.2], [48, 3.2], [64, 0]], name: 'Hazenheuvel' }, // een echte klim: ~44 m lang
    { leg: 2, pts: [[2, 0], [12, 0], [22, 2.25], [34, 2.25], [46, 0]], name: 'Bostheater', zone: [12, 22], stage: true }, // de tribune: een korte trap omhoog (het klassement is de trap), bovenaan door de toneelboog het podium op, rustig weer naar beneden
  ],
  cobbles: [{ leg: 13, from: 3, to: 45, name: 'Grachtenklinkers', stars: 2 }],
  camber: [{ leg: 18, from: 8, to: 54, s: 0.45 }], // de schuine oever langs het Bloesempark: je glijdt naar het noorden
  obs: [
    { leg: 2, at: 12, len: 5, type: 'stairs' }, // de tribune van het Bostheater
    { leg: 3, at: 6, len: 5, type: 'puddle', x: 0.05, w: 0.22 },
    { leg: 5, at: 30, len: 4, type: 'puddle', x: -0.1, w: 0.2 }, { leg: 5, at: 104, len: 4, type: 'puddle', x: 0.1, w: 0.2 }, // golfjes over de pontons
    { leg: 9, at: 12, len: 6, type: 'puddle', x: 0.08, w: 0.22 }, { leg: 9, at: 32, len: 6, type: 'puddle', x: -0.08, w: 0.22 },
    { leg: 11, at: 24, len: 1.2, type: 'log', x: -0.16, w: 0.2 },
    { leg: 12, at: 20, len: 4, type: 'bale', x: -0.18, w: 0.14 }, { leg: 12, at: 48, len: 4, type: 'bale', x: 0.18, w: 0.14 }, { leg: 12, at: 76, len: 4, type: 'bale', x: -0.18, w: 0.14 },
    { leg: 14, at: 3, len: 55, type: 'rails', from: 0.55, to: -1.35, tram: 14 }, // tramspoor bijna evenwijdig over het pad, de tram staat aan het eind erop
    { leg: 19, at: 20, type: 'plank' }, { leg: 19, at: 24, type: 'plank' },
    { leg: 0, at: 118, len: 1.6, type: 'toerist', x: -0.28, w: 0.2 }, { leg: 0, at: 140, len: 1.6, type: 'toerist', x: 0.3, w: 0.2 }, // toeristen op de boulevard
    { leg: 13, at: 30, len: 1.6, type: 'toerist', x: -0.2, w: 0.2 },
    { leg: 19, at: 46, len: 1.6, type: 'toerist', x: 0.2, w: 0.2 },
  ],
  decor: {
    trees: ['oak', 'oak', 'oak', 'poplar'], lamps: 0.04, n: 340,
    crowd: [[1, 70, 80, -1], [2, 4, 50, -1], [2, 4, 50, 1], [7, 6, 60, -1], [11, 4, 40, 1], [12, 100, 120, 1], [15, 4, 14, 1], [19, 4, 60, 1]],
    props: [
      [0, 30, -1, 'grachten', 5], [0, 62, -1, 'grachten', 5], [0, 94, -1, 'grachten', 5], [0, 126, -1, 'grachten', 5], // achter het publiek
      [0, 46, -1, 'wallen', 4], [19, 38, -1, 'molen', 8], [19, 28, -1, 'struis', 1], [19, 34, -1, 'struis', 3], [19, 52, -1, 'struis', 1], [19, 30, -1, 'ei', 0.3], [19, 48, -1, 'ei', 0.3],
      [0, 40, 1, 'tower', 1], [0, 18, 1, 'patat', 2], [0, 110, -1, 'bikes', 1], [19, 40, -1, 'bikes', 1],
      [3, 16, 1, 'heron', 1], [6, 16, -1, 'heron', 1], [2, 30, 1, 'heron', 9],
      [12, 10, -1, 'kids', 1], [12, 34, 1, 'kids', 1], [12, 62, -1, 'kids', 1], [12, 90, 1, 'kids', 1],
      [15, 10, -1, 'blossom', 2], [15, 22, -1, 'blossom', 4], [17, 6, 1, 'blossom', 3], [18, 8, -1, 'blossom', 2], [18, 30, 1, 'blossom', 3], [18, 52, -1, 'blossom', 2],
    ],
    onDeck: [[2, 12.4, 16.4, 1, 'fans'], [2, 22, 38, 2.2, 'fans']], // publiek op de treden en voor de tribunes op het podium
    rowsHigh: [[2, 29, 30, 7, 'amfi', 1.2]], // één tribune aan elke kant van het podium, op dezelfde hoogte // zitrijen van het Bostheater langs de trap en het podium
    rows: [[13, 4, 46, 5, 'paal', 0.2], [12, 6, 130, 9, 'goat', 1.5], [12, 10, 130, 13, 'goat2', 5]], // Amsterdammertjes langs de klinkers, geitjes in de wei
    free: [[-120, 52, 'boat'], [-40, 46, 'boat'], [-15, 58, 'boat'], [150, 45, 'boat'], [250, 57, 'boat'], // roeiers op de Bosbaan
      [128, 20, 'dam'], [126, 37, 'wallen'], // aan het eind van de finishstraat, recht voor je neus voor de bocht
      [219, 42.5, 'pont'], [31, 58, 'rondvaart'], [112, 45, 'waterfiets'], [117, 46.5, 'waterfiets'], [121, 44.5, 'waterfiets']], // op het water: de pont net na de laatste pontonbocht (links), de rondvaartboot rechts op weg naar de pontons, waterfietsen onder de brug
  },
  start: 50,
  boxes: [[0, 132], [5, 70], [12, 110], [19, 34]],
  bolts: [[0, 80], [5, 10], [14, 4]],
  pads: [[0, 62, 0], [5, 120, 0], [19, 50, 0]],
  sprint: { leg: 0, from: 60, to: 150, name: 'Bosbaanboulevard' },
};
