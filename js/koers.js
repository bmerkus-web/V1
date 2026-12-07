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
  warm: { g: 0, roll: 1, label: 'Inrijden', task: 'Rustig inrijden' },
  vlak: { g: 0, roll: 1, label: 'Rustig in het peloton', task: 'Meerijden in de groep' },
  pel: { g: 0, roll: 0.6, label: 'Peloton versnelt', task: 'Vooraan bij {kop}: houd je doel vast', say: 'Het tempo gaat omhoog. Blijf vooraan bij {kop}.', lead: { say: 'Het tempo gaat omhoog. Zit goed in het wiel van je ploeg.', task: 'In het wiel van je ploeg: houd je doel vast' }, alt: 'Het tempo gaat omhoog. Eerst terug naar de groep: hou je wattage vast.' },
  klim: { g: 5, label: 'Klim', zone: 'climb', task: 'Eigen tempo bergop, {kop} blijft bij je', say: 'Daar is de {naam}! Rij je eigen tempo, {kop} zit bij je.', lead: { say: 'Daar is de {naam}! Rij je eigen tempo, de ploeg blijft bij je.', task: 'Eigen tempo bergop, de ploeg blijft bij je' }, alt: 'Daar is de klim. Je hangt achter: rij je eigen tempo en hou je wattage vast.' },
  afd: { g: 'auto', label: 'Afdaling', task: 'Herstellen bergaf', say: 'Bergaf: even herstellen.' },
  waaier: { g: 0, label: 'Waaier', wind: true, task: 'Hou {kop} uit de wind: kort en fel', say: 'Waaier! Kort en fel: hou {kop} uit de wind.', lead: { say: 'Waaier! Kort en fel: blijf in het wiel van je ploegmaat.', task: 'In het wiel uit de wind: kort en fel' }, alt: 'Waaier! Jij hangt achter: hou je wattage vast, na de waaier kom je terug.' },
  kassei: { g: 0.6, label: 'Kasseien', cobble: true, task: 'Vooraan over de stenen: gelijkmatig trappen', say: 'Kasseien! Vooraan rijden en gelijkmatig doortrappen.', alt: 'Kasseien! Hou je wattage vast, na de kasseien kom je terug.' },
  jacht: { g: 0.3, label: 'Jacht', task: 'Het gat dichtrijden', say: 'Er zit een vlucht weg. Jij gaat op kop: dichtrijden!', alt: 'Er zit een vlucht weg, en jij hangt achter de groep. Eerst terugkomen!',
    with: { controleur: 'Er zit een vlucht weg. {wie} gaat op kop: ga mee en rij het gat dicht!' },
    lead: { say: 'Er zit een vlucht weg. Help mee dichtrijden!', task: 'Mee dichtrijden in het wiel', with: { controleur: 'Er zit een vlucht weg. {wie} rijdt het gat dicht: rij mee in het wiel.' } } },
  aanloop: { g: 0, label: 'Sprint aantrekken', task: 'Trek de sprint aan voor {kop}', say: 'Laatste stuk. Trek de sprint aan voor {kop}!',
    lead: { say: 'Laatste stuk. De ploeg zet je af: blijf in het wiel!', task: 'In het wiel blijven tot de sprint', with: { aantrekker: 'Laatste stuk. {wie} zet je af: blijf in het wiel tot de sprint!' } }, alt: 'Laatste stuk. Je bent te ver weg voor de sprint: rij je eigen finale.' },
  sprint: { g: 0, label: 'Sprint', zone: 'sprint', task: 'Sprinten: alles geven', say: 'Nu! Alles geven tot de streep!', lead: { say: 'Nu! Jouw sprint: alles geven tot de streep!', task: 'Jouw sprint: alles geven' } },
  cool: { g: 0, roll: 1, label: 'Uitrijden', task: 'Rustig uitrijden', say: 'Rustig uitrijden.' },
};

// Een blok: [seconden (0 = vult aan tot de gekozen lengte), %FTP (of [van, tot]), moment, extra].
const B = (dur, p, m, x = {}) => ({ dur, p, m, ...x });
const rep = (n, ...bs) => Array.from({ length: n }, () => bs.map((b) => ({ ...b }))).flat();

// Focus-filters (zelfde namen als in het ontwerp).
export const FOCUS = {
  duur: { icon: '🚴', name: 'Duur', train: 'duurtraining' },
  tempo: { icon: '💨', name: 'Tempo', train: 'tempotraining' },
  threshold: { icon: '⛰️', name: 'Threshold', train: 'thresholdtraining' },
  vo2: { icon: '🔥', name: 'VO2max', train: 'VO2max-training' },
  sprint: { icon: '⚡', name: 'Sprint', train: 'sprinttraining' },
  kracht: { icon: '💪', name: 'Kracht', train: 'krachttraining' },
  mix: { icon: '🎲', name: 'Mix', train: 'combitraining' },
};
export const LENGTHS = [30, 45, 60];

// Tussensprint: kort aantrekken, sprinten, herstellen. Eigen berichten: het is nog niet de finale.
const tussen = (names) => names.flatMap((naam) => [
  B(30, 0.95, 'aanloop', { task: 'Tussensprint: zet {kop} af', say: 'Tussensprint! Zet {kop} af.', alt: 'Tussensprint, maar je bent te ver weg. Rustig terugkomen.' }),
  B(20, 1.5, 'sprint', { naam, say: 'Nu! Volle bak tot de streep!' }), B(160, 0.55, 'vlak'),
]);
// Steile muur: zwaar verzet en lage cadans.
const muur = (naam, g) => ({ naam, g, cad: 60, say: 'Daar is de {naam}! Zwaar verzet, lage cadans: rond de 60. {kop} zit bij je.' });

// Kopman-versies: jij sprint zelf (bonificaties, tussensprints), muren met lage cadans, en soms zelf een gat dichtrijden.
const bonus = (names, p = 1.5) => names.flatMap((naam) => [
  B(30, 0.92, 'aanloop', { say: 'Tussensprint! De ploeg zet je af.', alt: 'Tussensprint, maar je hangt achter. Rustig terugkomen.' }),
  B(20, p, 'sprint', { naam, say: 'Nu! Pak de seconden!' }), B(250, 0.62, 'vlak'),
]);
const muurL = (naam, g) => ({ naam, g, cad: 60, say: 'Daar is de {naam}! Zwaar verzet, lage cadans: rond de 60.' });
const zelf = { self: true, say: 'Niemand rijdt meer. Zelf dichtrijden, nu!', alt: 'Er zit een vlucht weg, en jij hangt achter de groep. Eerst terugkomen!' };
const LEAD = { role: { name: 'Kopman', icon: '🏆' }, lead: true,
  mates: [['Sprint Sanne', '🚀', 'aantrekker'], ['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']] };
const RIV_K = [['Kopman Koen', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Turbo Tess', '⚔️', 'aanvaller']];
const RIV_B = [['Kopman Koen', '🏆', 'kopman'], ['Turbo Tess', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Klim Kees', '⚔️', 'aanvaller']];
const LEAD_B = { ...LEAD, mates: [['Klim Kees', '⛰️', 'aantrekker'], ['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']] };

export const KOERSEN = [
  {
    id: 'mix', name: 'Polderklassieker', type: 'Klassieker', focus: 'mix', theme: 'polder',
    desc: 'Van alles wat: tempo, een klim, de waaier, kasseien en een sprint.',
    kop: 'Sprint Sanne', role: { name: 'Sprintaantrekker', icon: '🚀', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Kopman Koen', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Turbo Tess', '⚔️', 'aanvaller']],
    intro: 'Vandaag gaan we met {kop} voor de winst. Jij bent cruciaal: {kop} uit de wind houden in de waaier, de kasseien vooraan nemen en de sprint aantrekken.',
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
  {
    id: 'duur', name: 'Dijkenronde', type: 'Vlakke rit', focus: 'duur', theme: 'polder',
    desc: 'Lang en rustig in het peloton, één lange helling, een kasseistrook en een uitsprint.',
    kop: 'Kopman Koen', role: { name: 'Knecht', icon: '🚴', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Sprint Sanne', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Turbo Tess', '⚔️', 'aanvaller']],
    intro: 'Een lange dag in het peloton. Jij brengt {kop} zonder kleerscheuren naar de finale: rustig blijven, niets weggeven.',
    doel: 'Duurtraining: lang in zone 2, met een paar tempostukken.',
    versions: {
      30: [
        B(240, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(240, 0.75, 'pel'), B(240, 0.78, 'klim', { naam: 'Dijkopgang', g: 3 }), B(120, 0.6, 'afd'),
        B(180, 0.68, 'vlak'), B(120, 0.8, 'kassei', { naam: 'Boerenkassei', stars: 2 }), B(90, 0.65, 'vlak'),
        B(45, 0.85, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dorpssprint' }), B(150, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(300, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(360, 0.75, 'pel'), B(420, 0.78, 'klim', { naam: 'Dijkopgang', g: 3 }), B(150, 0.6, 'afd'),
        B(240, 0.68, 'vlak'), B(180, 0.8, 'kassei', { naam: 'Boerenkassei', stars: 2 }), B(120, 0.65, 'vlak'), B(300, 0.76, 'pel'),
        B(60, 0.85, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dorpssprint' }), B(180, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(360, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(420, 0.75, 'pel'), B(480, 0.78, 'klim', { naam: 'Dijkopgang', g: 3 }), B(180, 0.6, 'afd'),
        B(300, 0.68, 'vlak'), B(180, 0.8, 'kassei', { naam: 'Boerenkassei', stars: 2 }), B(180, 0.65, 'vlak'), B(420, 0.76, 'pel'), B(180, 0.66, 'vlak'),
        B(60, 0.85, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dorpssprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
    },
  },
  {
    id: 'tempo', name: 'Tempo op de Dijk', type: 'Vlakke rit', focus: 'tempo', theme: 'polder',
    desc: 'Lange stukken op kop, een vlucht om terug te halen en een sprint.',
    kop: 'Sprint Sanne', role: { name: 'Tempobeul', icon: '⏱️', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    intro: 'Vandaag rijden wij de koers. Jij houdt het tempo hoog zodat niemand weg kan, en {kop} doet de rest in de sprint.',
    doel: 'Tempotraining: lange blokken net onder je drempel (sweet spot).',
    versions: {
      30: [
        B(300, [0.5, 0.72], 'warm'), B(420, 0.88, 'pel'), B(120, 0.6, 'vlak'), B(420, 0.9, 'pel'), B(0, 0.6, 'vlak'),
        B(120, 0.98, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Dijksprint' }), B(150, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(360, [0.5, 0.72], 'warm'), B(600, 0.88, 'pel'), B(150, 0.6, 'vlak'), B(600, 0.9, 'pel'), B(0, 0.6, 'vlak'),
        B(150, 0.98, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Dijksprint' }), B(180, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(420, [0.5, 0.72], 'warm'), B(720, 0.88, 'pel'), B(180, 0.6, 'vlak'), B(720, 0.9, 'pel'), B(0, 0.6, 'vlak'), B(480, 0.92, 'pel'), B(120, 0.6, 'vlak'),
        B(150, 0.98, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Dijksprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
    },
  },
  {
    id: 'threshold', name: 'Vulkaanpas', type: 'Bergrit', focus: 'threshold', theme: 'vulkaan',
    desc: 'Lange klimmen op je drempel, met afdalingen om te herstellen.',
    kop: 'Klim Kees', role: { name: 'Klimknecht', icon: '⛰️', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Kopman Koen', '🏆', 'kopman'], ['Turbo Tess', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Sprint Sanne', '⚔️', 'aanvaller']],
    intro: 'Bergop beslissen we de koers. Jij rijdt het tempo op de klimmen, {kop} blijft in je wiel tot de top.',
    doel: 'Thresholdtraining: lange blokken op je FTP.',
    versions: {
      30: [
        B(300, [0.5, 0.72], 'warm'), B(420, 0.97, 'klim', { naam: 'Vulkaanpas', g: 5 }), B(180, 0.55, 'afd'), B(0, 0.6, 'vlak'),
        B(420, 0.97, 'klim', { naam: 'Kraterweg', g: 6 }), B(150, 0.55, 'afd'), B(45, 0.9, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dalsprint' }), B(150, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(360, [0.5, 0.72], 'warm'), B(600, 0.97, 'klim', { naam: 'Vulkaanpas', g: 5 }), B(210, 0.55, 'afd'), B(0, 0.6, 'vlak'),
        B(600, 0.98, 'klim', { naam: 'Kraterweg', g: 6 }), B(180, 0.55, 'afd'), B(120, 0.65, 'vlak'),
        B(45, 0.9, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dalsprint' }), B(180, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(420, [0.5, 0.72], 'warm'), B(600, 0.97, 'klim', { naam: 'Vulkaanpas', g: 5 }), B(210, 0.55, 'afd'), B(120, 0.65, 'vlak'),
        B(600, 0.98, 'klim', { naam: 'Kraterweg', g: 6 }), B(210, 0.55, 'afd'), B(0, 0.6, 'vlak'),
        B(480, 1.0, 'klim', { naam: 'Kratermuur', g: 7 }), B(180, 0.55, 'afd'), B(90, 0.65, 'vlak'),
        B(45, 0.9, 'aanloop'), B(20, 1.3, 'sprint', { naam: 'Dalsprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
    },
  },
  {
    id: 'vo2', name: 'Kustwaaiers', type: 'Waaierrit', focus: 'vo2', theme: 'polder',
    desc: 'De wind staat op kop: lange waaiers boven je drempel, dan de jacht en de sprint.',
    kop: 'Turbo Tess', role: { name: 'Waaierknecht', icon: '🌬️', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Kopman Koen', '🏆', 'kopman'], ['Klim Kees', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Sprint Sanne', '⚔️', 'aanvaller']],
    intro: 'Harde wind langs de kust. Lava wil de koers breken in de waaiers: jij houdt {kop} uit de wind, elke keer weer.',
    doel: 'VO2max-training: blokken van 2 à 3 minuten diep, met herstel ertussen.',
    versions: {
      30: [
        B(360, [0.5, 0.72], 'warm'), B(180, 0.85, 'pel'), ...rep(4, B(120, 1.15, 'waaier'), B(90, 0.6, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(90, 1.05, 'jacht'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Kustsprint' }), B(150, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(420, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), ...rep(5, B(150, 1.12, 'waaier'), B(120, 0.6, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(120, 1.05, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Kustsprint' }), B(180, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(480, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), ...rep(6, B(180, 1.12, 'waaier'), B(150, 0.6, 'waaier', { off: true })), B(0, 0.6, 'vlak'),
        B(150, 1.05, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.4, 'sprint', { naam: 'Kustsprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
    },
  },
  {
    id: 'sprint', name: 'Sprintersrit', type: 'Vlakke rit', focus: 'sprint', theme: 'polder',
    desc: 'Tussensprints om de paar minuten en een massasprint aan het eind.',
    kop: 'Sprint Sanne', role: { name: 'Sprintaantrekker', icon: '🚀', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    intro: 'Een dag voor de sprinters. Bij elke tussensprint zet jij {kop} af, en in de finale trek je de sprint aan.',
    doel: 'Sprinttraining: korte, maximale sprints met ruim herstel.',
    versions: {
      30: [
        B(360, [0.5, 0.72], 'warm'), B(180, 0.85, 'pel'), ...tussen(['Molensprint', 'Kerksprint', 'Brugsprint']), B(0, 0.6, 'vlak'),
        B(180, 0.88, 'pel'), B(45, 0.95, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(150, [0.6, 0.4], 'cool'),
      ],
      45: [
        B(420, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), ...tussen(['Molensprint', 'Kerksprint', 'Brugsprint', 'Sluissprint', 'Dorpssprint']), B(0, 0.6, 'vlak'),
        B(240, 0.88, 'pel'), B(45, 0.95, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(180, [0.6, 0.4], 'cool'),
      ],
      60: [
        B(480, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), ...tussen(['Molensprint', 'Kerksprint', 'Brugsprint', 'Sluissprint', 'Dorpssprint', 'Polderspurt']), B(0, 0.6, 'vlak'),
        B(120, 1.0, 'jacht'), B(90, 0.6, 'vlak'), ...tussen(['Havensprint', 'Kaaisprint']), B(45, 0.95, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Dijksprint' }), B(240, [0.6, 0.4], 'cool'),
      ],
    },
  },
  {
    id: 'kracht', name: 'Muren van de Vulkaan', type: 'Heuvelrit', focus: 'kracht', theme: 'vulkaan',
    desc: 'Korte, steile muren en zware kasseien, met finish bergop.',
    kop: 'Klim Kees', role: { name: 'Bergknecht', icon: '⛰️', knecht: true },
    mates: [['Bidon Bram', '🍼', 'bidonhaler'], ['Watt Wout', '🛡️', 'controleur']],
    rivals: [['Kopman Koen', '🏆', 'kopman'], ['Turbo Tess', '⛰️', 'klimmer'], ['Demarrage Daan', '⚔️', 'aanvaller'], ['Sprint Sanne', '⚔️', 'aanvaller']],
    intro: 'Steile muren vandaag. Zwaar verzet, lage cadans: jij brengt {kop} vooraan aan de voet van elke muur, en bergop naar de finish.',
    doel: 'Krachttraining: steile klimmen met lage cadans (zo’n 60 rpm).',
    versions: {
      30: [
        B(360, [0.5, 0.72], 'warm'), B(240, 0.9, 'klim', muur('Kratermuur', 8)), B(120, 0.55, 'afd'), B(0, 0.6, 'vlak'),
        B(240, 0.9, 'klim', muur('Lavamuur', 9)), B(120, 0.55, 'afd'), B(150, 0.9, 'kassei', { naam: 'Asfaltloze Weg', stars: 4 }), B(90, 0.6, 'vlak'),
        B(45, 0.95, 'aanloop', { g: 3 }), B(20, 1.3, 'sprint', { naam: 'Topfinish', g: 6 }), B(150, [0.6, 0.4], 'cool', { g: 'auto' }),
      ],
      45: [
        B(420, [0.5, 0.72], 'warm'), B(300, 0.9, 'klim', muur('Kratermuur', 8)), B(150, 0.55, 'afd'), B(120, 0.65, 'vlak'),
        B(300, 0.9, 'klim', muur('Lavamuur', 9)), B(150, 0.55, 'afd'), B(0, 0.6, 'vlak'), B(180, 0.9, 'kassei', { naam: 'Asfaltloze Weg', stars: 4 }), B(90, 0.6, 'vlak'),
        B(240, 0.92, 'klim', muur('Askegel', 10)), B(150, 0.55, 'afd'), B(60, 0.65, 'vlak'),
        B(45, 0.95, 'aanloop', { g: 3 }), B(20, 1.3, 'sprint', { naam: 'Topfinish', g: 6 }), B(180, [0.6, 0.4], 'cool', { g: 'auto' }),
      ],
      60: [
        B(480, [0.5, 0.72], 'warm'), B(360, 0.88, 'klim', muur('Kratermuur', 8)), B(180, 0.55, 'afd'), B(150, 0.65, 'vlak'),
        B(360, 0.9, 'klim', muur('Lavamuur', 9)), B(180, 0.55, 'afd'), B(0, 0.6, 'vlak'), B(180, 0.9, 'kassei', { naam: 'Asfaltloze Weg', stars: 4 }), B(120, 0.6, 'vlak'),
        B(180, 0.9, 'kassei', { naam: 'Vulkaankassei', stars: 5 }), B(120, 0.6, 'vlak'),
        B(300, 0.92, 'klim', muur('Askegel', 10)), B(180, 0.55, 'afd'), B(60, 0.65, 'vlak'),
        B(45, 0.95, 'aanloop', { g: 3 }), B(20, 1.3, 'sprint', { naam: 'Topfinish', g: 6 }), B(240, [0.6, 0.4], 'cool', { g: 'auto' }),
      ],
    },
  },
  {
    id: 'duur-k', ...LEAD, rivals: RIV_K, name: 'Lange Polderdag', type: 'Vlakke rit', focus: 'duur', theme: 'polder',
    desc: 'Lang in het wiel van je ploeg, met bonificatiesprints onderweg en een uitsprint.',
    intro: 'Vandaag rijdt de ploeg voor jou. Zit rustig in het wiel en pak de bonificaties: elke seconde telt.',
    doel: 'Duurtraining met explosieve sprints: zone 2 met korte, felle uitschieters.',
    versions: {
      30: [B(300, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(300, 0.75, 'pel'), ...bonus(['Bonificatie Molen', 'Bonificatie Kerk']),
        B(45, 0.85, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Dorpssprint' }), B(180, [0.6, 0.4], 'cool')],
      45: [B(360, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(420, 0.75, 'pel'), B(300, 0.78, 'klim', { naam: 'Dijkopgang', g: 3 }), B(120, 0.6, 'afd'),
        ...bonus(['Bonificatie Molen', 'Bonificatie Kerk', 'Bonificatie Brug']), B(45, 0.85, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Dorpssprint' }), B(180, [0.6, 0.4], 'cool')],
      60: [B(420, [0.5, 0.65], 'warm'), B(0, 0.65, 'vlak'), B(480, 0.75, 'pel'), B(420, 0.8, 'klim', { naam: 'Dijkopgang', g: 3 }), B(150, 0.6, 'afd'),
        ...bonus(['Bonificatie Molen', 'Bonificatie Kerk', 'Bonificatie Brug', 'Bonificatie Sluis']), B(45, 0.85, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Dorpssprint' }), B(240, [0.6, 0.4], 'cool')],
    },
  },
  {
    id: 'tempo-k', ...LEAD, rivals: RIV_K, name: 'Ronde van het Veen', type: 'Vlakke rit', focus: 'tempo', theme: 'polder',
    desc: 'De ploeg houdt het tempo hoog; aan het eind rijd je zelf een gat dicht.',
    intro: 'Wij maken de koers hard, zodat niemand weg kan. Jij zit erbij, en als het moet rij je zelf het laatste gat dicht.',
    doel: 'Tempotraining: blokken van 5 à 10 minuten op tempo, afgesloten met een blok op je drempel.',
    versions: {
      30: [B(300, [0.5, 0.72], 'warm'), B(300, 0.83, 'pel'), B(180, 0.65, 'vlak'), B(300, 0.85, 'pel'), B(0, 0.65, 'vlak'),
        B(150, 0.97, 'jacht', zelf), B(90, 0.6, 'vlak'), B(45, 0.9, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Veensprint' }), B(150, [0.6, 0.4], 'cool')],
      45: [B(360, [0.5, 0.72], 'warm'), B(480, 0.83, 'pel'), B(240, 0.65, 'vlak'), B(480, 0.85, 'pel'), B(0, 0.65, 'vlak'), B(300, 0.88, 'pel'), B(120, 0.62, 'vlak'),
        B(180, 0.97, 'jacht', zelf), B(120, 0.6, 'vlak'), B(45, 0.9, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Veensprint' }), B(180, [0.6, 0.4], 'cool')],
      60: [B(420, [0.5, 0.72], 'warm'), B(600, 0.83, 'pel'), B(300, 0.65, 'vlak'), B(600, 0.85, 'pel'), B(0, 0.65, 'vlak'), B(480, 0.88, 'pel'), B(120, 0.62, 'vlak'),
        B(180, 0.97, 'jacht', zelf), B(120, 0.6, 'vlak'), B(45, 0.9, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Veensprint' }), B(240, [0.6, 0.4], 'cool')],
    },
  },
  {
    id: 'threshold-k', ...LEAD_B, rivals: RIV_B, name: 'Kraterklim', type: 'Bergrit', focus: 'threshold', theme: 'vulkaan',
    desc: 'Blokken van vijf à zes minuten bergop, finish op de top.',
    intro: 'Een dag voor de klimmers, en jij bent onze kopman. De ploeg rijdt het tempo op elke klim; bovenop de krater ga jij.',
    doel: 'Bloktraining: herhaalde blokken op je drempel, met herstel bergaf.',
    versions: {
      30: [B(300, [0.5, 0.72], 'warm'), B(300, 0.97, 'klim', { naam: 'Lavaweg', g: 6 }), B(150, 0.55, 'afd'), B(0, 0.62, 'vlak'),
        B(300, 0.97, 'klim', { naam: 'Askegel', g: 6 }), B(150, 0.55, 'afd'), B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratertop', g: 7 }), B(150, [0.6, 0.4], 'cool', { g: 'auto' })],
      45: [B(360, [0.5, 0.72], 'warm'), B(360, 0.97, 'klim', { naam: 'Lavaweg', g: 6 }), B(150, 0.55, 'afd'), B(120, 0.62, 'vlak'),
        B(360, 0.97, 'klim', { naam: 'Askegel', g: 6 }), B(150, 0.55, 'afd'), B(0, 0.62, 'vlak'), B(360, 0.97, 'klim', { naam: 'Kraterrand', g: 6 }), B(150, 0.55, 'afd'), B(90, 0.62, 'vlak'),
        B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratertop', g: 7 }), B(180, [0.6, 0.4], 'cool', { g: 'auto' })],
      60: [B(420, [0.5, 0.72], 'warm'), B(360, 0.97, 'klim', { naam: 'Lavaweg', g: 6 }), B(180, 0.55, 'afd'), B(120, 0.62, 'vlak'),
        B(360, 0.97, 'klim', { naam: 'Askegel', g: 6 }), B(180, 0.55, 'afd'), B(120, 0.62, 'vlak'), B(360, 0.97, 'klim', { naam: 'Kraterrand', g: 6 }), B(180, 0.55, 'afd'), B(0, 0.62, 'vlak'),
        B(420, 1.0, 'klim', { naam: 'Kraterweg', g: 6 }), B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratertop', g: 7 }), B(240, [0.6, 0.4], 'cool', { g: 'auto' })],
    },
  },
  {
    id: 'vo2-k', ...LEAD, rivals: RIV_K, name: 'Zeedijkwaaiers', type: 'Waaierrit', focus: 'vo2', theme: 'polder',
    desc: 'Korte, felle waaiers (30/30) en een lange jacht boven je drempel.',
    intro: 'Lava gaat ons pijn doen in de wind. Jij blijft in het wiel, elke versnelling mee, en in de finale ben jij de man voor de sprint.',
    doel: 'VO2max-training: 30/30-blokken en een blok van vier à vijf minuten diep.',
    versions: {
      30: [B(360, [0.5, 0.72], 'warm'), B(180, 0.85, 'pel'), ...rep(8, B(30, 1.25, 'waaier'), B(30, 0.6, 'waaier', { off: true })), B(0, 0.62, 'vlak'),
        B(240, 1.08, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Zeedijksprint' }), B(150, [0.6, 0.4], 'cool')],
      45: [B(420, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), ...rep(10, B(30, 1.25, 'waaier'), B(30, 0.6, 'waaier', { off: true })), B(240, 0.62, 'vlak'),
        ...rep(6, B(30, 1.25, 'waaier'), B(30, 0.6, 'waaier', { off: true })), B(0, 0.62, 'vlak'),
        B(300, 1.08, 'jacht'), B(90, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Zeedijksprint' }), B(180, [0.6, 0.4], 'cool')],
      60: [B(480, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), ...rep(10, B(30, 1.25, 'waaier'), B(30, 0.6, 'waaier', { off: true })), B(300, 0.62, 'vlak'),
        ...rep(10, B(30, 1.25, 'waaier'), B(30, 0.6, 'waaier', { off: true })), B(0, 0.62, 'vlak'), B(300, 0.88, 'pel'), B(120, 0.62, 'vlak'),
        B(300, 1.08, 'jacht'), B(120, 0.6, 'vlak'), B(45, 0.92, 'aanloop'), B(20, 1.5, 'sprint', { naam: 'Zeedijksprint' }), B(240, [0.6, 0.4], 'cool')],
    },
  },
  {
    id: 'sprint-k', ...LEAD, rivals: RIV_K, name: 'Massasprint', type: 'Vlakke rit', focus: 'sprint', theme: 'polder',
    desc: 'Jij bent de sprinter: tussensprints om de vijf minuten en de grote sprint aan het eind.',
    intro: 'Vandaag ben jij onze sprinter. Sanne zet je af bij elke tussensprint; in de finale wil ik je in het wiel van Sanne zien.',
    doel: 'Sprinttraining: korte maximale sprints (zo’n 170%) met ruim herstel.',
    versions: {
      30: [B(360, [0.5, 0.72], 'warm'), B(180, 0.85, 'pel'), ...bonus(['Molensprint', 'Kerksprint', 'Brugsprint'], 1.7), B(0, 0.62, 'vlak'),
        B(60, 0.95, 'aanloop'), B(20, 1.7, 'sprint', { naam: 'Grote Sprint' }), B(150, [0.6, 0.4], 'cool')],
      45: [B(420, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), ...bonus(['Molensprint', 'Kerksprint', 'Brugsprint', 'Sluissprint', 'Dorpssprint'], 1.7), B(0, 0.62, 'vlak'),
        B(180, 0.88, 'pel'), B(60, 0.95, 'aanloop'), B(20, 1.7, 'sprint', { naam: 'Grote Sprint' }), B(180, [0.6, 0.4], 'cool')],
      60: [B(480, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), ...bonus(['Molensprint', 'Kerksprint', 'Brugsprint', 'Sluissprint', 'Dorpssprint'], 1.7), B(0, 0.62, 'vlak'),
        B(120, 1.0, 'jacht'), B(90, 0.6, 'vlak'), ...bonus(['Havensprint', 'Kaaisprint'], 1.7), B(60, 0.95, 'aanloop'), B(20, 1.7, 'sprint', { naam: 'Grote Sprint' }), B(240, [0.6, 0.4], 'cool')],
    },
  },
  {
    id: 'kracht-k', ...LEAD_B, rivals: RIV_B, name: 'Lavaheuvels', type: 'Heuvelrit', focus: 'kracht', theme: 'vulkaan',
    desc: 'Muren van vijf minuten met zwaar verzet, finish op de steilste.',
    intro: 'Jij bent vandaag de puncheur. De ploeg brengt je vooraan aan elke muur; op de laatste maak jij het af.',
    doel: 'Krachttraining: blokken van vijf minuten rond 85% met lage cadans (zo’n 60 rpm).',
    versions: {
      30: [B(360, [0.5, 0.72], 'warm'), B(300, 0.85, 'klim', muurL('Lavamuur', 8)), B(150, 0.55, 'afd'), B(0, 0.62, 'vlak'),
        B(300, 0.85, 'klim', muurL('Askegel', 9)), B(150, 0.55, 'afd'), B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratermuur', g: 8 }), B(150, [0.6, 0.4], 'cool', { g: 'auto' })],
      45: [B(420, [0.5, 0.72], 'warm'), B(300, 0.85, 'klim', muurL('Lavamuur', 8)), B(150, 0.55, 'afd'), B(120, 0.62, 'vlak'),
        B(300, 0.85, 'klim', muurL('Askegel', 9)), B(150, 0.55, 'afd'), B(0, 0.62, 'vlak'), B(180, 0.88, 'kassei', { naam: 'Asfaltloze Weg', stars: 4 }), B(90, 0.6, 'vlak'),
        B(300, 0.87, 'klim', muurL('Kraterrand', 9)), B(150, 0.55, 'afd'), B(60, 0.62, 'vlak'),
        B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratermuur', g: 8 }), B(180, [0.6, 0.4], 'cool', { g: 'auto' })],
      60: [B(480, [0.5, 0.72], 'warm'), B(300, 0.85, 'klim', muurL('Lavamuur', 8)), B(150, 0.55, 'afd'), B(150, 0.62, 'vlak'),
        B(300, 0.85, 'klim', muurL('Askegel', 9)), B(150, 0.55, 'afd'), B(150, 0.62, 'vlak'), B(300, 0.87, 'klim', muurL('Kraterrand', 9)), B(150, 0.55, 'afd'), B(0, 0.62, 'vlak'),
        B(180, 0.88, 'kassei', { naam: 'Asfaltloze Weg', stars: 4 }), B(120, 0.6, 'vlak'), B(300, 0.88, 'klim', muurL('Askegel Noord', 10)),
        B(45, 0.95, 'aanloop', { g: 4 }), B(20, 1.3, 'sprint', { naam: 'Kratermuur', g: 8 }), B(240, [0.6, 0.4], 'cool', { g: 'auto' })],
    },
  },
  {
    id: 'mix-k', ...LEAD, rivals: RIV_K, name: 'Ronde van de Polder', type: 'Klassieker', focus: 'mix', theme: 'polder',
    desc: 'Klim, waaier, kasseien, zelf een gat dichtrijden en de sprint: alles voor de kopman.',
    intro: 'Jij bent de kopman in deze klassieker. Overleef de klim, de waaier en de kasseien; als de vlucht weg is, rij je zelf het gat dicht en dan sprint jij.',
    doel: 'Combitraining: blok, 30/30-blokken, een drempelblok en een sprint.',
    versions: {
      30: [B(300, [0.5, 0.72], 'warm'), B(240, 0.85, 'pel'), B(240, 0.95, 'klim', { naam: 'Kuitenbijter' }), B(120, 0.55, 'afd'),
        ...rep(3, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.62, 'vlak'), B(150, 0.95, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(90, 0.6, 'vlak'),
        B(120, 1.0, 'jacht', zelf), B(45, 0.92, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Poldersprint' }), B(150, [0.6, 0.4], 'cool')],
      45: [B(420, [0.5, 0.72], 'warm'), B(300, 0.85, 'pel'), B(300, 0.95, 'klim', { naam: 'Kuitenbijter' }), B(150, 0.55, 'afd'),
        ...rep(5, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.62, 'vlak'), B(180, 0.95, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(90, 0.6, 'vlak'),
        B(150, 0.97, 'kassei', { naam: 'Molenkassei', stars: 4 }), B(90, 0.6, 'vlak'), B(150, 1.0, 'jacht', zelf), B(90, 0.6, 'vlak'),
        B(45, 0.92, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Poldersprint' }), B(180, [0.6, 0.4], 'cool')],
      60: [B(480, [0.5, 0.72], 'warm'), B(360, 0.85, 'pel'), B(360, 0.95, 'klim', { naam: 'Kuitenbijter' }), B(180, 0.55, 'afd'), B(120, 0.65, 'vlak'),
        ...rep(6, B(30, 1.2, 'waaier'), B(30, 0.7, 'waaier', { off: true })), B(0, 0.62, 'vlak'), B(180, 0.95, 'kassei', { naam: 'Hel van de Dijk', stars: 3 }), B(120, 0.6, 'vlak'),
        B(180, 1.05, 'klim', { naam: 'Dijkmuur', g: 7 }), B(150, 0.55, 'afd'), B(150, 1.0, 'jacht', zelf), B(90, 0.6, 'vlak'),
        B(45, 0.92, 'aanloop'), B(20, 1.6, 'sprint', { naam: 'Poldersprint' }), B(300, [0.6, 0.4], 'cool')],
    },
  },
];

// Rollen: elke rol heeft vast gedrag dat aan een koersmoment hangt (zie _ktBot in game.js). Een koers kiest alleen
// wie welke rol heeft; een nieuwe koers met een klim of jacht krijgt het gedrag dus vanzelf.
//   kopman      jouw ploeg: in jouw wiel bij waaier, kasseien en aanloop; sprint hangt af van jouw werk
//               andere ploeg: vooraan in de aanloop, sterkere sprint op een hoger niveau
//   aantrekker  (jij bent kopman) zet je af in de aanloop: jij zit in het wiel
//   bidonhaler  zakt terug als jij gelost bent, geeft je een wiel en een bidon (turbo)
//   controleur  rijdt op kop in de jacht
//   klimmer     (andere ploeg) valt aan op elke klim en is boven weer terug
//   aanvaller   (andere ploeg) zit in de vlucht vóór de jacht
export const ROLES = { kopman: '🏆', aantrekker: '🚀', bidonhaler: '🍼', controleur: '🛡️', klimmer: '⛰️', aanvaller: '⚔️' };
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
  // lead: jij bent de kopman (geen bot-kopman, eigen berichten)
  const kop = k.lead ? 'jou' : short(k.kop), L = (M) => (k.lead && M.lead) || M;
  // ---------- workout ----------
  const blocks = [], cues = [];
  let t = 0;
  for (const b of bs) {
    const M = MOMENTS[b.m], [a, z] = Array.isArray(b.p) ? b.p : [b.p, b.p];
    const kind = b.m === 'warm' ? 'warm' : b.m === 'cool' ? 'cool' : b.off ? 'off' : b.m === 'waaier' ? 'on' : 'steady';
    const label = b.off ? 'Herstel' : b.naam ? `${M.label} ${b.naam}` : M.label;
    // self: een jacht waarin jij zelf het gat dicht moet rijden; cad: cadansdoel (kracht)
    // task: de vaste opdracht van dit blok (blijft in beeld, zie main.js); herstel = even rustig
    const task = b.off ? 'Even herstellen' : b.self ? 'Zelf het gat dichtrijden!' : fill(b.task ?? L(M).task ?? M.label, { kop, _naam: b.naam }) + (b.cad ? ` · cadans ${b.cad}` : '');
    blocks.push({ dur: b.dur, a, b: z, kind, label, m: b.m, task, ...(b.self ? { self: true } : {}), ...(b.cad ? { cad: b.cad } : {}) });
    const prev = blocks[blocks.length - 2];
    // alt: wat de ploegleider zegt als je op dat moment achter de groep hangt (zie main.js)
    // with: andere tekst als die rol meerijdt (zie koersCast)
    // b.say / b.alt: eigen bericht voor dit blok (tussensprint, muur)
    const say = b.say ?? L(M).say, alt = b.alt ?? M.alt, wth = b.say ? null : L(M).with;
    if (say && !b.off && (!prev || prev.m !== b.m)) {
      const c = { t, text: '📻 ' + fill(say, { kop, _naam: b.naam }), dur: 9, alt: alt ? '📻 ' + fill(alt, { kop, _naam: b.naam }) : null };
      if (wth) c.with = Object.fromEntries(Object.entries(wth).map(([r, x]) => [r, '📻 ' + fill(x, { kop, _naam: b.naam })]));
      cues.push(c);
    }
    t += b.dur;
  }
  cues.unshift({ t: 0, text: k.lead ? '📻 Rustig inrijden. Vandaag rijdt de ploeg voor jou.' : `📻 Rustig inrijden. We bewaren alles voor de finale met ${kop}.`, dur: 10 });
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
// Maximaal aantal bots: samen 6 renners, maar solo in de koers 7 (jij met 3 ploeggenoten tegen 3 van Lava, zodat
// ook de controleur meerijdt).
export const botLimit = (mode, humans) => Math.max(0, (mode === 'koers' && humans === 1 ? 7 : 6) - humans);
export const KOERS_TEAMS = [{ id: 't0', name: 'Blitz', color: '#ffd166' }, { id: 't1', name: 'Lava', color: '#ff5a3c' }];
export function lineup(k, humans, n) {
  if (!n) return { teams: null, humans: humans.map((h) => ({ ...h })), mates: [], rivals: [] };
  const nm = Math.max(1, Math.floor(n / 2)), nr = n - nm;
  const pool = k.lead ? k.mates : [[k.kop, '🏆', 'kopman'], ...k.mates];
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
  const lead = !!x.k.lead;
  return {
    kop: lead ? null : x.k.kop,
    lead,
    roles: castOf(l),
    radio: {
      lost: R('Je zakt af! Hou je wattage vast, de groep wacht niet.'),
      back: R('Weer aangesloten. Mooi zo!'),
      lostHelp: helper ? R(`Je zakt af. ${helper} komt je halen: pak het wiel van ${helper} en hou je wattage vast.`) : null,
      backHelp: helper ? R(`Weer aangesloten. Bedankt ${helper}!`) : null,
      klimAttack: climber ? R(`${climber} van Lava valt aan. Laat gaan en rij je eigen tempo: boven zit de groep weer samen.`) : null,
      breakGo: R('Twee van Lava gaan in de aanval. Laat ze maar even gaan.'),
      caught: R(ctl ? `Gat dicht! Knap werk met ${ctl}.` : 'Gat dicht! Knap werk.'),
      caughtSelf: R('Gat dicht, helemaal zelf. Sterk!'),
      caughtNoMe: R('De vlucht is terug, maar jij hangt nog achter de groep.'),
      waaierOk: R(lead ? 'Goed in de waaier, mooi in het wiel gezeten.' : 'Goed in de waaier. {kop} zat veilig in jouw wiel.'),
      waaierBad: R(lead ? 'In de waaier verloren we je. Volgende keer in het wiel blijven!' : '{kop} moest alleen in de wind. Volgende keer vasthouden!'),
      kasseiOk: R('Kasseien overleefd, mooi vooraan.'),
      kasseiBad: R('Op de kasseien verloren we je. Terugkomen!'),
      klimOk: R('Top geklommen, we zitten er allemaal nog bij.'),
      klimBad: R('Je moest lossen op de klim. Hou je wattage vast, dan kom je terug.'),
      alt: R('Eerst terug naar de groep: hou je wattage vast.'),
      // lostGood: je deed alles goed, maar een ander was sneller ({wie} = de winnaar)
      win: { lostGood: R(lead ? 'Lava wint. Je reed een prima koers, maar {wie} was sneller.' : 'Lava wint. Jij deed je werk, maar {wie} was sneller dan {kop}.'),
        me: R(lead ? 'JIJ WINT! De ploeg heeft het waargemaakt!' : 'JIJ WINT! Wat een sprint!'), kop: R('{kop} wint! Dankzij jouw werk!'), kopSolo: R('{kop} wint, maar vandaag zonder jouw hulp.'), team: R('De ploeg wint het klassement!'), lost: R('Lava wint. Volgende keer beter.') },
    },
  };
}
