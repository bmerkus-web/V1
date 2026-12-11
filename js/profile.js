// Profielpagina: berekeningen op wat de game al bewaart (eFTP-ritten, vermogensrecords, totalen en ritten).
import { estimate } from './ftp.js';

// FTP-verloop: per rit de schatting zoals die toen was (alleen ritten uit de laatste 90 dagen tellen mee).
export function ftpSeries(efforts) {
  const list = efforts || [], out = [];
  for (let i = 0; i < list.length; i++) {
    const e = estimate(list.slice(0, i + 1), list[i].date);
    if (e) out.push({ date: list[i].date, ftp: e.ftp, ramp: !!list[i].ramp });
  }
  return out;
}

// Beste vermogens: 5 s, 1 min en 5 min uit je records, 20 min uit je eFTP-ritten. Elk ook in W/kg.
export function bestPowers(power, efforts, kg) {
  const top20 = Math.max(0, ...(efforts || []).map((e) => e.best?.[1200] || 0));
  const rows = [[5, power?.[5]?.w], [60, power?.[60]?.w], [300, power?.[300]?.w], [1200, top20]];
  return rows.filter(([, w]) => w > 0).map(([secs, w]) => ({ secs, w, wkg: Math.round((w / (kg || 75)) * 100) / 100 }));
}

// Een rit voor de lijst op je profiel (de laatste 60 blijven bewaard).
export function addRideLog(list, ride) {
  return [...(list || []), ride].slice(-60);
}

// Totalen: uren uit seconden, de rest staat al in je statistieken.
export const totals = (s) => ({ km: s.km || 0, hm: Math.round(s.hm || 0), hours: (s.secs || 0) / 3600, races: s.races || 0, wins: s.wins || 0, xp: s.xp || 0 });

// ---------- wat voor renner ben je? ----------
// We vergelijken je beste 5 s, 1 min en 5 min met je FTP, tegenover wat bij een gemiddelde renner past
// (5 s: 3,4 × FTP, 1 min: 1,9 ×, 5 min: 1,2 ×). Een grove indeling, bedoeld als spelletje.
const REF = { 5: 3.4, 60: 1.9, 300: 1.2 };
export const TYPES = {
  sprinter: { name: 'Sprinter', text: 'Alles of niets, en liefst alles in 5 seconden.' },
  aanvaller: { name: 'Aanvaller', text: 'Gaat bij elke heuvel weg en kijkt niet om.' },
  klimmer: { name: 'Klimmer', text: 'Heeft liever een berg dan een vlakke weg.' },
  tijdrijder: { name: 'Tijdrijder', text: 'Diesel. Eenmaal op snelheid stopt hij nooit meer.' },
  allrounder: { name: 'Allrounder', text: 'Kan een beetje alles en klaagt over niets.' },
};
export function riderType(power, ftp, kg) {
  const w = (s) => power?.[s]?.w;
  if (!(w(5) > 0 && w(60) > 0 && w(300) > 0) || !(ftp > 0)) return null;
  const d5 = w(5) / ftp / REF[5], d60 = w(60) / ftp / REF[60], d300 = w(300) / ftp / REF[300], wkg = ftp / (kg || 75);
  const id = d5 >= 1.1 && d5 >= d60 && d5 > d300 + 0.1 ? 'sprinter'
    : d60 >= 1.05 && d60 >= d300 ? 'aanvaller'
    : wkg >= 3.5 && d300 >= d5 && d300 >= d60 ? 'klimmer'
    : d5 < 0.95 && d60 < 0.95 ? 'tijdrijder' : 'allrounder';
  return { id, ...TYPES[id], bars: [['Sprint · 5 s', d5], ['Punch · 1 min', d60], ['Uithouding · 5 min', d300]].map(([label, v]) => ({ label, v })) };
}

// Je beste noteringen in het klassement: entries = [{ label, rows }] met rijen { me } al gesorteerd op tijd.
// Alleen waar je met minstens één ander staat; de hoogste plek eerst, bij gelijk de grootste groep.
export function topPlacings(entries, n = 3) {
  return entries.filter((e) => e.rows.length > 1 && e.rows.some((r) => r.me))
    .map((e) => ({ label: e.label, rank: e.rows.findIndex((r) => r.me) + 1, of: e.rows.length }))
    .sort((a, b) => a.rank - b.rank || b.of - a.of).slice(0, n);
}

// Favoriete baan, langste rit en rit met het hoogste gemiddelde uit je ritlijst.
export function rideFacts(rides) {
  if (!rides?.length) return null;
  const n = {};
  for (const r of rides) n[r.track] = (n[r.track] || 0) + 1;
  const max = (k) => rides.reduce((a, b) => (b[k] > a[k] ? b : a));
  return { fav: Object.keys(n).sort((a, b) => n[b] - n[a])[0], longest: max('secs'), bestAvg: max('avgP') };
}

// Je opgegeven FTP's in de tijd (voor de grafiek): alleen een nieuwe regel als de waarde echt anders is.
export function addFtpLog(list, ftp, date = Date.now()) {
  const l = list || [];
  if (l.length && l[l.length - 1].ftp === ftp) return l;
  return [...l, { date, ftp }].slice(-40);
}
