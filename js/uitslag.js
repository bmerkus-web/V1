// Tijden in de uitslag: de winnaar met zijn gereden tijd, de rest met het verschil.
import { fmtTime } from './util.js';

// Verschil met de winnaar: +0.43s, of vanaf een minuut +1:02.30.
export function fmtGap(sec) {
  const s = Math.max(0, sec);
  return `+${s >= 60 ? fmtTime(s, 2) : s.toFixed(2) + 's'}`;
}

// rows: [{ id, finished, dnf, <key>: seconden }], key 'time' (met straf) of 'raw' (voorlopig, zonder straf).
// Geeft een Map id -> tekst. Wie het snelst is, krijgt zijn tijd; wie nog rijdt "…"; wie gestopt is "gestopt".
export function timeCells(rows, key = 'time') {
  const done = rows.filter((x) => x.finished && x[key] != null);
  const lead = done.length ? Math.min(...done.map((x) => x[key])) : null;
  const out = new Map();
  for (const x of rows) {
    out.set(x.id, x.dnf ? 'gestopt' : !x.finished || x[key] == null ? '…' : x[key] === lead ? fmtTime(x[key], 2) : fmtGap(x[key] - lead));
  }
  return out;
}

// Records van één rit: per onderdeel alleen de beste tijd (een baanrecord kan in één rit meer dan eens verbeterd worden).
// Badges tonen alleen echte verbeteringen (met een vorige tijd), hooguit `max`; de rest staat bij Details.
export function recordBadges(prs, max = 3) {
  const best = new Map();
  for (const p of prs) if (!best.has(p.label) || p.t < best.get(p.label).t) best.set(p.label, p);
  const all = [...best.values()];
  const shown = all.filter((p) => p.prev).slice(0, max);
  return { all, shown, more: all.length - shown.length };
}
