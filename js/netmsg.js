// Controle van spelberichten die de host van een speler ontvangt (voor vrienden, geen zware anti-cheat):
// - een speler mag alleen namens zichzelf praten (id/by in het bericht = de afzender);
// - getallen moeten eindig zijn en binnen redelijke grenzen;
// - hooguit zoveel berichten per soort per seconde.
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v, max = 60) => typeof v === 'string' && v.length <= max;

// Per berichtsoort: welk veld de afzender moet zijn, een controle van de rest, en het maximum per seconde.
const RULES = {
  st: { rate: 25, ok: (m, from) => Array.isArray(m.a) && m.a.length <= 8 && m.a.every((e) => Array.isArray(e) && e[0] === from && num(e[1], -1e7, 1e7) && num(e[2], -5, 5) && num(e[3], 0, 40) && num(e[4], 0, 3000) && num(e[5], 0, 1 << 20) && num(e[6], 0, 100) && num(e[7], 0, 300)) },
  tq: { own: 'id', rate: 4, ok: (m) => num(m.c, 0, 1e12) },
  fin: { own: 'id', rate: 4, ok: (m) => num(m.time, 0, 1e5) },
  pick: { rate: 30, ok: (m) => Number.isInteger(m.o) && m.o >= 0 && m.o < 5000 && num(m.c, 0, 30) && num(m.st, 0, 50) },
  hazgone: { rate: 20, ok: (m) => str(m.hid) },
  kom: { own: 'id', rate: 4, ok: (m) => str(m.key) && num(m.time, 0, 1e5) },
  cass: { own: 'id', rate: 4, ok: (m) => str(m.key) && num(m.time, 0, 1e5) },
  sprint: { own: 'id', rate: 4, ok: (m) => str(m.key) && num(m.at, -1e5, 1e5) },
  jury: { own: 'id', rate: 4, ok: (m) => num(m.secs, 0, 120) && str(m.why, 20) },
  kwak: { own: 'id', rate: 8, ok: (m) => str(m.to, 10) },
  hit: { own: 'id', rate: 8, ok: (m) => str(m.kind, 20) },
  elbow: { own: 'id', rate: 4, ok: () => true },
  bump: { own: 'by', rate: 8, ok: (m) => str(m.to, 10) },
  teampick: { own: 'id', rate: 5, ok: (m) => Number.isInteger(m.team) && m.team >= 0 && m.team < 6 },
  board: { rate: 4, ok: (m) => !!m.e && typeof m.e === 'object' && JSON.stringify(m.e).length < 4000 },
  use: { own: 'id', rate: 10, ok: (m) => str(m.item || '', 20) },
};

// Houdt per afzender en soort bij hoeveel berichten er de laatste seconde kwamen.
export class RateLimit {
  constructor() { this.b = new Map(); }
  allow(from, t, max, now = Date.now()) {
    const k = from + '|' + t, e = this.b.get(k) || { n: 0, at: now };
    if (now - e.at >= 1000) { e.n = 0; e.at = now; }
    e.n++; this.b.set(k, e);
    return e.n <= max;
  }
}

// true = doorlaten. Onbekende soorten en onzin worden genegeerd.
export function checkMsg(msg, from, limit, now) {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return false;
  const rule = RULES[msg.t];
  if (!rule) return false;
  if (rule.own && msg[rule.own] !== from) return false;
  try { if (!rule.ok(msg, from)) return false; } catch (e) { return false; }
  return !limit || limit.allow(from, msg.t, rule.rate, now);
}
