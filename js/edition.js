// Speciale edities van Watt Blitz (zoals voor de podcast In de Waaier): dezelfde game met eigen reclameborden en trui;
// zonder code staan de banen van de editie open naast de gratis banen (zie limitsOf). De editie staat in window.WB_EDITION
// (gezet door bijvoorbeeld indewaaier/index.html) of in ?ed=… (om te testen).
export const EDITIONS = {
  indewaaier: {
    id: 'indewaaier', name: 'In de Waaier', tag: 'SPECIAL EDITION',
    tracks: ['polder', 'bos'], // Neon Polder en Cross in het Bos
    logo: 'data/indewaaier.jpg',
  },
  lsrf: {
    id: 'lsrf', name: 'LSRF', tag: 'TEAM BOMBA JOIN EDITION',
    tracks: ['polder', 'maanhoven'], // Neon Polder en de veldrit in de sneeuw
    logo: 'data/lsrf/lsrf.png',
    // Reclameborden: eerst de eigen borden, daartussen de sponsoren van de ploeg (als tekst).
    boards: [
      { key: 'lsrf', src: 'data/lsrf/lsrf.png', bg: '#000000' },
      { key: 'bombajoin', src: 'data/lsrf/bombajoin.jpg', bg: '#f98bca' },
      { key: 'bombalogo', src: 'data/lsrf/bombajoin-logo.png', bg: '#1d2440' },
      { key: 'sp-skoda', text: 'ŠKODA', bg: '#1d2440', fg: '#ffffff' },
      { key: 'sp-specialized', text: 'SPECIALIZED', bg: '#f98bca', fg: '#1d2440' },
      { key: 'sp-shimano', text: 'SHIMANO', bg: '#1d2440', fg: '#ffffff' },
      { key: 'sp-wahoo', text: 'WAHOO', bg: '#f98bca', fg: '#1d2440' },
      { key: 'sp-klakaf', text: 'KLAK AF!', bg: '#f62c3a', fg: '#ffffff' },
      { key: 'sp-magistrale', text: 'IL MAGISTRALE', bg: '#1d2440', fg: '#f98bca' },
    ],
    // Tenue van Team Bomba Join: roze trui met rode stempelprint, witte letters, donkerblauwe broek.
    kit: { base: '#ff8fd0', print: '#f62c3a', text: '#ffffff', shorts: '#1d2440' },
  },
};

// De reclameborden van een editie (zonder lijst: één bord met het logo).
export function boardsOf(ed) { return ed ? ed.boards || [{ key: ed.id, src: ed.logo }] : []; }

// In welke volgorde de borden langs de baan komen: eigen borden en sponsoren om en om.
export function boardSeq(ed) {
  const all = boardsOf(ed), own = all.filter((b) => !b.text), sp = all.filter((b) => b.text);
  if (!sp.length) return own.map((b) => b.key);
  const seq = [];
  sp.forEach((b, i) => seq.push(own[i % own.length].key, b.key));
  return seq;
}

export function editionOf(id) { return EDITIONS[id] || null; }

// Zonder code (in de code heet dat 'demo'; spelers zien dat woord niet, want demo is spelen zonder trainer):
// alle banen zijn te zien, deze twee zijn open, en koerstraining, workouts en records staan op slot.
// Een slot leidt naar de aanmelding als bètatester.
export const FREE = { tracks: ['polder', 'modder'], locked: ['koers', 'workout', 'records'] };

// Welke beperking geldt. ed: de editie van deze pagina; demo: wattblitz.nl zonder code (zie js/gate.js);
// access: deze browser heeft een code; seen: edities die deze browser bezocht.
// Eén regel: wat je ergens gratis kon rijden, blijft overal open. Met een code staat alles open (ook in een editie).
export function limitsOf({ ed = null, demo = false, access = false, seen = [] } = {}) {
  if (access || (!ed && !demo)) return null;
  const eds = [ed, ...seen.map(editionOf)].filter(Boolean);
  const tracks = [...new Set([...FREE.tracks, ...eds.flatMap((e) => e.tracks)])];
  return { id: ed ? ed.id : 'demo', tracks, locked: FREE.locked };
}
// Mag je deze baan kiezen?
export function trackOpen(lim, id) { return !lim || lim.tracks.includes(id); }

function detect() {
  if (typeof location === 'undefined') return null;
  const id = globalThis.WB_EDITION || new URLSearchParams(location.search).get('ed');
  return editionOf(id);
}
export const ED = detect();
const G = typeof location !== 'undefined' ? globalThis : {};
export const DEMO = !ED && !!G.WB_DEMO;
export const LIMITS = limitsOf({ ed: ED, demo: DEMO, access: !!G.WB_ACCESS, seen: G.WB_EDITIONS || [] });
