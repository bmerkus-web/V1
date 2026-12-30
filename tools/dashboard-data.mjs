// Maakt de gegevens voor het Watt Blitz-dashboard (kanbanbord, wat er gebeurd is, tellingen).
// Gebruik: node tools/dashboard-data.mjs <uitvoermap>
// Leest BACKLOG.md, GitHub (via gh api) en, als de sleutel er is, GoatCounter (via curl).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EDITIONS } from '../js/edition.js';
import { GRENS } from './turn-tegoed.mjs';

const REPO = 'bmerkus-web/V1';
const GC = 'https://wattblitz.goatcounter.com/api/v0';

// Welke backlogsectie in welke kolom van het bord valt
const KOLOM = [
  [/^Wacht op een test/i, 'Jij: testen'],
  [/^Jij aan zet/i, 'Jij: regelen'],
  [/^(Betrouwbaarheid|Volgende|Lancering)/i, 'Te doen'],
  [/^(Publieke beta|Ideeën)/i, 'Later'],
  [/^Gedaan/i, 'Klaar'],
];

// Korte titel: vetgedrukt deel of eerste zin, zonder opmaak
export function shortTitle(text, max = 110) {
  const bold = /^\*\*(.+?)\*\*/.exec(text.trim());
  let t = bold ? bold[1] : text.trim().split(/(?<!\b(?:bijv|bv|ca|enz|nl|o\.a))[.;]\s|\s\((?=zelf|idee)/)[0];
  // Een dubbelepunt alleen als einde als er al genoeg staat (niet bij 'Workouts: …')
  const colon = t.indexOf(': ');
  if (colon >= 20) t = t.slice(0, colon);
  t = t.replace(/\*\*/g, '').replace(/`/g, '').replace(/[.:;]$/, '').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

// Zet BACKLOG.md om in kaarten: {id, titel, tekst, kolom, sectie, bron, grootte}
export function parseBacklog(md, maxDone = 15) {
  const cards = [];
  let sectie = null;
  let kolom = null;
  let done = 0;
  for (const line of md.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      sectie = h[1].trim();
      kolom = (KOLOM.find(([re]) => re.test(sectie)) || [null, null])[1];
      continue;
    }
    if (!kolom) continue;
    const row = /^\|\s*(WB-\w+)\s*\|(.+)\|\s*$/.exec(line);
    if (row) {
      const cells = row[2].split('|').map((c) => c.trim());
      const tekst = cells[0];
      const grootte = cells.length > 1 ? cells[cells.length - 1] : '';
      const bron = cells.length > 2 ? cells[1] : '';
      cards.push({ id: row[1], titel: shortTitle(tekst), tekst: tekst.replace(/\*\*/g, ''), kolom, sectie, bron, grootte });
      continue;
    }
    const item = /^- (.+)$/.exec(line);
    if (item && kolom === 'Klaar' && done < maxDone) {
      done++;
      const tekst = item[1].replace(/\*\*/g, '');
      const id = (/^(WB-\w+)/.exec(tekst) || [])[1] || `klaar-${done}`;
      cards.push({ id, titel: shortTitle(item[1].replace(/^\*\*WB-\w+\s*/, '**')), tekst, kolom, sectie, bron: '', grootte: '' });
    }
  }
  return cards;
}

function gh(url) {
  return JSON.parse(execFileSync('gh', ['api', url], { encoding: 'utf8', maxBuffer: 32 << 20 }));
}

// GoatCounter via curl (de proxy voegt de sleutel toe); null als het niet lukt
function goat(url) {
  try {
    const out = execFileSync('curl', ['-sf', '-H', 'Authorization: Bearer x', '-H', 'Content-Type: application/json', GC + url], { encoding: 'utf8', maxBuffer: 32 << 20 });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

// Aanmeldingen als bètatester: alleen aantallen, uit de web-app van tools/aanvragen.gs (adres in WB_AANVRAGEN_URL).
// null als er geen adres is of het niet lukt.
export function aanvragen(url = process.env.WB_AANVRAGEN_URL) {
  if (!url) return null;
  try {
    const n = JSON.parse(execFileSync('curl', ['-sfL', '--max-time', '20', url], { encoding: 'utf8' }));
    return Number.isFinite(n.wachtend) ? { wachtend: n.wachtend, toegang: n.toegang || 0, totaal: n.totaal || 0 } : null;
  } catch {
    return null;
  }
}

// Tegoed van het tussenstation (tools/turn-tegoed.mjs zet turn.json op de branch turn-tegoed); null als het er niet is.
export function turnTegoed() {
  try {
    const f = gh(`repos/${REPO}/contents/turn.json?ref=turn-tegoed`);
    return JSON.parse(Buffer.from(f.content, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

// Kaart op het bord, alleen als er iets te doen is: tegoed bijna op, of al drie dagen niet gemeten.
export function tegoedKaart(t, now = new Date()) {
  if (!t) return null;
  const oud = now.getTime() - Date.parse(t.gemeten) > 3 * 864e5;
  if (t.procent < GRENS && !oud) return null;
  const titel = oud ? `Tussenstation: tegoed niet gemeten sinds ${t.gemeten.slice(0, 10)}`
    : `Tussenstation: ${t.procent}% van het tegoed verbruikt (${t.verbruikt_gb} van ${t.tegoed_gb} GB)`;
  return { id: 'turn-tegoed', titel, tekst: 'Kijk in het dashboard van Metered en bij de workflow Tegoed tussenstation op GitHub.', kolom: 'Jij: regelen', sectie: 'Tussenstation', bron: '', grootte: '' };
}

const day = (d) => d.toISOString().slice(0, 10);

// Groep van een telpad, zodat het dashboard kan optellen
export function groupOf(path) {
  const p = '/' + path.replace(/^\/+/, '');
  if (p.startsWith('/code/aangevraagd')) return 'Code aangevraagd';
  if (p.startsWith('/code/ingevuld')) return 'Code ingevuld';
  if (p.startsWith('/code/fout')) return 'Code fout';
  if (p.startsWith('/welkom/knop')) return 'Knop landingspagina';
  if (p.startsWith('/welkom')) return 'Landingspagina';
  if (p.startsWith('/deel')) return 'Gedeeld';
  if (p.startsWith('/rit/start')) return 'Rit gestart';
  if (p.startsWith('/rit')) return 'Rit uitgereden';
  if (p.startsWith('/parcours')) return 'Parcours';
  if (p.startsWith('/spel')) return 'Solo of multiplayer';
  if (p.startsWith('/kamer')) return 'Vriendenrace';
  if (p.startsWith('/feedback')) return 'Feedback';
  if (p.startsWith('/duim')) return 'Duim na rit';
  if (p.startsWith('/ster')) return 'Sterren na rit';
  if (p.startsWith('/slot')) return 'Op slot geklikt';
  if (p.startsWith('/toegang')) return 'Toegang geopend';
  if (p.split('/').length === 2) return 'Scherm';
  return 'Overig';
}

// Splits een telpad in editie, groep en detail (bron, kanaal of baan).
// GoatCounter bewaart gebeurtenissen zonder voorloopslash; een editie zet haar id ervoor, de demo 'demo'.
export function splitPath(path) {
  let parts = path.split('/').filter(Boolean);
  let editie = '';
  if (parts.length > 1 && (EDITIONS[parts[0]] || parts[0] === 'demo')) { editie = parts[0]; parts = parts.slice(1); }
  const rest = '/' + parts.join('/');
  const groep = groupOf(rest);
  // Hoeveel stukjes bij de groep horen: code/aangevraagd, welkom/knop, toegang/open, rit/start tellen twee
  const deep = /^\/(code|welkom\/knop|toegang|rit\/start|spel\/multiplayer)\//.test(rest) ? 2 : 1;
  const detail = (groep === 'Scherm' ? parts : parts.slice(deep)).join(' · ') || rest;
  return { editie, groep, detail };
}

// Een telpad als gebeurtenis voor de analytics-tab: {editie, soort, wat, extra, kamer}.
// Schermen hebben een voorloopslash, gebeurtenissen niet (zo bewaart GoatCounter ze).
//   rit-start/klaar/gestopt: wat = soort rit, extra = trainer of demo
//   ster: wat = aantal sterren, extra = soort rit;  spel: wat = solo of multiplayer, extra = aantal spelers
export function parseEvent(path) {
  const { editie } = splitPath(path);
  const scherm = path.startsWith('/');
  let parts = path.split('/').filter(Boolean);
  if (editie) parts = parts.slice(1);
  const [a = '', b = '', c = '', d = '', e = ''] = parts;
  const ev = (soort, wat = '', extra = '', kamer = false) => ({ editie, soort, wat, extra, kamer });
  if (scherm && a === 'welkom') return ev('landing', b || 'direct');
  if (scherm) return ev('scherm', parts.join(' · '));
  if (a === 'rit' && ['start', 'klaar', 'gestopt'].includes(b)) return ev('rit-' + b, c, d, e === 'kamer');
  if (a === 'parcours') return ev('parcours', b);
  if (a === 'spel') return ev('spel', b === 'multiplayer' ? 'multiplayer' : 'solo', b === 'multiplayer' ? c : '');
  if (a === 'ster') return ev('ster', b, c);
  if (a === 'code' && b) return ev('code-' + b, c || 'onbekend');
  if (a === 'welkom' && b === 'knop') return ev('landing-knop', c);
  if (a === 'toegang') return ev('toegang', c || b);
  if (['feedback', 'deel', 'kamer', 'slot', 'eerste', 'duim'].includes(a)) return ev(a, parts.slice(1).join(' · '));
  return ev('gebeurtenis', parts.join(' · '));
}

// GoatCounter telt per pad: wie vijf schermen bekijkt, telt vijf keer. Het drukste pad van de dag
// is daarom een ondergrens voor het aantal mensen.
export function metMinimum(bezoekers, rows) {
  return bezoekers.map((b) => ({ ...b, minstens: rows.reduce((m, r) => (r.dag === b.dag && r.n > m ? r.n : m), 0) }));
}

// Alle tellingen per dag sinds de start, plus bezoekers per dag en wie er kijkt (apparaat, land, browser)
function analytics(now, since = '2026-12-01') {
  const end = day(new Date(now.getTime() + 864e5));
  const hits = [];
  for (let more = true, n = 0; more && n < 40; n++) {
    const skip = hits.map((h) => h.path_id).join(',');
    const r = goat(`/stats/hits?start=${since}&end=${end}&limit=100&daily=true${skip ? '&exclude_paths=' + skip : ''}`);
    if (!r || !Array.isArray(r.hits)) return null;
    hits.push(...r.hits);
    more = !!r.more && r.hits.length > 0;
  }
  const rows = [];
  for (const h of hits) {
    const ev = parseEvent(h.path);
    for (const s of h.stats || []) {
      const n = Number(s.daily) || 0;
      if (n > 0) rows.push({ dag: s.day, pad: h.path, ...ev, n });
    }
  }
  const tot = goat(`/stats/total?start=${since}&end=${end}`);
  const today = day(now);
  const bezoekers = (tot?.stats || []).filter((s) => s.day <= today).map((s) => ({ dag: s.day, bezoekers: Number(s.daily) || 0 }));
  // Lege dagen vóór de eerste bezoeker weglaten
  while (bezoekers.length > 1 && !bezoekers[0].bezoekers) bezoekers.shift();
  const land = new Intl.DisplayNames(['nl'], { type: 'region' });
  const publiek = [];
  const SOORT = { sizes: 'Apparaat', locations: 'Land', browsers: 'Browser', systems: 'Systeem' };
  const APPARAAT = { phone: 'Telefoon', tablet: 'Tablet', desktop: 'Laptop of pc', desktophd: 'Groot scherm', unknown: 'Onbekend' };
  for (const [k, soort] of Object.entries(SOORT)) {
    const r = goat(`/stats/${k}?start=${since}&end=${end}&limit=50`);
    for (const s of r?.stats || []) {
      const n = Number(s.count) || 0;
      if (n > 0) publiek.push({ soort, naam: k === 'sizes' ? APPARAAT[s.id] || s.id : k === 'locations' && /^[A-Z]{2}$/.test(s.id) ? land.of(s.id) : s.name || s.id || 'Onbekend', n });
    }
  }
  return { rows, bezoekers: metMinimum(bezoekers, rows), publiek };
}

function stats(now) {
  const end = day(new Date(now.getTime() + 864e5));
  const start = day(new Date(now.getTime() - 30 * 864e5));
  const hits = [];
  // Doorbladeren gaat met exclude_paths (de API kent geen offset)
  for (let more = true, n = 0; more && n < 20; n++) {
    const skip = hits.map((h) => h.path_id).join(',');
    const r = goat(`/stats/hits?start=${start}&end=${end}&limit=100&daily=true${skip ? '&exclude_paths=' + skip : ''}`);
    if (!r || !Array.isArray(r.hits)) return null;
    hits.push(...r.hits);
    more = !!r.more && r.hits.length > 0;
  }
  const week = day(new Date(now.getTime() - 7 * 864e5));
  const tellingen = hits.map((h) => {
    const dagen = (h.stats || []).map((s) => ({ dag: s.day, n: Number(s.daily) || 0 }));
    const n30 = dagen.reduce((a, s) => a + s.n, 0) || Number(h.count) || 0;
    const n7 = dagen.filter((s) => s.dag >= week).reduce((a, s) => a + s.n, 0);
    return { pad: h.path, ...splitPath(h.path), laatste_7_dagen: n7, laatste_30_dagen: n30 };
  }).filter((r) => r.laatste_30_dagen > 0);
  const tot = goat(`/stats/total?start=${start}&end=${end}`);
  const bezoek = (tot?.stats || []).map((s) => ({ dag: s.day, bezoeken: Number(s.daily) || 0 }));
  return { tellingen, bezoek };
}

export function build(root, now = new Date()) {
  const cards = parseBacklog(fs.readFileSync(path.join(root, 'BACKLOG.md'), 'utf8'));
  // Open issues (bv. feedback) komen binnen als 'Nieuw'; open pull requests zijn 'Bezig'
  const issues = gh(`repos/${REPO}/issues?state=open&per_page=100`);
  for (const i of issues) {
    const pr = !!i.pull_request;
    cards.unshift({ id: `#${i.number}`, titel: i.title, tekst: (i.body || '').slice(0, 400), kolom: pr ? 'Bezig' : 'Nieuw', sectie: pr ? 'Pull request' : 'GitHub-issue', bron: (i.labels || []).map((l) => l.name).join(', '), grootte: '', link: i.html_url });
  }
  const tegoed = turnTegoed();
  const kaart = tegoedKaart(tegoed, now);
  if (kaart) cards.unshift(kaart);
  const since = now.getTime() - 45 * 864e5;
  const prs = gh(`repos/${REPO}/pulls?state=closed&per_page=100&sort=updated&direction=desc`)
    .filter((p) => p.merged_at && Date.parse(p.merged_at) >= since)
    .map((p) => ({ datum: p.merged_at, nr: p.number, titel: p.title, link: p.html_url }))
    .sort((a, b) => b.datum.localeCompare(a.datum));
  return { cards, prs, stats: stats(now), analytics: analytics(now), aanvragen: aanvragen(), tegoed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = process.argv[2] || '.';
  fs.mkdirSync(out, { recursive: true });
  const at = new Date();
  const { cards, prs, stats: st, analytics: an, aanvragen: av, tegoed: tg } = build(path.resolve(fileURLToPath(import.meta.url), '../..'), at);
  const meta = [{ label: 'Gemaakt', value: at.toISOString() }, { label: 'Script', value: 'tools/dashboard-data.mjs' }];
  fs.writeFileSync(path.join(out, 'kanban.json'), JSON.stringify({ rows: cards, meta }));
  fs.writeFileSync(path.join(out, 'gebeurd.json'), JSON.stringify({ rows: prs, meta }));
  if (st) {
    fs.writeFileSync(path.join(out, 'tellingen.json'), JSON.stringify({ rows: st.tellingen, meta }));
    fs.writeFileSync(path.join(out, 'bezoek.json'), JSON.stringify({ rows: st.bezoek, meta }));
  }
  if (an) {
    fs.writeFileSync(path.join(out, 'analytics.json'), JSON.stringify({ rows: an.rows, meta }));
    fs.writeFileSync(path.join(out, 'bezoekers.json'), JSON.stringify({ rows: an.bezoekers, meta }));
    fs.writeFileSync(path.join(out, 'publiek.json'), JSON.stringify({ rows: an.publiek, meta }));
  }
  if (av) fs.writeFileSync(path.join(out, 'aanvragen.json'), JSON.stringify({ rows: [av], meta }));
  if (tg) fs.writeFileSync(path.join(out, 'tegoed.json'), JSON.stringify({ rows: [tg], meta }));
  console.log(`tussenstation ${tg ? tg.procent + '% van het tegoed' : 'niet gekoppeld'}`);
  console.log(`aanvragen ${av ? av.wachtend + ' wachtend' : 'geen teller'}`);
  console.log(`kaarten ${cards.length}, pull requests ${prs.length}, tellingen ${st ? st.tellingen.length : 'geen sleutel'}, analytics ${an ? an.rows.length + ' rijen' : 'geen sleutel'}`);
}
