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
