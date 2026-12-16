// Vrije rit: hoe lang duurt een parcours, en een parcours op maat ("Verras me").
// De duur is een schatting met de fietsfysica van het spel zelf: een ronde rijden op een vast vermogen,
// met de hellingen en de ondergrond van de baan. Veldrit is in het echt trager (bochten, balken, trappen).
import { stepSpeed, REF_FTP, REF_KG } from './physics.js';
import { getTrack, TRACK_DEFS } from './track.js';
import { SURF } from './cx.js';
import { mulberry } from './util.js';

export const IN_UIT_MIN = 7; // warming-up en cooling-down, elk
const CX_SLOW = 0.8; // veldrit: bochten, balken en trappen kosten tijd
const DUUR = 0.7; // rustig duurtempo: 70% van je FTP

// Het vermogen waarmee het spel rekent als je op duurtempo rijdt (zie de effectieve watt in game.js).
export function effWatt({ ftp = REF_FTP, weight = REF_KG, fair = true } = {}) {
  return fair ? DUUR * REF_FTP : (DUUR * ftp * REF_KG) / Math.min(150, Math.max(40, weight || REF_KG));
}

const lapCache = new Map();
// Seconden voor één ronde op een baan bij een vast vermogen.
export function lapSecs(id, watt) {
  const key = id + '|' + Math.round(watt);
  if (lapCache.has(key)) return lapCache.get(key);
  const t = getTrack(id), r = { v: 5, bolts: 0, fx: {}, draft: false };
  let d = 0, s = 0;
  while (d < t.length && s < 7200) {
    const g = t.segAt(d);
    r.surfK = g.surf && SURF[g.surf] && !g.cobble ? SURF[g.surf].k : 1;
    r.v = stepSpeed(r, watt, g.grade, 0.25);
    d += r.v * 0.25; s += 0.25;
  }
  const out = TRACK_DEFS.find((x) => x.id === id)?.cx ? s / CX_SLOW : s;
  lapCache.set(key, out);
  return out;
}

// Totalen van een parcours: km, hoogtemeters en minuten (met in- en uitrijden).
export function planStats(plan, { watt = effWatt(), warm = false, cool = false } = {}) {
  let km = 0, hm = 0, sec = 0;
  for (const e of plan) {
    const t = getTrack(e.track);
    km += (t.length * e.laps) / 1000; hm += t.climbTotal * e.laps; sec += lapSecs(e.track, watt) * e.laps;
  }
  const inUit = ((warm ? 1 : 0) + (cool ? 1 : 0)) * IN_UIT_MIN;
  return { km, hm, inUit, rideMin: sec / 60, min: Math.round(sec / 60) + inUit };
}

// Een parcours op maat: dur (minuten, met in- en uitrijden), ter ('weg' | 'veld' | 'mix'),
// climb ('low' | 'mid' | 'high'), open (de banen die je mag rijden), seed (elke keer een ander voorstel).
export function suggestPlan({ dur = 60, ter = 'mix', climb = 'mid', warm = true, cool = true, watt = effWatt(), open = TRACK_DEFS.map((d) => d.id), seed = 1 } = {}) {
  const r = mulberry((seed * 7919 + 13) >>> 0);
  const defs = TRACK_DEFS.filter((d) => open.includes(d.id)).map((d) => ({ id: d.id, cx: !!d.cx, hm: getTrack(d.id).climbTotal }));
  if (!defs.length) return [{ track: 'polder', laps: 1 }];
  const has = (cx) => defs.some((d) => d.cx === cx);
  // Geen banen van dit terrein open? Dan wat er wel is.
  const want = ter === 'weg' && has(false) ? 'weg' : ter === 'veld' && has(true) ? 'veld' : has(true) && has(false) ? 'mix' : has(true) ? 'veld' : 'weg';
  const w = (d) => (d.cx ? 1 : climb === 'low' ? (1 / (1 + d.hm / 8)) ** 2 : climb === 'high' ? (1 + d.hm / 15) ** 2 : 1);
  const target = Math.max(10, dur - ((warm ? 1 : 0) + (cool ? 1 : 0)) * IN_UIT_MIN) * 60;
  const plan = [];
  let used = 0, cx = r() < 0.5, guard = 0;
  while (plan.length < 8 && target - used > 120 && guard++ < 40) {
    if (want === 'mix') cx = !cx;
    const pool = defs.filter((d) => (want === 'weg' ? !d.cx : want === 'veld' ? d.cx : d.cx === cx));
    const last = plan[plan.length - 1]?.track, wt = (d) => w(d) * (d.id === last ? 0.3 : 1);
    let x = r() * pool.reduce((a, d) => a + wt(d), 0), pick = pool[0];
    for (const d of pool) { x -= wt(d); if (x <= 0) { pick = d; break; } }
    const ls = lapSecs(pick.id, watt), max = pick.cx ? 5 : 3, left = target - used;
    const laps = left <= max * ls * 1.2 ? Math.max(1, Math.min(max, Math.round(left / ls))) : 1 + Math.floor(r() * max);
    // Dezelfde baan nog eens: meer rondes in plaats van een teleport naar dezelfde baan.
    const prev = plan[plan.length - 1];
    if (prev && prev.track === pick.id) {
      if (prev.laps + laps > max) continue;
      prev.laps += laps;
    } else plan.push({ track: pick.id, laps });
    used += laps * ls;
  }
  return plan.length ? plan : [{ track: defs[0].id, laps: 1 }];
}
