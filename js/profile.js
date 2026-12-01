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

// Een rit voor de lijst op je profiel (de laatste 30 blijven bewaard).
export function addRideLog(list, ride) {
  return [...(list || []), ride].slice(-30);
}

// Totalen: uren uit seconden, de rest staat al in je statistieken.
export const totals = (s) => ({ km: s.km || 0, hm: Math.round(s.hm || 0), hours: (s.secs || 0) / 3600, races: s.races || 0, wins: s.wins || 0, xp: s.xp || 0 });
