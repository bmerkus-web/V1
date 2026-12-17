// Race-logica: renners, items, bots, zones/PR's, spook en netwerk-synchronisatie.
import { ClockSync, SYNC_EVERY } from './clock.js';
import { SURF, CX_TURN, CAMBER_PUSH, STAIRS_V, PLANK_V, JUMP_V, AIR, RUN_V, RUN_P, RUN_FEEL, CX_LOOK, RAIL_ANGLE, AIR_KICK } from './cx.js';
import { SEG, ROAD_W, GUTTER } from './track.js';
import { stepSpeed, fxMask, REF_FTP, REF_KG, FX } from './physics.js';
import { clamp, mod, lerp, mulberry, fmtTime, fmtDelta } from './util.js';
import { addRideLog } from './profile.js';
import { addStats } from './sync.js';
import { submitTime, getTime, setGhost, getGhost, submitPower, store, saveLater } from './storage.js';
import { at as wkAt, targetW } from './workout.js';

export const ITEMS = {
  turbo: { name: 'Turbo', icon: '⚡', hint: 'Korte megaversnelling' },
  shield: { name: 'Schild', icon: '🛡️', hint: 'Blokkeert één aanval' },
  rocket: { name: 'Vuurpijl', icon: '🚀', hint: 'Zoekt de renner vóór je' },
  glue: { name: 'Lijmklodder', icon: '🟣', hint: 'Plakt achter je op de weg' },
  magnet: { name: 'Magneet', icon: '🧲', hint: 'Trekt je naar de renner vóór je' },
  storm: { name: 'Tegenwind', icon: '🌪️', hint: 'Storm voor iedereen vóór je' },
  scooter: { name: 'Scooter', icon: '🛵', hint: 'Rij in zijn slipstream: blijf recht achter hem' },
  bottle: { name: 'Plakbidon', icon: '🚗', hint: 'Ploegwagen trekt je mee; blijf tegen de rand. Pas op voor de jury!' },
  wall: { name: 'Muur', icon: '🧱', hint: 'Duikt op voor de renner vóór je (op kop: achter je)' },
  tacks: { name: 'Punaises', icon: '📌', hint: 'Strooi ze achter je: wie erdoor rijdt, rijdt lek' },
};

export const raceKind = (c) => (c.ttt ? (c.teams?.length ? 'ttt' : 'tt') : 'race');
export const BOT_NAMES = ['Turbo Tess', 'Watt Wout', 'Sprint Sanne', 'Klim Kees', 'Demarrage Daan', 'Bidon Bram', 'Kopman Koen'];
// Ideale lijn: binnendoor is korter. Echte meetkunde (straal R = SEG²/bocht), iets aangedikt.
const TRAINER_MIN = -8, TRAINER_MAX = 18; // grenzen voor de helling die we naar de trainer sturen (%)
const wrapA = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const LINE_K = (ROAD_W / (SEG * SEG)) * 1.3;
// Na een kwak kunnen gever en ontvanger elkaar zo lang niet kwakken (een botsing kan wel).
const KWAK_CALM = 2;
const COBBLE_COST = 0.15; // midden op de kasseien 15% trager; in het gootje niet
const COBBLE_FLAT = 0.006, GUTTER_FLAT = 0.0015; // kans op lek per seconde op de kasseien / in het gootje
const BERM_KICK = 8, BERM_KICK_SECS = 1; // klap op de trainer bij het raken van de berm: 1 s lang 8% extra (bovenop de 4%)
const BERM_COST = 0.4; // in de berm kom je meteen 40% minder snel vooruit
const SPRINT_BONUS = 0.05, SPRINT_SECS = 30; // groene trui: 5% sneller, 30 seconden
const ROCKET_ARM = 1.0; // een vuurpijl hangt eerst even stil: tijd om je schild te pakken
const STORM_DELAY = 1.5; // tegenwind komt na een korte waarschuwing
const ELBOW_SECS = 1.6, TAKEOVER_SECS = 8; // elleboogje: zo lang zie je het gebaar; zo lang komt een bot over
// Slipstream: vol voordeel tot 1 m achter het wiel, daarna minder tot niets op 10 m (renners zijn ~1,6 m lang).
// 30% minder luchtweerstand (achter een ploeggenoot 40%), 5% extra als je voorganger zelf ook in het wiel zit,
// en wie iemand vlak achter zich heeft krijgt zelf 2,5%. In de ploegentijdrit: 5% extra in de rij achter de scooter.
const BIKE = 1.6, DRAFT_FULL = 1, DRAFT_MAX = 10;
const draftFalloff = (gap) => clamp(1 - (gap - BIKE - DRAFT_FULL) / (DRAFT_MAX - BIKE - DRAFT_FULL), 0, 1);
const TEAM_DNF = 30; // ploegenklassement: wie uitvalt krijgt de tijd van de laatste renner + 30 s
// Jury: [kans, tijdstraf in s]. Afgestemd zodat het gemiddeld ongeveer quitte speelt met wat het oplevert:
// plakbidon ≈ 1,4 s winst, vuile kwak (de berm in) ≈ 0,9 s, gewone kwak ≈ 0,05 s plus een blitzje.
// Waaier (zijwind op de wegbaan): zo hard duwt de wind je opzij (halve wegbreedtes per seconde), zo ver schuin achter
// de renner voor je zit de luwte, hoe precies je daar moet zitten, wat recht erachter nog oplevert, en hoeveel zwaarder
// het is zonder dekking.
const WIND_PUSH = 0.14, WIND_OFF = 0.26, WIND_TOL = 0.17, WIND_BEHIND = 0.3, WIND_EXPOSED = 1.08;
export const JURY = { bottle: [0.2, 7], dirty: [0.2, 5], kwak: [1 / 15, 1] };
// Veldrit: korte races met kleine tijdverschillen, dus lichtere straffen.
export const JURY_CX = { bottle: [0.2, 7], dirty: [1 / 8, 2], kwak: [1 / 15, 0.5] };
export const juryWhat = (why, vic) => why === 'bottle' ? 'plakbidon gezien' : why === 'dirty' ? `vuile kwak${vic ? `: ${vic} de berm in` : ''}` : why === 'kwak' ? `kwak${vic ? ` tegen ${vic}` : ''}` : 'overtreding';
const TOW_BONUS = 0.35; // plakbidon: 35% sneller vooruit zolang je de bidon vasthoudt
const WALL_W = 0.5, TACKS_W = 0.5; // halve breedte in halve wegbreedtes: samen de halve weg
const FLAT = 0.3, FLAT_SECS = 6, WHEEL_SECS = 3; // lek: 30% trager tot de sealant dicht; soms een wielwissel
const ANTILEK_SECS = 30, ANTILEK_BERM = 0.5; // Gouden Kassei: 30 s geen lek, en de berm (en de klap op de trainer) half zo erg
// Rubber banding: wie achter de koploper ligt, krijgt gratis extra voortgang (vanaf 20 m tot max 10% bij 150 m).
export const RUBBER = { from: 20, full: 150, max: 0.1 };
const CUT_BONUS = 0.12; // extra voortgang op het short-cut-pad

export const DIFFICULTY = { makkelijk: 0.7, normaal: 0.82, zwaar: 0.93, beul: 1.05 };
// Koerstraining: doelband (binnen ±band rijd je mee in de groep), sprintkracht van de kopman van de andere ploeg,
// hoe ver de vlucht wegrijdt (m), wanneer je gelost bent en weer aangesloten (m achter het peloton), hoe ver je voor
// de groep uit mag (m), en de momenten waarop het telt dat je bij de groep zit.
const KT_BAND = { makkelijk: 0.1, normaal: 0.07, zwaar: 0.05, beul: 0.04 };
const KT_RIVAL = { makkelijk: 1.0, normaal: 1.04, zwaar: 1.06, beul: 1.08 };
const KT_BREAK = 120, KT_LOST = 30, KT_BACK = 15, KT_FRONT = 12, KT_ATTACK = 50;
const KT_KEY = ['waaier', 'kassei', 'klim', 'jacht', 'aanloop'];

// Ploegentijdrit met power-ups: alleen wat iets voor jezelf of je ploeg doet.
const TEAM_ITEMS = { turbo: 3, magnet: 2, scooter: 2, bottle: 1.5 };
function pickTeamItem(rng, solo, cx) { // individuele tijdrit: geen magneet (niemand om naartoe te trekken); veldrit: geen plakbidon en geen scooter
  const list = Object.entries(TEAM_ITEMS).filter(([k]) => !(solo && k === 'magnet') && !(cx && (k === 'bottle' || k === 'scooter')));
  let r = rng() * list.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of list) { r -= w; if (r <= 0) return k; }
  return 'turbo';
}
function pickItem(rng, rank, total, cx) {
  if (total <= 1) return rng() < 0.7 ? 'turbo' : 'shield';
  const f = (rank - 1) / (total - 1);
  const first = rank === 1;
  const w = {
    turbo: 2 + 2 * f, shield: 3 - 1.5 * f, glue: 2 - 1.5 * f, tacks: 2 - 1.5 * f, wall: 1.5 - 0.5 * f,
    rocket: first ? 0 : 1 + 3 * f, magnet: first ? 0 : 0.5 + 2.5 * f, storm: f > 0.45 ? 2.2 * f : 0,
    scooter: cx ? 0 : 0.5 + 2 * f, bottle: cx ? 0 : 0.5 + 1.5 * f, // veldrit: geen scooter of ploegwagen naast het lint
  };
  let sum = 0;
  for (const k in w) sum += w[k];
  let r = rng() * sum;
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'turbo';
}

export class Race {
  constructor(cfg) {
    Object.assign(this, cfg); // track, laps, room, isHost, ns, profile, getPower, getSteer, difficulty, ghost, emit
    this.L = this.track.length;
    this.total = this.L * this.laps;
    // Training: een rit bestaat uit etappes. mode = 'race' (losse race), 'warm', 'stage' of 'cool'.
    this.mode = cfg.mode || 'race';
    // Workout: rondjes rijden tot de workout klaar is; zonder spelmodus ook geen items of strijd.
    this.free = this.mode === 'warm' || this.mode === 'cool' || (this.mode === 'workout' && !cfg.wgame); // vrij rijden: geen items, geen strijd
    this.finishAt = this.mode === 'cool' ? 0 : this.free || this.open || this.mode === 'workout' ? Infinity : this.total; // waar de eindstreep ligt
    this.wkOffset = 0; // overgeslagen workouttijd
    this.distOffset = cfg.distOffset || 0; // afstand van eerdere etappes (voor multiplayer)
    this.logDist = cfg.logDist || 0;
    this.logT = cfg.carry?.logT || 0;
    this.courseLen = cfg.courseLen || this.total;
    this.rng = mulberry((cfg.seed || 1) ^ 0x9e3779b9);
    this.time = 0;
    this.clock = 0; // loopt altijd (animaties)
    this.countdown = 5;
    this.state = 'countdown';
    // Gedeelde klok (zie clock.js): tOff = wedstrijdtijd van de host min de mijne. Finishtijden en sprintmomenten
    // zijn in de tijd van de host, dus voor iedereen gelijk.
    this.tOff = 0; this.sync = new ClockSync(); this.syncAt = 0;
    this.claims = new Map(); // host: wie een box het laatst pakte (zie 'pick')
    // Ploegen: [{ id, name, color }] of null. Ploeggenoten kwakken elkaar niet en hebben geen last van elkaars power-ups.
    this.teams = cfg.teams?.length ? cfg.teams : null;
    this.teamById = new Map(cfg.riders.map((r) => [r.id, r.team ?? null]));
    // Ploegentijdrit: andere ploegen zijn spoken (geen botsing, slipstream of kwak); ploegtijd = de laatste renner.
    // Zonder ploegen is het een individuele tijdrit: iedereen tegelijk, alle anderen zijn spoken.
    this.ttt = cfg.ttt ? { items: cfg.ttt.items === 'team' ? 'team' : 'off', solo: !this.teams } : null;
    this.noItems = !!this.ttt && this.ttt.items === 'off';
    if (this.ttt) this.rubber = false;
    this.teamCool = {}; // ploegentijdrit: elke ploeg zijn eigen boxen en blitzjes
    this.riders = cfg.riders.map((r, i) => this._mkRider(r, i));
    if (this.ttt?.solo) { // individuele tijdrit: iedereen naast elkaar op de streep
      const n = this.riders.length;
      this.riders.forEach((r, i) => { r.x = n > 1 ? -0.75 + (1.5 * i) / (n - 1) : 0; r.dist = -3; });
    } else if (this.ttt) { // startopstelling: elke ploeg achter elkaar in een eigen strook
      const n = this.teams.length, seen = {};
      for (const r of this.riders) {
        const k = this.teams.findIndex((t) => t.id === r.team), m = (seen[r.team] = (seen[r.team] ?? -1) + 1);
        r.x = (k - (n - 1) / 2) * (n > 2 ? 0.55 : 0.6); r.dist = -3 - m * 3;
      }
    }
    this.me = this.riders.find((r) => r.kind === 'me');
    if (this.koers) this._ktInit(); // koerstraining: virtueel peloton, rollen en regels
    this.hazards = [];
    this.rockets = [];
    this.objCool = new Float32Array(this.track.objects.length);
    this.feed = [];
    this.activeZone = null;
    this.zoneStart = {};
    this.zoneHelp = {};
    this.lapStart = 0;
    this.lastLap = null;
    this.prs = []; // behaalde PR's deze race
    this.ghostDelta = null;
    this.ghostRider = this.ghost ? { id: 'ghost', gk: 'race', name: 'PR race', color: '#ffffff', kind: 'ghost', dist: -3, x: 0, v: 0, mask: 0, bolts: 0, cadence: 80 } : null;
    this.ghostRiders = this.ghostRider ? [this.ghostRider] : []; // alle spoken die nu meerijden (race, ronde, segment)
    this.trace = []; // [tijd, afstand, x] elke halve seconde: grondstof voor ronde- en segmentspoken
    this.zoneGhost = {};
    this.rec = [];
    this.recAt = 0;
    this.stats = { sumP: 0, n: 0, maxP: 0, secs: [], secAcc: 0, secN: 0, secT: 0, best: { 5: 0, 60: 0, 300: 0 }, maxV: 0, sumHr: 0, nHr: 0, maxHr: 0, log: [] };
    this.launch = 0;
    this.netAt = 0;
    this.trainerGrade = 0;
    this._hid = 0;
    this._lastCount = 6;
    const c = cfg.carry; // toestand uit de vorige etappe
    if (c) {
      this.time = c.time; this.stats = c.stats; this._hmLogged = c.stats.hm || 0; this._secLogged = c.stats.secs.length; this.startedAt = c.startedAt; this.prs = c.prs; this.logDist = c.logDist;
      for (const r of this.riders) {
        const o = c.riders[r.id];
        if (!o) continue;
        r.bolts = o.bolts; r.item = this.free ? null : o.item; r.finished = o.finished; r.finishTime = o.finishTime; r.penalty = o.penalty || 0; r.pens = o.pens || []; r.rubberSum = o.rubberSum || 0;
        if (cfg.rolling) { r.dist = o.gap; r.x = o.x; r.v = o.v; }
      }
    }
    this.t0 = this.lapStart = this.time;
    this.lapHelp = this.me.rubberSum || 0;
    if (c?.greenId) this.greenId = c.greenId;
    if (c?.komId) { this.komId = c.komId; this.komBest = c.komBest; }
    if (c?.cassId) { this.cassId = c.cassId; this.cassBest = c.cassBest; }
    if (c?.sprintWins) this.sprintWins = c.sprintWins;
    if (c?.gone) this.gone = c.gone;
    this.lapD0 = this.me.dist; // waar ik was toen deze ronde begon (t.o.v. de streep)
    if (cfg.rolling) { this.state = 'race'; this.countdown = 0; this.startedAt ||= Date.now(); this._startGhost('lap', `${this.track.id}|lapghost`, 'PR ronde', 0); }
    this.rank();
  }

  _mkRider(r, i) {
    const row = Math.floor(i / 3), col = i % 3;
    const rider = {
      id: r.id, name: r.name, color: r.color, kind: r.kind, team: r.team ?? null, bib: r.bib ?? null, shadow: !!r.shadow, // shadow: de schaduw in de ramptest
      dist: -3 - row * 4, x: [-0.5, 0, 0.5][col], v: 0, power: 0, cadence: 0, steer: 0,
      item: null, roulette: 0, bolts: 0, draft: false, mask: 0,
      fx: { boost: 0, slow: 0, shield: 0, storm: 0, magnet: 0, spin: 0, kwak: 0, bump: 0, sprint: 0, kom: 0, scooter: 0, tow: 0, flat: 0, wheel: 0, antilek: 0 },
      bermWear: 0, penalty: 0, pens: [],
      kwakCd: 0, kwakSafe: 0, bumpCd: 0,
      finished: false, finishTime: null, rank: i + 1, elbow: 0, net: null,
    };
    if (r.kind === 'bot') {
      const ref = this.profile.fair ? REF_FTP : (this.profile.ftp * REF_KG) / (this.profile.weight || REF_KG);
      rider.ai = {
        cutP: 0.12 + 0.5 * (r.skill ?? 0.5), skill: r.skill ?? 0.5,
        base: ref * (DIFFICULTY[this.difficulty] || 0.82) * (0.88 + 0.2 * (r.skill ?? 0.5)),
        ph: this.rng() * 10, lane: rider.x, tx: rider.x, think: 0, itemT: 0, laneT: 3 + this.rng() * 6,
      };
    }
    return rider;
  }

  byId(id) { return this.riders.find((r) => r.id === id); }
  // Wanneer komen boxen en blitzjes terug: voor iedereen, of in de ploegentijdrit per ploeg.
  coolFor(r) { const k = this.ttt ? r?.team ?? r?.id : null; return k != null ? (this.teamCool[k] ||= new Float32Array(this.track.objects.length)) : this.objCool; } // tijdrit: per ploeg of per renner
  // Ploeggenoten? (b mag een renner of een id zijn)
  mate(a, b) {
    if (!this.teams || !a || b == null) return false;
    const tb = typeof b === 'object' ? b.team : this.teamById.get(b);
    return a.team != null && a.team === tb && (typeof b === 'object' ? a !== b : a.id !== b);
  }
  // De scooter die vóór r rijdt (van r zelf, of van een ploeggenoot verderop in de rij), of null.
  scooterFor(r) { return this.riders.find((o) => o.fx.scooter > 0 && (o.scooterFor ?? o.id) === r.id) || null; }
  // De kop van de rij waar r in zit: steeds de ploeggenoot recht voor je in wiens wiel je rijdt (zonder ploegen: jijzelf).
  lineHead(r) {
    let h = r;
    for (let k = 0; k < 8 && this.teams; k++) {
      const o = this.riders.filter((q) => q !== h && this.mate(r, q) && !q.finished && q.dist - h.dist > 0.8 && q.dist - h.dist < DRAFT_MAX && Math.abs(q.x - h.x) < 0.28).sort((a, b) => a.dist - b.dist)[0];
      if (!o) break;
      h = o;
    }
    return h;
  }
  // De eerste tegenstander (geen ploeggenoot) vóór r in de stand.
  rivalAhead(r) {
    const i = this.order.indexOf(r);
    for (let k = i - 1; k >= 0; k--) if (!this.mate(r, this.order[k])) return this.order[k];
    return null;
  }
  local(r) { return r.kind === 'me' || r.kind === 'bot'; }
  say(text, icon = null) { this.feed.push({ text, icon, at: this.clock }); if (this.feed.length > 4) this.feed.shift(); }

  // Achterstand op de leider in seconden: hoe lang geleden kwam de kop van de race waar r nu is.
  // Binnen: verschil in eindtijd met de winnaar.
  gapToLeader(r) {
    const lead = this.order?.[0];
    if (!lead || r === lead) return 0;
    if (r.finished) return lead.finished ? r.finishTime - lead.finishTime : 0;
    const ft = this.frontTrace;
    if (!ft?.length || r.dist <= ft[0][0]) return r.dist > 0 && ft?.length ? 0 : Math.max(0, lead.dist - r.dist) / Math.max(5, lead.v || 5);
    let lo = 0, hi = ft.length - 1;
    if (r.dist >= ft[hi][0]) return lead.finished ? this.time - lead.finishTime : 0;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ft[mid][0] <= r.dist) lo = mid; else hi = mid; }
    const [d0, t0] = ft[lo], [d1, t1] = ft[hi];
    return Math.max(0, this.time - (t0 + ((r.dist - d0) / Math.max(0.001, d1 - d0)) * (t1 - t0)));
  }

  // Doorlopende wedstrijdtijd: tijdens het aftellen negatief (-5 … 0), daarna de racetijd.
  get rt() { return this.state === 'countdown' ? -this.countdown : this.time; }
  get hostTime() { return this.time + this.tOff; }

  rank() {
    const s = [...this.riders].sort((a, b) =>
      a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.dist - a.dist);
    s.forEach((r, i) => { r.rank = i + 1; });
    this.order = s;
  }

  // ---------- hoofdlus ----------
  update(dt) {
    this.clock += dt;
    const me = this.me;
    const inp = this.getPower(dt);
    me.power = inp.power;
    me.cadence = inp.cadence;
    me.hr = inp.hr || 0;

    if (this.state === 'countdown') {
      this.countdown -= dt;
      this.launch = lerp(this.launch, me.power, Math.min(1, dt * 2.5));
      const c = Math.ceil(this.countdown);
      if (c !== this._lastCount && c > 0 && c <= 3) this.emit('count', c);
      this._lastCount = c;
      if (this.countdown <= 0) {
        this.state = 'race';
        this.startedAt ||= Date.now();
        this._startGhost('lap', `${this.track.id}|lapghost`, 'PR ronde', 0);
        this.emit('go');
        if (this.launch > this.profile.ftp * 1.2) {
          me.fx.boost = 2.5;
          this.emit('banner', { text: 'RAKETSTART!', color: '#ffd166' });
          this.emit('sfx', 'boost');
        }
      }
      for (const r of this.riders) r.mask = fxMask(r);
      this._net(dt);
      return;
    }
    this.time += dt;
    if (this.timed && !this.ended && this.time - this.t0 + this.wkOffset >= this.timed) { this.ended = true; this.emit('stage'); return; }
    if (this.kt) this._ktStep(dt);
    this.portal = this.open && me.dist >= this.total - this.L ? this.portalArch : null;

    // Ik
    // Eerlijk: vermogen t.o.v. FTP. Anders: watt per kilo (omgerekend naar een renner van 75 kg).
    let eff = this.profile.fair ? (me.power * REF_FTP) / Math.max(80, this.profile.ftp) : (me.power * REF_KG) / clamp(this.profile.weight || REF_KG, 40, 150);
    // Workout-game: je snelheid volgt hoe goed je je doel haalt. Meer dan 3% boven het (geplande) doel levert niets op.
    if (this.wk && this.wgame) { const tg = this._wkTarget(); eff = (Math.min(me.power, tg != null ? tg * 1.03 : Infinity) * REF_FTP) / Math.max(80, this.profile.ftp); }
    if (this.kt) me.kt = this._ktMe();
    if (this.wkFinish && !this.wkDone && this.time - this.t0 + this.wkOffset >= this.wkFinish) { this.wkDone = true; this._wkClassify(); }
    if (me.finished && !this.free) this._stepLocal(me, 110, clamp(-me.x * 2, -1, 1), dt, true);
    else {
      // Veldrit: na een hapering rekenen we de gemiste tijd in (catchup). Dan kun jij niet sturen; zonder sturen ga je hier
      // rechtdoor de berm in. Daarom stuurt de game dan voor je (zoals bij een bot): netjes in het midden van het pad.
      const help = this.catchup && this.track.m7;
      if (help) me.cxd = 0;
      this._stepLocal(me, eff, help ? clamp(-me.x * 2, -1, 1) : this.getSteer(dt), dt, help);
      this._meProgress(dt);
    }
    // Door de teleportboog: volgende etappe.
    if (this.open && !this.ended && me.dist >= this.total) { this.ended = true; this.emit('stage'); return; }

    // Bots (alleen als ik ze beheer) en renners op afstand
    for (const r of this.riders) {
      if (r.kind === 'bot') this._bot(r, dt);
      else if (r.kind === 'remote') this._remote(r, dt);
    }
    this._rockets(dt);
    this._storms();
    this._warnings();
    for (const h of this.hazards) h.age += dt;
    this.hazards = this.hazards.filter((h) => h.age < (h.life || 45));
    this.rank();
    // Kop van de race: wanneer bereikte de voorste renner welke afstand? Daarmee is elk verschil een tijd (zoals bij een tijdcontrole).
    const front = this.riders.reduce((m, r) => (r.finished ? m : Math.max(m, r.dist)), -Infinity);
    const ft = (this.frontTrace ||= []);
    if (front > 0 && (!ft.length || front > ft[ft.length - 1][0] + 1)) ft.push([front, this.time]);
    if (this.teams && (this._teamT = (this._teamT || 0) - dt) <= 0) { this._teamT = 0.5; this.teamTable = this.teamStandings(); this.teamLead = this.teamTable[0]?.id; } // live ploegenklassement
    this._ghost(dt);
    this._ghosts();

    const seg = this.track.segAt(me.dist);
    this.trainerGrade = seg.grade * (this.profile.trainerFeel / 100) + (me.fx.slow > 0 ? 3 : 0) + (me.fx.storm > 0 ? 1.5 : 0) + (me.fx.kwak > 0 ? 1.5 : 0) + (me.fx.bump > 0 ? 2 : 0) + (me.berm ? 4 : 0) * (me.fx.antilek > 0 ? ANTILEK_BERM : 1) + (me.bermKick > 0 ? BERM_KICK * (me.fx.antilek > 0 ? ANTILEK_BERM : 1) : 0) + (me.bumpKick > 0 ? 6 : 0) /* drempel */ + (me.surf ? SURF[me.surf].feel : 0) /* veldrit: zand, modder */ + (me.onCobble ? 3 + (Math.floor(this.clock * 2) % 2 ? 2 : -2) : 0) /* hobbelen op de kasseien */ + (me.fx.flat > 0 ? 3 : 0) - (me.towing ? 2 : 0) - (me.inScooter ? 1 : 0) - (me.fx.boost > 0 ? 1.5 : 0); // berm: voelbaar zwaarder
    if (me.hopT > 0) this.trainerGrade = Math.min(this.trainerGrade, -1); // in de lucht: even licht
    else if (me.run) this.trainerGrade += RUN_FEEL; // rennen is zwaar (de trap komt daar nog met zijn helling bovenop)
    { // Trainergevoel schaalt álles: de baanhelling (0–100%) en de extra's (berm, kasseien, items, rennen; vol vanaf 50%).
      // Op 0% blijft de trainer dus echt vlak. En nooit buiten -8…+18%, hoe de effecten zich ook opstapelen.
      const feel = clamp(this.profile.trainerFeel / 100, 0, 1), base = seg.grade * feel, extra = this.trainerGrade - base;
      this.trainerGrade = clamp(base + extra * Math.min(1, feel * 2), TRAINER_MIN, TRAINER_MAX);
    }
    this._net(dt);
  }

  // Beweegt een renner die ik beheer (ikzelf of een bot).
  _stepLocal(r, power, steer, dt, auto) {
    const e = r.fx, x0 = r.x; // x0: voor het schuine tramspoor (waar lag de lijn vóór deze stap)
    for (const k in e) if (e[k] > 0) e[k] = Math.max(0, e[k] - dt);
    if (r.elbow > 0) r.elbow -= dt;
    if (r.kwakCd > 0) r.kwakCd -= dt;
    if (r.kwakSafe > 0) r.kwakSafe -= dt;
    if (r.bumpCd > 0) r.bumpCd -= dt;
    if (r.cutCd > 0) r.cutCd -= dt;
    const seg = this.track.segAt(r.dist);
    if (e.spin > 0) steer += Math.sin(this.clock * 22) * 0.9;
    r.steer = lerp(r.steer, steer, Math.min(1, dt * 10));
    const authority = clamp(r.v / 4, 0.25, 1);
    // Veldrit: zonder sturen houd je je richting vast en draait de baan onder je weg, dus in een bocht ga je rechtdoor
    // naar de buitenkant (bij elke snelheid, ook rennend). r.cxd = je richting t.o.v. de baan (rad). Sturen draait je
    // eerst terug naar de baan; wat er overblijft, verplaatst je zijwaarts zoals op de wegbanen.
    let sf7 = 1;
    if (this.track.m7 && !auto && !this.profile.assist) {
      const q = this.track.segs[(seg.i + 1) % this.track.n], kap = wrapA(q.hd - seg.hd) / this.track.step;
      r.cxd = clamp((r.cxd || 0) - kap * r.v * dt, -0.9, 0.9);
      const st = steer * CX_TURN * dt;
      if (st && r.cxd * st < 0) { const take = Math.min(Math.abs(r.cxd), Math.abs(st)); r.cxd += Math.sign(st) * take; sf7 = 1 - take / Math.abs(st); }
      r.x += (r.v * Math.sin(r.cxd) * dt) / ROAD_W;
    } else r.cxd = 0;
    r.x += steer * 1.15 * dt * authority * sf7;
    if (!this.track.m7 && seg.wind) r.x -= seg.wind * WIND_PUSH * dt; // waaier: de zijwind duwt je naar de luwe kant
    if (r === this.me && !this.track.m7 && !!seg.wind !== !!r.inWind) { r.inWind = !!seg.wind; if (r.inWind) this.emit('sfx', 'wind'); } // windvlaag als de waaier begint
    if (!auto) {
      // Zonder stuurhulp duwt de bocht je naar buiten; mét stuurhulp blijf je vanzelf op de weg.
      if (!this.profile.assist && !this.track.m7) r.x -= seg.curve * r.v * r.v * 0.0055 * dt; // veldrit: zie hierboven (rechtdoor)
      else if (!r.onCut) { // stuurhulp: een vangrail langs de rand van de weg, ook als je blijft sturen
        const edge = this.track.wAt(r.dist) - 0.02;
        if (Math.abs(r.x) > edge) r.x = Math.abs(steer) < 0.15 || !this.profile.assist ? r.x - Math.sign(r.x) * Math.min(Math.abs(r.x) - edge, 0.5 * dt) : Math.sign(r.x) * edge; // vangrail alleen met stuurhulp
      }
      // Stuurhulp zonder zelf te sturen: rustig net links of rechts van het midden dwalen, zo pak je af en toe een power-up.
      if (this.profile.assist && Math.abs(steer) < 0.15 && !r.onCut) {
        const lane = 0.28 * Math.sin(this.clock * 0.13 + 1);
        r.x += clamp(lane - r.x, -0.22 * dt, 0.22 * dt);
      }
    }
    // Bij een short cut is er meer berm (ook aan de buitenkant van het pad).
    const lim = seg.cut ? 1.7 : 1.45;
    if (Math.abs(r.x) > lim) r.x -= Math.sign(r.x) * Math.min(Math.abs(r.x) - lim, 1.5 * dt);
    if (Math.abs(r.x) > lim && r.cxd && Math.sign(Math.sin(r.cxd)) === Math.sign(r.x)) r.cxd *= 0.5; // tegen het publiek of de hekken: je richting wordt rechtgezet
    if (e.tow > 0 && r.towSide * r.x > 0.96) r.x = r.towSide * 0.96; // de ploegwagen houdt je uit de berm
    const cc = seg.cut ? seg.cut.a + (seg.cut.b - seg.cut.a) * (mod(r.dist, SEG) / SEG) : 0;
    const wasCut = r.onCut;
    r.onCut = !!seg.cut && Math.abs(r.x - cc) < seg.cut.hw;
    // De short cut telt alleen als je via de oprit (het gat in de kerbstones) op het pad komt.
    if (r.onCut && !wasCut) r.cutValid = !!seg.cut.ramp;
    if (!r.onCut) r.cutValid = false;
    const w = this.track.wAt(r.dist); // halve wegbreedte hier (smaller op de kasseien)
    const wasBerm = r.berm;
    r.onObs = this.track.obsAt(r.dist, r.x); // verkeerseiland, paaltjes of wegwerkzaamheden: net als de berm
    r.berm = (Math.abs(r.x) > w && !r.onCut) || !!r.onObs;
    r.onCobble = seg.cobble && !r.berm && Math.abs(r.x) < w - GUTTER;
    r.inGutter = seg.cobble && !r.berm && !r.onCobble;
    // Veldrit: ondergrond (zand, modder, gras…) remt en laat het stuur wiebelen; door een plas spat het.
    const sf = this.track.m7 ? (r.berm ? 'grass' : seg.surf) : null, pud = sf && seg.puddle && Math.abs(r.x - seg.puddle.x) < seg.puddle.w;
    if (pud && !r.inPuddle && r === this.me) this.emit('shake', 3);
    r.inPuddle = !!pud; r.surf = sf; r.surfK = sf ? (seg.cobble ? 1 : SURF[sf].k) * (pud ? 1.4 : 1) : 1; // kasseienstrook: zoals op de wegbanen (trager midden op de stenen, gootje glad) // rennen: zwaar, hoe minder vermogen hoe trager
    if (sf && seg.camber && !r.run) r.x += seg.camber * CAMBER_PUSH * SURF[sf].slip * (pud ? 1.3 : 1) * dt; // schuine kant: je glijdt naar de lage kant (rennend niet)
    if (sf) { const wob = SURF[sf].wob + (pud ? 0.25 : 0); if (wob) r.x += (Math.sin(this.clock * 7.3 + r.dist * 0.9) * 0.6 + Math.sin(this.clock * 13.1 + r.dist)) * wob * dt; }
    if (r.onCobble) r.x += (Math.sin(this.clock * 9.1 + r.dist * 0.7) * 0.18 + Math.sin(this.clock * 15.7 + r.dist) * 0.1) * dt; // stuur wiebelt op de stenen
    if ((r.onCobble || r.inGutter) && !this.free && !r.finished && this.rng() < (r.onCobble ? COBBLE_FLAT : GUTTER_FLAT) * (this.track.m7 ? 0.3 : 1) * dt) this._flat(r, 'kasseien'); // veldrit: tubes
    // Lek uit de berm: de kans groeit met elke keer in de berm én met de tijd erin.
    if (!this.free && !r.finished) {
      if (r.berm && !wasBerm) r.bermWear += 1;
      if (r.berm) {
        r.bermWear += 1.5 * dt;
        if (this.rng() < Math.min(0.5, 0.02 * r.bermWear) * (this.track.m7 ? 0.3 : 1) * dt) this._flat(r, 'berm'); // veldrit: tubes, minder snel lek
      }
      r.bermWear = Math.max(0, r.bermWear - 0.02 * dt);
    }
    if (r === this.me) {
      if (r.bermKick > 0) r.bermKick -= dt;
      if (r.bumpKick > 0) r.bumpKick -= dt;
      if (r.berm && !wasBerm && !r.finished) r.bermKick = BERM_KICK_SECS; // ook een kort tikje voel je zo
      if (r.berm && !wasBerm && !r.finished && this.clock - (this._bermAt || -9) > 4) {
        this._bermAt = this.clock;
        this.emit('banner', r.onObs ? { text: '⚠️ OBSTAKEL!', sub: 'stuur eromheen', color: '#ff6b6b' } : { text: '⚠️ BERM!', sub: 'stuur terug naar de weg', color: '#ff6b6b' });
        this.emit('sfx', 'drop'); this.emit('shake', 5);
      }
    }

    // Slipstream en magneet
    let pull = false, best = 0, bestO = null, pushed = false;
    const wd = this.track.m7 ? 0 : this.track.segAt(r.dist).wind || 0; // waaier: de luwte zit schuin achter, aan de kant uit de wind
    for (const o of this.riders) {
      if (o === r || (this.ttt && !this.mate(r, o))) continue; // ploegentijdrit: andere ploegen zijn spoken
      const gap = o.dist - r.dist;
      const shel = wd ? (Math.abs(r.x - (o.x - wd * WIND_OFF)) < WIND_TOL ? 1 : Math.abs(o.x - r.x) < 0.28 ? WIND_BEHIND : 0) : Math.abs(o.x - r.x) < 0.28 ? 1 : 0;
      if (gap > 0.8 && gap < DRAFT_MAX && shel) { // slipstream: hoe dichter op het wiel, hoe meer
        const R = (this.mate(r, o) ? 0.4 : 0.3) + (o.draft ? 0.05 : 0) + (this.ttt && this.mate(r, o) && (o.inScooter || o.scooterLine) ? 0.05 : 0);
        const v = R * draftFalloff(gap) * shel;
        if (v > best) { best = v; bestO = o; }
      }
      if (gap < -0.8 && gap > -(BIKE + 1.5) && Math.abs(o.x - r.x) < 0.28) pushed = true; // iemand vlak achter je duwt een beetje mee
      if (e.magnet > 0 && gap > 3 && gap < 160) pull = true;
      // Kwak: rijd vlak naast iemand en stuur naar hem toe.
      const side = o.x - r.x;
      if (!this.free && r.kwakCd <= 0 && (!r.ai || r.ai.kwakT > 0) && !(o.kwakSafe > 0) && this.time > 3 && !r.finished && !o.finished && !this.mate(r, o) &&
        Math.abs(gap) < 1.8 && Math.abs(side) > 0.04 && Math.abs(side) < 0.32 && steer * Math.sign(side) > 0.4) this._kwak(r, o, Math.sign(side));
      // Botsing: wie achterop iemand rijdt wijkt uit, en verliest snelheid als hij harder ging.
      // Ook als je schuin achter iemand zit en naar hem toe stuurt (voorwiel tegen achterwiel). De voorste merkt niets.
      // (Een gestuurde kwak van opzij is iets anders: die kost de ander iets, niet jou.)
      const canBump = !this.free && r.bumpCd <= 0 && !r.finished && !o.finished && this.time > 3;
      if (gap > 0 && gap < BIKE && Math.abs(o.x - r.x) < 0.16) {
        r.x += (r.x >= o.x ? 1 : -1) * dt * 0.8;
        if (canBump && r.v > o.v + 0.4) this._bump(r, o);
      } else if (canBump && r.kind === 'me' && gap > 0.6 && gap < BIKE && Math.abs(side) < 0.26 && steer * Math.sign(side) > 0.4 && !(o.kwakSafe > 0) && (this.mate(r, o) || r.kwakCd > 0)) {
        this._bump(r, o); // voorwiel tegen achterwiel (een tegenstander kwak je eerst)
      } else if (r.kind === 'me' && !this.free && !(r.cutCd > 0) && gap < -0.6 && gap > -BIKE && Math.abs(side) < 0.26 && steer * Math.sign(side) > 0.4 && this.mate(r, o) && !o.finished && this.time > 3) {
        // De deur dichtgooien: je stuurt je achterwiel in het voorwiel van een ploeggenoot. Hij botst, jij merkt niets.
        r.cutCd = 1.5;
        if (this.local(o)) { if (!(o.bumpCd > 0)) this._bump(o, r, 'cut'); }
        else this.room?.send({ t: 'bump', to: o.id, by: r.id });
      } else if (Math.abs(gap) <= 0.6 && Math.abs(side) < 0.14 && this.mate(r, o)) {
        r.x -= (Math.sign(side) || (r.id < o.id ? 1 : -1)) * dt * 0.8; // naast een ploeggenoot: niet door elkaar heen, rustig opzij
      }
    }
    r.draftCut = (1 - best) * (pushed ? 0.975 : 1) * (wd && best < 0.06 ? WIND_EXPOSED : 1); // waaier zonder dekking: vol in de wind
    r.draft = best > 0.06; r.draftTeam = r.draft && this.mate(r, bestO);
    r.scooterLine = !!this.ttt && r.draftTeam && (bestO.inScooter || bestO.scooterLine);
    // Scooter: rijdt vóór de kop van je rij; alleen voordeel recht achter hem. Plakbidon: alleen zolang je tegen de rand blijft.
    const sc = this.scooterFor(r);
    r.inScooter = !!sc && Math.abs(r.x - sc.scooterX) < 0.18;
    if (r.inScooter) { r.draft = false; r.draftCut = 1; r.scooterLine = false; }
    r.towing = false;
    if (e.tow > 0) {
      if (r.towSide * r.x > 0.55) { r.towing = true; r.towLost = 0; }
      else if ((r.towLost = (r.towLost || 0) + dt) > 0.35) {
        e.tow = 0;
        if (r === this.me) this.emit('banner', { text: '🚗 Bidon losgelaten', sub: 'je stuurde te ver van de rand', color: '#f5f5ff' });
      }
    }
    const prev = r.dist;
    r.v = this.kt && r.kt != null && !r.finished ? this._ktSpeed(r, dt, pull) : stepSpeed(r, power, seg.grade, dt, pull); // koerstraining: snelheid t.o.v. het peloton
    // veldrit: springen, rennen, klap tegen balk of trap
    if (this.track.m7) this._cxStep(r, seg, dt, power);
    else {
      // op de weg alleen de sprong zelf
      if (r.hopCd > 0) r.hopCd -= dt;
      if (r.hopT > 0) { r.hopT -= dt; r.hopAge = (r.hopAge || 0) + dt; }
      if (seg.stairs) r.v = Math.min(r.v, STAIRS_V);
    }
    // Voortgang t.o.v. je snelheid: lijn in de bocht, short cut, berm en groene trui.
    const viaCut = r.onCut && r.cutValid;
    r.line = 1 / (1 - (viaCut ? r.x : clamp(r.x, -w, w)) * seg.curve * LINE_K) - 1;
    if (viaCut && Math.abs(r.x) > 1) r.line += CUT_BONUS;
    if (r.berm) r.line = -BERM_COST * (e.antilek > 0 ? ANTILEK_BERM : 1);
    r.rubber = 0;
    if (this.rubber && !this.free && !r.finished && this.order?.[0] && this.order[0] !== r && !this.order[0].finished)
      r.rubber = clamp((this.order[0].dist - r.dist - RUBBER.from) / (RUBBER.full - RUBBER.from), 0, 1) * RUBBER.max;
    // Opgeteld voordeel van de rubber band: zo weten we per ronde, segment en race of hij je echt hielp.
    if (r.rubber > 0) r.rubberSum = (r.rubberSum || 0) + r.rubber * dt;
    const prog = (1 + r.rubber) * (1 + r.line) * (r.onCobble && !this.kt ? 1 - COBBLE_COST : 1) * (e.sprint > 0 ? 1 + SPRINT_BONUS : 1) * (e.kom > 0 ? 1 + SPRINT_BONUS : 1) *
      (r.towing ? 1 + TOW_BONUS : 1) * (e.flat > 0 ? 1 - FLAT : 1) * (e.wheel > 0 ? 0.05 : 1);
    r.prog = prog;
    r.dist += r.v * dt * prog;
    if (r.dist > prev && !r.finished && !this.free && !this.ttt) { this._sprintLine(r, prev); this._timedZones(r, prev); } // tijdrit: geen tussensprints of truien

    if (r.dist >= 0 && !this.free) this._pickups(r, prev);
    if (r.dist > prev) for (const g of this.track.gaps || []) { // gat in de brug: in de lucht over de rand, en pas voorbij het gat landen
      const line = Math.floor((r.dist - g.at) / this.L) * this.L + g.at;
      if (prev < line && r.dist >= line && !r.finished) { if (r.hopT > 0 && r.hopAge > 0.06) r.overGap = line + g.len; else if (!r.run) this._gapCrash(r, line); } // rennend klauter je eroverheen
    }
    if (r.dist > prev) for (const o of this.track.obstacles) { // drempel of balk: een tik op de trainer (balk: ook even afremmen)
      if (o.type === 'rail') { this._railCross(r, o, prev, x0); continue; } // tramspoor (zie _railCross)
      if (o.type !== 'bump' && o.type !== 'plank') continue;
      const line = Math.floor((r.dist - o.at) / this.L) * this.L + o.at;
      if (prev < line && r.dist >= line) {
        if (o.type === 'plank' && this.track.m7) { if (!(r.hopT > 0 && r.hopAge > 0.06) && !r.run && !r.finished) this._cxCrash(r); } // eroverheen gesprongen of rennend: geen probleem
        else { if (o.type === 'plank') r.v = Math.min(r.v, PLANK_V); if (r === this.me) { r.bumpKick = 0.45; this.emit('shake', 4); } }
      }
    }
    if (r.roulette > 0) {
      r.roulette -= dt;
      if (r.roulette <= 0) {
        // koers: kleine set (turbo of magneet), ook voor de bots: zo kun je ook met perfect werk een sprint verliezen
        r.item = this.kt ? (this.rng() < 0.6 ? 'turbo' : 'magnet') : this.ttt ? pickTeamItem(this.rng, this.ttt.solo, this.track.m7) : pickItem(this.rng, r.rank, this.riders.length, this.track.m7);
        if (r === this.me) this.emit('sfx', 'item');
      }
    }
    if (!r.finished && r.dist >= this.finishAt) {
      r.finished = true;
      r.finishTime = this.hostTime - (r.dist - this.finishAt) / Math.max(r.v, 1) + (r.penalty || 0); // in de tijd van de host; incl. tijdstraf van de jury
      this.room?.send({ t: 'fin', id: r.id, time: r.finishTime });
      if (r !== this.me) this.say(`🏁 ${r.name}`);
    }
    r.mask = fxMask(r);
  }

  // Een box of blitzje is gepakt: hier laten verdwijnen en de anderen laten weten,
  // anders blijft hij op hun scherm liggen en kunnen ze hem nog een keer pakken.
  _took(o, secs, r) {
    this.coolFor(r)[o.id] = this.time + secs;
    if (this.isHost) this.claims.set((this.ttt ? r?.team ?? r?.id : '') + '|' + o.id, { by: r.id, at: this.time });
    this.room?.send({ t: 'pick', o: o.id, c: secs, st: this.stageIdx | 0, tm: this.ttt ? r?.team ?? r?.id : undefined });
  }

  _pickups(r, prev) {
    const tr = this.track, isMe = r === this.me;
    const s0 = Math.floor(mod(prev, this.L) / SEG), s1 = Math.floor(mod(r.dist, this.L) / SEG);
    const m0 = mod(prev, this.L), m1 = mod(r.dist, this.L);
    for (let s = s0; ; s = (s + 1) % tr.n) {
      const seg = tr.segs[s];
      for (const o of seg.objs) {
        if (this.coolFor(r)[o.id] > this.time) continue;
        const passed = m1 >= m0 ? o.d > m0 && o.d <= m1 : o.d > m0 || o.d <= m1;
        if (!passed) continue;
        if (o.type === 'box' && Math.abs(o.x - r.x) < (tr.m7 ? 0.09 : 0.2) && !this.noItems) { // veldrit: kleinere boxen, dicht op elkaar
          this._took(o, 5, r);
          if (!r.item && r.roulette <= 0) { r.roulette = 1.3; if (isMe) this.emit('sfx', 'box'); }
        } else if (o.type === 'bolt' && Math.abs(o.x - r.x) < (tr.m7 ? 0.09 : 0.14)) {
          this._took(o, 15, r);
          if (isMe && r.bolts === 9) this.emit('banner', { text: '⚡ FULL BLITZ! ⚡', sub: '20% minder luchtweerstand', color: '#ffd166' });
          r.bolts = Math.min(10, r.bolts + 1);
          if (isMe) this.emit('sfx', 'bolt');
        }
      }
      if (seg.pad && Math.abs(seg.pad.x - r.x) < seg.pad.w && r.fx.boost < 1.2) {
        if (isMe && r.fx.boost <= 0) { this.emit('sfx', 'boost'); this.emit('shake', 4); }
        r.fx.boost = 1.6;
      }
      if (s === s1) break;
    }
    // Lijmklodders
    for (const h of this.hazards) {
      const type = h.type || 'glue';
      if (h.gone || (h.owner === r.id && h.age < 1.2 && !h.front)) continue; // eigen muur ervoor raakt je wel
      if (this.mate(r, h.owner)) continue; // van een ploeggenoot heb je geen last
      const dd = mod(r.dist - h.d + this.L / 2, this.L) - this.L / 2;
      const hw = type === 'glue' ? 0.2 : (type === 'wall' ? WALL_W : TACKS_W) + 0.05;
      if (Math.abs(dd) >= 1.8 || Math.abs(h.x - r.x) >= hw) continue;
      if (type === 'tacks' && r.hopT > 0) continue; // eroverheen gesprongen
      if (type === 'glue') {
        h.gone = true;
        this.room?.send({ t: 'hazgone', hid: h.id });
        this.hit(r, 'glue', h.owner);
        continue;
      }
      if ((h.hitBy ||= []).includes(r.id)) continue; // ieder één keer per muur of strook punaises
      h.hitBy.push(r.id);
      const shielded = r.fx.shield > 0;
      this.hit(r, type, h.owner);
      if (type === 'wall' && shielded) { h.gone = true; this.room?.send({ t: 'hazgone', hid: h.id }); } // schild breekt de muur
    }
    this.hazards = this.hazards.filter((h) => !h.gone);
  }

  // Voortgang van mijzelf: zones, rondes, finish, statistiek.
  _meProgress(dt) {
    const me = this.me, st = this.stats, L = this.L, id = this.track.id;
    // Totaal van de hele rit (ook in- en uitrijden): kilometers en hoogtemeters.
    st.km = (st.km || 0) + (me.v * dt * (1 + (me.line || 0))) / 1000;
    const y = this.track.yAt(me.dist);
    if (this._lastY != null && y > this._lastY && y - this._lastY < 3) st.hm = (st.hm || 0) + y - this._lastY;
    this._lastY = y;
    st.sumP += me.power; st.n++;
    if (me.hr > 0) { st.sumHr += me.hr; st.nHr++; st.maxHr = Math.max(st.maxHr, me.hr); }
    st.maxP = Math.max(st.maxP, me.power);
    st.maxV = Math.max(st.maxV, me.v);
    st.secAcc += me.power; st.secN++; st.secT += dt;
    if (st.secT >= 1) {
      st.secs.push(st.secAcc / st.secN);
      // Rit-logboek (1x per seconde) voor de export naar Strava e.d.
      st.log.push([Math.round((this.logT + this.time) * 10) / 10, this.logDist + Math.max(0, me.dist), st.secAcc / st.secN, me.cadence, me.hr, me.v, this.track.yAt(me.dist)]);
      st.secAcc = st.secN = 0; st.secT -= 1;
      for (const w of [5, 60, 300]) {
        if (st.secs.length < w) continue;
        let s = 0;
        for (let i = st.secs.length - w; i < st.secs.length; i++) s += st.secs[i];
        st.best[w] = Math.max(st.best[w], s / w);
      }
    }
    // Spook opnemen (2x per seconde)
    this.recAt -= dt;
    if (this.recAt <= 0) { this.recAt += 0.5; this.rec.push(Math.round(me.dist * 10) / 10, Math.round(me.x * 100)); this.trace.push(this.time, me.dist, me.x); }

    // Stuur proberen (trial, eerste keer): geen segment- of rondetijden, records of spoken.
    if (me.dist < 0 || this.free || this.trial) return;
    const m1 = mod(me.dist, L), m0 = mod(me.dist - me.v * dt, L);
    for (const z of this.track.zones) {
      if (m0 < z.start && m1 >= z.start) {
        this.zoneStart[z.id] = this.time;
        this.zoneHelp[z.id] = me.rubberSum || 0;
        this.zoneGhost[z.id] = { d0: m1 - z.start, base: me.dist - m1 + z.start };
        this._startGhost('seg', `${id}|segghost|${z.id}`, 'PR ' + z.name, this.zoneGhost[z.id].base);
        this.activeZone = { zone: z, t0: this.time, pr: getTime(this.ns, `${id}|seg|${z.id}`) };
        this.emit('sfx', 'zone');
        this.emit('banner', { text: ({ sprint: '⚡ SPRINT: ', climb: '⛰️ KLIM: ', cobble: '🪨 KASSEIEN: ' }[z.type]) + z.name, sub: this.activeZone.pr ? 'PR ' + fmtTime(this.activeZone.pr) : 'Zet een eerste tijd!', color: { sprint: this.track.theme?.sprint || '#39ffb0', climb: '#ff7b1c', cobble: '#d9d2e6' }[z.type] });
      }
      if (m0 < z.end && m1 >= z.end && this.zoneStart[z.id] != null) {
        const t = this.time - this.zoneStart[z.id];
        delete this.zoneStart[z.id];
        this.activeZone = null;
        me.bolts = Math.min(10, me.bolts + 1);
        const zh = this.zoneHelp[z.id] || 0;
        this._time(`${id}|seg|${z.id}`, t, z.name, zh);
        const zg = this.zoneGhost[z.id];
        if (zg) this._saveGhost(`${id}|segghost|${z.id}`, t, this.time - t, zg.base, zg.d0, zh);
        this.ghostRiders = this.ghostRiders.filter((g) => g.gk !== 'seg');
      }
    }
    const lap = Math.floor(me.dist / L);
    if (lap > (this._lap || 0)) {
      this._lap = lap;
      const t = this.time - this.lapStart, key = `${id}|lap`;
      // Ronderecords tellen altijd; ook bij een vliegende start (zoals elke ronde na de eerste).
      if (this.laps > 1 || this.training) {
        this._time(key, t, 'Ronde', this.lapHelp);
        if (lap < this.laps) this.emit('sfx', 'lap');
        if (lap === this.laps - 1 && this.laps > 1) this.emit('banner', { text: 'LAATSTE RONDE!', color: '#ff3fa4' });
      } else if (!this._helped(this.lapHelp) && submitTime(this.ns, key, t).isPR) this.prs.push({ label: 'Ronde', t, prev: null });
      this._saveGhost(`${id}|lapghost`, t, this.lapStart, (lap - 1) * L, this.lapD0, this.lapHelp);
      this.lapStart = this.time;
      this.lapHelp = me.rubberSum || 0;
      this.lastLap = t;
      this.lapD0 = me.dist - lap * L;
      if (lap < this.laps || this.open) this._startGhost('lap', `${id}|lapghost`, 'PR ronde', lap * L);
      else this.ghostRiders = this.ghostRiders.filter((g) => g.gk !== 'lap');
    }
    if (me.finished) {
      if (!this.training) {
        const kind = raceKind(this); // race, tijdrit en ploegentijdrit hebben elk hun eigen PR en spook
        const res = this._time(`${id}|${kind}|${this.laps}`, me.finishTime, { race: 'Race', tt: 'Tijdrit', ttt: 'Ploegentijdrit' }[kind], 0);
        if (res.isPR) setGhost(this.ns, `${id}|${kind === 'race' ? 'ghost' : kind + 'ghost'}|${this.laps}`, { d: this.rec });
      }
      this.state = 'done';
      // Voor je profiel: hoogtemeters, tijd en een regel in je ritlijst (alleen het stuk sinds de vorige etappe)
      const hm = (this.stats.hm || 0) - (this._hmLogged || 0), secs = this.stats.secs.length - (this._secLogged || 0);
      this._hmLogged = this.stats.hm || 0; this._secLogged = this.stats.secs.length;
      const real = this.ns === 'real';
      store.rides = addRideLog(store.rides, { date: Date.now(), track: this.track.name, secs, avgP: Math.round(this.stats.n ? this.stats.sumP / this.stats.n : 0), rank: this.riders.length > 1 ? me.rank : 0, n: this.riders.length, real });
      // alleen een rit met trainer telt mee in de totalen die je apparaten delen
      addStats(store, { km: this.courseLen / 1000, races: 1, hm, secs, wins: me.rank === 1 && this.riders.length > 1 ? 1 : 0, xp: Math.round(this.courseLen / 100 + (this.riders.length - me.rank) * 15 + this.prs.length * 10) }, real);
      this.savePower();
      saveLater();
      this.emit('finish');
    }
  }

  // Toestand die mee moet naar de volgende etappe. Afstanden t.o.v. de streep.
  carryOut() {
    const warm = this.mode === 'warm', riders = {};
    for (const r of this.riders) riders[r.id] = { gap: warm ? 0 : r.dist - this.total, x: r.x, v: r.v, bolts: warm ? 0 : r.bolts, item: this.free ? null : r.item, finished: r.finished, finishTime: r.finishTime, penalty: r.penalty || 0, pens: r.pens || [], rubberSum: warm ? 0 : r.rubberSum || 0 };
    return {
      time: warm ? 0 : this.time, logT: warm ? this.logT + this.time : this.logT, logDist: this.logDist + Math.max(0, this.me.dist),
      stats: this.stats, startedAt: this.startedAt, prs: this.prs, riders, greenId: this.greenId, komId: this.komId, komBest: this.komBest, cassId: this.cassId, cassBest: this.cassBest, sprintWins: this.sprintWins, gone: this.gone,
    };
  }

  // Wat er nu op je afkomt (voor de waarschuwing boven je power-upvak).
  _warnings() {
    const me = this.me;
    const rk = this.rockets.find((p) => p.to === me.id);
    if (rk) {
      if (!rk.warned) { rk.warned = true; this.emit('sfx', 'alarm'); }
      this.warn = { text: '🚀 VUURPIJL OP KOMST', until: this.time + 0.1 };
      return;
    }
    if (this.warn && this.time > this.warn.until) this.warn = null;
  }

  savePower() {
    if (this.ns !== 'real') return;
    const b = this.stats.best;
    this.powerPRs = [5, 60, 300].filter((w) => b[w] > 0 && submitPower(w, b[w]));
    saveLater();
  }

  // Hielp de rubber band je sinds dit punt (opgeteld voordeel bij de start van de ronde, het segment of de race)?
  // Een heel klein beetje (samen minder dan 1% gedurende een halve seconde) telt niet.
  _helped(since = 0) {
    return !!this.rubber && (this.me.rubberSum || 0) - since > 0.005;
  }

  _time(key, t, label, since = 0) {
    if (this.mode === 'workout') return { isPR: false, prev: null }; // een workout gaat niet om tijden
    if (this._helped(since)) { // de rubber band hielp je hier: deze tijd telt niet voor records
      this.emit('banner', { text: `${label}: ${fmtTime(t)}`, sub: 'telt niet voor records (rubber banding)', color: '#f5f5ff' });
      return { isPR: false, prev: null };
    }
    const res = submitTime(this.ns, key, t);
    if (res.isPR) {
      this.prs.push({ label, t, prev: res.prev });
      this.emit('sfx', 'pr');
      this.emit('banner', { text: `🏆 PR ${label}: ${fmtTime(t)}`, sub: res.prev ? fmtDelta(t - res.prev) : 'Eerste tijd!', color: '#ffd166' });
    } else {
      this.emit('banner', { text: `${label}: ${fmtTime(t)}`, sub: Math.abs(t - res.prev) < 0.05 ? '= PR' : fmtDelta(t - res.prev) + ' t.o.v. PR', color: '#f5f5ff' }); // bijna gelijk: geen "+0.0s"
    }
    saveLater();
    return res;
  }

  _ghost() {
    const g = this.ghostRider;
    if (!g) return;
    const d = this.ghost.d, n = d.length / 2;
    const f = this.time / 0.5, i = Math.floor(f);
    if (i >= n - 1) { g.dist = d[(n - 1) * 2]; g.v = 0; g.delta = null; g.hidden = true; return; }
    g.dist = lerp(d[i * 2], d[i * 2 + 2], f - i);
    g.x = lerp(d[i * 2 + 1], d[i * 2 + 3], f - i) / 100;
    g.v = (d[i * 2 + 2] - d[i * 2]) / 0.5;
    // Tijdsverschil: wanneer was het spook op mijn huidige afstand?
    const md = this.me.dist;
    let lo = 0, hi = n - 1;
    if (md <= d[0] || md > d[hi * 2] || this.me.finished) { if (this.me.finished) return; g.delta = null; return; }
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (d[mid * 2] < md) lo = mid; else hi = mid; }
    const span = d[hi * 2] - d[lo * 2];
    const tg = (lo + (span > 0 ? (md - d[lo * 2]) / span : 0)) * 0.5;
    g.delta = this.time - tg;
  }

  // Start een ronde- of segmentspook: mijn beste opgenomen poging, die nu naast me begint.
  _startGhost(gk, key, name, base) {
    this.ghostRiders = this.ghostRiders.filter((g) => g.gk !== gk);
    if (this.free || this.mode === 'workout' || !(gk === 'lap' ? this.ghostLap : this.ghostSeg)) return;
    const s = getGhost(this.ns, key)?.s;
    if (!s || s.length < 6) return;
    this.ghostRiders.push({ id: 'ghost-' + gk, gk, name, color: '#ffffff', kind: 'ghost', dist: base + s[1], x: s[2] / 100, v: 0, mask: 0, bolts: 0, cadence: 85, s, t0: this.time, base, i: 0, j: 0, delta: null });
  }

  // Bewaart deze poging als spook als hij sneller is dan het spook dat er al was.
  _saveGhost(key, t, tStart, base, d0, since = 0) {
    if (this._helped(since) || this.mode === 'workout') return;
    const old = getGhost(this.ns, key);
    if (old && old.t <= t) return;
    const tr = this.trace, r1 = (v) => Math.round(v * 10) / 10, s = [0, r1(d0), 0];
    for (let i = 0; i < tr.length; i += 3) if (tr[i] > tStart + 0.01 && tr[i] < tStart + t - 0.01) s.push(Math.round((tr[i] - tStart) * 100) / 100, r1(tr[i + 1] - base), Math.round(tr[i + 2] * 100));
    s.push(Math.round(t * 100) / 100, r1(this.me.dist - base), Math.round(this.me.x * 100));
    s[2] = s[5];
    setGhost(this.ns, key, { t, s });
    saveLater();
  }

  // Beweegt de ronde- en segmentspoken en kiest welk tijdsverschil in beeld komt.
  _ghosts() {
    for (const g of this.ghostRiders) {
      const s = g.s;
      if (!s) continue; // het race-spook loopt via _ghost()
      const n = s.length / 3, tr = this.time - g.t0;
      if (tr >= s[(n - 1) * 3]) { g.hidden = true; g.delta = null; continue; }
      while (g.i < n - 2 && s[(g.i + 1) * 3] <= tr) g.i++;
      const a = g.i * 3, f = clamp((tr - s[a]) / Math.max(1e-6, s[a + 3] - s[a]), 0, 1);
      g.dist = g.base + lerp(s[a + 1], s[a + 4], f);
      g.x = lerp(s[a + 2], s[a + 5], f) / 100;
      g.v = (s[a + 4] - s[a + 1]) / Math.max(1e-6, s[a + 3] - s[a]);
      const md = this.me.dist - g.base; // wanneer was het spook waar ik nu ben?
      if (md > s[1] && md <= s[(n - 1) * 3 + 1]) {
        while (g.j < n - 2 && s[(g.j + 1) * 3 + 1] < md) g.j++;
        const b = g.j * 3, span = s[b + 4] - s[b + 1];
        g.delta = tr - (s[b] + (span > 0 ? (md - s[b + 1]) / span : 0) * (s[b + 3] - s[b]));
      } else g.delta = null;
    }
    this.ghostRiders = this.ghostRiders.filter((g) => !(g.s && g.hidden));
    const pick = ['seg', 'lap', 'race'].map((k) => this.ghostRiders.find((g) => g.gk === k && g.delta != null)).find(Boolean);
    this.ghostDelta = pick ? pick.delta : null;
    this.ghostLabel = pick ? { seg: 'segment', lap: 'ronde', race: 'race' }[pick.gk] : '';
  }

  // ---------- items ----------
  useItem(r = this.me) {
    if (!r.item || this.state === 'countdown' || r.finished || this.free) return;
    const item = r.item;
    r.item = null;
    const isMe = r === this.me;
    const msg = { t: 'use', id: r.id, item };
    switch (item) {
      case 'turbo': r.fx.boost = 4; if (isMe) { this.emit('sfx', 'boost'); this.emit('shake', 6); } break;
      case 'shield': r.fx.shield = 12; if (isMe) this.emit('sfx', 'shield'); break;
      case 'magnet': r.fx.magnet = 6; if (isMe) this.emit('sfx', 'shield'); break;
      case 'glue':
        msg.h = { id: r.id + '-' + this._hid++, d: mod(r.dist - 3, this.L), x: r.x, owner: r.id, st: this.stageIdx | 0 };
        this.hazards.push({ ...msg.h, age: 0 });
        if (isMe) this.emit('sfx', 'drop');
        break;
      case 'rocket': {
        const target = this.rivalAhead(r); // ploeggenoten worden overgeslagen
        if (!target || target.finished) { r.fx.boost = 2; if (isMe) this.emit('sfx', 'boost'); break; }
        msg.to = target.id;
        this.rockets.push({ from: r.id, to: target.id, d: r.dist + 1, x: r.x, age: 0 });
        if (isMe) this.emit('sfx', 'fire');
        break;
      }
      case 'storm': this._storm(r); break;
      case 'scooter':
        { const head = this.lineHead(r); r.scooterFor = head.id; r.fx.scooter = 8; r.scooterX = clamp(head.x, -0.8, 0.8); msg.sx = r.scooterX; msg.sf = head.id; } // vóór de kop van je rij
        if (isMe) this.emit('sfx', 'scooter');
        break;
      case 'bottle':
        r.towSide = r.x >= 0 ? 1 : -1; r.fx.tow = 4; r.towLost = 0; msg.side = r.towSide;
        if (isMe) { this.emit('sfx', 'boost'); this.emit('banner', { text: '🚗 PLAKBIDON!', sub: `blijf ${r.towSide > 0 ? 'rechts' : 'links'} tegen de rand`, color: '#7df9ff' }); }
        if (!this.ttt) this._jury(r, 'bottle'); // tijdrit: geen tegenstander op de baan, dus geen jury
        break;
      case 'wall': {
        const target = r.rank > 1 ? this.rivalAhead(r) : null;
        const front = !!target && !target.finished;
        msg.h = front
          ? { type: 'wall', front: true, life: 10, d: mod(target.dist + 30, this.L), x: clamp(target.x, -0.5, 0.5) }
          : { type: 'wall', front: false, life: 20, d: mod(r.dist - 3, this.L), x: clamp(r.x, -0.5, 0.5) };
        Object.assign(msg.h, { id: r.id + '-' + this._hid++, owner: r.id, st: this.stageIdx | 0 });
        this.hazards.push({ ...msg.h, age: 0, hitBy: [] });
        if (isMe) this.emit('sfx', 'drop');
        break;
      }
      case 'tacks':
        msg.h = { type: 'tacks', life: 20, id: r.id + '-' + this._hid++, d: mod(r.dist - 3, this.L), x: clamp(r.x, -0.5, 0.5), owner: r.id, st: this.stageIdx | 0 };
        this.hazards.push({ ...msg.h, age: 0, hitBy: [] });
        if (isMe) this.emit('sfx', 'drop');
        break;
    }
    this.room?.send(msg);
  }

  // Tegenwind: eerst een waarschuwing voor iedereen die voor de veroorzaker rijdt, na STORM_DELAY de klap.
  _storm(src) {
    const me = this.me;
    this.say(`🌪️ ${src.name} ontketent tegenwind`);
    (this.storms ||= []).push({ src: src.id, d: src.dist, at: this.time + STORM_DELAY });
    if (me !== src && !this.mate(me, src) && me.dist > src.dist && !me.finished) { this.warn = { text: '🌪️ TEGENWIND OP KOMST', until: this.time + STORM_DELAY }; this.emit('sfx', 'alarm'); }
  }

  _storms() {
    if (!this.storms?.length) return;
    for (const s of this.storms) {
      if (this.time < s.at) continue;
      s.done = true;
      const src = this.byId(s.src);
      this.emit('sfx', 'storm');
      this.stormFlash = 1;
      for (const o of this.riders) if (this.local(o) && o.id !== s.src && !this.mate(o, s.src) && o.dist > (src ? src.dist : s.d) && !o.finished) this.hit(o, 'storm', s.src);
    }
    this.storms = this.storms.filter((s) => !s.done);
  }

  // Klimmen en kasseienstroken worden geklokt. Per strook telt de snelste tijd van de race:
  // wie die verbetert, pakt de bolletjestrui (klim) of de Gouden Kassei (kasseien).
  _timedZones(r, prev) {
    if (this.riders.length < 2) return;
    for (const z of this.track.zones) {
      if (z.type !== 'climb' && z.type !== 'cobble') continue;
      const cross = (at) => { const lap = Math.floor((r.dist - at) / this.L), line = lap * this.L + at; return lap >= 0 && prev < line && r.dist >= line ? this.time - (r.dist - line) / Math.max(r.v, 1) : null; };
      const t0 = cross(z.start);
      if (t0 != null) (r.zoneT ||= {})[z.id] = t0;
      const t1 = cross(z.end);
      if (t1 == null || r.zoneT?.[z.id] == null) continue;
      const t = t1 - r.zoneT[z.id];
      delete r.zoneT[z.id];
      const key = `${this.stageIdx | 0}|${z.id}`;
      if (!this.local(r)) continue;
      if (z.type === 'climb') { if (this._claimKom(key, r.id, t, z.name)) this.room?.send({ t: 'kom', key, id: r.id, time: t, zone: z.name }); }
      else if (this._claimCass(key, r.id, t, z.name)) this.room?.send({ t: 'cass', key, id: r.id, time: t, zone: z.name });
    }
  }

  // Gouden Kassei: de snelste over de kasseien krijgt een nieuwe antilekband (een lek van dat moment is meteen weg).
  _claimCass(key, id, t, zone) {
    const best = (this.cassBest ||= {});
    if (best[key] && best[key].t <= t) return false;
    best[key] = { id, t, zone };
    const prevId = this.cassId, r = this.byId(id), me = this.me;
    this.cassId = id;
    if (!r) return true;
    if (this.local(r)) { r.fx.antilek = ANTILEK_SECS; r.fx.flat = 0; r.fx.wheel = 0; r.bermWear = 0; }
    if (r === me) { this.emit('banner', { icon: 'cass', text: 'GOUDEN KASSEI!', sub: `${zone} in ${fmtTime(t)} · ${ANTILEK_SECS} s een antilekband`, color: '#ffd166' }); this.emit('sfx', 'pr'); }
    else {
      this.say(`${r.name} pakt de Gouden Kassei (${zone} ${fmtTime(t)})`, 'cass');
      if (prevId === me.id) this.emit('banner', { icon: 'cass', text: 'Gouden Kassei kwijt', sub: `${r.name} was sneller: ${fmtTime(t)}`, color: '#f5f5ff' });
    }
    return true;
  }

  _claimKom(key, id, t, zone) {
    const best = (this.komBest ||= {});
    if (best[key] && best[key].t <= t) return false;
    best[key] = { id, t, zone };
    const prevId = this.komId, r = this.byId(id), me = this.me;
    this.komId = id;
    this.komSeq = (this.jSeq = (this.jSeq || 0) + 1);
    if (!r) return true;
    if (this.local(r) && !this.kt) r.fx.kom = SPRINT_SECS; // koerstraining: geen bonus, de groep blijft gelijk
    if (r === me) { this.emit('banner', { icon: 'polka', text: 'BOLLETJESTRUI!', sub: `${zone} in ${fmtTime(t)} · ${SPRINT_SECS} s lang 5% sneller`, color: '#ff5b5b' }); this.emit('sfx', 'pr'); }
    else {
      this.say(`${r.name} pakt de bolletjestrui (${zone} ${fmtTime(t)})`, 'polka');
      if (prevId === me.id) this.emit('banner', { icon: 'polka', text: 'Bolletjestrui kwijt', sub: `${r.name} klom sneller: ${fmtTime(t)}`, color: '#f5f5ff' });
    }
    return true;
  }

  // Welke trui draagt deze renner? Heeft hij groen én bolletjes, dan de laatst gewonnen.
  jersey(r) {
    const g = r.id === this.greenId, k = r.id === this.komId;
    if (g && k) return (this.komSeq || 0) > (this.greenSeq || 0) ? 'polka' : 'green';
    return g ? 'green' : k ? 'polka' : null;
  }

  // Groene trui: wie per ronde als eerste onder de eindboog van een sprint door rijdt.
  _sprintLine(r, prev) {
    if (this.riders.length < 2) return;
    for (const z of this.track.zones) {
      if (z.type !== 'sprint') continue;
      const lap = Math.floor((r.dist - z.end) / this.L);
      const line = lap * this.L + z.end;
      if (lap < 0 || prev >= line || r.dist < line) continue;
      const key = `${this.stageIdx | 0}|${z.id}|${lap}`;
      const at = this.hostTime - (r.dist - line) / Math.max(r.v, 1);
      if (this.local(r) && this._claimSprint(key, r.id, at, z.name)) this.room?.send({ t: 'sprint', key, id: r.id, at, zone: z.name });
    }
  }

  _claimSprint(key, id, at, zone) {
    const wins = (this.sprintWins ||= {});
    const cur = wins[key];
    if (cur && cur.at <= at) return false;
    const prevId = cur?.id;
    wins[key] = { id, at, zone };
    const r = this.byId(id), me = this.me;
    if (prevId && prevId !== id) { const p = this.byId(prevId); if (p && this.local(p)) p.fx.sprint = 0; } // een ander was toch eerder
    this.greenId = id;
    this.greenSeq = (this.jSeq = (this.jSeq || 0) + 1);
    if (!r) return true;
    if (this.local(r) && !this.kt) r.fx.sprint = SPRINT_SECS;
    if (r === me) { this.emit('banner', { icon: 'jersey', text: 'GROENE TRUI!', sub: `${zone} gewonnen · ${SPRINT_SECS} s lang 5% sneller`, color: '#39ffb0' }); this.emit('sfx', 'pr'); }
    else this.say(`${r.name} wint de ${zone}`, 'jersey');
    return true;
  }

  // Lekke band: meestal dicht de tubeless sealant hem na een paar seconden, soms moet er een nieuw wiel in.
  _flat(r, why) {
    if (this.kt) return; // koerstraining: niet lek
    if (r.fx.flat > 0 || r.fx.wheel > 0 || r.fx.antilek > 0) return; // antilekband: geen lek
    r.bermWear = 0;
    const wheel = !this.track.m7 && this.rng() < 0.25; // veldrit: geen ploegwagen (later: de materiaalpost)
    if (wheel) r.fx.wheel = WHEEL_SECS; else r.fx.flat = FLAT_SECS;
    if (r === this.me) {
      this.emit('sfx', 'psst'); this.emit('shake', 4);
      this.emit('banner', wheel ? { text: '🔧 LEK – te groot voor de sealant', sub: 'de ploegwagen brengt een nieuw wiel', color: '#ff6b6b' }
        : { text: '💥 LEK!', sub: `${{ berm: 'te vaak door de berm', kasseien: 'de kasseien', punaises: 'punaises' }[why] || why} · ${this.track.m7 ? `even doorbijten op een zachte tube (${FLAT_SECS} s)` : `de sealant dicht hem in ${FLAT_SECS} s`}`, color: '#ff6b6b' });
    } else if (why !== 'punaises') this.say(`💥 ${r.name} rijdt lek`);
  }

  // Solo tegen bots, ik ben binnen: de rest van de race in één keer (stil) uitrekenen, zodat de uitslag en de jury
  // meteen echt zijn. Geeft true als iedereen binnen is. Niet in een kamer (daar rijden echte mensen).
  finishBots(maxSecs = 3600) {
    if (this.room || this.mode !== 'race' || !this.me.finished) return false;
    const emit = this.emit, feed = this.feed.slice();
    this.emit = () => {};
    try {
      for (let t = 0; t < maxSecs && this.riders.some((r) => !r.finished && !r.dnf); t += 0.04) this.update(0.04);
    } finally { this.emit = emit; this.feed = feed; }
    return this.riders.every((r) => r.finished || r.dnf);
  }

  // Jury: tijdstraf die bij de eindtijd opgeteld wordt. why: 'bottle' | 'dirty' | 'kwak'
  _jury(r, why, vic = null) {
    if (this.jury === false) return; // jury uitgezet: kwakken mag, maar kost niets
    const [chance, secs] = (this.track.m7 ? JURY_CX : JURY)[why];
    if (this.rng() >= chance) return;
    r.penalty = (r.penalty || 0) + secs;
    this.room?.send({ t: 'jury', id: r.id, secs, why, vic });
    this._juryFx(r, secs, why, vic);
  }

  // Elke straf wordt bewaard (waarvoor, wie je raakte, waar), zodat de uitslag het kan laten zien.
  _juryFx(r, secs, why, vic = null) {
    (r.pens ||= []).push({ why, secs, vic, km: Math.round(Math.max(0, r.dist) / 100) / 10 });
    // Geen melding tijdens de race: de jury maakt haar straffen pas bekend in de uitslag.
  }

  // r rijdt achterop o: r valt terug tot onder de snelheid van o en moet even herstellen.
  _bump(r, o, how) {
    r.bumpCd = 2.5;
    r.v = Math.min(r.v, Math.max(o.v * 0.92, r.v * 0.75)); // nooit sneller door een botsing
    r.fx.bump = 1.2;
    r.hitAt = this.clock;
    if (r === this.me) {
      this.emit('banner', { text: '💢 BOTSING!', sub: how === 'cut' ? `${o.name} stuurde in je voorwiel – snelheid kwijt` : `achterop ${o.name} – snelheid kwijt`, color: '#ff6b6b' });
      this.emit('sfx', 'drop'); this.emit('shake', 7);
    }
  }

  // r geeft o een zet opzij (dir = richting van de zet: -1 links, +1 rechts).
  _kwak(r, o, dir) {
    if (!(o.fx.shield > 0 || (o.mask & 4))) this._jury(r, Math.abs(o.x + dir * 0.22) > this.track.wAt(o.dist) ? 'dirty' : 'kwak', o.name); // de berm in = vuile kwak (op de kasseien is de weg smaller)
    r.kwakCd = r.kind === 'bot' ? 10 : 2.5; // bots houden zich wat in
    o.kwakSafe = 3;
    r.x -= dir * 0.05;
    if (this.local(o)) this.hit(o, 'kwak', r.id, dir);
    else this.room?.send({ t: 'kwak', id: r.id, to: o.id, dir });
  }

  hit(r, kind, by, dir = 0) {
    const blocked = r.fx.shield > 0;
    if (blocked) r.fx.shield = 0;
    else if (kind === 'rocket') { r.v *= 0.45; r.fx.spin = 1.2; r.bolts = Math.max(0, r.bolts - 3); }
    else if (kind === 'glue') { r.fx.slow = 2.5; r.bolts = Math.max(0, r.bolts - 1); }
    else if (kind === 'storm') r.fx.storm = 6;
    else if (kind === 'wall') { r.v *= 0.3; r.fx.spin = 1.0; r.bolts = Math.max(0, r.bolts - 1); }
    else if (kind === 'tacks') this._flat(r, 'punaises');
    if (kind === 'kwak') {
      r.kwakSafe = 3;
      r.kwakCd = Math.max(r.kwakCd || 0, KWAK_CALM); // terugsturen naar je lijn is geen terugkwak
      if (!blocked) {
        r.fx.kwak = 2.5; r.v *= 0.93; r.x = clamp(r.x + dir * 0.22, -1.45, 1.45);
        if (r.bolts > 0) { r.bolts--; r.blitzLost = true; }
      }
    }
    const lost = !!r.blitzLost;
    r.blitzLost = false;
    this.room?.send({ t: 'hit', id: r.id, kind, by, blocked, lost });
    this._hitFx(r, kind, by, blocked, lost);
  }

  _hitFx(r, kind, by, blocked, lost = false) {
    const src = this.byId(by);
    if (kind === 'kwak') {
      if (src) src.kwakSafe = Math.max(src.kwakSafe || 0, KWAK_CALM); // de gever is even beschermd (op elk scherm)
      if (!blocked) r.kwakAt = this.clock;
      r.kwakLost = lost;
      if (r === this.me) {
        if (blocked) { this.emit('sfx', 'block'); this.emit('banner', { text: '🛡️ GEBLOKT!', color: '#7df9ff' }); }
        else { this.emit('sfx', 'kwak'); this.emit('shake', 9); this.emit('flash', '#ffd166'); this.emit('banner', { text: `💥 KWAK van ${src ? src.name : '?'}`, sub: lost ? '−1 blitz' : '', color: '#ff6b6b' }); }
      } else if (src === this.me) {
        this.emit('sfx', blocked ? 'block' : 'kwak');
        this.emit('banner', { text: blocked ? `${r.name} blokte je kwak` : `💥 KWAK! ${r.name}`, color: blocked ? '#7df9ff' : '#39ffb0' });
      }
      if (src) this.say(`${src.name} ${blocked ? '🛡️' : '💥'} ${r.name}`);
      return;
    }
    if (r === this.me) {
      if (blocked) { this.emit('sfx', 'block'); this.emit('banner', { text: '🛡️ GEBLOKT!', color: '#7df9ff' }); }
      else if (kind !== 'storm') { this.emit('sfx', 'hit'); this.emit('shake', 14); this.emit('flash', kind === 'glue' ? '#b44dff' : '#ff3b3b'); }
    } else if (src === this.me && kind !== 'storm') {
      this.emit('banner', { text: blocked ? `${r.name} blokte je aanval` : `RAAK! ${r.name}`, color: blocked ? '#7df9ff' : '#39ffb0' });
      if (!blocked) this.emit('sfx', 'block');
    }
    if (kind !== 'storm' && src && src !== r) this.say(`${src.name} ${blocked ? '🛡️' : { rocket: '🚀', glue: '🟣', wall: '🧱', tacks: '📌' }[kind] || '💥'} ${r.name}`);
    r.hitAt = this.clock;
  }

  _rockets(dt) {
    for (const p of this.rockets) {
      const t = this.byId(p.to);
      p.age += dt;
      if (!t || p.age > 15) { p.done = true; continue; }
      if (p.age < ROCKET_ARM) continue; // nog aan het richten
      p.d += (Math.max(t.v, 4) + 30) * dt;
      p.x = lerp(p.x, t.x, Math.min(1, dt * 4));
      if (p.d >= t.dist - 0.5) {
        p.done = true;
        if (this.local(t)) this.hit(t, 'rocket', p.from);
      }
    }
    this.rockets = this.rockets.filter((p) => !p.done);
  }

  // Elleboogje uitsteken: "neem over!". Een bot-ploeggenoot die in je wiel zit komt naar voren.
  // ---------- veldrit: springen, afstappen en weer opstappen (één knop) ----------
  // Eerstvolgende balk en trap binnen CX_LOOK meter (afstand, of null). Op de trap zelf: trap = 0.
  _cxAhead(r) {
    const d0 = mod(r.dist, this.L);
    let plank = null, stairs = this.track.segAt(r.dist).stairs ? 0 : null;
    for (const o of this.track.obstacles) {
      if (o.type !== 'plank' && o.type !== 'stairs') continue;
      const dd = mod(o.at - d0, this.L);
      if (dd > CX_LOOK) continue;
      if (o.type === 'plank') plank = plank == null ? dd : Math.min(plank, dd); else stairs = stairs == null ? dd : Math.min(stairs, dd);
    }
    return { plank, stairs };
  }
  _cxClear(r) { const a = this._cxAhead(r); return (a.plank == null || a.plank > 3) && (a.stairs == null || a.stairs > 3) && !this.track.segAt(r.dist).gap; } // hier mag je weer opstappen (niet boven het gat)
  // Tramspoor: een rail die bijna evenwijdig over het pad loopt. Kruis je hem onder een kleine hoek (minder dan RAIL_ANGLE),
  // dan schiet je wiel in de groef: een klap, daarna ren je verder. Stevig sturen (een flinke hoek) of springen gaat goed.
  _railCross(r, o, prev, x0) {
    const lap = Math.floor((r.dist - o.at) / this.L) * this.L, s0 = prev - lap - o.at, s1 = r.dist - lap - o.at;
    if (s1 < 0 || s0 > o.len || r.finished) return;
    const f0 = x0 - (o.x0 + o.k * s0), f1 = r.x - (o.x0 + o.k * s1);
    if ((f0 < 0) === (f1 < 0)) return; // niet over de rail heen
    const me = r === this.me;
    if ((r.hopT > 0 && r.hopAge > 0.06) || r.run) return; // erover gesprongen of rennend
    const rel = Math.abs(Math.atan2((r.x - x0) * ROAD_W, Math.max(0.01, r.dist - prev)) - Math.atan(o.k * ROAD_W));
    const caught = r.kind === 'bot' ? this.rng() < 0.15 * (1 - (r.ai?.skill ?? 0.5)) : rel < RAIL_ANGLE; // bots kruizen stevig, de zwakkeren missen af en toe
    if (caught) this._cxCrash(r); else if (me) this.emit('sfx', 'tick');
  }
  // Overal: snel genoeg = springen, langzamer = afstappen (je kunt dus ook het hele parcours rennen). Bij een trap: afstappen. Al aan het rennen: weer opstappen.
  hop(r = this.me) {
    if (!r || r.finished || this.state !== 'race' || r.hopT > 0 || r.hopCd > 0) return;
    // Op de weg: een korte sprong, zonder afstappen. Alleen over punaises doet hij iets.
    if (!this.track.m7) { r.hopT = AIR; r.hopAge = 0; r.hopCd = AIR + 0.05; if (r === this.me) this.emit('sfx', 'hop'); return; }
    const a = this._cxAhead(r), me = r === this.me;
    if (r.run) { r.run = false; r.remountT = 0.3; r.hopCd = 0.3; if (me) this.emit('sfx', 'tick'); return; } // opstappen kan altijd; vlak voor een balk of de trap volgt dan gewoon de klap
    if (a.stairs != null || r.v < JUMP_V) { r.run = true; r.hopCd = 0.3; r.v = Math.min(r.v, RUN_V + 1.2); if (me) this.emit('sfx', 'tick'); return; }
    // snel genoeg: springen (overal, niet alleen bij een balk); korte rust, zodat je bij de dubbele balk twee keer vlak na elkaar kunt springen
    const air = this.track.segAt(r.dist).kick ? AIR_KICK : AIR; // vanaf het schansje voor het gat: veel langer in de lucht
    r.hopT = air; r.hopAge = 0; r.hopCd = air + 0.05;
    if (me) this.emit('sfx', 'hop');
  }
  // Tegen een balk of de trap op fietsen: een klap zoals de Muur, daarna ren je verder (opstappen met de knop).
  _cxCrash(r) {
    if (r === this.me && this.catchup) return; // tijdens het inhalen van een hapering kon je niet springen: geen klap
    r.v *= 0.3; r.fx.spin = Math.max(r.fx.spin || 0, 1); r.bolts = Math.max(0, (r.bolts || 0) - 1);
    r.run = true; r.hopT = 0; r.hitAt = this.clock;
    if (r === this.me) { this.emit('sfx', 'hit'); this.emit('shake', 12); r.bumpKick = 0.45; }
  }
  // Gat in de brug niet gehaald: een knal zoals tegen een muur (stilstand), daarna klauter je rennend verder.
  _gapCrash(r) {
    if (r === this.me && this.catchup) return; // tijdens het inhalen van een hapering: geen straf
    this._cxCrash(r); r.v = 0; r.overGap = null;
    if (r === this.me) this.emit('shake', 18);
  }
  _cxStep(r, seg, dt, power = 0) {
    if (r.hopCd > 0) r.hopCd -= dt;
    if (r.hopT > 0) {
      r.hopT -= dt; r.hopAge = (r.hopAge || 0) + dt;
      if (r.hopT <= 0) { // landen
        if (r.overGap != null && r.dist < r.overGap) this._gapCrash(r, r.dist); // te kort: in het gat
        else if (r === this.me) { r.bumpKick = Math.max(r.bumpKick || 0, 0.2); this.emit('shake', 2); }
        r.overGap = null;
      }
    }
    if (r.remountT > 0) { r.remountT -= dt; r.v = Math.min(r.v, RUN_V + 0.3); }
    if (seg.stairs && !r.run && !r.finished) this._cxCrash(r); // een trap kun je niet op fietsen
    if (r.run) { const tv = RUN_V * clamp(power / (seg.stairs ? RUN_P * 1.5 : RUN_P), 0.25, 1); if (r.v > tv) r.v = Math.max(tv, r.v - 4 * dt); } // rennen: hoe minder vermogen hoe trager, hooguit 10 km/u; de trap is zwaarder
  }
  // Bots: springen of afstappen, met wat fouten bij de zwakkeren; na de balk of trap weer op de fiets.
  _cxBot(r, dt) {
    const ai = r.ai, a = this._cxAhead(r);
    if (r.run) { if (this._cxClear(r)) { ai.remT = (ai.remT || 0) + dt; if (ai.remT > 0.3 + (1 - ai.skill) * 0.9) { ai.remT = 0; this.hop(r); } } else ai.remT = 0; return; }
    if (a.stairs != null && a.stairs < 3 + ai.skill * 2) { this.hop(r); return; }
    for (const g of this.track.gaps || []) { // gat in de brug: snel genoeg vanaf de schans springen, anders knallen
      const dd = mod(g.at - mod(r.dist, this.L), this.L);
      if (dd > CX_LOOK) continue;
      const key = 'g' + g.at;
      if (ai.cxKey !== key) { ai.cxKey = key; ai.cxJump = this.rng() < 0.35 + 0.6 * ai.skill; }
      if (ai.cxJump && dd < 0.9 && this.track.segAt(r.dist).kick && r.v * AIR_KICK > dd + g.len + 0.3) this.hop(r);
      return;
    }
    if (a.plank == null) return;
    const key = Math.round(mod(r.dist + a.plank, this.L));
    if (ai.cxKey !== key) { ai.cxKey = key; ai.cxJump = r.v >= JUMP_V + 0.4 && this.rng() < 0.3 + 0.65 * ai.skill; ai.cxMiss = this.rng() < 0.12 * (1 - ai.skill); }
    if (ai.cxMiss) return; // vergeet te drukken: klap
    if (ai.cxJump) { if (r.v >= JUMP_V && a.plank <= r.v * AIR * 0.5) this.hop(r); }
    else if (a.plank < 4) this.hop(r);
  }

  elbow(r = this.me) {
    if (r.elbow > 0 || r.finished) return;
    r.elbow = ELBOW_SECS;
    if (this.local(r)) this.room?.send({ t: 'elbow', id: r.id });
    this._elbowFx(r);
  }
  _elbowFx(r) {
    const me = this.me;
    if (r === me || Math.abs(r.dist - me.dist) < 40) this.emit('sfx', 'elbow');
    // bot-ploeggenoten die in het wiel zitten (alleen waar de bots rijden)
    for (const b of this.riders) {
      if (b.kind !== 'bot' || b === r || b.finished) continue;
      const g = r.dist - b.dist;
      if (g > 0.8 && g < 14 && Math.abs(b.x - r.x) < 0.4 && this.mate(b, r)) {
        b.ai.takeover = TAKEOVER_SECS; b.ai.takeoverOf = r.id; b.ai.passSide = r.x > 0.4 ? -1 : r.x < -0.4 ? 1 : -1;
      }
    }
  }

  // ---------- bots ----------
  _bot(r, dt) {
    const ai = r.ai, me = this.me;
    const seg = this.track.segAt(r.dist);
    if (this.track.m7 && !r.finished && this.state === 'race') this._cxBot(r, dt);
    let p = ai.base * (1 + 0.08 * Math.sin(this.time * 0.13 + ai.ph) + 0.05 * Math.sin(this.time * 0.47 + ai.ph * 2));

    if (seg.grade > 3) p *= 1.08;
    if (seg.zone === 'sprint') p *= 1.3;
    if (this.finishAt - r.dist < 300 && this.finishAt > r.dist) p *= 1.35;
    if (!me.finished) p *= 1 + clamp((me.dist - r.dist) / 400, -0.1, 0.12); // elastiek
    if (r.finished) p = 100;
    // Warming-up / uitrijden: rustig meerijden in de buurt van de speler.
    if (this.mode === 'warm' || (this.free && r.finished)) p = ai.base * 0.5 * (1 + clamp((me.dist - 4 - r.dist) / 60, -0.5, 0.6));
    if (this.wk && this.wgame && !r.finished) { // workout-game: bots rijden de workout, de een wat netter dan de ander
      const tg = this._wkTarget(), ftp = Math.max(80, this.profile.ftp);
      const comply = { makkelijk: 0.94, normaal: 0.97, zwaar: 0.99, beul: 1.01 }[this.difficulty] ?? 0.97;
      p = REF_FTP * (tg != null ? tg / ftp : 0.6) * Math.min(1.03, comply + 0.03 * (ai.skill - 0.5) + 0.01 * Math.sin(this.time * 0.31 + ai.ph));
    }
    if (this.ttt && !r.finished) { // ploegentijdrit: samen blijven – wachten op de laatste, niet op een ploeggenoot knallen
      const team = this.riders.filter((o) => this.mate(r, o) && !o.finished);
      const last = Math.min(r.dist, ...team.map((o) => o.dist));
      if (r.dist - last > 10) p *= 0.72; else if (r.dist - last > 5) p *= 0.9;
      if (team.some((o) => o.dist - r.dist > 0 && o.dist - r.dist < 3 && Math.abs(o.x - r.x) < 0.2 && o.v < r.v)) p *= 0.85;
    }
    if (ai.takeover > 0) { // overnemen na een elleboogje: even aanzetten tot hij voorbij is
      ai.takeover -= dt;
      const L = this.byId(ai.takeoverOf);
      if (L && !L.finished && r.dist < L.dist + 6) p *= r.dist < L.dist ? 1.4 : 1.15; else ai.takeover = 0;
    }
    if (r.shadow && this.wk) { // ramptest: de schaduw rijdt precies het doel (zoals jij op dat vermogen), tot hij afhaakt
      const tg = this._wkTarget() ?? this.profile.ftp * 0.4, ftp = Math.max(80, this.profile.ftp);
      if (!r.popped && this.shadowW && tg >= this.shadowW && this.time - this.t0 + this.wkOffset > 300) { r.popped = true; this.emit('shadow', r); }
      const w = r.popped ? tg * 0.4 : tg;
      p = this.profile.fair ? (w * REF_FTP) / ftp : (w * REF_KG) / clamp(this.profile.weight || REF_KG, 40, 150);
    }
    if (this.kt && !r.finished) { r.kt = this._ktBot(r); p = REF_FTP * this.kt.f * r.kt; } // koerstraining: aan het elastiek van het peloton
    r.power = p;
    r.cadence = r.popped ? 40 : 85 + 10 * Math.sin(this.time * 0.2 + ai.ph);

    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = 0.35;
      ai.kwakT = (ai.kwakT || 0) - 0.35;
      ai.laneT -= 0.35;
      if (ai.laneT <= 0) { ai.laneT = 5 + this.rng() * 8; ai.lane = (this.rng() * 2 - 1) * 0.7; }
      // In een bocht kiest een bot (min of meer) de binnenkant.
      let tx = Math.abs(seg.curve) > 0.06 ? Math.sign(seg.curve) * (0.3 + 0.35 * (ai.ph % 1)) : ai.lane, best = 1e9;
      const m = mod(r.dist, this.L);
      const s0 = Math.floor(m / SEG);
      for (let k = 2; k < 12; k++) {
        const sg = this.track.segs[(s0 + k) % this.track.n];
        if (sg.pad && k < best) { best = k; tx = sg.pad.x; }
        for (const o of sg.objs) {
          if (this.coolFor(r)[o.id] > this.time || (o.type === 'box' && (r.item || this.noItems))) continue;
          const cost = k + Math.abs(o.x - r.x) * 12 - (o.type === 'box' ? 6 : 0);
          if (Math.abs(o.x - r.x) < 0.55 && cost < best) { best = cost; tx = o.x; }
        }
      }
      for (const h of this.hazards) {
        const dd = mod(h.d - m, this.L);
        const hw = (h.type || 'glue') === 'glue' ? 0.2 : (h.type === 'wall' ? WALL_W : TACKS_W) + 0.05;
        if (dd < 35 && Math.abs(h.x - tx) < hw + 0.06) tx = clamp(h.x + (tx >= h.x ? hw + 0.22 : -hw - 0.22), -0.9, 0.9);
      }
      // Af en toe bewust een kwak uitdelen aan wie vlak naast hem rijdt.
      if (r.kwakCd <= 0 && this.rng() < 0.05) {
        const o = this.riders.find((q) => q !== r && !q.finished && !this.mate(r, q) && Math.abs(q.dist - r.dist) < 1.6 && Math.abs(q.x - r.x) > 0.08 && Math.abs(q.x - r.x) < 0.3);
        if (o) { tx = o.x; ai.kwakT = 0.8; }
      }
      // Niet achterop een tragere renner rijden: eromheen sturen.
      if (this.ttt && !(ai.takeover > 0)) { // ploegentijdrit: in het wiel van de ploeggenoot vóór je
        const mate = this.riders.filter((q) => q !== r && this.mate(r, q) && q.dist > r.dist && q.dist - r.dist < 30).sort((a, b) => a.dist - b.dist)[0];
        if (mate) tx = mate.dist - r.dist > 2.2 ? mate.x : r.x + clamp(mate.x - r.x, -0.02, 0.02); // pas invoegen met ruimte
      }
      const blk = this.ttt ? null : this.riders.find((q) => q !== r && q.dist - r.dist > 0 && q.dist - r.dist < 8 && Math.abs(q.x - tx) < 0.2 && q.v < r.v + 0.3);
      if (blk && !(ai.kwakT > 0)) tx = blk.x + (r.x >= blk.x ? 0.34 : -0.34);
      if (ai.takeover > 0) { const L = this.byId(ai.takeoverOf); if (L) tx = r.dist < L.dist + 2 ? L.x + ai.passSide * 0.34 : L.x; } // ernaast en dan ervoor
      // Lang op kop met iemand in het wiel? Dan zelf een elleboogje.
      const wheel = !this.free && !r.finished && this.riders.some((o) => o !== r && (!this.ttt || this.mate(r, o)) && r.dist - o.dist > 0.8 && r.dist - o.dist < 10 && Math.abs(o.x - r.x) < 0.28);
      ai.leadT = wheel ? (ai.leadT || 0) + 0.35 : 0;
      if (ai.leadT > 10 && this.rng() < 0.08) { ai.leadT = 0; this.elbow(r); }
      { // waaier: in de luwte schuin achter de renner voor je (de zwakkeren zitten er vaker recht achter)
        const wd = this.track.segAt(r.dist + 4).wind;
        if (wd && !this.ttt && !(ai.takeover > 0)) { const L = this.riders.filter((q) => q !== r && q.dist - r.dist > 0.8 && q.dist - r.dist < 12).sort((a, b) => a.dist - b.dist)[0]; if (L) tx = L.x - wd * WIND_OFF * (ai.skill > 0.3 ? 1 : 0.3); else tx = wd * 0.55; } // de kop rijdt aan de windkant, de rest waaiert schuin erachter uit
      }
      const wAhead = this.track.wAt(r.dist + 12);
      if (this.track.segAt(r.dist + 12).cobble) tx = ai.skill > 0.35 ? (Math.sign(r.x) || (ai.ph > 5 ? 1 : -1)) * (wAhead - GUTTER / 2) : clamp(tx, -(wAhead - 0.2), wAhead - 0.2); // goede bots zoeken het gootje
      { const cb = this.track.segAt(r.dist + 6).camber; if (cb) tx = -Math.sign(cb) * wAhead * (0.25 + 0.3 * ai.skill); } // schuine kant: de hoge kant aanhouden
      for (let k = 0; k < 14; k++) { // obstakels op de weg: eerst het dichtstbijzijnde, kies de kant die het dichtst bij is
        const o = this.track.segs[(s0 + k) % this.track.n].obs;
        if (!o || !o.block) continue;
        const lo = o.x - o.w - 0.22, hi = o.x + o.w + 0.22, lim = Math.min(0.85, wAhead - 0.05);
        tx = clamp(tx, -lim, lim); // eerst binnen de weg houden, anders zet het afkappen hem straks alsnog op het obstakel
        if ((tx > lo && tx < hi) || (r.x < o.x) !== (tx < o.x)) tx = (Math.abs(lo - r.x) <= Math.abs(hi - r.x) && lo > -lim) || hi > lim ? lo : hi; // in de weg, of je zou erdoorheen sturen
        break;
      }
      ai.tx = clamp(tx, -Math.min(0.85, wAhead - 0.05), Math.min(0.85, wAhead - 0.05));
      // Short cut: betere bots nemen hem vaker en strakker.
      const cut = this.track.cut;
      if (cut) {
        const toStart = mod(cut.start - m, this.L), lap = Math.floor(r.dist / this.L);
        if (toStart < 50 && ai.cutLap !== lap) { ai.cutLap = lap; ai.takeCut = this.rng() < ai.cutP; }
        if (ai.takeCut) {
          const ahead = this.track.segAt(r.dist + 5).cut;
          if (ahead) ai.tx = (ahead.a + ahead.b) / 2 + (1 - ai.skill) * 0.07 * Math.sin(this.time * 3 + ai.ph);
          else if (toStart > 60) ai.takeCut = false;
        }
      }
    }
    { const sc = this.scooterFor(r); if (sc) ai.tx = sc.scooterX; } // in de slipstream van de scooter blijven
    if (r.fx.tow > 0) ai.tx = r.towSide * 0.8; // bidon vasthouden
    const steer = clamp((ai.tx - r.x) * (ai.takeCut ? 7 : 4), -0.8, 0.8);
    this._stepLocal(r, p, steer, dt, true);

    if (r.item) {
      ai.itemT += dt;
      const ahead = this.rivalAhead(r);
      const gap = ahead ? ahead.dist - r.dist : 1e9;
      const ready = ai.itemT > 1.5 + (ai.ph % 3);
      const behind = this.riders.some((o) => o !== r && !this.mate(r, o) && r.dist - o.dist > 2 && r.dist - o.dist < 40);
      const ok = r.item === 'rocket' || r.item === 'magnet' ? gap < 150 || ai.itemT > 12 :
        r.item === 'glue' || r.item === 'tacks' ? behind || ai.itemT > 10 :
        r.item === 'wall' ? (r.rank === 1 ? behind : gap < 120) || ai.itemT > 10 : true;
      if (ready && ok) { ai.itemT = 0; this.useItem(r); }
    }
  }

  // ---------- koerstraining ----------
  // Een virtueel peloton (P) rijdt precies het doel over de koersbaan, zonder slipstream. Bots hangen aan een elastiek
  // rond P, elk op een eigen plek in de groep. Jij rijdt mee zolang je binnen je doelband blijft. Gaten ontstaan alleen
  // bij koersmomenten (vlucht en jacht, waaier, finale) of als je onder je doel zakt. De ploegleider zegt wat er gebeurt.
  _ktInit() {
    this.rubber = false; this.jury = false;
    const me = this.me, bots = this.riders.filter((r) => r.ai);
    const mates = bots.filter((r) => me.team != null && r.team === me.team), rivals = bots.filter((r) => !mates.includes(r));
    // rollen uit de opstelling (zie ROLES in koers.js)
    const roles = this.koers.roles || {}, who = (list, role) => list.find((r) => roles[r.name] === role) || null;
    // lead: jij bent de kopman; dan geen bot-kopman in je ploeg
    const lead = !!this.koers.lead;
    const kop = lead ? null : mates.find((r) => r.name === this.koers.kop) || mates[0] || null, rivalKop = who(rivals, 'kopman') || rivals[0] || null;
    mates.forEach((r, i) => { r.ai.slot = [-3, -7, -11, -14][i % 4]; r.ai.mi = i; });
    rivals.forEach((r, i) => { r.ai.slot = [4, 1, -5, -9, -12][i % 5]; });
    // sprintkracht t.o.v. precies het doel; die van de kopman hangt af van jouw werk (zie _ktMoment)
    for (const r of bots) r.ai.sprint = r === kop ? 1 : r === rivalKop ? KT_RIVAL[this.difficulty] ?? 1.05 : mates.includes(r) ? 0.96 : 0.99;
    // vlucht: eerst de aanvallers, dan wie er verder nog is (niet de kopman)
    const breakers = rivals.filter((r) => r !== rivalKop).sort((a, b) => (roles[b.name] === 'aanvaller') - (roles[a.name] === 'aanvaller')).slice(0, 2);
    this.kt = { P: 0, Pr: { v: 0, x: 0, bolts: 0, fx: {}, draft: false }, vP: 0, f: 0.5, gap: 0, band: KT_BAND[this.difficulty] ?? 0.06,
      lead, kop, rivalKop, pilot: who(mates, 'aantrekker'), meSprint: 1, breakers: breakers.length ? breakers : rivals.slice(0, 1), brk: 0,
      helper: who(mates, 'bidonhaler'), ctl: who(mates, 'controleur'), climber: who(rivals, 'klimmer'), helping: false, bidon: false, atk: 0, atkSaid: false, dropped: false, i: -1, b: null, finale: false,
      workT: 0, bandT: 0, keyT: 0, keyIn: 0, momT: 0, momIn: 0, kopSprint: 1, score: null, result: null };
  }
  _ktStep(dt) {
    const kt = this.kt, me = this.me, ftp = Math.max(80, this.profile.ftp), p = wkAt(this.wk, this.time - this.t0 + this.wkOffset);
    const tg = p.done ? null : targetW(this.wk, p.b, p.tIn, ftp);
    kt.f = tg != null ? tg / ftp : 0.6;
    kt.Pr.v = stepSpeed(kt.Pr, REF_FTP * kt.f, this.track.segAt(kt.P).grade, dt);
    kt.P += kt.Pr.v * dt; kt.vP = kt.Pr.v;
    const b = p.done ? null : p.b, nb = this.wk.blocks[p.i + 1];
    if (p.i !== kt.i) { this._ktMoment(kt.b, b); if (!b || !kt.b || b.m !== kt.b.m) { kt.momT = 0; kt.momIn = 0; kt.atkSaid = false; kt.drop0 = kt.dropped; } kt.i = p.i; kt.b = b; }
    kt.finale = !!b && (b.m === 'aanloop' || b.m === 'sprint');
    // >0: je rijdt achter het peloton
    kt.gap = kt.P - me.dist;
    // Vlucht: in de laatste 90 s vóór de jacht rijden er twee van de andere ploeg weg; in de jacht haalt de groep ze terug
    // (binnen driekwart van het blok, zodat ze aan het eind echt terug zijn).
    const brk = b?.m === 'jacht' ? KT_BREAK * clamp(1 - p.tIn / (b.dur * 0.75), 0, 1) : nb?.m === 'jacht' ? KT_BREAK * clamp(1 - p.left / 90, 0, 1) : 0;
    if (brk > 0 && kt.brk === 0 && nb?.m === 'jacht') this._ktSay('breakGo');
    kt.brk = brk;
    // Klimmer van de andere ploeg: valt aan na 15% van de klim, houdt het gat tot 60% en is aan de top weer terug.
    const x = b?.m === 'klim' && kt.climber ? p.tIn / b.dur : -1;
    kt.atk = x < 0.15 ? 0 : KT_ATTACK * (x < 0.45 ? (x - 0.15) / 0.3 : x < 0.6 ? 1 : clamp(1 - (x - 0.6) / 0.3, 0, 1));
    if (kt.atk > 0 && !kt.atkSaid) { kt.atkSaid = true; if (!kt.dropped && !me.finished) this._ktSay('klimAttack'); }
    if (me.finished) return;
    // los of weer aangesloten, met speling zodat het niet heen en weer springt; de bidonhaler komt je halen
    const h = kt.helper && !kt.helper.finished && !kt.finale ? kt.helper : null;
    if (!kt.dropped && kt.gap > KT_LOST) { kt.dropped = true; kt.helping = !!h; kt.bidon = false; this._ktSay(h ? 'lostHelp' : 'lost'); }
    else if (kt.dropped && kt.gap < KT_BACK) { kt.dropped = false; this._ktSay(kt.helping && Math.abs(kt.helper.dist - me.dist) < 20 ? 'backHelp' : 'back'); kt.helping = false; }
    if (kt.finale) kt.helping = false;
    // bij je aangekomen: een bidon (turbo), als je nog niets hebt
    if (kt.helping && !kt.bidon && Math.abs(kt.helper.dist - me.dist) < 8) { kt.bidon = true; if (!me.item) { me.item = 'turbo'; this.emit('sfx', 'box'); } }
    // werk voor de finale: tijd in je doelband, en bij de groep op de sleutelmomenten
    if (b && tg != null && b.kind !== 'warm' && b.kind !== 'cool') {
      kt.workT += dt; if (Math.abs(me.power / tg - 1) <= kt.band) kt.bandT += dt;
      if (KT_KEY.includes(b.m)) { kt.keyT += dt; if (kt.gap < KT_BACK) kt.keyIn += dt; }
      kt.momT += dt; if (kt.gap < KT_BACK) kt.momIn += dt;
    }
  }
  // Wissel van blok: hoe ging het vorige moment, en bij de sprint: hoe sterk is je kopman dankzij jou.
  _ktMoment(prev, next) {
    const kt = this.kt, me = this.me;
    if (next?.m === 'sprint') {
      kt.score = 0.6 * (kt.workT ? kt.bandT / kt.workT : 0) + 0.4 * (kt.keyT ? kt.keyIn / kt.keyT : 1);
      const lead = !kt.dropped && kt.kop && me.dist > kt.kop.dist && me.dist - kt.kop.dist < 15 ? 0.02 : 0;
      kt.kopSprint = 0.92 + 0.16 * kt.score + lead;
      // jij als kopman: wat je bespaarde door je werk goed te doen, plus een goede lead-out (aantrekker vlak voor je)
      const out = !kt.dropped && kt.pilot && kt.pilot.dist > me.dist && kt.pilot.dist - me.dist < 15 ? 0.02 : 0;
      kt.meSprint = 0.92 + 0.16 * kt.score + out;
    }
    if (!prev || me.finished || (next && next.m === prev.m)) return;
    const ok = kt.momT > 0 && kt.momIn / kt.momT > 0.8 && !kt.dropped;
    if (prev.m === 'jacht') this._ktSay(kt.dropped ? 'caughtNoMe' : prev.self ? 'caughtSelf' : 'caught');
    else if (prev.m === 'waaier') this._ktSay(ok ? 'waaierOk' : 'waaierBad');
    // hing je al achter toen het begon, dan zei de ploegleider dat al (alt-bericht); niet nog eens
    else if (prev.m === 'kassei' && !kt.drop0) this._ktSay(ok ? 'kasseiOk' : 'kasseiBad');
    else if (prev.m === 'klim' && !kt.drop0) this._ktSay(ok ? 'klimOk' : 'klimBad');
  }
  _ktSay(key) { const t = this.koers.radio?.[key]; if (t) this.emit('radio', t); }
  // Jouw snelheid t.o.v. het peloton: in je doelband rijd je mee; eronder verlies je terrein.
  _ktMe() {
    const kt = this.kt, me = this.me, tg = this._wkTarget();
    if (me.finished) return null;
    const c = tg ? me.power / tg : 1, b = kt.band;
    let f;
    if (c < 1 - b) f = c + b;
    // aanloop: in je band schuif je naar voren (4 m voor het peloton) om de sprint aan te trekken
    // (als kopman: 2 m voor het peloton, in het wiel van je aantrekker)
    else if (kt.b?.m === 'aanloop' && !kt.dropped) f = 1 + clamp(((kt.lead ? 2 : 4) + kt.gap) * 0.004, -0.03, 0.04) + clamp((c - 1) * 0.5, 0, 0.1);
    // sprint: harder loont; als kopman telt ook je werk eerder in de koers (meSprint, zie _ktMoment)
    else if (kt.finale) f = (kt.lead && kt.b?.m === 'sprint' ? kt.meSprint : 1) + clamp((c - 1) * 0.5, 0, 0.1);
    else {
      // in het wiel van de bidonhaler kom je sneller terug
      const d = kt.helping ? kt.helper.dist - me.dist : -99, tow = d > -2 && d < 12;
      const calm = !KT_KEY.includes(kt.b?.m), back = calm ? clamp(0.01 + kt.gap * 0.0003, 0, 0.08) + (tow ? 0.01 : 0) : clamp(kt.gap * 0.0015, 0, tow ? 0.05 : 0.025);
      f = 1 + (kt.gap > 3 ? Math.max(back, c > 1 + b / 2 ? Math.min(0.06, (c - 1 - b / 2) * 0.5) : 0) : 0);
    }
    // Finale: harder rijden loont. Daarvoor: in je band schuif je vanzelf weer aan (een kwak of de berm kost je de groep
    // niet). Gelost kom je in een rustig stuk (vlak, afdaling) terug, op een sleutelmoment amper; met wat extra gaat het
    // sneller. Voor de groep uit wegrijden kan niet.
    if (!kt.finale) f *= 1 - clamp((-kt.gap - KT_FRONT) / 30, 0, 0.25);
    return f;
  }
  _ktBot(r) {
    const kt = this.kt, me = this.me, ai = r.ai, b = kt.b, mate = this.mate(r, me), withMe = !kt.dropped && !me.finished;
    if (b?.m === 'sprint') return clamp(ai.sprint * (r === kt.kop ? kt.kopSprint : 1), 0.8, 1.25);
    let anchor = kt.P + (ai.slot || 0), cap = 0.12;
    // bidonhaler: zakt terug naar jou en rijdt vlak voor je uit
    if (r === kt.helper && kt.helping) return 1 + clamp((me.dist + 4 - r.dist) / 25, -0.2, 0.2);
    if (kt.brk > 0 && kt.breakers.includes(r)) { anchor += kt.brk; cap = 0.2; }
    if (r === kt.climber && kt.atk > 0) { anchor += kt.atk; cap = 0.2; }
    // controleur: op kop van de groep in de jacht (behalve als jij het zelf moet doen)
    if (r === kt.ctl && b?.m === 'jacht' && !b.self) anchor = kt.P + 6;
    // jij als kopman: je ploeg rijdt vóór je in de waaier en op de kasseien; je aantrekker zet je af in de aanloop
    if (kt.lead && mate && withMe && ['waaier', 'kassei'].includes(b?.m)) anchor = me.dist + 2.5 + 2 * (ai.mi || 0);
    if (kt.lead && r === kt.pilot && withMe && b?.m === 'aanloop') return 1 + clamp((me.dist + 3 - r.dist) / 25, -0.2, 0.2);
    // waaier: de andere ploeg trekt vooraan door; je kopman zit in jouw wiel (ook op de kasseien en in de aanloop)
    if (b?.m === 'waaier' && !mate) anchor += 5;
    if (r === kt.kop && withMe && ['waaier', 'kassei'].includes(b?.m)) anchor = me.dist - 2.5;
    // aanloop: jij zet je kopman af; zit je bij de groep, dan breng je de kopman vooraan (voor die van Lava)
    else if (r === kt.kop && withMe && b?.m === 'aanloop') anchor = Math.max(me.dist - 2.5, kt.P + 2);
    else if (b?.m === 'aanloop') anchor = r === kt.rivalKop ? kt.P + 1 : kt.P + (ai.slot || 0) * 0.5;
    return 1 + clamp((anchor - r.dist) / 25, -cap, cap) + 0.006 * Math.sin(this.time * 0.3 + ai.ph);
  }
  _ktSpeed(r, dt, pull) {
    const e = r.fx, kt = this.kt;
    let f = r.kt * (r.draft ? 1.015 : 1) * (e.boost > 0 ? 1.2 : 1) * (pull ? 1.08 : 1) * (e.bump > 0 ? 0.85 : 1) * (e.kwak > 0 ? 0.9 : 1) * (e.spin > 0 ? 0.6 : 1);
    // blitzjes: jouw voordeel in de sprint
    if (kt.finale && !r.ai) f *= 1 + 0.005 * Math.min(10, r.bolts || 0);
    return r.v + (kt.vP * f - r.v) * Math.min(1, dt * 1.5);
  }
  // Na de finish: wie won er (jij, je kopman, je ploeg) en wat zegt de ploegleider.
  _ktResult() {
    const kt = this.kt;
    if (kt.result || !this.me.finished) return;
    const w = this.riders.filter((r) => r.finished).sort((a, b) => a.finishTime - b.finishTime)[0];
    const tt = this.teams ? this.teamStandings() : null;
    const res = kt.result = { winner: w?.name, meWon: w === this.me, kopWon: !!kt.kop && w === kt.kop, teamWon: !!tt && tt.length > 1 && tt[0].id === this.me.team,
      band: kt.workT ? kt.bandT / kt.workT : 0, key: kt.keyT ? kt.keyIn / kt.keyT : 1, score: kt.score ?? 0, kop: kt.kop?.name || null };
    const R = this.koers.radio?.win;
    // kopman wint zonder dat jij hielp (gelost, weinig werk): dan geen "dankzij jou"
    // verloren terwijl je goed werkte: dat kan in de koers ook (lostGood, met de naam van de winnaar)
    const good = R && (res.score >= 0.8 ? R.lostGood?.replace('{wie}', (w?.name || '').split(' ').pop()) : null);
    if (R) this.emit('radio', res.meWon ? R.me : res.kopWon ? (res.score >= 0.7 ? R.kop : R.kopSolo) : res.teamWon ? R.team : good || R.lost);
  }

  // Workout: het geplande doel (watt, zonder ±5%) op dit moment, of null bij vrij rijden / na afloop.
  _wkTarget() {
    const p = wkAt(this.wk, this.time - this.t0 + this.wkOffset);
    return p.done ? null : targetW(this.wk, p.b, p.tIn, Math.max(80, this.profile.ftp));
  }
  // Workout-game: aan het eind van het laatste zware blok is de race voorbij. Wie dan achter de koploper rijdt,
  // krijgt het tijdsverschil dat hij op dat moment nodig zou hebben om bij hem te komen (zoals in een etappe).
  _wkClassify() {
    const T = this.wkFinish, lead = Math.max(...this.riders.map((r) => r.dist));
    const vref = Math.max(1, lead / Math.max(1, this.time - this.t0));
    for (const r of this.riders) {
      if (r.finished || !this.local(r)) continue;
      r.finished = true; r.finishDist = r.dist;
      r.finishTime = T + (lead - r.dist) / vref + (r.penalty || 0);
      this.room?.send({ t: 'fin', id: r.id, time: r.finishTime });
      if (r !== this.me) this.say(`🏁 ${r.name}`);
    }
    this.rank();
    if (this.kt) this._ktResult();
    if (this.me.finished && this.state !== 'done') { this.state = 'done'; this.emit('finish'); }
  }

  // ---------- netwerk ----------
  _remote(r, dt) {
    if (r.elbow > 0) r.elbow -= dt;
    if (r.kwakSafe > 0) r.kwakSafe -= dt;
    for (const k of ['scooter', 'tow']) if (r.fx[k] > 0) r.fx[k] = Math.max(0, r.fx[k] - dt);
    const n = r.net;
    if (!n) return;
    n.age += dt;
    r.stale = n.age > 2.5; // al een tijd niets van deze speler gehoord (verbinding of tab): tonen als vaag
    const target = n.d + n.v * Math.min(n.age, 1);
    if (Math.abs(target - r.dist) > 150) r.dist = target; // andere etappe of teleport: niet schuiven maar springen
    else r.dist = lerp(r.dist + n.v * dt, target, Math.min(1, dt * 6));
    r.x = lerp(r.x, n.x, Math.min(1, dt * 8));
    r.v = n.v;
  }

  _net(dt) {
    if (!this.room) return;
    if (!this.isHost && (this.syncAt -= dt) <= 0) { this.syncAt = SYNC_EVERY; this.room.send({ t: 'tq', id: this.me.id, c: performance.now() }); } // klokmeting
    this.netAt -= dt;
    if (this.netAt > 0) return;
    this.netAt = 0.1;
    const a = [];
    for (const r of this.riders) {
      if (!this.local(r)) continue;
      a.push([r.id, Math.round((r.dist + this.distOffset) * 10) / 10, Math.round(r.x * 100) / 100, Math.round(r.v * 10) / 10, Math.round(r.power), r.mask, r.bolts, Math.round(r.cadence)]);
    }
    this.room.send({ t: 'st', a });
  }

  onNet(msg) {
    switch (msg.t) {
      case 'tq': // een client vraagt de klok: de host antwoordt met zijn wedstrijdtijd
        if (this.isHost && typeof msg.c === 'number') this.room?.send({ t: 'ta', to: msg.id, c: msg.c, ht: this.rt });
        break;
      case 'ta': { // antwoord van de host: offset bijwerken; tijdens het aftellen meteen gelijkzetten (iedereen start tegelijk)
        if (this.isHost || msg.to !== this.me.id || typeof msg.c !== 'number' || typeof msg.ht !== 'number') break;
        const off = this.sync.sample(msg.ht, (performance.now() - msg.c) / 1000, this.rt);
        if (off == null) break;
        if (this.state === 'countdown') { this.countdown = Math.max(0.05, this.countdown - off); this.sync.offset = 0; this.tOff = 0; }
        else this.tOff = off;
        break;
      }
      case 'st':
        for (const [id, gd, x, v, p, mask, bolts, cad] of msg.a) {
          const r = this.byId(id), d = gd - this.distOffset;
          if (!r || this.local(r)) continue;
          if (!r.net) { r.dist = d; r.x = x; }
          r.net = { d, x, v, age: 0 };
          r.power = p; r.mask = mask; r.bolts = bolts; r.cadence = cad;
        }
        break;
      case 'use': {
        const r = this.byId(msg.id);
        if (!r) break;
        if (msg.h) {
          const h = msg.h;
          const okType = h.type == null || h.type === 'glue' || h.type === 'wall' || h.type === 'tacks';
          if (okType && typeof h.d === 'number' && typeof h.x === 'number' && (h.st | 0) === (this.stageIdx | 0))
            this.hazards.push({ ...h, life: Math.min(45, +h.life || 45), age: 0, hitBy: [] });
        } else if (msg.item === 'scooter') { r.fx.scooter = 8; r.scooterX = clamp(+msg.sx || 0, -0.8, 0.8); r.scooterFor = this.byId(msg.sf) ? msg.sf : r.id; }
        else if (msg.item === 'bottle') { r.fx.tow = 4; r.towSide = msg.side > 0 ? 1 : -1; }
        else if (msg.item === 'rocket' && msg.to) {
          this.rockets.push({ from: r.id, to: msg.to, d: r.dist + 1, x: r.x, age: 0 });
          if (msg.to === this.me.id) this.emit('banner', { text: '🚀 VUURPIJL OP KOMST!', color: '#ff3b3b' });
        } else if (msg.item === 'storm') this._storm(r);
        break;
      }
      case 'pick': {
        const id = msg.o;
        if ((msg.st | 0) !== (this.stageIdx | 0) || !Number.isInteger(id) || id < 0 || id >= this.objCool.length) break;
        const cool = this.ttt ? (this.teams?.some((t) => t.id === msg.tm) ? this.coolFor({ team: msg.tm }) : this.teamById.has(msg.tm) ? this.coolFor({ id: msg.tm }) : null) : this.objCool;
        if (!cool) break;
        // De host wijst een box toe: pakken twee spelers hem bijna tegelijk (binnen 0,6 s), dan krijgt alleen de eerste hem.
        const key = (this.ttt ? msg.tm : '') + '|' + id, now = this.time;
        if (this.isHost && msg.from && this.claims.get(key)?.by !== msg.from && now - (this.claims.get(key)?.at ?? -9) < 0.6) { this.room?.send({ t: 'nopick', to: msg.from, o: id, st: msg.st }); break; }
        if (this.isHost) this.claims.set(key, { by: msg.from || this.me.id, at: now });
        cool[id] = Math.max(cool[id], this.time + Math.min(20, Math.max(0, +msg.c || 0)));
        break;
      }
      case 'nopick': { // de host gaf de box aan iemand anders: mijn itemroulette vervalt (als ik nog niets had)
        if (msg.to !== this.me.id || (msg.st | 0) !== (this.stageIdx | 0)) break;
        if (this.me.roulette > 0 && !this.me.item) this.me.roulette = 0;
        break;
      }
      case 'kom':
      case 'cass': {
        if (typeof msg.key !== 'string' || msg.key.length > 60 || typeof msg.time !== 'number' || !(msg.time > 1) || !this.byId(msg.id)) break;
        if (msg.t === 'kom') this._claimKom(msg.key, msg.id, msg.time, String(msg.zone || 'klim').slice(0, 30));
        else this._claimCass(msg.key, msg.id, msg.time, String(msg.zone || 'kasseien').slice(0, 30));
        break;
      }
      case 'jury': {
        const r = this.byId(msg.id);
        if (!r || this.local(r) || typeof msg.secs !== 'number' || !(msg.secs > 0 && msg.secs <= 10)) break;
        if (!JURY[msg.why]) break;
        r.penalty = (r.penalty || 0) + msg.secs;
        this._juryFx(r, msg.secs, msg.why, typeof msg.vic === 'string' ? msg.vic.slice(0, 30) : null);
        break;
      }
      case 'sprint': {
        if (typeof msg.key !== 'string' || msg.key.length > 60 || typeof msg.at !== 'number' || !this.byId(msg.id)) break;
        this._claimSprint(msg.key, msg.id, msg.at, String(msg.zone || 'sprint').slice(0, 30));
        break;
      }
      case 'hazgone': this.hazards = this.hazards.filter((h) => h.id !== msg.hid); break;
      case 'hit': { const r = this.byId(msg.id); if (r) this._hitFx(r, msg.kind, msg.by, msg.blocked, msg.lost); break; }
      case 'kwak': { const r = this.byId(msg.to); if (r && this.local(r) && !(r.kwakSafe > 0) && !r.finished) this.hit(r, 'kwak', msg.id, msg.dir > 0 ? 1 : -1); break; }
      case 'fin': {
        const r = this.byId(msg.id);
        if (r && !r.finished) { r.finished = true; r.finishTime = msg.time; this.say(`🏁 ${r.name}`); }
        break;
      }
      case 'bump': { // een ploeggenoot stuurde zijn achterwiel in mijn voorwiel
        const by = this.byId(msg.by);
        if (msg.to === this.me.id && by && this.mate(this.me, by) && !(this.me.bumpCd > 0) && !this.me.finished) this._bump(this.me, by, 'cut');
        break;
      }
      case 'elbow': { const r = this.byId(msg.id); if (r && !(r.elbow > 0)) { r.elbow = ELBOW_SECS; this._elbowFx(r); } break; }
      case 'left': {
        const r = this.byId(msg.id);
        if (r && r.finished) { r.left = true; break; } // al binnen: blijft gewoon in de uitslag
        if (r) { this.riders = this.riders.filter((o) => o !== r); (this.gone ||= []).push(r); this.say(`${r.name} is weg`); this.rank(); }
        break;
      }
    }
  }

  results() {
    this.rank();
    const row = (r) => ({ id: r.id, name: r.name, color: r.color, team: r.team, bib: r.bib, rank: r.rank, time: r.finishTime, penalty: r.penalty || 0, pens: r.pens || [],
      raw: r.finished ? r.finishTime - (r.penalty || 0) : null, finished: r.finished, me: r === this.me, kind: r.kind });
    return [...this.order.map(row), ...(this.gone || []).map((r) => ({ ...row(r), rank: null, dnf: true }))];
  }

  // Ploegenklassement: alle renners van een ploeg opgeteld (incl. tijdstraffen); in de ploegentijdrit de tijd van de laatste renner.
  // Wie nog rijdt telt mee met een geschatte eindtijd (resterende afstand tegen het gemiddelde tempo van het veld);
  // wie is uitgevallen krijgt de tijd van de laatste renner + 30 s. Geeft [{ id, name, color, total, gap, done, riders }].
  teamStandings() {
    if (!this.teams) return null;
    const el = Math.max(1, this.time - this.t0), act = this.riders.filter((r) => !r.finished);
    const vref = Math.max(5, act.length ? act.reduce((a, r) => a + Math.max(0, r.dist), 0) / act.length / el : 8);
    const est = (r) => (r.finished ? r.finishTime : this.time + Math.max(0, this.total - r.dist) / vref + (r.penalty || 0));
    const all = this.riders.map((r) => [r, est(r)]);
    const worst = all.reduce((m, [, t]) => Math.max(m, t), 0) + TEAM_DNF;
    for (const g of this.gone || []) all.push([g, g.finished ? g.finishTime : worst]);
    const rows = this.teams.map((t) => {
      const mem = all.filter(([r]) => r.team === t.id);
      return { id: t.id, name: t.name, color: t.color, total: this.ttt ? Math.max(...mem.map(([, x]) => x)) : mem.reduce((a, [, x]) => a + x, 0) /* tijdrit: de laatste renner telt */, done: mem.every(([r]) => r.finished || (this.gone || []).includes(r)),
        riders: mem.map(([r, x]) => ({ id: r.id, name: r.name, bib: r.bib, time: x, finished: r.finished, dnf: (this.gone || []).includes(r) && !r.finished })) };
    }).filter((t) => t.riders.length).sort((a, b) => a.total - b.total);
    rows.forEach((t) => { t.gap = t.total - rows[0].total; });
    return rows;
  }

  // Segmentwinnaars en eindtruien voor de uitslag.
  // Sprints: wie een sprint het vaakst won. Klimmen en kasseien: de snelste tijd per strook.
  // Eindtrui: de meeste segmentzeges; bij gelijke stand de laatste sprintzege, of de kleinste opgetelde tijd.
  classification() {
    const name = (id) => this.byId(id)?.name || (this.gone || []).find((g) => g.id === id)?.name || '?';
    const segs = [], green = {}, kom = {}, cass = {};
    const bySprint = {};
    for (const [key, w] of Object.entries(this.sprintWins || {})) {
      const z = key.split('|').slice(0, 2).join('|');
      const s = (bySprint[z] ||= { type: 'sprint', zone: w.zone || 'Sprint', wins: {} });
      s.wins[w.id] = (s.wins[w.id] || 0) + 1;
      (s.last ||= {})[w.id] = Math.max(s.last[w.id] || 0, w.at || 0);
      const g = (green[w.id] ||= { n: 0, last: 0 }); g.n++; g.last = Math.max(g.last, w.at || 0);
    }
    for (const s of Object.values(bySprint)) {
      const [id, n] = Object.entries(s.wins).sort((a, b) => b[1] - a[1] || s.last[b[0]] - s.last[a[0]])[0]; // gelijk: de laatste winnaar
      segs.push({ type: 'sprint', zone: s.zone, id, name: name(id), wins: n });
    }
    for (const [type, best, tally] of [['climb', this.komBest, kom], ['cobble', this.cassBest, cass]]) {
      for (const b of Object.values(best || {})) {
        segs.push({ type, zone: b.zone || (type === 'climb' ? 'Klim' : 'Kasseien'), id: b.id, name: name(b.id), t: b.t });
        const k = (tally[b.id] ||= { n: 0, sum: 0 }); k.n++; k.sum += b.t;
      }
    }
    const top = (tally, tie) => { const e = Object.entries(tally).sort((a, b) => b[1].n - a[1].n || tie(a[1], b[1]))[0]; return e ? { id: e[0], name: name(e[0]), n: e[1].n } : null; };
    return {
      segs,
      green: top(green, (a, b) => b.last - a.last),
      kom: top(kom, (a, b) => a.sum - b.sum),
      cass: top(cass, (a, b) => a.sum - b.sum),
    };
  }
}

export { FX };
