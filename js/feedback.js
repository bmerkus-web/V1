// Feedback en anonieme telling.
// - Telling via GoatCounter: welke schermen en welke soorten ritten gebruikt worden. Geen cookies, geen namen,
//   niets uit je profiel. Niet op je eigen computer (localhost), in de Claude-artifact, tijdens geautomatiseerde tests
//   of op een apparaat dat met ?tel=uit is uitgezet.
// - Feedback via Formspree: het formulier stuurt een bericht door naar de mail van de maker (het adres staat
//   alleen bij Formspree, niet in deze code).
const GC = 'https://wattblitz.goatcounter.com/count';
const FORM = 'https://formspree.io/f/xwlbldwq';

// Mag deze pagina tellen? (los te testen)
export function canCount(loc, nav = {}, hosted = false, eigen = false) {
  if (hosted || nav.webdriver || eigen) return false;
  if (!/^https:$/.test(loc.protocol) || /^(localhost|127\.|192\.168\.|10\.)/.test(loc.hostname)) return false;
  return !/[?&]net=local\b/.test(loc.search || '');
}

// Eigen apparaten niet meetellen: ?tel=uit onthoudt dat in deze browser, ?tel=aan zet het terug.
export function ownDevice(search, storage) {
  const q = new URLSearchParams(search || '');
  // Via de landingspagina zit de keuze in ?next=.
  const keus = q.get('tel') || new URLSearchParams((q.get('next') || '').split('#')[0]).get('tel');
  const gewijzigd = keus === 'uit' || keus === 'aan';
  let uit = keus === 'uit';
  try {
    if (keus === 'uit') storage.setItem('wb.tel', 'uit');
    else if (keus === 'aan') storage.removeItem('wb.tel');
    else uit = storage.getItem('wb.tel') === 'uit';
  } catch { /* geen opslag: geldt alleen voor dit bezoek */ }
  return { uit, gewijzigd };
}

let on = false, prefix = '';
// prefix: een speciale editie telt apart (bijvoorbeeld /indewaaier/…).
export function initCount(enabled, pre = '') { on = !!enabled; prefix = pre; }

// Een pad netjes maken: kleine letters, alleen letters, cijfers en streepjes.
export const slug = (...parts) => '/' + parts.filter(Boolean).map((p) => String(p).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).join('/');

// Eén telling. event=true voor een gebeurtenis (rit gestart, duim omhoog), anders een scherm.
export function count(path, title = '', event = false) {
  if (!on) return;
  const q = new URLSearchParams({ p: prefix + path, t: title || path, e: event ? 'true' : 'false', s: `${screen.width},${screen.height},${devicePixelRatio || 1}`, rnd: Math.random().toString(36).slice(2, 8) });
  // Een plaatje is genoeg (zo werkt GoatCounter ook zonder hun script).
  try { new Image().src = `${GC}?${q}`; } catch { /* geen netwerk: niet erg */ }
}

// Soort rit, voor de telling: koers, ramptest, workout-…, training, race, tt of ttt.
export function rideKind(cfg, kind) {
  if (cfg.koers) return 'koers';
  if (cfg.workout) return cfg.workout.ramp ? 'ramptest' : 'workout-' + (cfg.wkMode || (cfg.zen ? 'zen' : cfg.wgame ? 'game' : 'ride'));
  if (cfg.plan) return 'training';
  return kind || 'race';
}

// Welke parcoursen een rit gebruikt: de koersbaan, alle etappes van een training, of de gekozen baan.
export function rideTracks(cfg) {
  if (cfg.koers?.def) return [{ id: cfg.koers.def.id, name: cfg.koers.def.name }];
  const ids = cfg.plan ? cfg.plan.map((s) => s.track) : [cfg.track];
  return [...new Set(ids.filter(Boolean))].map((id) => ({ id }));
}

// Na elke rit 1 tot 5 sterren; bij 1 tot 3 vragen we ook wat er beter kan.
export const needsWhy = (stars) => stars >= 1 && stars <= 3;

// Browser in gewone woorden (voor bij een foutmelding).
export function browserName(ua = '') {
  if (/Bluefy/i.test(ua)) return 'Bluefy';
  if (/EdgA?\//.test(ua)) return 'Edge';
  if (/CriOS|Chrome\//.test(ua)) return 'Chrome';
  if (/FxiOS|Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'browser';
}

// Bericht versturen. Geeft true terug als het aankwam.
export async function sendFeedback(fields) {
  try {
    const res = await fetch(FORM, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
    return res.ok;
  } catch { return false; }
}

// Waar een bezoeker van de landingspagina vandaan komt (voor de telling en in de aanvraag):
// ?via=… (bijvoorbeeld uit de In de Waaier-editie, een advertentie of een link in shownotes), anders de editie waar hij net was,
// anders een gewone link uit een ChatGPT-antwoord (ChatGPT zet daar utm_source=chatgpt.com achter), anders de homepage.
// Advertenties in ChatGPT linken met ?via=chatgpt, zodat ze niet tussen de gewone ChatGPT-links vallen.
export function sourceOf(search = '', referrer = '') {
  const via = new URLSearchParams(search).get('via');
  const s = via ? slug(via).slice(1, 31) : '';
  if (s) return s;
  const ed = /\/(indewaaier|lsrf)\b/.exec(referrer);
  if (ed) return ed[1];
  if (/[?&]utm_source=chatgpt\.com\b/.test(search) || /^https?:\/\/(www\.)?chatgpt\.com\//.test(referrer)) return 'chatgpt-antwoord';
  return 'home';
}
