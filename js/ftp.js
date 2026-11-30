// FTP: schatten uit je ritten (eFTP) en de ramptest.
//
// eFTP (zoals intervals.icu het noemt): per rit bewaren we je beste gemiddelde vermogen over een paar vaste duren.
// Uit de laatste 90 dagen nemen we per duur het beste en schatten daaruit je FTP op de hoogste van drie manieren:
// - 95% van je beste 20 minuten;
// - het CP-model: uit je beste inspanningen van 3 tot 20 minuten volgt een rechte lijn arbeid = CP × tijd + W'. CP ligt
//   iets boven je FTP, dus we nemen 97% daarvan (alleen als er genoeg verschillende duren zijn en W' redelijk is);
// - een ramptest: 75% van je beste minuut.
// Een korte rit (zonder 20 minuten of zonder inspanningen) levert dus vanzelf niets op: dan blijft je FTP staan.
export const DURS = [60, 180, 300, 480, 720, 1200]; // s
export const WINDOW_DAYS = 90;

// Beste gemiddelde vermogen per duur uit vermogen per seconde.
export function bestEfforts(secs) {
  const out = {};
  for (const d of DURS) {
    if (secs.length < d) continue;
    let sum = 0, best = 0;
    for (let i = 0; i < secs.length; i++) { sum += secs[i]; if (i >= d) sum -= secs[i - d]; if (i >= d - 1) best = Math.max(best, sum / d); }
    if (best > 0) out[d] = Math.round(best);
  }
  return out;
}

// Eén rit toevoegen aan de lijst (nieuwste achteraan); oude ritten (> 90 dagen) en meer dan 80 ritten vallen eraf.
export function addRide(list, best, date = Date.now(), ramp = null) {
  if (!Object.keys(best).length && !ramp) return list;
  const keep = (list || []).filter((e) => date - e.date < WINDOW_DAYS * 864e5);
  keep.push(ramp ? { date, best, ramp } : { date, best });
  return keep.slice(-80);
}

// Schatting uit de lijst. Geeft { ftp, src, date } of null.
export function estimate(list, now = Date.now()) {
  const recent = (list || []).filter((e) => now - e.date < WINDOW_DAYS * 864e5);
  if (!recent.length) return null;
  const top = {}, when = {};
  for (const e of recent) for (const [d, w] of Object.entries(e.best || {})) if (!(top[d] >= w)) { top[d] = w; when[d] = e.date; }
  const cands = [];
  if (top[1200]) cands.push({ ftp: 0.95 * top[1200], src: '20 min', date: when[1200] });
  const pts = DURS.filter((d) => d >= 180 && top[d]).map((d) => [d, top[d] * d]);
  if (pts.length >= 3 && pts[pts.length - 1][0] / pts[0][0] >= 2.5) {
    const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    const cp = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0), wp = my - cp * mx;
    if (cp > 50 && wp > 4000 && wp < 45000) cands.push({ ftp: 0.97 * cp, src: 'CP-model', date: Math.max(...pts.map((p) => when[p[0]])) });
  }
  for (const e of recent) if (e.ramp) cands.push({ ftp: e.ramp.ftp, src: 'ramptest', date: e.date });
  if (!cands.length) return null;
  const best = cands.reduce((a, b) => (b.ftp > a.ftp ? b : a));
  return { ftp: Math.round(best.ftp), src: best.src, date: best.date };
}
// Lijkt je FTP gestegen? (minstens 2% en 3 W boven wat je nu hebt ingesteld)
export const improved = (est, ftp) => !!est && est.ftp >= ftp * 1.02 && est.ftp >= ftp + 3;

// ---------- ramptest ----------
// Warming-up van 5 minuten, dan elke minuut 8% van je FTP zwaarder (bij 250 W is dat 20 W per minuut), tot je niet meer
// kunt. Daarna rustig uitrijden. De treden lopen door tot ver boven wat iemand haalt.
export const RAMP_STEP = 0.08, RAMP_START = 0.5, RAMP_WARM = 300;
export function rampWorkout() {
  const blocks = [{ dur: RAMP_WARM, a: 0.4, b: RAMP_START, kind: 'warm' }];
  for (let k = 0; k < 24; k++) { const f = RAMP_START + RAMP_STEP * (k + 1); blocks.push({ dur: 60, a: f, b: f, kind: 'steady', label: `Trede ${k + 1}` }); }
  blocks.push({ dur: 300, a: 0.45, b: 0.35, kind: 'cool' });
  return { id: 'b-ramp', name: 'FTP-ramptest', desc: 'Elke minuut zwaarder tot je niet meer kunt. Je nieuwe FTP is 75% van je beste minuut. Met een schaduw die op je huidige FTP rijdt.', unit: 'ftp', ramp: true, blocks, cues: [{ t: RAMP_WARM, text: 'De ramp begint: elke minuut zwaarder. Hou je cadans hoog', dur: 8 }] };
}
// Bij welk vermogen haakt iemand met deze FTP af? (zijn beste minuut is dan ongeveer FTP / 0,75)
export const shadowLimit = (shadowFtp) => Math.round(shadowFtp / 0.75);
// Wanneer (s sinds de start) is de trede bereikt die zwaarder is dan dat vermogen?
export function shadowTime(shadowFtp, ftp) {
  const k = Math.ceil((shadowLimit(shadowFtp) / ftp - RAMP_START) / RAMP_STEP);
  return RAMP_WARM + Math.max(0, k - 1) * 60; // trede k (vanaf 1) begint na k-1 minuten
}
// Opgegeven? Over de laatste 8 seconden: cadans onder de 45, of vermogen onder 70% van het doel (alleen na de warming-up).
export function rampGaveUp(log, warm = RAMP_WARM) {
  const last = log.slice(-8);
  if (last.length < 8 || last[0].t < warm + 20) return false;
  return last.every((s) => s.cad < 45) || last.every((s) => s.tgt && s.p < s.tgt * 0.7);
}
// Uitslag: beste minuut tijdens de treden en de FTP die daarbij hoort.
export function rampResult(log, warm = RAMP_WARM) {
  const secs = log.filter((s) => s.t >= warm).map((s) => s.p);
  const best = bestEfforts(secs)[60] || 0;
  return { best1: best, ftp: Math.round(best * 0.75), dur: secs.length };
}
