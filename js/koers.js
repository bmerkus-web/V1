// Koerstraining: een workout die als koers verloopt. Elk blok is een koersmoment (klim, kasseien, waaier, sprint …).
// Uit een koers maken we drie dingen: de workout (blokken en ploegleider-berichten), een eigen baan waarop elk
// moment precies valt waar dat blok gereden wordt, en de briefing van de ploegleider.
import { finish } from './workout.js';
import { TRACK_DEFS, SEG } from './track.js';
import { steadySpeed, REF_FTP } from './physics.js';
import { mulberry, hashStr } from './util.js';
import { BOT_NAMES } from './game.js';

// Koersmomenten: helling, ondergrond en wat de ploegleider zegt. g = helling (%), 'auto' = afdaling die de klim teruggeeft.
export const MOMENTS = {
  warm: { g: 0, roll: 1, label: 'Inrijden' },
  vlak: { g: 0, roll: 1, label: 'Rustig in het peloton' },
  pel: { g: 0, roll: 0.6, label: 'Peloton versnelt', say: 'Het tempo gaat omhoog. Blijf vooraan bij {kop}.', alt: 'Het tempo gaat omhoog. Eerst terug naar de groep: hou je wattage vast.' },
  klim: { g: 5, label: 'Klim', zone: 'climb', say: 'Daar is de {naam}! Rij je eigen tempo, {kop} zit bij je.', alt: 'Daar is de klim. Je hangt achter: rij je eigen tempo en hou je wattage vast.' },
  afd: { g: 'auto', label: 'Afdaling', say: 'Bergaf: even herstellen.' },
  waaier: { g: 0, label: 'Waaier', wind: true, say: 'Waaier! Kort en fel: hou {kop} uit de wind.', alt: 'Waaier! Jij hangt achter: hou je wattage vast, na de waaier kom je terug.' },
  kassei: { g: 0.6, label: 'Kasseien', cobble: true, say: 'Kasseien! Vooraan rijden en gelijkmatig doortrappen.', alt: 'Kasseien! Hou je wattage vast, na de kasseien kom je terug.' },
  jacht: { g: 0.3, label: 'Jacht', say: 'Er zit een vlucht weg. Jij gaat op kop: dichtrijden!', alt: 'Er zit een vlucht weg, en jij hangt achter de groep. Eerst terugkomen!',
    with: { controleur: 'Er zit een vlucht weg. {wie} gaat op kop: ga mee en rij het gat dicht!' } },
  aanloop: { g: 0, label: 'Sprint aantrekken', say: 'Laatste stuk. Trek de sprint aan voor {kop}!', alt: 'Laatste stuk. Je bent te ver weg voor de sprint: rij je eigen finale.' },
  sprint: { g: 0, label: 'Sprint', zone: 'sprint', say: 'Nu! Alles geven tot de streep!' },
  cool: { g: 0, roll: 1, label: 'Uitrijden', say: 'Rustig uitrijden.' },
};

// Een blok: [seconden (0 = vult aan tot de gekozen lengte), %FTP (of [van, tot]), moment, extra].
const B = (dur, p, m, x = {}) => ({ dur, p, m, ...x });
const rep = (n, ...bs) => Array.from({ length: n }, () => bs.map((b) => ({ ...b }))).flat();

// Focus-filters (zelfde namen als in het ontwerp); voorlopig alleen Mix.
export const FOCUS = { mix: { icon: '🎲', name: 'Mix', train: 'combitraining' } };
export const LENGTHS = [30, 45, 60];

export const KOERSEN = [
  {
    id: 'mix', name: 'Polderklassieker', type: 'Klassieker', focus: 'mix', theme: 'polder',
    desc: 'Van alles wat: tempo, een klim, de waaier, kasseien en een sprint.',
    kop: 'Sprint Sanne', role: { name: 'Sprintaantrekker', icon: '🚀', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Kopman Koen', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Turbo Tess', '⚔️', 'aanvaller']],
    intro: 'Vandaag gaan we met {kop} voor de winst. Jij bent cruciaal: haar uit de wind houden in de waaier, de kasseien vooraan nemen en de sprint aantrekken.',
    doel: 'Combitraining: blok, VO2max en een sprint in één rit.',
    versions: {
      30: [
        B(300, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), B(240, 0.97, 'klim', { naam: 'Kuitenbijter' }), B(120, 0.55, 'afd'),
        ...rep(4, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(180, 0.95, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(90, 0.6, 'vlak'),
        B(60, 0.92, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(210, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(420, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), B(300, 0.95, 'klim', { naam: 'Kuitenbijter' }), B(150, 0.55, 'afd'),
        ...rep(6, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(150, 0.97, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(90, 0.6, 'vlak'),
        B(150, 0.97, 'kassei', { naam: 'Molenkassei', stars: 4 }), B(90, 0.6, 'vlak'),
        B(120, 1.05, 'jacht'), B(90, 0.6, 'vlak'),
        B(45, 0.95, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(480, [0.5, 0.72], 'warm'), B(360, 0.85, 'pel'), B(360, 0.95, 'klim', { naam: 'Kuitenbijter' }), B(180, 0.55, 'afd'), B(120, 0.65, 'vlak'),
        ...rep(8, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(180, 0.97, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(120, 0.6, 'vlak'),
        B(180, 0.97, 'kassei', { naam: 'Molenkassei', stars: 4 }), B(120, 0.6, 'vlak'),
        B(180, 1.05, 'klim', { naam: 'Dijkmuur', g: 7 }), B(150, 0.55, 'afd'),
        B(150, 1.0, 'jacht'), B(90, 0.6, 'vlak'),
        B(45, 0.95, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(300, [0.6, 0.4], 'cool'),
      ],
    },
  },
];

// Rollen: elke rol heeft vast gedrag dat aan een koersmoment hangt (zie _ktBot in game.js). Een koers kiest alleen
// wie welke rol heeft; een nieuwe koers met een klim of jacht krijgt het gedrag dus vanzelf.
//   kopman      jouw ploeg: in jouw wiel bij waaier, kasseien en aanloop; sprint hangt af van jouw werk
//               andere ploeg: vooraan in de aanloop, sterkere sprint op een hoger niveau
//   bidonhaler  zakt terug als jij gelost bent, geeft je een wiel en een bidon (turbo)
//   controleur  rijdt op kop in de jacht
//   klimmer     (andere ploeg) valt aan op elke klim en is boven weer terug
//   aanvaller   (andere ploeg) zit in de vlucht vóór de jacht
export const ROLES = { kopman: '🏆', bidonhaler: '🍼', controleur: '🛡️', klimmer: '⛰️', aanvaller: '⚔️' };
const RIVALS = [['Kopman Koen', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Turbo Tess', '⚔️', 'aanvaller']];

const fill = (s, k) => s.replace(/\{kop\}/g, k.kop).replace(/\{naam\}/g, (k._naam || '').trim());
const short = (n) => n.split(' ').pop();

// Blokken van een koers op lengte len (minuten): vul-blok aanvullen tot precies len minuten.
export function koersBlocks(k, len) {
  const v = k.versions[len] || k.versions[LENGTHS.find((l) => k.versions[l])];
  const bs = v.map((b) => ({ ...b }));
  const rest = len * 60 - bs.reduce((s, b) => s + b.dur, 0);
  const f = bs.find((b) => !b.dur);
  if (f) f.dur = Math.max(30, rest);
  return bs;
}

// Snelheid die je haalt als je het doel precies rijdt (eerlijke modus: watt t.o.v. FTP), zoals
// het virtuele peloton (zie game.js), zonder slipstream. Gecachet: steadySpeed rekent even.
const vCache = new Map();
function speedAt(f, g) {
  const key = `${Math.round(f * 100)}|${Math.round(g * 10)}`;
  if (!vCache.has(key)) vCache.set(key, steadySpeed(REF_FTP * f, g));
  return vCache.get(key);
}
const avgP = (b) => (Array.isArray(b.p) ? (b.p[0] + b.p[1]) / 2 : b.p);

// De hele koers: { id, k, len, workout, def (baan), moments (voor de briefing), km, up }.
export function buildKoers(id, len) {
  const k = KOERSEN.find((x) => x.id === id) || KOERSEN[0];
  const bs = koersBlocks(k, len);
  const rng = mulberry(hashStr(`${k.id}|${len}`));
  const kop = short(k.kop);
  // ---------- workout ----------
  const blocks = [], cues = [];
  let t = 0;
  for (const b of bs) {
    const M = MOMENTS[b.m], [a, z] = Array.isArray(b.p) ? b.p : [b.p, b.p];
    const kind = b.m === 'warm' ? 'warm' : b.m === 'cool' ? 'cool' : b.off ? 'off' : b.m === 'waaier' ? 'on' : 'steady';
    const label = b.off ? 'Herstel' : b.naam ? `${M.label} ${b.naam}` : M.label;
    blocks.push({ dur: b.dur, a, b: z, kind, label, m: b.m });
    const prev = blocks[blocks.length - 2];
    // alt: wat de ploegleider zegt als je op dat moment achter de groep hangt (zie main.js)
    // with: andere tekst als die rol meerijdt (zie koersCast)
    if (M.say && !b.off && (!prev || prev.m !== b.m)) {
      const c = { t, text: '📻 ' + fill(M.say, { kop, _naam: b.naam }), dur: 9, alt: M.alt ? '📻 ' + M.alt : null };
      if (M.with) c.with = Object.fromEntries(Object.entries(M.with).map(([r, x]) => [r, '📻 ' + fill(x, { kop, _naam: b.naam })]));
      cues.push(c);
    }
    t += b.dur;
  }
  cues.unshift({ t: 0, text: `📻 Rustig inrijden. We bewaren alles voor de finale met ${kop}.`, dur: 10 });
  const workout = finish({ id: `k-${k.id}-${len}`, name: `${k.name} · ${len} min`, desc: k.desc, unit: 'ftp', blocks, cues });
  // ---------- baan ----------
  // Per blok: helling en afstand. Afdalingen geven precies de hoogte terug die de klimmen ervoor opbouwden.
  const sections = [], cobbles = [], winds = [], at = [0];
  let h = 0, dist = 0;
  for (const b of bs) {
    const M = MOMENTS[b.m], f = avgP(b);
    let g = b.g ?? M.g, d = 0;
    if (g === 'auto') { g = -5; for (let i = 0; i < 4; i++) { d = speedAt(f, g) * b.dur; g = Math.max(-9, Math.min(-1, (-h / d) * 100)); } }
    d = Math.max(SEG * 4, Math.round((speedAt(f, g) * b.dur) / SEG) * SEG);
    // In stukken van zo'n 250–450 m, met bochten; vlakke stukken golven een beetje (op en neer, netto vlak).
    const parts = Math.max(1, Math.round(d / 350));
    let used = 0;
    for (let i = 0; i < parts; i++) {
      const len_ = i === parts - 1 ? d - used : Math.round(d / parts / SEG) * SEG;
      used += len_;
      const straight = b.m === 'sprint' || b.m === 'aanloop' || b.m === 'waaier';
      const curve = straight ? (rng() - 0.5) * 0.6 : (rng() < 0.5 ? -1 : 1) * (1 + rng() * (b.m === 'klim' ? 4 : 2.5));
      const roll = M.roll && !(parts % 2 && i === parts - 1) ? (i % 2 ? -1 : 1) * M.roll : 0;
      const zone = M.zone ? { type: M.zone, name: b.naam || M.label } : null;
      sections.push({ len: len_, curve, grade: g + roll, zone });
    }
    if (M.cobble) cobbles.push({ name: b.naam || 'Kasseien', start: dist, len: d, stars: b.stars || 3 });
    if (M.wind && !b.off) {
      // waaier: aaneengesloten stuk wind over alle herhalingen
      const last = winds[winds.length - 1];
      if (last && last.start + last.len >= dist - 400) last.len = dist + d - last.start;
      else winds.push({ name: 'Waaier', start: dist, len: d, dir: rng() < 0.5 ? 1 : -1 });
    }
    h += (g / 100) * d;
    dist += d;
    at.push(dist);
  }
  // Uitloop: wie sneller rijdt dan gepland, komt niet meteen weer bij de start uit.
  const tail = Math.round((dist * 0.12) / SEG) * SEG;
  sections.push({ len: tail, curve: 0, grade: 0, zone: null });
  const base = TRACK_DEFS.find((d) => d.id === k.theme) || TRACK_DEFS[0];
  const def = {
    id: `koers-${k.id}-${len}`, name: k.name, desc: k.desc, theme: base.theme, music: base.music || base.id,
    sections, cobbles, winds, obstacles: [],
  };
  // ---------- momenten voor de briefing (opeenvolgende blokken van hetzelfde moment samen) ----------
  const moments = [];
  for (const b of workout.blocks) {
    const last = moments[moments.length - 1];
    if (last && last.m === b.m && b.m === 'waaier') { last.dur += b.dur; if (b.kind === 'on') last.reps++; continue; }
    if (['warm', 'cool', 'vlak', 'afd'].includes(b.m)) continue;
    moments.push({ m: b.m, t0: b.t0, dur: b.dur, label: b.label, p: Math.max(b.a, b.b), reps: b.kind === 'on' ? 1 : 0 });
  }
  moments.forEach((x, i) => { x.n = i + 1; });
  const up = sections.reduce((s, x) => s + Math.max(0, x.grade) * x.len / 100, 0);
  // at[i]: waar blok i begint (m); zo passen profiel en intervallen op één tijdas (zie koerspick.js)
  return { id: def.id, k, len, kop, workout, def, moments, at, km: (dist + tail) / 1000, ride: dist / 1000, up: Math.round(up),
    intro: fill(k.intro, { kop }), doel: k.doel };
}

// Ploegen: jij (en je vrienden) met de kopman en knechten tegen een andere ploeg. Bij n bots: de helft (minstens de
// kopman) in jouw ploeg, de rest tegenstander. Met 5 bots dus 3 tegen 3. Zonder bots: geen ploegen.
export const KOERS_TEAMS = [{ id: 't0', name: 'Blitz', color: '#ffd166' }, { id: 't1', name: 'Lava', color: '#ff5a3c' }];
export function lineup(k, humans, n) {
  if (!n) return { teams: null, humans: humans.map((h) => ({ ...h })), mates: [], rivals: [] };
  const nm = Math.max(1, Math.floor(n / 2)), nr = n - nm;
  const pool = [[k.kop, '🏆', 'kopman'], ...k.mates];
  const mates = pool.slice(0, nm).map(([name, ic, role], i) => ({ name, ic, role, team: 't0', bib: 10 + humans.length + i + 1 }));
  const taken = new Set(mates.map((m) => m.name));
  // tegenstanders: eerst de rollen van de koers (kopman, klimmer, aanvallers), dan de overige botnamen zonder rol
  const rp = [...(k.rivals || RIVALS), ...BOT_NAMES.map((x) => [x, '🤖', null])].filter(([x]) => !taken.has(x) && taken.add(x));
  const rivals = rp.slice(0, nr).map(([name, ic, role], i) => ({ name, ic, role, team: 't1', bib: 21 + i }));
  return { teams: nr ? KOERS_TEAMS : KOERS_TEAMS.slice(0, 1), humans: humans.map((h, i) => ({ ...h, team: 't0', bib: 11 + i })), mates, rivals };
}

// Wie rijdt welke rol (naam -> rol), uit de opstelling van lineup.
const castOf = (l) => Object.fromEntries([...(l?.mates || []), ...(l?.rivals || [])].filter((b) => b.role).map((b) => [b.name, b.role]));
const whoIs = (l, role) => [...(l?.mates || []), ...(l?.rivals || [])].find((b) => b.role === role);

// De workout voor deze opstelling: berichten die een rol noemen alleen als die rol ook echt meerijdt.
export function koersCast(x, l) {
  const w = JSON.parse(JSON.stringify(x.workout));
  for (const c of w.cues) {
    const r = c.with && Object.keys(c.with).find((role) => l?.mates.some((m) => m.role === role));
    if (r) c.text = c.with[r].replace(/\{wie\}/g, short(whoIs(l, r).name));
    delete c.with;
  }
  return w;
}

// Wat de race over de koers moet weten: kopman, wie welke rol heeft, en wat de ploegleider zegt als het anders loopt
// dan gepland.
export function koersRace(x, l = null) {
  const kop = x.kop, R = (s) => '📻 ' + s.replace(/\{kop\}/g, kop);
  const nm = (role) => (whoIs(l, role) ? short(whoIs(l, role).name) : null), helper = nm('bidonhaler'), ctl = nm('controleur'), climber = nm('klimmer');
  return {
    kop: x.k.kop,
    roles: castOf(l),
    radio: {
      lost: R('Je zakt af! Hou je wattage vast, de groep wacht niet.'),
      back: R('Weer aangesloten. Mooi zo!'),
      lostHelp: helper ? R(`Je zakt af. ${helper} komt je halen: pak het wiel van ${helper} en hou je wattage vast.`) : null,
      backHelp: helper ? R(`Weer aangesloten. Bedankt ${helper}!`) : null,
      klimAttack: climber ? R(`${climber} van Lava valt aan. Laat gaan en rij je eigen tempo: boven zit de groep weer samen.`) : null,
      breakGo: R('Twee van Lava gaan in de aanval. Laat ze maar even gaan.'),
      caught: R(ctl ? `Gat dicht! Knap werk met ${ctl}.` : 'Gat dicht! Knap werk.'),
      caughtNoMe: R('De vlucht is terug, maar jij hangt nog achter de groep.'),
      waaierOk: R('Goed in de waaier. {kop} zat veilig in jouw wiel.'),
      waaierBad: R('{kop} moest alleen in de wind. Volgende keer vasthouden!'),
      kasseiOk: R('Kasseien overleefd, mooi vooraan.'),
      kasseiBad: R('Op de kasseien verloren we je. Terugkomen!'),
      klimOk: R('Top geklommen, we zitten er allemaal nog bij.'),
      klimBad: R('Je moest lossen op de klim. Hou je wattage vast, dan kom je terug.'),
      alt: R('Eerst terug naar de groep: hou je wattage vast.'),
      win: { me: R('JIJ WINT! Wat een sprint!'), kop: R('{kop} wint! Dankzij jouw werk!'), kopSolo: R('{kop} wint, maar vandaag zonder jouw hulp.'), team: R('De ploeg wint het klassement!'), lost: R('Lava wint. Volgende keer beter.') },
    },
  };
}
