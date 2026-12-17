// Profiel, PR's, spoken en statistieken in localStorage.
const KEY = 'wattblitz1';
const COLORS = ['#ff3fa4', '#39ffb0', '#7df9ff', '#ffd166', '#b28dff', '#ff7b1c'];
export { COLORS };

const defaults = () => ({
  profile: { name: 'Renner', color: COLORS[0], ftp: 200, weight: 75, fair: true, trainerFeel: 50, assist: false, v: 2, ghostRace: true, ghostLap: true, ghostSeg: true, vshift: false, music: true, sfx: true },
  pr: { real: {}, demo: {} },
  power: {},
  stats: { km: 0, races: 0, wins: 0, xp: 0, hm: 0, secs: 0 },
  rides: [],
  ftpLog: [],
});

let data = defaults();
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw) {
    const d = defaults();
    data = { ...d, ...raw, profile: { ...d.profile, ...raw.profile }, pr: { ...d.pr, ...raw.pr }, stats: { ...d.stats, ...raw.stats } };
    // Versie 2: stuurhulp staat voortaan standaard uit (eenmalig omgezet, daarna kies je zelf).
    if (!(raw.profile?.v >= 2)) { data.profile.assist = false; data.profile.v = 2; localStorage.setItem(KEY, JSON.stringify(data)); }
  }
} catch (e) { /* geen opslag beschikbaar */ }

export const store = data;
let dirty = false;
export function save() {
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* vol of geblokkeerd */ }
}
// Tijdens het rijden: alleen onthouden dát er iets te bewaren is. De hele opslag (met alle spoken, honderden kB)
// wegschrijven kost op een telefoon zo'n 50 ms en gaf midden in de race een hapering. flushSave() doet het later
// in één keer: bij de uitslag, de pauze, het verlaten van de race of als de app naar de achtergrond gaat.
export function saveLater() { dirty = true; }
export function flushSave() { if (dirty) save(); }
if (typeof addEventListener === 'function') {
  addEventListener('pagehide', flushSave);
  addEventListener('visibilitychange', () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushSave(); });
}

// Probeert een tijd-PR te zetten. Geeft { best, prev, isPR } terug.
export function submitTime(ns, key, t) {
  const book = data.pr[ns];
  const prev = book[key]?.t ?? null;
  const isPR = prev == null || t < prev;
  if (isPR) book[key] = { t: Math.round(t * 100) / 100, date: Date.now() };
  return { prev, isPR };
}
export const getTime = (ns, key) => data.pr[ns][key]?.t ?? null;
export const setGhost = (ns, key, ghost) => { data.pr[ns][key] = ghost; };
export const getGhost = (ns, key) => data.pr[ns][key] || null;

export function submitPower(secs, watts) {
  const prev = data.power[secs]?.w ?? 0;
  if (watts > prev) { data.power[secs] = { w: Math.round(watts), date: Date.now() }; return true; }
  return false;
}

export const levelOf = (xp) => Math.floor(Math.sqrt(xp / 60)) + 1;
// Titel bij je level (vanaf het genoemde level).
const TITLES = [[1, 'Nieuweling'], [2, 'Hobbyrenner'], [3, 'Clubrenner'], [4, 'Knecht'], [5, 'Superknecht'], [7, 'Kopman'], [9, 'Blitzrenner'], [12, 'Legende']];
export const titleOf = (lvl) => TITLES.filter(([l]) => lvl >= l).at(-1)[1];
// Stuurhulp: zolang je niet zelf gekozen hebt, staat hij aan als je geen stuur hebt gekoppeld (alleen pijltjes of knoppen).
export function assistOn(profile, hasWheel) { return profile.assistSet ? !!profile.assist : !hasWheel; }
