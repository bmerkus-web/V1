// Watt Blitz – menu's, HUD en de hoofdlus.
import { TRACK_DEFS, getTrack, registerTrack } from './track.js';
import { hoogteprofiel } from './hoogteprofiel.js';
import { JUMP_V } from './cx.js';
import { Race, ITEMS, BOT_NAMES, juryWhat, raceKind } from './game.js';
import { Renderer } from './render.js';
import { Trainer, Sterzo, HeartRate, ZwiftPad, bleSupported, errText } from './ble.js';
import { readPower } from './power.js';
import { simBudget, screenHold, SOLO_GAP } from './clock.js';
import { GyroSteer } from './gyro.js';
import { RemoteHost, RemoteCtl, isPhone } from './remote.js';
import { input, bindTouch } from './input.js';
import { audio, CHANNELS, channelOf } from './audio.js';
import { renderProfile } from './profilepage.js';
import { addFtpLog } from './profile.js';
import { ensureSync, addStats, groupTotals, payload as syncPayload, merge as syncMerge, linked } from './sync.js';
import { store, save, saveLater, flushSave, COLORS, getTime, getGhost, levelOf, titleOf, assistOn } from './storage.js';
import { Room, makeCode, openLink } from './net.js';
import { $, esc, clock } from './dom.js';
import { initWorkoutPick } from './workoutpick.js';
import { initKoersPick } from './koerspick.js';
import { botLimit } from './koers.js';
import { changedFiles, fingerprint, shouldReload } from './update.js';
import { riderShow } from './riderart.js';
import { ED, DEMO, LIMITS, boardsOf, trackOpen } from './edition.js';
import { addLogoBoard, addTextBoard, setKit } from './sprites.js';
import { canCount, ownDevice, initCount, count, slug, rideKind, rideTracks, needsWhy, browserName, sendFeedback } from './feedback.js';
import { initRecords } from './records.js';
import { shareMsg, share } from './share.js';
import { fmtTime, fmtDelta, clamp, mod } from './util.js';
import { effWatt, planStats, suggestPlan } from './vrijerit.js';
import { fmtGap, timeCells, recordBadges } from './uitslag.js';
import { devPill } from './devpill.js';
import { firstSteps, nextStep, firstRide, FIRST_RIDE, koppelUrl, TRY_CHECKS, trySteer, tryDone } from './eerste.js';
import { buildTcx, tcxFilename } from './export.js';
import { grab, compose } from './shot.js';
import { GEARS, getGear, shift, gearOffset } from './gears.js';
import { boardKeys, boardRows, mergeEntry, entriesToShare } from './board.js';
import { bestEfforts, addRide, estimate, improved, rampGaveUp, rampResult, RAMP_WARM } from './ftp.js';
import { BUILTIN, parseWorkout, loadWorkouts, saveWorkouts, at as wkAt, targetW, blockName, blockFrac, zoneColor, cueAt, metrics, plannedTss, raceEnd } from './workout.js';

// Alleen naar de pagina schrijven als er echt iets verandert: elke schrijfactie kost de browser
// een nieuwe opmaakronde, en de HUD wordt elk beeld bijgewerkt (zwaar voor oude tablets).
const setText = (el, v) => { v = String(v); if (el._v !== v) { el._v = v; el.textContent = v; } };
const setHTML = (el, v) => { if (el._v !== v) { el._v = v; el.innerHTML = v; } };
const P = store.profile;
ensureSync(store, navigator.userAgent, navigator.maxTouchPoints); // je apparaten samen: zie sync.js
const trainer = new Trainer();
const sterzo = new Sterzo();
const hrm = new HeartRate();
const pads = []; // gekoppelde Zwift-knoppen
const HOSTED = !!window.claude?.use; // draait als Claude-artifact
// Spoor voor foutzoeken (alleen met ?debug=1, zie js/fouten.js).
const mark = (what) => globalThis.WBFout?.mark(what);
const renderer = new Renderer($('game'));
// Anonieme telling (zie feedback.js); een editie en de demo tellen apart.
let opslag = null;
try { opslag = localStorage; } catch {}
const eigen = ownDevice(location.search, opslag);
initCount(canCount(location, navigator, HOSTED, eigen.uit), ED ? '/' + ED.id : DEMO ? '/demo' : '');
// Speciale editie (zie edition.js): logo op de borden, eigen titel en badge, vergrendelde onderdelen.
if (ED) {
  for (const b of boardsOf(ED)) { if (b.text) addTextBoard(b.key, b.text, b.bg, b.fg); else addLogoBoard(b.key, b.src, b.bg); }
  setKit(ED.kit);
  document.body.classList.add('ed', 'ed-' + ED.id);
  document.title = 'Watt Blitz × ' + ED.name;
  for (const el of document.querySelectorAll('.ed-badge')) { el.classList.remove('hidden'); const im = el.querySelector('img'); im.src = ED.logo; im.alt = ED.name; }
  document.querySelector('.wl-tag').textContent = `${ED.name.toUpperCase()} · ${ED.tag}`;
}
let race = null, room = null, paused = false, lastCfg = null, resultsTimer = null, rerenderResults = null, lobbyReady = false;
const WARM_SECS = +new URLSearchParams(location.search).get('warm') || 420; // 7 minuten in- en uitrijden
const T = (store.training ||= { plan: [{ track: 'polder', laps: 1 }, { track: 'vulkaan', laps: 1 }, { track: 'kosmo', laps: 1 }], warm: true, cool: true });
if (LIMITS) { T.plan = T.plan.filter((s) => trackOpen(LIMITS, s.track)); if (!T.plan.length) T.plan = LIMITS.tracks.map((track) => ({ track, laps: 1 })); }
const sel = { track: 'polder', laps: 2, botsOn: true, bots: 5, diff: 'normaal', fair: P.fair, rubber: false, mode: 'race', plan: T.plan, warm: T.warm, cool: T.cool };
let training = null; // lopende training: { stages, idx, courseLen, gone }
// De lopende toestand, voor de uitgesplitste modules (die kunnen `race = …` van hier niet zien).
const S = { get race() { return race; }, get room() { return room; }, get wk() { return wk; }, get training() { return training; }, get paused() { return paused; }, get lastCfg() { return lastCfg; }, get resultsTimer() { return resultsTimer; }, get rerenderResults() { return rerenderResults; }, get lobbyReady() { return lobbyReady; } };
// Functies uit de uitgesplitste modules (workoutpick.js, records.js); ingevuld bij 'Start' onderaan.
const M = {};
const allWorkouts = (...a) => M.allWorkouts(...a), drawWorkout = (...a) => M.drawWorkout(...a), pushSettings = (...a) => M.pushSettings(...a), renderWorkouts = (...a) => M.renderWorkouts(...a);
const renderKoers = (...a) => M.renderKoers(...a);
const renderBoard = (...a) => M.renderBoard(...a), renderRecords = (...a) => M.renderRecords(...a), saveTeamRecords = (...a) => M.saveTeamRecords(...a), shareBoard = (...a) => M.shareBoard(...a);
// Workouts: ingebouwd + zelf geïmporteerd. wk = de lopende workout.
// Ploegen (alleen bij een race): '0' = uit, of 'NxM' = N ploegen van M renners. Lege plekken worden bots.
const TEAM_DEFS = [{ name: 'Neon', color: '#ff3fa4' }, { name: 'Bliksem', color: '#22d3ff' }, { name: 'Lava', color: '#ff8a1c' }, { name: 'Kosmos', color: '#9b5cff' }];
Object.assign(sel, { teams: store.teams || '0', teamOf: {}, teamNames: store.teamNames || TEAM_DEFS.map((t) => t.name), ttt: !!store.ttt, tttItems: store.tttItems || 'off', jury: store.jury !== false });
Object.assign(sel, { wkLen: store.wkLen || 0, wkFoc: store.wkFoc || null, wk: store.wkSel || 'b-kennis', erg: store.wkErg ?? true, wkMode: store.wkMode || (store.wkZen ? 'zen' : 'ride'), wkObj: null });
// Is er deze sessie al een modus gekozen? Zo niet, dan toont het keuzescherm eerst alleen de vier modi.
let modeChosen = false;
// Stuurhulp van een gast in een vriendenrit (alleen als de organisator hem aanzet): standaard aan.
let joinAssist = true;
Object.assign(sel, { kt: store.kt || 'mix', ktLen: store.ktLen || 45, ktFoc: store.ktFoc || null, ktStep: 'pick', step: 'pick' });
let rideNow = null; // de rit van nu, voor de anonieme telling: { kind, src, room, ended }
let wk = null; // { w, bias, erg, log: [{t,p,tgt,hr,cad}], sec, bi, p3, chartAt }

// ---------- hulpjes ----------
// Kleine groene trui (strepen + bliksem) voor meldingen en het lijstje rechtsboven.
const JERSEY_SVG = '<svg class="jersey" viewBox="0 0 32 28" aria-hidden="true"><defs><clipPath id="jc"><path d="M10 1l-9 6 4 7 4-3v16h14V11l4 3 4-7-9-6c-1 3-3 4-6 4s-5-1-6-4z"/></clipPath></defs><g clip-path="url(#jc)"><rect width="32" height="28" fill="#15a34a"/><rect x="6" width="3.5" height="28" fill="#7cf0a6"/><rect x="13" width="3.5" height="28" fill="#7cf0a6"/><rect x="20" width="3.5" height="28" fill="#7cf0a6"/><path d="M18 8l-6 9h4l-2 8 7-10h-4l2-7z" fill="#ffe26b" stroke="#0b3d1f" stroke-width=".8"/></g><path d="M10 1l-9 6 4 7 4-3v16h14V11l4 3 4-7-9-6c-1 3-3 4-6 4s-5-1-6-4z" fill="none" stroke="#0b3d1f" stroke-width="1"/></svg>';
const POLKA_SVG = '<svg class="jersey" viewBox="0 0 32 28" aria-hidden="true"><defs><clipPath id="pc"><path d="M10 1l-9 6 4 7 4-3v16h14V11l4 3 4-7-9-6c-1 3-3 4-6 4s-5-1-6-4z"/></clipPath></defs><g clip-path="url(#pc)"><rect width="32" height="28" fill="#fbfbff"/><g fill="#e8262c"><circle cx="5" cy="9" r="1.8"/><circle cx="11" cy="6" r="1.8"/><circle cx="21" cy="6" r="1.8"/><circle cx="27" cy="9" r="1.8"/><circle cx="11" cy="14" r="1.8"/><circle cx="22" cy="13" r="1.8"/><circle cx="11" cy="22" r="1.8"/><circle cx="21" cy="21" r="1.8"/></g><path d="M18 8l-6 9h4l-2 8 7-10h-4l2-7z" fill="#ffd166" stroke="#7a0f12" stroke-width=".8"/></g><path d="M10 1l-9 6 4 7 4-3v16h14V11l4 3 4-7-9-6c-1 3-3 4-6 4s-5-1-6-4z" fill="none" stroke="#7a0f12" stroke-width="1"/></svg>';
const CASS_SVG = '<svg class="jersey" viewBox="0 0 32 28" aria-hidden="true"><path d="M5 9l4-5h14l4 5v12l-4 4H9l-4-4z" fill="#ffc93c" stroke="#7a5a10" stroke-width="1.4"/><path d="M9 7h9l-2 4H8z" fill="#fff2b0"/><path d="M12 25l1-6 6-2 4 4" fill="none" stroke="#c98a12" stroke-width="1.2"/></svg>';
const ICONS = { jersey: JERSEY_SVG, polka: POLKA_SVG, cass: CASS_SVG };

// Renners uit het spel in de menu's: drie in V-formatie op het welkomstscherm (jij voorop), en jouw renner bij het kiezen.
const otherCols = () => COLORS.filter((c) => c !== P.color);
const wlShow = riderShow($('wl-riders'), (W, H) => [{ x: W / 2, y: H * 0.74, u: H * 0.17, color: P.color },
  { x: W / 2 - H * 0.2, y: H * 0.88, u: H * 0.19, color: otherCols()[0] }, { x: W / 2 + H * 0.2, y: H * 0.88, u: H * 0.19, color: otherCols()[1] }]); // vlak achter je, in je slipstream
const pShow = riderShow($('p-rider'), (W, H) => [{ x: W / 2, y: H * 0.95, u: H * 0.47, color: P.color }]);
function show(name) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== 's-' + name);
  $('ui').scrollTop = 0;
  count(slug(name), name);
  if (name === 'home') renderHome();
  if (name === 'welcome') wlShow.start();
  if (name === 'profile') { $('pf-edit').appendChild(document.querySelector('.rider-card')); fillRider(); pShow.start(); renderProfile(); } // profiel = je gegevens aanpassen + alles over je renner
  if (name === 'records') renderRecords();
  if (name === 'board') renderBoard();
}
let toastT = null;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('toast').classList.add('hidden'), 4000);
}
// Bevestiging na ?tel=uit of ?tel=aan
if (eigen.gewijzigd) setTimeout(() => toast(eigen.uit ? '📊 ✕ Dit apparaat telt niet mee' : '📊 ✓ Dit apparaat telt weer mee'), 800);
const ns = () => (trainer.connected ? 'real' : 'demo');

// ---------- startscherm ----------
// ---------- startscherm in stappen ----------
// De eerste keer: renner, dan apparaten, dan het menu. Daarna meteen het menu; de renner (tik op je naam) en de
// apparaten (tik op de statuslampjes) blijven bereikbaar. Wie al gereden heeft, telt als bekend.
if (P.onboarded == null) P.onboarded = store.stats.races > 0 || store.stats.km > 0 || P.name !== 'Renner';
// WB-125: een nieuwe speler krijgt de eerste 5 minuten (zie eerste.js); bestaande spelers zien hier niets van.
if (!P.onboarded) P.firstRun = true;
const PHONE_DEV = isPhone({ w: screen.width, h: screen.height, coarse: matchMedia('(pointer: coarse)').matches });
const firstOpts = () => ({ phone: PHONE_DEV, hosted: HOSTED });
// Kaart "Je eerste rit", de knoppenhint bij het aftellen en de power-uphint: alleen tot de eerste rit erop zit.
const firstOpen = () => !!P.firstRun && firstRide(store.stats);
let homeAt = P.onboarded ? 'menu' : 'rider';
function homeStep(step) { homeAt = step; show('home'); }
// Naar de volgende stap van de eerste keer; het menu is de laatste.
function firstNext(step) {
  const n = nextStep(step, firstOpts());
  if (n !== 'menu') { homeStep(n); return; }
  audio.unlock(); P.onboarded = true; save(); homeStep('menu');
  // Uitgenodigd voor een race: na het kennismaken meteen door naar meedoen.
  if ($('j-code').value && !room) show('join');
}
// Race tegen vrienden: eerst kiezen tussen zelf organiseren en meedoen.
function friendsOpen(on) { $('hm-main').classList.toggle('hidden', on); $('hm-friends').classList.toggle('hidden', !on); }
function renderHome() {
  for (const [id, st] of [['home-rider', 'rider'], ['home-dev', 'dev'], ['home-phone', 'phone'], ['home-fix', 'fix'], ['home-menu', 'menu']]) $(id).classList.toggle('hidden', homeAt !== st);
  friendsOpen(false);
  if (homeAt === 'rider') { $('home-rider').insertBefore(document.querySelector('.rider-card'), $('b-rider-next').parentElement); pShow.start(); }
  // Eerste keer: minder velden en knoppen (zie .first in styles.css), en de stappen als streepjes.
  const first = !P.onboarded;
  $('s-home').classList.toggle('first', first); $('s-home').classList.toggle('first-phone', first && PHONE_DEV);
  $('dev-h').textContent = first ? 'Koppel je apparaten' : 'Koppel je spullen';
  const steps = firstSteps(firstOpts()).filter((s) => s !== 'menu'), at = steps.indexOf(homeAt);
  for (const el of document.querySelectorAll('#s-home .steps')) {
    el.classList.toggle('hidden', !first);
    el.innerHTML = steps.map((s, i) => `<i class="${i < at ? 'done' : i === at ? 'on' : ''}"></i>`).join('');
  }
  if (homeAt === 'phone') phoneStep();
  $('hm-first').classList.toggle('hidden', !firstOpen() || homeAt !== 'menu');
  $('b-rider-next').textContent = P.onboarded ? 'Klaar' : 'Verder ›';
  $('b-dev-next').textContent = P.onboarded ? 'Klaar' : 'Verder ›';
  $('hm-name').textContent = P.name; $('hm-dot').style.background = P.color;
  $('hm-sub').textContent = `FTP ${P.ftp} W · ${P.weight} kg · level ${levelOf(groupTotals(store).xp)}`;
  devStatus();
  fillRider();
}
// De velden van je renner (bij de eerste keer in het startscherm, daarna bovenaan je profiel).
function fillRider() {
  $('p-name').value = P.name;
  $('p-ftp').value = P.ftp;
  { const e = estimate(store.efforts); $('p-eftp').innerHTML = e ? `Geschat uit je ritten (eFTP): <b>${e.ftp} W</b> · ${esc(e.src)} · ${new Date(e.date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}` : 'eFTP: na een paar ritten met je trainer schat de game je FTP.'; }
  $('p-weight').value = P.weight;
  const s = groupTotals(store);
  $('p-level').textContent = `${titleOf(levelOf(s.xp))} · level ${levelOf(s.xp)} · ${s.km.toFixed(1)} km · ${s.races} races · ${s.wins} gewonnen`;
  $('p-colors').innerHTML = '';
  for (const col of COLORS) {
    const b = document.createElement('button');
    b.style.background = col;
    b.className = col === P.color ? 'sel' : '';
    b.setAttribute('aria-label', 'Kleur ' + col);
    b.onclick = () => { P.color = col; P.at.color = Date.now(); save(); fillRider(); if (!$('s-profile').classList.contains('hidden')) renderProfile(); };
    $('p-colors').appendChild(b);
  }
}
// Op het profiel: na het aanpassen meteen W/kg, type en kop bijwerken.
document.querySelector('.rider-card').addEventListener('change', () => { if (!$('s-profile').classList.contains('hidden')) renderProfile(); });
$('p-name').onchange = (e) => { P.name = e.target.value.trim().slice(0, 14) || 'Renner'; save(); };
$('p-weight').onchange = (e) => { P.weight = clamp(Math.round(+e.target.value) || 75, 40, 150); P.at.weight = Date.now(); e.target.value = P.weight; save(); };
// Je ingestelde FTP wijzigen en onthouden voor de grafiek op je profiel.
const setFtp = (v) => { P.ftp = v; P.at.ftp = Date.now(); store.ftpLog = addFtpLog(store.ftpLog, v); };
store.ftpLog = addFtpLog(store.ftpLog, P.ftp);
$('p-ftp').onchange = (e) => { setFtp(clamp(Math.round(+e.target.value) || 200, 80, 500)); e.target.value = P.ftp; save(); };

// iPhone en iPad: geen Web Bluetooth in Safari of Chrome; wel in de app Bluefy. (iPad meldt zich soms als Mac.)
const gyro = new GyroSteer();
const remote = new RemoteHost(); // in de game: een telefoon als stuur
const rc = new RemoteCtl(gyro); // op de telefoon: deze telefoon als stuur voor een andere game
// Voor de statistieken: ging het stuur direct of via het tussenstation?
rc.onRoute = (r) => count(slug('remote', 'route', r), '', true);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const BLUEFY = 'https://apps.apple.com/app/id1492822055';
const noBle = () => toast(IOS ? '📱 Op een iPhone of iPad werkt Bluetooth alleen in de app Bluefy. Open Watt Blitz daarin.' : 'Bluetooth werkt alleen in Chrome (Android / Mac) via https.');
if (IOS && !bleSupported()) $('ios-note').classList.remove('hidden');
$('b-ioslink').onclick = () => navigator.clipboard?.writeText(location.href.split('#')[0]).then(() => toast('Link gekopieerd – plak hem in Bluefy'), () => toast(location.href.split('#')[0]));
// Zwift-knoppen: welke kanten werken er en wat deed de laatste knop? Een Click v2 of Ride heeft één verbinding
// voor beide knopjes (het linker meldt zich via het rechter); een tweede koppelen kan dan niet en hoeft niet.
function padStatus() {
  const on = pads.filter((p) => p.connected), both = on.some((p) => p.kind === 'ride' || p.needsRefresh);
  const seen = { L: on.some((p) => p.sides.L), R: on.some((p) => p.sides.R) };
  let t = on.length > 1 ? `${on.length} verbonden ✓` : `${on[0].name} ✓`;
  if (seen.L || seen.R) t += ` · links ${seen.L ? '✓' : '–'} rechts ${seen.R ? '✓' : '–'}`;
  else t += ' · druk op een knop';
  if (padHint && performance.now() - padHint.at < 5000) t += ` · ${padHint.text}`;
  else if (!both) t += ' · tik voor nog één';
  return t;
}
let padHint = null;
function devStatus() {
  $('b-trainer').classList.toggle('on', trainer.connected);
  $('st-trainer').textContent = trainer.connected ? `${trainer.name} ✓${{ ok: ' · weerstand aan', denied: ' · weerstand geweigerd (andere app?)', error: ' · weerstand reageert niet' }[trainer.ctl] || ''}${trainer.dataFresh ? '' : ' · nog geen data'}` : trainer.device ? 'Zoeken…' : 'Niet verbonden';
  $('b-sterzo').classList.toggle('on', sterzo.connected);
  $('st-sterzo').textContent = sterzo.connected ? `${sterzo.name} ✓` : sterzo.device ? 'Zoeken…' : 'Niet verbonden';
  $('b-hr').classList.toggle('on', hrm.connected);
  $('st-hr').textContent = hrm.connected ? `${hrm.name} ✓` : hrm.device ? 'Zoeken…' : 'Niet verbonden';
  const np = pads.filter((p) => p.connected).length;
  $('b-pads').classList.toggle('on', np > 0);
  $('st-pads').textContent = np ? padStatus() : pads.length ? 'Verbinding kwijt…' : 'Niet verbonden';
  $('b-gyro').classList.toggle('on', gyro.on);
  $('st-gyro').textContent = gyro.on ? (gyro.active ? 'Aan ✓ · rechtdoor = midden' : 'Aan · wacht op de sensor…') : 'Uit · tik om aan te zetten';
  $('b-center').classList.toggle('hidden', !sterzo.connected && !gyro.on);
  $('b-remote').classList.toggle('on', remote.connected);
  $('st-remote').textContent = remote.connected ? `telefoon van ${remote.ctlName || 'je'} ✓${remote.steering ? '' : ' · alleen knoppen'}` : remote.listening ? `wacht op je telefoon · code ${remote.code}` : 'Uit';
  $('t-pedal').classList.toggle('on', !trainer.connected);
  // Eerste keer: "Verder" als de trainer verbonden is, anders "Overslaan en spelen in demo-modus".
  $('b-dev-next').classList.toggle('hidden', !P.onboarded && !trainer.connected);
  $('b-dev-skip').classList.toggle('hidden', !!P.onboarded || trainer.connected);
  // Gebruik je een van de overige stuuropties, dan staat die lijst open.
  const phoneMain = $('steer-main').contains($('b-gyro'));
  if (sterzo.connected || pads.some((p) => p.connected) || (phoneMain ? remote.connected : gyro.on)) $('steer-more').open = true;
  // Menu: de apparaten als statuslampjes (tik = naar het koppelscherm).
  const chip = (on, t) => `<span class="${on ? 'on' : ''}">${t}</span>`;
  const rs = remote.connected && remote.steering, pd = pads.some((p) => p.connected);
  $('hm-status').innerHTML = chip(trainer.connected, trainer.connected ? '🚴 Trainer ✓' : trainer.device ? '🚴 Zoeken…' : '🚴 Demo')
    + chip(rs || sterzo.connected || gyro.on || pd, rs ? '🎮 Telefoon ✓' : sterzo.connected ? '🎮 Sterzo ✓' : gyro.on ? '🎮 Telefoon ✓' : pd ? '🎮 Knoppen ✓' : '🎮 Toetsen')
    + chip(hrm.connected, hrm.connected ? '❤️ ✓' : '❤️ –');
  // Keuzescherm: één statusknop (zie devpill.js).
  const pill = devPill({ trainer: trainer.connected, seeking: !trainer.connected && !!trainer.device, hr: hrm.connected,
    steer: rs || gyro.on ? 'Telefoon' : sterzo.connected ? 'Sterzo' : pd ? 'Knoppen' : '' });
  $('setup-devs').innerHTML = pill.html; $('setup-devs').className = 'dev-pill ' + pill.cls;
  // Spelscherm: recht zetten kan alleen met een stuur dat een hoek meet (bewegingssensor of Sterzo).
  $('h-center').classList.toggle('hidden', !(sterzo.connected || gyro.on));
  // Met een Sterzo of Zwift-knoppen zijn de stuurknoppen op het scherm niet nodig.
  const ownSteer = sterzo.connected || gyro.on || (remote.connected && remote.steering) || pads.some((p) => p.connected);
  $('t-left').classList.toggle('on', !ownSteer); $('t-right').classList.toggle('on', !ownSteer);
  $('t-zone').classList.toggle('on', ownSteer);
  if (!bleSupported()) {
    const demo = document.body.classList.contains('touchy') ? 'houd TRAP ingedrukt en stuur met ◀ ▶' : '↑ = trappen, Shift = sprint, ←/→ = sturen';
    $('ble-note').innerHTML = IOS ? `Op een iPhone of iPad kan geen enkele browser Bluetooth, behalve de gratis app <a href="${BLUEFY}" target="_blank" rel="noopener">Bluefy</a>. Open Watt Blitz daarin om je apparaten te koppelen. Hier speel je in demo-modus: ${demo}.`
      : `Deze browser ondersteunt geen Bluetooth. Gebruik Chrome op Android of Mac (via https). Tot dan speel je in demo-modus: ${demo}.`;
  }
}
trainer.onstatus = sterzo.onstatus = hrm.onstatus = devStatus;
// Trainer: meld het als hij weerstand weigert of niet reageert (de rit gaat gewoon door), en als er tijdens een rit
// geen vermogen meer binnenkomt terwijl hij wel verbonden is.
trainer.onctl = (st) => {
  if (st === 'denied') toast('Trainer: weerstand geweigerd – hangt hij nog aan een andere app (Wahoo, Zwift)?');
  else if (st === 'error') toast('Trainer reageert niet op weerstand – ik blijf het proberen');
};
// Geen vermogen: pas na 10 s (en niet in een demo-rit); een klein label, geen melding. Zie hud().
const LOW_POWER_SECS = 10;
let lowSince = null, lowShown = false;
// Meldingen als een apparaat onverwacht wegvalt en weer terugkomt.
function watchDevice(d) {
  d.onlost = () => toast(`${d.label}: verbinding kwijt – opnieuw verbinden…${d instanceof ZwiftPad ? ' (druk op een knop als hij slaapt)' : ''}`);
  d.onback = () => toast(`${d.label} weer verbonden ✓`);
}
[trainer, sterzo, hrm].forEach(watchDevice);
// Zwarte doos: tijdens een rit leggen we elke 5 s lokaal vast waar je was en hoe soepel het liep.
// Stopt de rit netjes (einde, stoppen, pagina sluiten), dan wissen we het. Staat er bij het openen
// nog iets, dan is de vorige rit onverwacht gestopt (bijv. een crash) en tonen we wat er net daarvoor gebeurde.
const BOX = 'wb-blackbox';
let crashed = null, boxT = 0, boxFrames = 0, boxWorst = 0;
try { crashed = JSON.parse(localStorage.getItem(BOX) || 'null'); localStorage.removeItem(BOX); } catch {}
if (crashed && Date.now() - crashed.at > 6 * 3600e3) crashed = null;
function crashText(c) {
  const at = new Date(c.at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return `Vorige rit stopte onverwacht (${at}): ${c.track}, ${(c.dist / 1000).toFixed(2).replace(".", ",")} km, ${c.state}${c.cobble ? ', op de kasseien' : ''} · ${c.fps} fps (traagste beeld ${c.worst} ms)${c.heap ? ` · geheugen ${c.heap} MB` : ''} · ${c.min} min onderweg`;
}
function boxTick(dt) {
  boxFrames++; boxWorst = Math.max(boxWorst, dt);
  if ((boxT += dt) < 5) return;
  try {
    localStorage.setItem(BOX, JSON.stringify({ at: Date.now(), track: race.track.name, dist: Math.round(Math.max(0, race.me.dist)), state: paused ? 'pauze' : race.state,
      cobble: !!race.me.onCobble, fps: Math.round(boxFrames / boxT), worst: Math.round(boxWorst * 1000), min: Math.round((race.time - race.t0) / 60),
      heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null }));
  } catch {}
  boxT = 0; boxFrames = 0; boxWorst = 0;
}
const boxClear = () => { try { localStorage.removeItem(BOX); } catch {} };
addEventListener('pagehide', boxClear);
if (crashed) setTimeout(() => toast(crashText(crashed)), 800);

$('b-diag').onclick = () => {
  const t = (ms) => new Date(ms).toLocaleTimeString('nl-NL');
  const devs = [trainer, sterzo, hrm, ...pads].filter((d) => d.device || d.log.length); // ook mislukte pogingen
  const body = devs.length ? devs.map((d) => `<p><b>${esc(d.label)}${d.name ? ' – ' + esc(d.name) : ''}</b> ${d.connected ? '✓ verbonden' : d._wantConnected ? '⚠️ opnieuw verbinden…' : d.device ? 'losgekoppeld' : 'niet verbonden'}</p><div class="diag">${d.log.map(([ms, ev]) => `${t(ms)}  ${esc(ev)}`).join('\n') || '–'}</div>`).join('')
    : '<p class="small">Nog geen apparaten gekoppeld.</p>';
  overlay(`<h2>Verbindingen</h2>${crashed ? `<p class="small">⚠️ ${esc(crashText(crashed))}</p>` : ''}${body}<p class="small">Browser: ${esc(navigator.userAgent)}</p><p class="small">Valt er iets weg, maak dan een schermafbeelding van dit scherm; dan zie ik wat er gebeurde.</p><div class="menu"><button class="big" id="ov-close">Sluiten</button></div>`);
  $('ov-close').onclick = hideOverlay;
};
// Gekoppelde apparaten onthouden (id en naam), zodat de app ze bij het openen zelf weer kan oppakken (autoResume).
const btKey = (dev) => (dev === trainer ? 'trainer' : dev === sterzo ? 'sterzo' : 'hr');
function rememberDev(dev, on) {
  P.bt ||= {};
  if (on && dev.device?.id) P.bt[btKey(dev)] = { id: dev.device.id, name: dev.name };
  else delete P.bt[btKey(dev)];
  save();
}
async function connect(dev, label) {
  audio.unlock();
  if ((dev.connected || dev.device) && dev._wantConnected) { dev.disconnect(); dev.device = null; rememberDev(dev, false); devStatus(); return; }
  if (!bleSupported()) { noBle(); return; }
  try { await dev.connect(); rememberDev(dev, true); toast(`${label} verbonden: ${dev.name}`); }
  catch (e) { if (e?.name !== 'NotFoundError') toast(`${label}: ${errText(e)}`); dev.device = null; }
  devStatus();
}
$('b-trainer').onclick = () => connect(trainer, 'Trainer');
$('b-rider-next').onclick = () => homeStep(P.onboarded ? 'menu' : 'dev');
$('b-dev-next').onclick = () => { if (P.onboarded) homeStep('menu'); else firstNext('dev'); };
$('b-dev-skip').onclick = () => firstNext('dev');
$('p-more').onclick = () => $('s-home').classList.add('more');
$('hm-status').onclick = () => homeStep('dev');
// WB-140: koppelen vanuit elk scherm. Het koppelblok gaat als venster over het huidige scherm; Klaar zet het terug
// in het menu, en je blijft waar je was. Vanuit het pauzemenu: dat gaat even weg (de race blijft stil) en komt terug.
function openDevices() {
  audio.unlock();
  if (race) hideOverlay();
  $('ds-slot').appendChild($('dev-body'));
  $('dev-sheet').classList.remove('hidden');
  devStatus();
}
function closeDevices() {
  $('home-dev').insertBefore($('dev-body'), $('b-dev-next').parentElement);
  $('dev-sheet').classList.add('hidden');
  if (race && race.state !== 'done') togglePause();
}
$('setup-devs').onclick = openDevices;
$('ds-done').onclick = closeDevices;
$('dev-sheet').onclick = (e) => { if (e.target === $('dev-sheet')) closeDevices(); };
// Koppelscherm: laat live zien dat het werkt (watt en cadans, hartslag, een stuurbolletje).
setInterval(() => {
  if ($('s-home').classList.contains('hidden') || homeAt !== 'dev') return;
  setText($('lv-trainer'), trainer.connected ? `${Math.round(trainer.power)} W · ${Math.round(trainer.cadence)} rpm` : '');
  setText($('lv-hr'), hrm.connected && hrm.value ? `${hrm.value} ♥` : '');
  $('lv-steer').style.left = `${50 + 46 * clamp(sterzo.steer + gyro.steer + remote.steer, -1, 1)}%`;
}, 250);
// Bij het openen: apparaten van de vorige keer zelf weer oppakken, als de browser dat kan (Chrome: getDevices).
async function autoResume() {
  if (!P.bt || !navigator.bluetooth?.getDevices) return;
  let list = [];
  try { list = await navigator.bluetooth.getDevices(); } catch { return; }
  for (const [k, dev] of [['trainer', trainer], ['sterzo', sterzo], ['hr', hrm]]) {
    const want = P.bt[k], d = want && list.find((x) => x.id === want.id);
    if (d && !dev.device) dev.resume(d);
  }
  devStatus();
}
$('b-sterzo').onclick = () => connect(sterzo, 'Sterzo');
$('b-hr').onclick = () => connect(hrm, 'Hartslagmeter');
$('b-pads').onclick = async () => {
  audio.unlock();
  if (!bleSupported()) { noBle(); return; }
  const pad = new ZwiftPad();
  pad.wake = (P.padWake ||= { on: false, T: 0, bad: false }); // proef: wakker houden (zie ble.js)
  pad.onwake = () => { save(); padWakeNote(); };
  let was = {};
  pad.onpad = (raw, keys = []) => {
    const a = { ...raw };
    if (P.vshift) {
      if (a.kind === 'click') a.left = a.right = 0; // eerste Click: + en − schakelen in plaats van sturen
    } else if (a.kind !== 'click') {
      a.item = a.item || a.up || a.down; // geen virtueel schakelen: schakelknoppen = power-up
      a.up = a.down = false;
    } else a.up = a.down = false;
    if (a.la && steerKind() !== 'buttons') { a.elbow = true; a.left = 0; } // stuur je met de Sterzo of telefoon, dan is ◀ links het elleboogje (de arm gaat naar links)
    input.setPad(pad, a.left, a.right);
    if (a.hop && !was.hop) input.trigger('hop');
    if (a.item && !was.item) input.trigger('item');
    if (a.elbow && !was.elbow) input.trigger('elbow');
    if (a.up && !was.up) input.trigger('gearUp');
    if (a.down && !was.down) input.trigger('gearDown');
    // Koppelscherm: laat zien welke knop het was en wat hij doet.
    if (keys.length && !race) {
      const k = keys[0].k;
      const act = a.hop ? 'springen' : a.item ? 'power-up' : a.elbow ? 'elleboogje' : a.up ? 'zwaarder' : a.down ? 'lichter' : a.left > 0 ? 'sturen links' : a.right > 0 ? 'sturen rechts' : '';
      if (act) { padHint = { text: `${k} = ${act}`, at: performance.now() }; devStatus(); setTimeout(devStatus, 5100); }
    }
    was = a;
  };
  pad.onstatus = () => { if (!pad.connected) input.setPad(pad, 0, 0); devStatus(); };
  watchDevice(pad);
  try {
    await pad.connect();
    if (pads.some((p) => p.device?.id === pad.device.id)) { toast('Deze knop was al gekoppeld'); return; }
    pads.push(pad);
    toast(`Zwift-knop verbonden: ${pad.name}. Druk op een knop om te testen.`);
  } catch (e) { if (e?.name !== 'NotFoundError') toast('Zwift-knoppen: ' + errText(e)); }
  devStatus();
};
$('b-fs').onclick = $('h-fs').onclick = () => toggleFullscreen();
// Een iPhone kan een webpagina niet zelf schermvullend maken; via het beginscherm wel.
const CAN_FS = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
// In Bluefy (iPhone mét Bluetooth) heeft de app zelf een volledig-schermmodus; in Safari via het beginscherm.
const FS_TIP = IOS && bleSupported() ? 'Volledig scherm in Bluefy: tik op de menuknop van Bluefy en scrol een stukje naar beneden naar de volledig-schermmodus.'
  : IOS ? 'Volledig scherm op een iPhone: tik in Safari op Deel → Zet op beginscherm en start Watt Blitz vanaf je beginscherm.' : 'Deze browser kan geen volledig scherm.';
if (!CAN_FS) { $('h-fs').classList.add('hidden'); $('b-fs').onclick = () => toast(FS_TIP); }
$('b-center').onclick = () => centerSteer();
function centerSteer(quiet) { if (sterzo.connected) sterzo.calibrate(); if (gyro.on) gyro.calibrate(); if (!quiet) toast('Stuur staat nu recht'); }
// Sturen met de telefoon (vast op je stuur). Op een iPhone vraagt Safari eerst toestemming; dat moet vanuit een tik.
$('b-gyro').classList.toggle('hidden', !(GyroSteer.available() && matchMedia('(pointer: coarse)').matches));
// Sturen en knoppen: op een telefoon (klein aanraakscherm met bewegingssensor) bovenaan "sturen met deze telefoon",
// op een tablet of laptop je telefoon als afstandsbediening. De rest staat onder "Overige stuur- en knopopties".
$('steer-main').appendChild(!$('b-gyro').classList.contains('hidden') && Math.min(screen.width, screen.height) < 600 ? $('b-gyro') : $('b-remote'));
$('b-gyro').onclick = async () => {
  audio.unlock();
  if (gyro.on) { gyro.stop(); P.gyro = false; save(); devStatus(); return; }
  try { await gyro.start(); P.gyro = true; save(); toast('📱 Telefoonstuur aan: zet je telefoon vast op je stuur. Rechtdoor is het midden; rechtzetten met C of via pauze.'); }
  catch (e) { toast('📱 ' + e.message); }
  devStatus();
};
// Stuurgevoeligheid: één schuif (1–10, 5 = standaard), per soort stuur onthouden.
const SENS_KINDS = { remote: 'remote stuur (telefoon voor je tablet of laptop)', sterzo: 'Sterzo', gyro: 'sturen met deze telefoon', buttons: 'toetsen en knoppen (←/→, ◀ ▶, Zwift-knoppen)' };
P.sens ||= {};
if (P.gyroRange && P.sens.gyro == null) P.sens.gyro = clamp(Math.round(5 + Math.log(20 / P.gyroRange) / Math.log(1 / 0.85)), 1, 10); // oude telefoonschuif overnemen
const sensOf = (k) => P.sens[k] ?? 5;
function steerKind() { return remote.connected && remote.steering ? 'remote' : sterzo.connected ? 'sterzo' : gyro.on ? 'gyro' : 'buttons'; }
function applySens() {
  const f = (k) => Math.pow(0.85, sensOf(k) - 5); // elke stap 15% minder ver draaien
  sterzo.range = 24 * f('sterzo'); gyro.range = 20 * f('gyro'); remote.range = 20 * f('remote');
  input.setSteerRate(6 * Math.pow(1.2, sensOf('buttons') - 5));
}
applySens();
if (P.gyro && GyroSteer.available()) gyro.start().then(devStatus, devStatus); // lukt niet zonder tik (iPhone)? dan blijft hij uit
setInterval(() => { if (gyro.on && !race) devStatus(); }, 1000); // status van de sensor bijwerken in het menu

// ---------- remote stuur (telefoon als stuur voor deze game) ----------
remote.onaction = (a) => input.trigger(a); // power-up, elleboogje, schakelen, pauze, volgend nummer
remote.onstatus = () => { devStatus(); const st = $('rm-st'); if (st) st.textContent = remote.connected ? '✓ verbonden' : 'Wacht op je telefoon…'; phoneStatus(); };
remote.onconnect = () => {
  count('/remote-verbonden', '', true);
  if ($('rm-st')) hideOverlay();
  // Eerste keer: na het scannen meteen door naar vastzetten (de telefoon toont dan al de stuurknoppen).
  if (homeAt === 'phone' && !$('s-home').classList.contains('hidden')) { phoneStatus(); setTimeout(() => { if (homeAt === 'phone') homeStep('fix'); }, 1200); return; }
  toast(`📲 Remote stuur verbonden (telefoon van ${remote.ctlName || 'je'})`);
};
remote.onlost = () => toast('📲 Remote stuur: verbinding kwijt – hij verbindt vanzelf opnieuw');
if (P.remoteOn && P.remoteCode) remote.start(P.remoteCode).then((c) => { P.remoteCode = c; save(); devStatus(); }, () => {});
$('b-remote').onclick = async () => {
  audio.unlock();
  try { P.remoteCode = await remote.start(P.remoteCode); P.remoteOn = true; save(); devStatus(); }
  catch (e) { toast('📲 ' + errText(e)); return; }
  showRemoteInfo();
};
// ---------- eerste keer: telefoon als stuur koppelen (WB-125) ----------
// De QR-code opent een koppellink (map/k/CODE, zie 404.html) die op de telefoon meteen het stuur opent.
const gameBase = () => location.origin + location.pathname.replace(/[^/]*$/, '');
function phoneStatus() {
  if (!$('ph-st')) return;
  $('ph-st').textContent = remote.connected ? '✓ Verbonden' : 'Wacht op je telefoon…';
  $('ph-st').classList.toggle('ok', remote.connected);
}
let phoneQr = '', phoneStart = null;
async function phoneStep() {
  phoneStatus();
  $('ph-url').textContent = `${location.host}${location.pathname.replace(/[^/]*$/, '')}stuur`.replace(/^www\./, '');
  if (!remote.listening) {
    // Eén poging tegelijk (renderHome kan vaker langskomen); lukt het niet, dan opnieuw met een tik op de melding.
    phoneStart ||= remote.start(P.remoteCode).finally(() => { phoneStart = null; });
    try { P.remoteCode = await phoneStart; P.remoteOn = true; save(); devStatus(); }
    catch (e) { $('ph-st').textContent = `⚠️ ${errText(e)} · tik om het opnieuw te proberen`; $('ph-st').onclick = () => { $('ph-st').onclick = null; phoneStep(); }; return; }
  }
  $('ph-code').textContent = remote.code;
  if (phoneQr === remote.code) return;
  try {
    const { qrcode } = await import('../vendor/qrcode.mjs'), q = qrcode(0, 'M');
    q.addData(koppelUrl(gameBase(), remote.code)); q.make();
    $('ph-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); phoneQr = remote.code;
  } catch { $('ph-qr').textContent = remote.code; }
}
$('b-phone-skip').onclick = () => firstNext('try');
$('b-fix-next').onclick = () => { audio.unlock(); startTrial(); };

async function showRemoteInfo() {
  const url = `${location.origin}${location.pathname}#remote-${remote.code}`;
  overlay(`<h2>📲 Remote stuur</h2>
    <p class="small" style="text-align:center">${HOSTED ? 'Open deze pagina op je telefoon' : 'Scan de QR-code met de camera van je telefoon, of open Watt Blitz op je telefoon'}, tik op <b>📲 Deze telefoon als remote stuur</b> en vul de code in.</p>
    ${HOSTED ? '' : '<div id="rm-qr" class="rm-qr"></div>'}<p style="text-align:center;margin:0"><b class="code">${remote.code}</b></p>
    <p class="small" id="rm-st" style="text-align:center">${remote.connected ? '✓ verbonden' : 'Wacht op je telefoon…'}</p>
    <div class="menu"><button class="ghost" id="rm-off">Uitzetten</button><button class="big" id="ov-close">Klaar</button></div>`);
  $('ov-close').onclick = hideOverlay;
  $('rm-off').onclick = () => { remote.stop(); P.remoteOn = false; save(); hideOverlay(); devStatus(); };
  if (HOSTED) return;
  try { const { qrcode } = await import('../vendor/qrcode.mjs'); const q = qrcode(0, 'M'); q.addData(url); q.make(); if ($('rm-qr')) $('rm-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
  catch { if ($('rm-qr')) $('rm-qr').remove(); }
}
// Wat de telefoon moet laten zien (welke power-up, schakelen of −5%/+5%).
setInterval(() => {
  if (!remote.connected) return;
  const me = race?.me, it = me?.item ? ITEMS[me.item] : null;
  remote.send({ t: 'st', it: it ? it.icon : '', n: it ? it.name : '', spin: (me?.roulette || 0) > 0, race: !!race && race.state === 'race' && !race.free, wk: !!wk, vs: !!P.vshift, hp: race && me ? hopIcon(race, me) : '🐇', sk: !!wk && !wk.koers && !room, nu: firstOpen() ? 1 : 0 });
}, 200);

// ---------- remote stuur: op de telefoon ----------
let rcWake = null;
$('b-rc').classList.toggle('hidden', !isPhone({ w: screen.width, h: screen.height, coarse: matchMedia('(pointer: coarse)').matches }));
$('b-rc').onclick = () => { audio.unlock(); $('rc-msg').textContent = ''; show('remote'); };
$('rc-code').oninput = (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); };
$('rc-go').onclick = async () => {
  const code = $('rc-code').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) { $('rc-msg').textContent = 'Vul de code van 4 letters in die op je tablet of laptop staat.'; return; }
  let note = '';
  // Eerst de bewegingssensor (een iPhone vraagt toestemming, en dat moet direct na de tik).
  if (!gyro.on) { try { await gyro.start(); } catch (e) { note = ' Sturen werkt niet (' + errText(e) + '); de knoppen wel.'; rc.useGyro = false; } }
  $('rc-msg').textContent = 'Verbinden…';
  try { await rc.connect(code, P.name); }
  catch (e) { $('rc-msg').textContent = errText(e); count(slug('remote', 'fout', e.kind || 'net', e.kind === 'traag' && e.detail), '', true); return; }
  count('/remote/telefoon-verbonden', '', true);
  gyro.calibrate();
  $('rc').classList.remove('hidden');
  navigator.wakeLock?.request('screen').then((w) => { rcWake = w; }).catch(() => {});
  rcRender(); rcSteerLoop();
  toast('📲 Remote stuur verbonden! Zet je telefoon vast op je stuur; rechtdoor is het midden.' + note);
  // Nog niet samen met een ander apparaat: vragen (één keer; daarna gaat het vanzelf, zie autoSync).
  // Rijdt er op het spel een nieuwe speler (nu), dan pas na zijn eerste rit (zie rc.onstate).
  rcAsk = !store.sync.gid && !store.rcNoSync;
};
let rcAsk = false;
function rcAskSync() {
  rcAsk = false;
  $('rc-sync-t').textContent = '🔗 Ritten en records samenvoegen met dit apparaat?'; $('rc-sync').querySelector('.rc-sync-b').classList.remove('hidden'); $('rc-sync').classList.remove('hidden');
}
let rcPair = false;
const rcSyncDone = (text, ms = 4000) => { $('rc-sync-t').textContent = text; $('rc-sync').querySelector('.rc-sync-b').classList.add('hidden'); setTimeout(() => $('rc-sync').classList.add('hidden'), ms); };
$('rc-sync-ja').onclick = () => {
  rcPair = true;
  rc.sendRaw({ t: 'sy', p: syncPayload(store), pair: true });
  $('rc-sync-t').textContent = '🔗 Samenvoegen…'; $('rc-sync').querySelector('.rc-sync-b').classList.add('hidden');
};
$('rc-sync-nee').onclick = () => { store.rcNoSync = true; save(); $('rc-sync').classList.add('hidden'); };
function hopIcon(r, me) {
  if (!r.track.m7 || !me) return '🐇';
  return me.run ? '🚲' : r._cxAhead(me).stairs != null || me.v < JUMP_V ? '🏃' : '🐇';
}
let rcSkipArm = 0; // tot wanneer de tweede tik op 'overslaan' telt
function rcRender() {
  const st = rc.state || {}, ok = rc.connected;
  $('rc-status').textContent = ok ? `✓ Remote stuur · ${rc.code}` : 'Verbinding kwijt – opnieuw verbinden…';
  $('rc-status').className = ok ? 'ok' : 'bad';
  const b = $('rc-item');
  $('rc-item-i').textContent = st.spin ? '🎲' : st.it || '⚡';
  $('rc-item-n').textContent = st.spin ? 'draait…' : st.it ? st.n : st.race ? 'nog geen power-up' : 'power-up';
  b.classList.toggle('has', !!st.it && !st.spin); b.classList.toggle('spin', !!st.spin);
  const gear = !!(st.wk || st.vs);
  for (const g of document.querySelectorAll('#rc .rc-gear')) g.classList.toggle('hidden', !gear);
  document.querySelector('#rc [data-a=gearDown]').textContent = st.wk ? '−5%' : '−';
  document.querySelector('#rc [data-a=gearUp]').textContent = st.wk ? '+5%' : '+';
  // Grote knop links: springen (zoals op de tablet de 🐇/🏃/🚲).
  $('rc-act-i').textContent = st.hp || '🐇';
  $('rc-act-n').textContent = { '🏃': 'afstappen', '🚲': 'opstappen' }[st.hp] || 'springen';
  $('rc-gyro').classList.toggle('off', !(rc.useGyro && gyro.on));
  // In een workout is er niets over te nemen: dan is dit de knop om een blok over te slaan (twee keer tikken).
  const e = $('rc-elbow'), skip = !!st.sk, armed = skip && performance.now() < rcSkipArm;
  e.firstElementChild.textContent = skip ? '⏭' : '💪';
  e.dataset.l = skip ? (armed ? 'zeker?' : 'overslaan') : 'overnemen';
  e.classList.toggle('confirm', armed);
  e.setAttribute('aria-label', skip ? 'Blok overslaan (tik twee keer)' : 'Elleboogje: overnemen');
}
rc.onstate = rc.onstatus = () => {
  if ($('rc').classList.contains('hidden')) return;
  rcRender();
  if (rcAsk && rc.state && !rc.state.nu) rcAskSync();
};

// ---------- je eigen apparaten samenvoegen (tablet, laptop, telefoon) ----------
// Handmatig: het ene apparaat toont een code, het andere vult hem in. Daarna gaat het vanzelf als je eigen
// telefoon als remote stuur verbindt. Alleen met dezelfde rennersnaam, zodat je nooit iemand anders binnenhaalt.
let syncLink = null;
const syncClose = () => { try { syncLink?.close(); } catch { /* al dicht */ } syncLink = null; };
function syncRefresh() {
  fillRider();
  if (!$('s-profile').classList.contains('hidden')) renderProfile();
  if (!$('s-home').classList.contains('hidden')) renderHome();
}
function syncShow(r, retry) {
  const st = $('sy-st');
  if (r.ok) { save(); syncRefresh(); audio.sfx('pr'); count('/apparaten-samengevoegd', '', true); }
  if (!st) return;
  if (r.ok) { st.innerHTML = `✓ Samen met <b>${esc(r.other)}</b>${r.added.rides || r.added.records ? ` · +${r.added.rides} ritten · +${r.added.records} records` : ''}`; return; }
  const fresh = r.why === 'name' && P.name === 'Renner' && r.name && r.name !== 'Renner';
  st.innerHTML = '⚠️ ' + ({
    name: r.name === 'Renner' ? 'Geef je renner op het andere apparaat eerst dezelfde naam.' : `Andere renner: <b>${esc(r.name || '?')}</b>. Gebruik op beide apparaten dezelfde naam.`,
    self: 'Dat is de code van dit apparaat zelf.',
  }[r.why] || 'Dat lukte niet. Probeer het nog eens.')
    + (fresh && retry ? ` <button class="ghost" id="sy-iam">Ik ben ${esc(r.name)}</button>` : '');
  if ($('sy-iam')) $('sy-iam').onclick = () => { P.name = r.name; save(); fillRider(); retry(); };
}
async function showSync(join = '') {
  if (HOSTED) { toast('🔗 Samenvoegen werkt alleen op de website'); return; }
  syncClose();
  const code = makeCode(), url = `${location.origin}${location.pathname}#sync-${code}`;
  overlay(`<h2>🔗 Apparaten samenvoegen</h2>
    <p class="small" style="text-align:center">Op je andere apparaat: <b>Profiel › Samenvoegen</b> en vul deze code in, of scan de QR-code.</p>
    <div id="sy-qr" class="rm-qr"></div><p style="text-align:center;margin:0"><b class="code">${code}</b></p>
    <div class="sy-join"><input id="sy-code" maxlength="4" autocomplete="off" placeholder="CODE" aria-label="Code van je andere apparaat"><button id="sy-go">Verbinden</button></div>
    <p class="small" id="sy-st" style="text-align:center">Ritten, records en XP komen samen. Alleen met dezelfde rennersnaam.</p>
    <div class="menu"><button class="big" id="ov-close">Klaar</button></div>`);
  $('ov-close').onclick = () => { syncClose(); hideOverlay(); };
  $('sy-code').oninput = (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); };
  // dit apparaat wacht op het andere
  const host = (from, m) => {
    if (m?.t !== 'sync') return;
    const r = syncMerge(store, m.p, { pair: true });
    syncLink?.send(from, r.ok ? { t: 'sync', p: syncPayload(store) } : { t: 'sync-no', why: r.why, name: P.name });
    syncShow(r);
  };
  openLink(code, true, { open() {}, peer() {}, data: host, gone() {}, timeout() {}, error() {} }).then((t) => { syncLink = t; }, () => {});
  // of dit apparaat verbindt met de code van het andere
  const go = () => {
    const other = $('sy-code').value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(other)) { $('sy-st').textContent = 'Vul de code van 4 letters van je andere apparaat in.'; return; }
    if (other === code) { syncShow({ ok: false, why: 'self' }); return; }
    $('sy-st').textContent = 'Verbinden…';
    let link = null, done = false;
    const end = (r) => { if (done) return; done = true; syncShow(r, go); setTimeout(() => link?.close(), 500); };
    openLink(other, false, {
      open: () => setTimeout(() => link?.send(null, { t: 'sync', p: syncPayload(store) }), 30),
      peer() {}, gone() {},
      data: (f, m) => { if (m?.t === 'sync') end(syncMerge(store, m.p, { pair: true })); else if (m?.t === 'sync-no') end({ ok: false, why: m.why, name: String(m.name || '').slice(0, 14) }); },
      timeout: () => { if (!done) { done = true; $('sy-st').textContent = '⚠️ Geen apparaat gevonden met deze code.'; } },
      error: (msg) => { if (!done) { done = true; $('sy-st').textContent = '⚠️ ' + (/niet gevonden/.test(msg) ? 'Geen apparaat gevonden met deze code.' : msg); } },
    }).then((t) => { link = t; }, (e) => { $('sy-st').textContent = '⚠️ ' + errText(e); });
  };
  $('sy-go').onclick = go;
  if (join) { $('sy-code').value = join.toUpperCase(); go(); }
  try { const { qrcode } = await import('../vendor/qrcode.mjs'); const q = qrcode(0, 'M'); q.addData(url); q.make(); if ($('sy-qr')) $('sy-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
  catch { if ($('sy-qr')) $('sy-qr').remove(); }
}
$('b-sync').onclick = () => { audio.unlock(); showSync(); };
// Vanzelf: je eigen telefoon verbindt als remote stuur. Niet midden in een rit; dan na de finish.
let syncWait = null;
// pair: de speler vroeg op de telefoon om samen te voegen (koppelen mag dan, met dezelfde rennersnaam); refuse: lukte niet.
function autoSync(p, reply, pair = false, refuse) {
  const r = syncMerge(store, p, { pair });
  if (!r.ok) { if (pair) refuse?.(r); return r; }
  save(); syncRefresh(); reply?.();
  if (pair) toast(`🔗 Samen met ${r.other}`);
  else if (r.added.rides || r.added.records) toast(`🔗 Bijgewerkt met ${r.other}`);
  return r;
}
if (!HOSTED) {
  remote.onsync = (p, pair) => { syncWait = { p, pair }; };
  setInterval(() => {
    if (!syncWait || (race && race.state !== 'done')) return;
    const { p, pair } = syncWait;
    syncWait = null;
    autoSync(p, () => remote.send({ t: 'sy', p: syncPayload(store) }), pair, (r) => remote.send({ t: 'sy-no', why: r.why, name: P.name }));
  }, 1000);
  rc.onopen = () => { if (store.sync.gid) rc.sendRaw({ t: 'sy', p: syncPayload(store) }); };
  rc.onsync = (p) => {
    const r = autoSync(p, null, rcPair);
    if (rcPair) { rcPair = false; if (r?.ok) rcSyncDone(`✓ Samen met ${r.other}`); }
  };
  rc.onsyncno = (m) => {
    rcPair = false;
    const name = String(m.name || '?').slice(0, 14);
    rcSyncDone(m.why === 'name' ? `⚠️ Op het andere apparaat heet je renner ${name}. Geef ze dezelfde naam (Profiel) en verbind opnieuw.` : '⚠️ Samenvoegen lukte niet.', 10000);
  };
}

// ---------- feedback ----------
// Einde van een rit tellen (één keer per rit): klaar of gestopt.
function rideEnd(how) {
  if (!rideNow || rideNow.ended) return;
  rideNow.ended = true;
  count(slug('rit', how, rideNow.kind, rideNow.src, rideNow.room && 'kamer'), '', true);
}
// Wat er automatisch meegaat met een bericht: genoeg om een fout terug te vinden, niets uit je profiel.
function fbMeta() {
  const scr = race && !race.ended ? 'rit' : [...document.querySelectorAll('.screen')].find((x) => !x.classList.contains('hidden'))?.id.slice(2) || '?';
  const ver = new Date(document.lastModified).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
  const app = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ? ' · app' : '';
  return `${store.dev.label} · ${browserName(navigator.userAgent)} · versie ${ver} · scherm ${scr}${rideNow ? ` · laatste rit ${rideNow.kind}` : ''} · ${trainer.connected ? 'trainer' : 'demo'}${app}`;
}
const FB_KINDS = [['idee', '💡 Idee'], ['fout', '🐞 Werkt niet'], ['compliment', '👍 Compliment']];
function showFeedback(kind = 'idee') {
  if (HOSTED) { toast('💬 Feedback geven kan op wattblitz.nl'); return; }
  const meta = fbMeta();
  overlay(`<div class="fb"><h2>💬 Feedback</h2>
    <div class="fb-kind">${FB_KINDS.map(([k, t]) => `<button data-k="${k}" class="${k === kind ? 'sel' : ''}">${t}</button>`).join('')}</div>
    <textarea id="fb-msg" maxlength="3000" placeholder="Vertel het maar…"></textarea>
    <div class="fb-who"><input id="fb-name" maxlength="40" value="${esc(P.name === 'Renner' ? '' : P.name)}" placeholder="Naam" aria-label="Naam"><input id="fb-mail" type="email" maxlength="80" placeholder="E-mail (als je antwoord wilt)" aria-label="E-mail"></div>
    <p class="fb-meta">Gaat mee: ${esc(meta)}</p>
    <p class="small" id="fb-st" style="text-align:center"></p>
    <div class="menu"><button class="ghost" id="fb-cancel">Annuleren</button><button class="big" id="fb-send">Versturen ⚡</button></div></div>`);
  for (const b of document.querySelectorAll('.fb-kind button')) b.onclick = () => { kind = b.dataset.k; for (const x of document.querySelectorAll('.fb-kind button')) x.classList.toggle('sel', x === b); };
  $('fb-cancel').onclick = hideOverlay;
  $('fb-send').onclick = async () => {
    const msg = $('fb-msg').value.trim(), mail = $('fb-mail').value.trim();
    if (msg.length < 3) { $('fb-st').textContent = 'Typ eerst je bericht.'; $('fb-msg').focus(); return; }
    $('fb-send').disabled = true; $('fb-st').textContent = 'Versturen…';
    const ok = await sendFeedback({ soort: kind, bericht: msg, naam: $('fb-name').value.trim(), ...(mail ? { email: mail } : {}), apparaat: meta, _subject: `Watt Blitz: ${FB_KINDS.find(([k]) => k === kind)[1]}` });
    if (!ok) { $('fb-send').disabled = false; $('fb-st').textContent = '⚠️ Versturen lukte niet. Heb je internet? Probeer het nog eens.'; return; }
    count(slug('feedback', kind), '', true);
    audio.sfx('pr');
    overlay('<div class="fb"><p class="fb-thanks">⚡</p><h2>Bedankt!</h2><p class="small" style="text-align:center">Je bericht is verstuurd.</p><div class="menu"><button class="big" id="ov-close">Verder</button></div></div>');
    $('ov-close').onclick = hideOverlay;
  };
}
$('b-feedback').onclick = () => { audio.unlock(); showFeedback(); };
document.querySelector('#home-menu .beta').onclick = (e) => { e.stopPropagation(); audio.unlock(); showFeedback(); };
// ---------- speciale editie en demo: vergrendelde onderdelen; een slot leidt naar de aanmelding als bètatester ----------
function locked(what) {
  if (!LIMITS?.locked.includes(what)) return false;
  count(slug('slot', what), '', true);
  showAccess(what);
  return true;
}
if (LIMITS) {
  document.body.classList.toggle('demo', !!DEMO);
  for (const m of LIMITS.locked) {
    const b = $('m-' + m) || $('b-' + m);
    if (!b) continue;
    b.classList.add('locked');
    // Tegel: het plaatje wordt een slotje; knop: het slotje vóór de tekst.
    const ic = b.querySelector('b');
    if (ic) ic.textContent = '🔒'; else b.textContent = '🔒 ' + b.textContent.replace(/^\S+\s/, '');
  }
  $('b-full').classList.remove('hidden');
  $('b-full').onclick = () => { audio.unlock(); showAccess('menu'); };
}
function showAccess(from = 'menu') {
  count(slug('toegang', 'open', from), '', true);
  // Naar de aanmelding op de landingspagina (die ziet waar je vandaan kwam).
  location.href = `welkom/?via=${encodeURIComponent(ED?.id || (DEMO ? 'spel' : 'app'))}&van=${encodeURIComponent(from)}#aanvraag`;
}
// Na elke rit: hoe vond je deze rit? 1 tot 5 sterren; bij weinig sterren vragen we ook wat er beter kan.
function rateFor(r) {
  if (r._rate === undefined) r._rate = HOSTED ? null : { stars: 0, text: '', sent: false, kind: rideNow?.kind || 'rit' };
  return r._rate;
}
function mountRate(r) {
  const el = $('ov-rate'), rt = r._rate;
  if (!el || !rt) return;
  const why = needsWhy(rt.stars);
  el.innerHTML = `<b>Hoe vond je deze rit?</b><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}" aria-label="${n} van 5" class="${n <= rt.stars ? 'on' : ''}">${n <= rt.stars ? '★' : '☆'}</button>`).join('')}</div>`
    + (rt.sent ? '<p class="rate-ok">Dank je, daar gaan we mee aan de slag!</p>'
      : why ? `<textarea id="rt-msg" maxlength="2000" placeholder="Wat kan beter?">${esc(rt.text)}</textarea><p class="small" id="rt-st"></p><div class="menu"><button class="big" id="rt-send">Versturen</button></div>`
        : rt.stars ? '<p class="rate-ok">Dank je! ⚡</p>' : '');
  for (const b of el.querySelectorAll('.stars button')) b.onclick = () => {
    const n = +b.dataset.n;
    if (rt.stars === n) return;
    rt.stars = n; rt.sent = false;
    count(slug('ster', String(n), rt.kind), '', true);
    mountRate(r);
    if (needsWhy(n)) $('rt-msg')?.focus();
  };
  if ($('rt-msg')) $('rt-msg').oninput = (e) => { rt.text = e.target.value; };
  if ($('rt-send')) $('rt-send').onclick = async () => {
    if (rt.text.trim().length < 3) { $('rt-st').textContent = 'Typ eerst wat er beter kan.'; return; }
    $('rt-send').disabled = true;
    const ok = await sendFeedback({ soort: `na de rit: ${rt.stars} van 5 sterren`, bericht: rt.text.trim(), naam: P.name === 'Renner' ? '' : P.name, apparaat: fbMeta(), _subject: `Watt Blitz: ${'★'.repeat(rt.stars)} na ${rt.kind}` });
    if (!ok) { $('rt-send').disabled = false; $('rt-st').textContent = '⚠️ Versturen lukte niet. Probeer het nog eens.'; return; }
    rt.sent = true; count(slug('feedback', 'na-rit'), '', true); mountRate(r);
  };
}
function rcSteerLoop() {
  if ($('rc').classList.contains('hidden')) return;
  const on = rc.useGyro && gyro.on;
  $('rc-steer').style.left = 50 + 46 * (on ? gyro.steer : 0) + '%';
  $('rc-steer').parentElement.classList.toggle('off', !on);
  requestAnimationFrame(rcSteerLoop);
}
// Knoppen op 'touchstart' (komt het betrouwbaarst door op een telefoon); muis via pointerdown.
function rcButton(el, fn) {
  const go = (e) => { e.preventDefault(); fn(); navigator.vibrate?.(15); el.classList.add('tap'); setTimeout(() => el.classList.remove('tap'), 140); };
  el.addEventListener('touchstart', go, { passive: false });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') go(e); });
}
rcButton($('rc-item'), () => rc.press('item'));
for (const el of document.querySelectorAll('#rc [data-a]')) rcButton(el, () => rc.press(el.dataset.a));
rcButton($('rc-elbow'), () => {
  if (!rc.state?.sk) { rc.press('elbow'); return; }
  if (performance.now() < rcSkipArm) { rcSkipArm = 0; rc.press('skip'); rcRender(); return; }
  rcSkipArm = performance.now() + 3000; rcRender();
  setTimeout(rcRender, 3100);
});
rcButton($('rc-fs'), () => toggleFullscreen());
rcButton($('rc-center'), () => { gyro.calibrate(); rc.press('center'); toast('Stuur staat nu recht'); });
rcButton($('rc-gyro'), async () => {
  if (rc.useGyro && gyro.on) rc.useGyro = false;
  else { rc.useGyro = true; if (!gyro.on) { try { await gyro.start(); gyro.calibrate(); } catch (e) { rc.useGyro = false; toast('📱 ' + errText(e)); } } }
  rcRender();
});
$('rc-stop').onclick = () => { rc.stop(); $('rc').classList.add('hidden'); $('rc-sync').classList.add('hidden'); rcWake?.release?.(); rcWake = null; show('home'); };

for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);
$('b-me').onclick = () => show('profile');
$('b-records').onclick = () => { if (locked('records')) return; show('records'); };
$('b-friends').onclick = () => { audio.unlock(); friendsOpen(true); };
$('b-friends-back').onclick = () => friendsOpen(false);
// Delen: deelmenu van de telefoon, of de tekst met link naar het klembord.
async function shareNow(msg, where) {
  const how = await share(msg);
  if (how === 'copied') toast('Link gekopieerd: plak hem in een berichtje');
  else if (how === 'fail') toast(`${msg.text} ${msg.url}`);
  if (how === 'shared' || how === 'copied') count(slug('deel', where), '', true);
}
$('b-share').onclick = () => { audio.unlock(); shareNow(shareMsg({ name: P.name, ed: ED }), 'menu'); };
$('b-board').onclick = () => show('board');
$('b-help').onclick = () => show('help');
$('b-settings').onclick = () => {
  $('p-feel').value = P.trainerFeel; $('p-feel-v').textContent = P.trainerFeel + '%';
  const sk = steerKind(); $('p-sens').value = sensOf(sk); $('p-sens-v').textContent = sensOf(sk);
  $('p-sens-n').textContent = `Geldt nu voor: ${SENS_KINDS[sk]}. Wordt per stuur onthouden; koppel een ander stuur om dat in te stellen. Hoger = gevoeliger.`;
  $('p-mvol').value = P.musicVol ?? 100; $('p-mvol-v').textContent = (P.musicVol ?? 100) + '%';
  $('p-svol').value = P.sfxVol ?? 100; $('p-svol-v').textContent = (P.sfxVol ?? 100) + '%';
  $('p-vshift').checked = P.vshift; $('p-sfx').checked = P.sfx;
  drawChannels();
  show('settings');
};
const applyVolumes = () => audio.setVolumes((P.musicVol ?? 100) / 100, (P.sfxVol ?? 100) / 100);
applyVolumes();
$('p-mvol').oninput = (e) => { P.musicVol = +e.target.value; $('p-mvol-v').textContent = P.musicVol + '%'; applyVolumes(); save(); };
$('p-svol').oninput = (e) => { P.sfxVol = +e.target.value; $('p-svol-v').textContent = P.sfxVol + '%'; applyVolumes(); save(); };
$('p-svol').onchange = () => { audio.unlock(); audio.sfx('bolt'); }; // even laten horen hoe hard het is
// Zwift-knop wakker houden (proef): de eerste keer meet het spel na hoeveel tijd hij in slaap valt, daarna een seintje ~10 s daarvoor.
function padWakeNote() {
  const w = (P.padWake ||= { on: false, T: 0, bad: false });
  $('p-padwake').checked = !!w.on;
  $('p-padwake-n').textContent = !w.on ? 'De knoppen vallen na een tijd zonder knopdruk in slaap. Zet dit aan om te proberen dat te voorkomen (kost iets meer batterij).'
    : w.bad ? 'Werkt niet bij jouw knop: hij viel toch in slaap. Druk op een knop om hem te wekken; het spel verbindt vanzelf opnieuw.'
    : w.T ? `Je knop viel na ${Math.round(w.T / 1000)} s zonder knopdruk in slaap. Het spel stuurt nu na ${Math.max(5, Math.round(w.T / 1000) - 10)} s een seintje.`
    : 'Nog niet gemeten: de eerste keer dat je knop in slaap valt, onthoudt het spel na hoeveel tijd. Druk dan op een knop om hem te wekken.';
}
padWakeNote();
$('p-padwake').onchange = (e) => { const w = (P.padWake ||= { on: false, T: 0, bad: false }); w.on = e.target.checked; if (w.on) { w.T = 0; w.bad = false; } save(); padWakeNote(); };
$('p-sens').oninput = (e) => { P.sens[steerKind()] = +e.target.value; $('p-sens-v').textContent = e.target.value; applySens(); save(); };
$('p-feel').oninput = (e) => { P.trainerFeel = +e.target.value; $('p-feel-v').textContent = P.trainerFeel + '%'; save(); };
for (const k of ['vshift', 'sfx']) $('p-' + k).onchange = (e) => { P[k] = e.target.checked; save(); audio.setOptions(P.music, P.sfx); };
audio.setOptions(P.music, P.sfx);
audio.setChannel(channelOf(P));
audio.onNotice((m) => toast(m));
// Overzicht van de kanalen in de instellingen, met het kanaal dat nu speelt vet
function drawChannels() {
  $('p-channels').innerHTML = CHANNELS.map((c) => `<li${c.id === audio.channel() ? ' class="now"' : ''}>${c.icon} <b>${c.name}</b> <small>${c.sound}</small></li>`).join('');
}
// Muziek uit of aan, met het knopje in beeld
function setMusic(on) {
  P.music = on; save(); audio.setOptions(P.music, P.sfx);
  if (race && P.music) audio.startMusic();
  drawMute();
}
function drawMute() {
  const b = $('h-mute');
  b.textContent = P.music ? '🔊' : '🔇';
  b.setAttribute('aria-pressed', String(!P.music));
  b.title = P.music ? 'Muziek uit (M)' : 'Muziek aan (M)';
}
drawMute();
$('help-items').innerHTML = Object.values(ITEMS).map((i) => `<div>${i.icon} <b>${i.name}</b> – ${i.hint}</div>`).join('');

// ---------- race-instellingen / lobby ----------
// Geen extra canvas opvragen bij Verder of de start van een rit (WB-138).
function drawProfile(svg, track) {
  const dbg = svg.id && svg.isConnected;
  if (dbg) mark(`profiel ${svg.id} ${track.n} stukjes`);
  const hoogte = +svg.getAttribute('height');
  const { y, paden } = hoogteprofiel(track, hoogte);
  svg.setAttribute('viewBox', `0 0 ${track.n} ${hoogte}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = paden.map(p => `<path fill="${esc(p.kleur)}" d="${p.d}"/>`).join('');
  if (dbg) mark('profiel klaar');
  return (h) => y(h) / hoogte * 100;
}

// Weg of veldrit, en lengtes in km met een komma.
const tagOf = (cx) => `<em class="ttag ${cx ? 'cx' : 'weg'}">${cx ? 'Veldrit' : 'Weg'}</em>`;
const kmTxt = (m) => (m / 1000).toFixed(1).replace('.', ',');
const TRACK_ORDER = () => [...TRACK_DEFS.filter((d) => !d.cx), ...TRACK_DEFS.filter((d) => d.cx)];
function renderSetup() {
  const lobby = !!room, canEdit = !room || room.isHost;
  // Koerstraining is alleen solo: de bots en berichten rekenen met één speler
  if (lobby && sel.mode === 'koers') sel.mode = 'race';
  $('m-koers').classList.toggle('hidden', lobby);
  const tr_ = sel.mode === 'training', wk_ = sel.mode === 'workout', kt_ = sel.mode === 'koers', race_ = !tr_ && !wk_ && !kt_;
  if (lobby) sel.wkMode = 'game'; // samen een workout = altijd de Game-modus
  // Twee stappen: eerst de modus en de baan (of het parcours), daarna de rest. Een gast ziet meteen de tweede stap.
  const detail = isDetail(), only = !modeChosen && canEdit;
  const mname = { race: 'Blitz Race', training: 'Vrije rit', koers: 'Koerstraining', workout: 'Workout' }[sel.mode] || 'Blitz Race';
  $('setup-title').textContent = lobby ? `👥 Vriendenrace${detail ? ' · ' + mname : ''}` : detail ? mname : 'Wat ga je rijden?';
  for (const [id, on] of [['m-race', race_], ['m-training', tr_], ['m-koers', kt_], ['m-workout', wk_]]) {
    $(id).classList.toggle('sel', on && !only); $(id).setAttribute('aria-pressed', on && !only); $(id).disabled = !canEdit;
    // op de telefoon staat de uitleg onder de kaarten
    if (on) $('mode-line').textContent = $(id).querySelector('.ml').textContent;
  }
  $('mode-row').classList.toggle('hidden', detail); $('mode-line').classList.toggle('hidden', detail || only);
  // nieuwe sessie: eerst alleen de vier modi, de rest komt na een keuze
  $('mode-row').classList.toggle('only', only);
  $('s-setup').classList.toggle('mode-only', only);
  $('plan-box').classList.toggle('hidden', !tr_ || detail);
  renderSum(canEdit, (race_ || tr_) && detail);
  $('wk-box').classList.toggle('hidden', !wk_);
  $('kt-box').classList.toggle('hidden', !kt_);
  document.querySelector('.card.opts').classList.toggle('hidden', (race_ || tr_) && !detail);
  $('o-laps-l').classList.toggle('hidden', tr_ || wk_ || kt_);
  renderPlan(canEdit);
  $('lobby-box').classList.toggle('hidden', !lobby);
  if (lobby) {
    $('room-code').textContent = room.code;
    // Een rij per speler: trainer of demo, en klaar of nog niet. De host start altijd zelf; klaar blokkeert niets.
    const src = trainer.connected ? 'trainer' : 'demo';
    if (room.isHost) { const me0 = room.players[0]; if (me0) { me0.ready = true; me0.src = src; } }
    else if (room.me.src !== src) { room.me.src = src; room.setReady(!!room.me.ready); }
    $('players').innerHTML = room.players.map((p) => `<div class="prow" style="border-color:${esc(p.color)}"><b>${esc(p.name)}${p.id === room.me.id ? (room.isHost ? ' 👑 (jij)' : ' (jij)') : p.id === 'p0' ? ' 👑' : ''}</b><span class="chip${p.src === 'trainer' ? '' : ' demo'}">${p.src === 'trainer' ? '🚴 trainer' : '⌨️ demo'}</span><span class="chip ${p.ready ? 'ok' : 'wait'}">${p.ready ? '✅ klaar' : '⏳ nog niet klaar'}</span></div>`).join('');
    $('lobby-note').textContent = room.isHost ? 'Je kunt altijd starten. Lege plekken kun je vullen met bots.' : 'De organisator kiest en start de race.';
    $('b-ready').textContent = room.me.ready ? '✅ Klaar' : 'Ik ben klaar';
  }
  $('b-ready').classList.toggle('hidden', !lobby || room.isHost);
  renderTracks(canEdit, race_);
  const maxBots = botLimit(sel.mode, lobby ? room.players.length : 1);
  $('o-botson').checked = sel.botsOn && maxBots > 0;
  $('o-botson').disabled = !canEdit || maxBots === 0;
  // 6 bots kan alleen solo in de koers; elders tonen we die keuze niet
  for (const o of $('o-bots').options) { o.disabled = +o.value > maxBots; o.hidden = +o.value === 6 && maxBots < 6; }
  const game = wk_ && sel.wkMode === 'game';
  const botsShown = wk_ ? game : $('o-botson').checked; // bij een workout horen bots bij de Game-modus
  const teamsOn = !!teamShape(); // met ploegen vullen bots vanzelf de lege plekken
  $('o-botson').parentElement.classList.toggle('hidden', wk_ || teamsOn);
  $('o-bots-l').classList.toggle('hidden', !botsShown || teamsOn);
  $('o-diff-l').classList.toggle('hidden', !botsShown && !teamsOn);
  renderTeams(canEdit, detail);
  $('o-fair').parentElement.classList.toggle('hidden', wk_ || kt_); // een workout-game is altijd eerlijk (t.o.v. FTP)
  const tt = tr_ && !!sel.ttt; // tegen de klok kan alleen nog in een vrije rit
  $('o-rubber').parentElement.classList.toggle('hidden', kt_ || (wk_ ? !game : tt)); // tijdrit: geen rubber banding
  $('o-jury').parentElement.classList.toggle('hidden', wk_ || kt_ || tt); // tijdrit en workout: er is geen jury
  $('o-fair-note').classList.toggle('hidden', wk_ || kt_);
  document.querySelector('.ghosts').classList.toggle('hidden', wk_ || kt_);
  // niets te kiezen: geen uitklapper; één instelling: die staat gewoon open, zonder kopje
  { const mo = $('more-opts'), n = [...mo.children].filter((el) => el.tagName !== 'SUMMARY' && !el.classList.contains('hidden')).length;
    mo.classList.toggle('hidden', !n); mo.classList.toggle('flat', n === 1); if (n === 1) mo.open = true; }
  $('o-erg').checked = store.wkErg ?? true; // ERG is een eigen keuze, ook in een kamer
  // Stuurhulp bij rustig rijden: workout Ride en vrije rit. In een vriendenrit zet de organisator hem aan; een gast mag hem uitzetten.
  const roomAssist = lobby && tr_ && !!sel.assistRoom;
  const assistOk = (wk_ && sel.wkMode === 'ride') || (tr_ && (!lobby || roomAssist));
  $('o-assist-wk-l').classList.toggle('hidden', !(wk_ && sel.wkMode === 'ride'));
  $('o-assist-tr-l').classList.toggle('hidden', !tr_ || (lobby && !canEdit && !roomAssist));
  $('o-assist-tr-t').textContent = lobby && canEdit ? 'Stuurhulp voor iedereen (ieder kan hem zelf uitzetten)' : 'Stuurhulp: je blijft vanzelf op de weg';
  const hasWheel = wheelOn(), assist = lobby ? roomAssist && (canEdit || joinAssist) : assistOn(P, hasWheel);
  $('o-assist-wk').checked = assistOn(P, hasWheel);
  $('o-assist-tr').checked = lobby && canEdit ? !!sel.assistRoom : tr_ ? assist : assistOn(P, hasWheel);
  const steers = !(wk_ && sel.wkMode === 'zen') && !(assistOk && assist);
  $('o-steer-note').textContent = steers && !hasWheel ? '🎮 Geen stuur gekoppeld: je stuurt met ← → of met de knoppen op het scherm. In bochten word je naar buiten geduwd als je niet stuurt.' : '';
  const rampSel = wk_ && !!allWorkouts().find((x) => x.id === sel.wk)?.ramp; // ramptest: zen of ride (met je schaduw), geen Game
  if (rampSel && sel.wkMode === 'game') sel.wkMode = 'ride';
  if (rampSel) $('o-assist-wk').checked = store.rampAssist !== false; // ramptest: stuurhulp staat standaard aan (uit te zetten)
  for (const b of $('wk-modes').children) { b.classList.toggle('sel', b.dataset.m === sel.wkMode); b.setAttribute('aria-checked', b.dataset.m === sel.wkMode); b.disabled = !canEdit || (lobby && b.dataset.m !== 'game') || (rampSel && b.dataset.m === 'game'); }
  $('wk-mode-note').textContent = { zen: 'Zen: geen wereld, alleen je klok, wattages en grafiek.', ride: 'Ride: alleen op de baan, zonder bots en power-ups.',
    game: 'Game: samen (of met bots) dezelfde workout, ieder op zijn eigen FTP, met power-ups. Alles in het spel raakt alleen je snelheid; je trainer doet gewoon de workout. Je snelheid volgt hoe goed je je doel haalt. De race eindigt na het laatste zware blok (🏁).' }[sel.wkMode];
  // zen: geen baan te kiezen; een race kiest de baan in de eerste stap
  $('tracks').classList.toggle('hidden', tr_ || kt_ || (wk_ && sel.wkMode === 'zen') || (race_ && detail));
  $('wk-track-note').classList.toggle('hidden', sel.wkMode === 'zen');
  $('wk-import').parentElement.classList.toggle('hidden', !canEdit);
  $('o-fair-note').textContent = sel.fair ? 'Iedereen die op zijn eigen FTP rijdt is even snel.' : 'Uit: snelheid volgt je watt per kilo (vul je gewicht in bij Renner).';
  $('o-laps').value = sel.laps; $('o-bots').value = Math.max(1, Math.min(sel.bots, maxBots || 1)); $('o-diff').value = sel.diff; $('o-fair').checked = sel.fair;
  $('o-ghost').checked = P.ghostRace; $('o-ghost-lap').checked = P.ghostLap; $('o-ghost-seg').checked = P.ghostSeg;
  $('o-rubber').checked = !!sel.rubber;
  $('o-jury').checked = sel.jury !== false;
  for (const id of ['o-laps', 'o-bots', 'o-diff', 'o-fair', 'o-rubber', 'o-jury']) $(id).disabled = !canEdit;
  $('o-ghost-l').classList.toggle('hidden', tr_); // een training heeft geen race-PR
  $('b-start').classList.toggle('hidden', !canEdit || ((race_ || tr_) && !detail));
  $('b-next').classList.toggle('hidden', !canEdit || !(race_ || tr_) || detail || only);
  if (only) $('b-start').classList.add('hidden');
  // terug bovenaan: eerst een stap terug, anders naar het menu (of de kamer uit)
  const back = canEdit && detail ? { race: 'Andere baan', training: 'Parcours aanpassen', workout: 'Andere workout', koers: 'Andere koers' }[sel.mode] : lobby ? 'Race verlaten' : 'Menu';
  $('b-back').textContent = '‹ ' + back;
  if (kt_) renderKoers(); // koerstraining: eerst kiezen, dan de briefing (met START)
  if (wk_) renderWorkouts(); // workout: eerst kiezen, dan baan en instellingen (met START)
  renderBar();
}
// De banen in twee groepen: wegparcours en veldritbanen. Een PR staat er alleen als je er een hebt.
function renderTracks(canEdit, race_) {
  const box = $('tracks');
  box.innerHTML = '';
  for (const [cx, head, line] of [[false, 'Wegparcours', 'Snelheid en slipstream: waaiers, kasseien en sprints.'], [true, 'Veldritbanen', 'Behendigheid: springen, sturen en obstakels ontwijken.']]) {
    const defs = TRACK_DEFS.filter((d) => !!d.cx === cx);
    if (!defs.length) continue;
    const g = document.createElement('div');
    g.className = 'tgroup ' + (cx ? 'cx' : 'weg');
    g.innerHTML = `<div class="tg-head"><h3 class="step">${head}</h3><span class="small">${line}</span></div><div class="tracks"></div>`;
    for (const d of defs) {
      const tr = getTrack(d.id), open = trackOpen(LIMITS, d.id);
      const b = document.createElement('button');
      b.className = 'track' + (sel.track === d.id ? ' sel' : '') + (open ? '' : ' locked');
      b.disabled = !canEdit;
      const pr = race_ ? getTime(ns(), `${d.id}|race|${sel.laps}`) : null;
      b.innerHTML = `<b>${open ? '' : '🔒 '}${d.name}</b><svg height="54" aria-hidden="true"></svg><span class="tmeta">${kmTxt(tr.length)} km · ${Math.round(tr.climbTotal)} hm per ronde</span><span class="small tdesc">${d.desc}</span>${pr ? `<span class="pr">🏆 PR ${fmtTime(pr)}</span>` : ''}`;
      b.onclick = () => {
        if (!open) { count(slug('slot', 'baan', d.id), '', true); showAccess('baan'); return; }
        sel.track = d.id; audio.prepare(d.music || d.id);
        // Blitz Race: na het kiezen van een baan meteen door naar de rest
        if (race_ && canEdit) { goStep('detail'); pushSettings(); } else pushSettings();
      };
      g.querySelector('.tracks').appendChild(b);
      drawProfile(b.querySelector('svg'), tr);
    }
    box.appendChild(g);
  }
}
// In welke stap zit je? Een gast in een kamer ziet altijd de tweede stap (alleen kijken).
// Stuurhulp: bij Ride en in een vrije rit. Solo kies je zelf (zonder stuur standaard aan; bij de ramptest ook);
// in een vriendenrit zet de organisator hem aan voor iedereen en mag ieder hem voor zichzelf uitzetten.
function assistFor(cfg) {
  if (cfg.workout) return cfg.wkMode === 'ride' && (cfg.workout.ramp ? store.rampAssist !== false : assistOn(P, wheelOn()));
  if (!cfg.plan) return false;
  if (!room) return assistOn(P, wheelOn());
  return !!cfg.assistRoom && (room.isHost || joinAssist);
}
// Is er een stuur gekoppeld (stuur, telefoon, remote of Zwift-knoppen)? Zo niet, dan stuur je met pijltjes of knoppen.
function wheelOn() { return sterzo.connected || gyro.on || (remote.connected && remote.steering) || pads.some((d) => d.connected); }
function isDetail() {
  if (room && !room.isHost) return true;
  if (sel.mode === 'workout') return sel.wkStep === 'detail';
  if (sel.mode === 'koers') return sel.ktStep === 'brief';
  return sel.step === 'detail';
}
function goStep(step) { mark('goStep ' + step); sel.step = step; renderSetup(); mark('renderSetup klaar'); $('ui').scrollTo(0, 0); mark('goStep klaar'); }
// Terug in de balk: eerst naar de vorige stap, pas daarna het scherm uit.
function stepBack() {
  if ((room && !room.isHost) || !isDetail()) return false;
  if (sel.mode === 'workout') sel.wkStep = 'pick';
  else if (sel.mode === 'koers') sel.ktStep = 'pick';
  else sel.step = 'pick';
  renderSetup(); $('ui').scrollTo(0, 0);
  return true;
}
// Bovenaan de tweede stap: wat je gekozen hebt, met een knop terug.
function renderSum(canEdit, on) {
  $('sum-box').classList.toggle('hidden', !on);
  if (!on) return;
  const race_ = sel.mode === 'race', cv = $('sum-prof');
  cv.classList.toggle('hidden', !race_);
  if (race_) {
    const d = TRACK_DEFS.find((x) => x.id === sel.track) || TRACK_DEFS[0], tr = getTrack(d.id);
    $('sum-title').innerHTML = `${esc(d.name)} ${tagOf(!!d.cx)}`;
    $('sum-meta').textContent = `${kmTxt(tr.length)} km · ${Math.round(tr.climbTotal)} hm per ronde`;
    drawProfile(cv, tr);
  } else {
    const st = planStats(sel.plan, { watt: planWatt(), warm: sel.warm, cool: sel.cool });
    $('sum-title').textContent = `ca. ${st.min} min · ${kmTxt(st.km * 1000)} km · ${Math.round(st.hm)} hm`;
    const names = sel.plan.map((p) => `${(TRACK_DEFS.find((x) => x.id === p.track) || {}).name || p.track}${p.laps > 1 ? ' ×' + p.laps : ''}`);
    $('sum-meta').textContent = [sel.warm ? 'warming-up' : '', ...names, sel.cool ? 'cooling-down' : ''].filter(Boolean).join(' › ');
  }
}
$('b-next').onclick = () => goStep('detail');
// De vaste balk onderin: wat je gaat rijden, en START (of "Ik ben klaar" voor een gast).
function renderBar() {
  const n = (k, one, more) => `${k} ${k === 1 ? one : more}`;
  const sh = teamShape(), bots = sel.botsOn ? Math.min(sel.bots, botLimit(sel.mode, room ? room.players.length : 1)) : 0;
  const who = sh ? `in ploegen · ${sh.n} ploegen van ${sh.size}` : 'ieder voor zich' + (bots ? ` · ${n(bots, 'bot', 'bots')}` : '');
  let sum = '', sub = '', short = '';
  if (sel.mode === 'training') {
    const st = planStats(sel.plan, { watt: planWatt(), warm: sel.warm, cool: sel.cool });
    sum = `ca. ${st.min} min · ${kmTxt(st.km * 1000)} km · ${Math.round(st.hm)} hm`;
    sub = isDetail() ? `Vrije rit · ${n(sel.plan.length, 'etappe', 'etappes')} · ${sel.ttt ? 'tegen de klok' : 'samen op de weg'} · ${who}` : `Vrije rit · ${n(sel.plan.length, 'etappe', 'etappes')}`;
    short = `${n(sel.plan.length, 'etappe', 'etappes')} · ${kmTxt(st.km * 1000)} km · ${sel.ttt ? (sh ? 'ploegentijdrit' : 'tijdrit') : 'vrije rit'}`;
  } else if (sel.mode === 'workout') {
    const w = room && !room.isHost ? sel.wkObj : allWorkouts().find((x) => x.id === sel.wk);
    const mode = room ? 'game' : sel.wkMode, tn = getTrack(sel.track).name;
    const pick = !(room && !room.isHost) && sel.wkStep !== 'detail';
    sum = w && !pick ? `${w.name} · ${Math.round(w.blocks.reduce((a, b) => a + b.dur, 0) / 60)} min` : 'Kies een workout';
    sub = `Workout · ${{ zen: 'Zen', ride: 'Ride', game: 'Game' }[mode]}${mode === 'zen' ? '' : ' · ' + tn}`;
    short = `${w ? w.name : 'Workout'} · ${tn}`;
  } else if (sel.mode === 'koers') {
    const brief = sel.ktStep === 'brief';
    sum = brief ? $('kt-title').textContent : 'Kies een koers';
    sub = brief ? `Koerstraining · ${sel.ktLen} min` : 'Koerstraining';
  } else {
    const t = getTrack(sel.track);
    sum = `${t.name} · ${n(sel.laps, 'ronde', 'rondes')} · ${kmTxt(t.length * sel.laps)} km`;
    sub = `Blitz Race · ${who}`;
    // eerste stap: alleen de baan
    if (!isDetail()) { sum = t.name; sub = 'Blitz Race · kies een baan'; }
    short = `${t.name} · ${n(sel.laps, 'ronde', 'rondes')} · Blitz Race`;
  }
  let top = '', topCls = '';
  if (room) {
    const ready = room.players.filter((p) => p.ready).length, host = room.players.find((p) => p.id === 'p0');
    if (room.isHost) { top = `${ready}/${room.players.length} klaar`; topCls = ready === room.players.length ? 'ok' : ''; sum = short || sum; }
    else { top = `${host ? host.name : 'De organisator'} organiseert`; sum = short || sum; sub = room.me.ready ? 'Wacht tot de organisator start…' : `${ready} van ${room.players.length} klaar`; }
  }
  $('sb-top').textContent = top; $('sb-top').className = topCls; $('sb-top').classList.toggle('hidden', !top);
  if (!modeChosen && (!room || room.isHost)) { sum = 'Kies wat je gaat rijden'; sub = ''; }
  $('sb-sum').textContent = sum; $('sb-sub').textContent = sub;
}
// ---------- ploegen ----------
const teamShape = () => { const m = /^(\d)x(\d)$/.exec(sel.teams || ''); return m && (sel.mode === 'race' || sel.mode === 'training') ? { n: +m[1], size: +m[2] } : null; };
const humans = () => (room ? room.players : [{ id: 'p0', name: P.name, color: P.color, ftp: P.ftp, kg: P.weight, lvl: levelOf(groupTotals(store).xp) }]);
// Wie zit in welke ploeg: gekozen ploeg als daar plek is, anders de kleinste ploeg. Iedereen even groot (bots vullen aan).
function teamPlan(players) {
  const sh = teamShape();
  if (!sh) return null;
  const size = Math.max(sh.size, Math.ceil(players.length / sh.n));
  const mem = Array.from({ length: sh.n }, () => []), rest = [];
  for (const p of players) { const t = sel.teamOf?.[p.id]; if (t >= 0 && t < sh.n && mem[t].length < size) mem[t].push(p); else rest.push(p); }
  for (const p of rest) mem.reduce((a, m) => (m.length < a.length ? m : a)).push(p);
  const teams = mem.map((_, i) => ({ id: 't' + i, name: String(sel.teamNames?.[i] || TEAM_DEFS[i].name).slice(0, 16), color: TEAM_DEFS[i].color }));
  return { teams, mem, size };
}
function renderTeams(canEdit, detail = true) {
  const race_ = sel.mode === 'race', tr_ = sel.mode === 'training';
  $('team-box').classList.toggle('hidden', (!race_ && !tr_) || !detail);
  if ((!race_ && !tr_) || !detail) return;
  // Vrije rit: eerst samen op de weg of tegen de klok. Daarna (ook bij een race) ieder voor zich of in ploegen.
  const tt = tr_ && !!sel.ttt, ploeg = !!teamShape();
  $('vk-box').classList.toggle('hidden', !tr_);
  const mark = (b, on) => { b.classList.toggle('sel', on); b.setAttribute('aria-checked', on); b.disabled = !canEdit; };
  for (const b of $('vk-seg').children) mark(b, (b.dataset.k === 'tt') === tt);
  for (const b of $('form-seg').children) mark(b, (b.dataset.f === 'ploeg') === ploeg);
  for (const b of $('team-shape').children) mark(b, b.dataset.t === sel.teams);
  $('form-solo').textContent = tt ? 'Jij alleen tegen de klok.' : race_ ? 'Iedereen rijdt voor zichzelf. Slipstream, power-ups en een sprint om de winst.' : 'Iedereen rijdt voor zichzelf.';
  $('form-ploeg').textContent = tt ? 'Samen tegen de klok. De tijd van je laatste renner telt.' : 'Rij samen met je ploeg. De renners van een ploeg tellen samen op.';
  $('teams-row').classList.toggle('hidden', !ploeg);
  const plan = teamPlan(humans());
  $('teams').classList.toggle('hidden', !plan); $('team-tools').classList.toggle('hidden', !plan);
  $('o-tttitems').value = sel.tttItems || 'off'; $('o-tttitems').disabled = !canEdit;
  $('ttt-row').classList.toggle('hidden', !tt);
  $('kind-note').textContent = tt ? 'Alleen de etappes zijn een tijdrit; in- en uitrijden doe je samen.' : '';
  if (!plan) return;
  const myId = room ? room.me.id : 'p0';
  $('teams').innerHTML = plan.mem.map((m, i) => {
    const t = plan.teams[i], mine = m.some((p) => p.id === myId);
    const rows = [...m.map((p, k) => `<div class="mem${canEdit && plan.teams.length > 1 ? ' movable' : ''}" data-p="${esc(p.id)}"${canEdit ? ' title="Tik om naar de volgende ploeg te verplaatsen"' : ''}><i style="background:${esc(p.color)}"></i><span class="nm">${esc(p.name)}${p.id === myId ? ' (jij)' : ''}</span><span class="bibn">#${(i + 1) * 10 + k + 1}</span></div>`),
      ...Array.from({ length: plan.size - m.length }, (_, k) => `<div class="mem bot">🤖 bot<span class="bibn">#${(i + 1) * 10 + m.length + k + 1}</span></div>`)];
    return `<div class="team" style="--tc:${t.color}"><input data-tn="${i}" value="${esc(t.name)}" maxlength="16" aria-label="Naam ploeg ${i + 1}"${canEdit ? '' : ' disabled'}>${rows.join('')}${mine ? '' : `<button class="ghost" data-join="${i}">Bij deze ploeg</button>`}</div>`;
  }).join('');
  $('t-fair').classList.toggle('hidden', !canEdit || humans().length < 2);
  $('team-note').textContent = `Lege plekken worden bots.${canEdit && humans().length > 1 ? ' Tik op een naam om die renner te verplaatsen.' : ''}`;
}
// Renner naar een ploeg; is die vol, dan ruilt de laatste daar van plek.
function setTeam(id, t) {
  const plan = teamPlan(humans());
  if (!plan || t < 0 || t >= plan.teams.length) return;
  const of = { ...(sel.teamOf || {}) };
  plan.mem.forEach((m, i) => m.forEach((p) => { of[p.id] = i; }));
  const cur = of[id];
  if (cur === t) return;
  if (plan.mem[t].length >= plan.size) { const swap = [...plan.mem[t]].reverse().find((p) => p.id !== id); if (swap) of[swap.id] = cur; }
  of[id] = t;
  sel.teamOf = of;
  pushSettings();
}
function pickTeam(t) { const id = room ? room.me.id : 'p0'; if (!room || room.isHost) setTeam(id, t); else room.send({ t: 'teampick', id, team: t }); }
$('vk-seg').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (!b || b.disabled) return; sel.ttt = b.dataset.k === 'tt'; if (!room) { store.ttt = sel.ttt; save(); } pushSettings(); };
$('form-seg').onclick = (e) => { const b = e.target.closest('button[data-f]'); if (!b || b.disabled) return; sel.teams = b.dataset.f === 'ploeg' ? store.teamShape || '2x2' : '0'; if (!room) { store.teams = sel.teams; save(); } pushSettings(); };
$('o-tttitems').onchange = (e) => { sel.tttItems = e.target.value; if (!room) { store.tttItems = sel.tttItems; save(); } pushSettings(); };
$('team-shape').onclick = (e) => { const b = e.target.closest('button[data-t]'); if (!b || b.disabled) return; sel.teams = b.dataset.t; if (!room) { store.teams = store.teamShape = sel.teams; save(); } pushSettings(); };
$('teams').onchange = (e) => {
  const i = e.target.dataset.tn;
  if (i == null) return;
  sel.teamNames = [...(sel.teamNames || TEAM_DEFS.map((t) => t.name))];
  sel.teamNames[+i] = e.target.value.trim().slice(0, 16) || TEAM_DEFS[+i].name;
  store.teamNames = sel.teamNames; save(); pushSettings();
};
$('teams').onclick = (e) => {
  const j = e.target.closest('[data-join]'), mv = e.target.closest('.mem.movable');
  if (j) { pickTeam(+j.dataset.join); return; }
  if (mv && (!room || room.isHost)) {
    const plan = teamPlan(humans()), id = mv.dataset.p, cur = plan.mem.findIndex((m) => m.some((p) => p.id === id));
    setTeam(id, (cur + 1) % plan.teams.length);
  }
};
// Eerlijk verdelen: sterkste eerst, in slangvolgorde over de ploegen (1-2-3-3-2-1…).
// Met "eerlijk" (t.o.v. FTP) telt het level, anders watt per kilo.
$('t-fair').onclick = () => {
  const sh = teamShape();
  if (!sh) return;
  const str = (p) => (sel.fair ? (p.lvl || 1) + Math.random() * 0.5 : (p.ftp || 200) / (p.kg || 75));
  const of = {};
  [...humans()].sort((a, b) => str(b) - str(a)).forEach((p, i) => { const row = Math.floor(i / sh.n), c = i % sh.n; of[p.id] = row % 2 ? sh.n - 1 - c : c; });
  sel.teamOf = of;
  pushSettings();
  toast('⚖️ Ploegen eerlijk verdeeld');
};

// Vrije rit: warming-up, de etappes (tik er een aan om de baan te kiezen), cooling-down. Daarboven "Verras me" en de totalen.
let planOpen = -1; // de etappe waarvan de baankiezer open staat
const sg = (store.sg ||= { dur: 60, ter: 'mix', climb: 'mid' });
// Verras me klapt pas uit na de eerste keer
let sgOpen = false;
const planWatt = () => effWatt({ ftp: P.ftp, weight: P.weight, fair: sel.fair });
const SG = { dur: [[30, '30 min'], [45, '45 min'], [60, '1 uur'], [90, '1,5 uur']], ter: [['weg', 'Weg'], ['veld', 'Veld'], ['mix', 'Mix']], climb: [['low', 'Weinig'], ['mid', 'Gemiddeld'], ['high', 'Veel']] };
function renderPlan(canEdit) {
  const dis = canEdit ? '' : ' disabled';
  if (planOpen >= sel.plan.length) planOpen = -1;
  const extra = (k, head, line) => `<button class="xrow${sel[k] ? ' on' : ''}" data-x="${k}" aria-pressed="${!!sel[k]}"${dis}><span><small>${head}</small><b>${line}</b></span><em>${sel[k] ? 'aan' : 'uit'}</em></button>`;
  const stages = sel.plan.map((st, i) => {
    const d = TRACK_DEFS.find((x) => x.id === st.track) || TRACK_DEFS[0], t = getTrack(d.id), open = i === planOpen;
    const picker = open ? `<div class="picker">${TRACK_ORDER().map((o) => { const tr = getTrack(o.id), ok = trackOpen(LIMITS, o.id);
      return `<button class="pk${o.id === d.id ? ' sel' : ''}" data-pick="${i}" data-track="${o.id}"${ok ? '' : ' disabled'}><span class="pk-h"><span class="pk-n"><b>${ok ? '' : '🔒 '}${o.name}</b>${tagOf(o.cx)}</span><small>${kmTxt(tr.length)} km<br>${Math.round(tr.climbTotal)} hm</small></span><svg height="40" aria-hidden="true" data-prof="${o.id}"></svg></button>`; }).join('')}</div>` : '';
    return `${i ? '<div class="portal">teleport</div>' : ''}<div class="stage${open ? ' open' : ''}"><div class="st-row"><button class="st-main" data-open="${i}" aria-expanded="${open}"${dis}><small>Etappe ${i + 1}</small><b>${d.name} <i class="chev">${open ? '▴' : '▾'}</i></b><span>${tagOf(d.cx)} ${kmTxt(t.length)} km · ${Math.round(t.climbTotal)} hm per ronde</span></button>`
      + `<div class="laps"><button data-less="${i}" aria-label="Minder rondes"${canEdit && st.laps > 1 ? '' : ' disabled'}>−</button><span>${st.laps} ronde${st.laps > 1 ? 's' : ''}</span><button data-more="${i}" aria-label="Meer rondes"${canEdit && st.laps < 5 ? '' : ' disabled'}>+</button><button data-del="${i}" aria-label="Etappe ${i + 1} verwijderen"${canEdit && sel.plan.length > 1 ? '' : ' disabled'}>✕</button></div></div>${picker}</div>`;
  }).join('');
  $('plan').innerHTML = extra('warm', 'Warming-up · 7 min', 'Rustig inrijden') + stages + extra('cool', 'Cooling-down · 7 min', 'Rustig uitrijden');
  for (const cv of $('plan').querySelectorAll('svg[data-prof]')) drawProfile(cv, getTrack(cv.dataset.prof));
  $('t-add').classList.toggle('hidden', !canEdit || sel.plan.length >= 8);
  const st = planStats(sel.plan, { watt: planWatt(), warm: sel.warm, cool: sel.cool }), hm = Math.round(st.hm);
  $('plan-tiles').innerHTML = [['Afstand', `${kmTxt(st.km * 1000)} km`, `${sel.plan.length} etappe${sel.plan.length > 1 ? 's' : ''}`, 'km'],
    ['Hoogte', `${hm} hm`, hm > 150 ? 'flink klimmen' : hm > 60 ? 'heuvelig' : 'vlak', 'hm'],
    ['Duur', `ca. ${st.min} min`, st.inUit ? `waarvan ${st.inUit} min in/uit` : `op ${P.ftp} W FTP`, 'min']].map(([l, v, n, c]) => `<div class="ptile ${c}"><small>${l}</small><b>${v}</b><span>${n}</span></div>`).join('');
  // Verras me: alleen wie de rit kiest
  // alleen met toegang tot alle banen; in de demo en speciale edities zijn er te weinig om uit te kiezen
  $('sg-box').classList.toggle('hidden', !canEdit || !!LIMITS);
  $('sg-box').classList.toggle('open', sgOpen); $('sg-filters').classList.toggle('hidden', !sgOpen);
  $('sg-note').textContent = sgOpen ? `Op maat van je FTP (${P.ftp} W).` : `Geen idee? Een parcours op maat van je FTP (${P.ftp} W).`;
  $('sg-go').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/></svg>${sgOpen ? 'Nieuw voorstel' : 'Verras me'}`;
  for (const k of ['dur', 'ter', 'climb']) $('sg-' + k).innerHTML = SG[k].map(([v, l]) => `<button data-v="${v}" class="${String(sg[k]) === String(v) ? 'sel' : ''}" aria-pressed="${String(sg[k]) === String(v)}">${l}</button>`).join('');
  $('sg-climb-row').classList.toggle('hidden', sg.ter === 'veld');
}
function planChanged() {
  store.training = { plan: sel.plan, warm: sel.warm, cool: sel.cool };
  save();
  pushSettings();
}
// Een nieuw voorstel: met de keuzes van nu, of met één keuze anders.
function suggestNow(patch = {}) {
  if (room && !room.isHost) return;
  Object.assign(sg, patch); store.sg = sg;
  sel.plan = suggestPlan({ ...sg, warm: sel.warm, cool: sel.cool, watt: planWatt(), open: TRACK_DEFS.filter((d) => trackOpen(LIMITS, d.id)).map((d) => d.id), seed: (Math.random() * 1e9) | 0 });
  planOpen = -1;
  planChanged();
}
for (const k of ['dur', 'ter', 'climb']) $('sg-' + k).onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) suggestNow({ [k]: k === 'dur' ? +b.dataset.v : b.dataset.v }); };
$('sg-go').onclick = () => {
  if (sgOpen) { suggestNow(); return; }
  // eerste keer: helemaal willekeurig, daarna staan de filters open
  const pick = (a) => a[Math.floor(Math.random() * a.length)][0];
  sgOpen = true;
  suggestNow({ dur: pick(SG.dur), ter: pick(SG.ter), climb: pick(SG.climb) });
};
$('plan').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || (room && !room.isHost)) return;
  const d = b.dataset, st = (k) => sel.plan[+d[k]];
  if (d.x) { sel[d.x] = !sel[d.x]; planChanged(); return; }
  if (d.open != null) { planOpen = planOpen === +d.open ? -1 : +d.open; renderSetup(); return; } // alleen hier: open of dicht
  if (d.pick != null && st('pick')) { st('pick').track = d.track; planOpen = -1; audio.prepare(d.track); planChanged(); return; }
  if (d.less != null && st('less')) { st('less').laps = Math.max(1, st('less').laps - 1); planChanged(); return; }
  if (d.more != null && st('more')) { st('more').laps = Math.min(5, st('more').laps + 1); planChanged(); return; }
  if (d.del != null && sel.plan.length > 1) { sel.plan.splice(+d.del, 1); planOpen = -1; planChanged(); }
};
$('t-add').onclick = () => {
  if (sel.plan.length >= 8) return;
  const open = TRACK_DEFS.filter((d) => trackOpen(LIMITS, d.id));
  sel.plan.push({ track: open[sel.plan.length % open.length].id, laps: 1 });
  planOpen = sel.plan.length - 1;
  planChanged();
};
$('m-race').onclick = () => { modeChosen = true; sel.mode = 'race'; sel.step = 'pick'; pushSettings(); };
$('m-koers').onclick = () => { if (locked('koers')) return; modeChosen = true; sel.mode = 'koers'; sel.ktStep = 'pick'; pushSettings(); };
$('m-training').onclick = () => { modeChosen = true; sel.mode = 'training'; sel.step = 'pick'; pushSettings(); };
$('m-workout').onclick = () => { if (locked('workout')) return; modeChosen = true; sel.mode = 'workout'; sel.wkStep = 'pick'; pushSettings(); };
$('o-erg').onchange = (e) => { store.wkErg = e.target.checked; save(); };
for (const id of ['o-assist-wk', 'o-assist-tr']) $(id).onchange = (e) => {
  if (id === 'o-assist-wk' && allWorkouts().find((x) => x.id === sel.wk)?.ramp) store.rampAssist = e.target.checked; // ramptest: eigen keuze, standaard aan
  // vriendenrit: de organisator zet hem aan voor iedereen, een gast kiest voor zichzelf
  else if (id === 'o-assist-tr' && room) { if (room.isHost) { sel.assistRoom = e.target.checked; pushSettings(); return; } joinAssist = e.target.checked; }
  else { P.assist = e.target.checked; P.assistSet = true; }
  save(); renderSetup();
};
$('wk-modes').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b || b.disabled) return; sel.wkMode = store.wkMode = b.dataset.m; save(); pushSettings(); };

// ---------- multiplayer ----------
function leaveRoom() {
  if (room) { room.onClosed = () => {}; room.close(); room = null; }
}
function wireRoom() {
  room.onRoster = () => { if (!race) renderSetup(); shareBoard(); };
  room.onSettings = (s) => { Object.assign(sel, s); if (!race) renderSetup(); };
  room.onStart = (cfg) => startRace(cfg);
  room.onGame = (m) => { if (m.t === 'board') { mergeEntry(m.e); return; }
    if (m.t === 'teampick') { if (room.isHost && room.players.some((p) => p.id === m.id) && Number.isInteger(m.team)) setTeam(m.id, m.team); return; } if (m.t === 'left') training?.gone.add(m.id); race?.onNet(m); };
  // De host gaat terug naar de kamer: wie nog rijdt rijdt uit, wie de uitslag bekijkt houdt die in beeld.
  room.onLobby = () => {
    if (race && !race.free) {
      lobbyReady = true;
      if (race.state === 'done') rerenderResults?.();
      else toast('De organisator is terug in de lobby – rij je race gerust uit');
      return;
    }
    endRace(); show('setup'); renderSetup();
  };
  // Kamer weg (bijv. de host is vertrokken): uitslag blijft staan, en een lopende rit kun je uitrijden (en opslaan).
  room.onClosed = (why) => {
    room = null;
    if (race) {
      race.room = null;
      toast(race.state === 'done' ? (why || 'Verbinding verbroken') : `${why || 'Verbinding verbroken'} – je kunt je rit uitrijden`);
      if (race.state === 'done') rerenderResults?.();
      return;
    }
    endRace(); show('home'); toast(why || 'Verbinding verbroken');
  };
}
$('b-ready').onclick = () => { if (!room || room.isHost) return; room.setReady(!room.me.ready); renderSetup(); };
$('b-host').onclick = async () => {
  audio.unlock();
  $('b-host').disabled = true;
  count('/kamer/gemaakt', '', true);
  room = new Room(makeCode(), true, { name: P.name, color: P.color, ftp: P.ftp, kg: P.weight, lvl: levelOf(groupTotals(store).xp) });
  try {
    await room.open();
    wireRoom();
    room.setSettings({ ...sel });
    show('setup'); renderSetup();
  } catch (e) { room?.close(); room = null; toast('Race organiseren mislukt: ' + e.message); }
  $('b-host').disabled = false;
};
$('b-join').onclick = () => { audio.unlock(); $('j-msg').textContent = ''; show('join'); $('j-code').focus(); };
$('b-dojoin').onclick = async () => {
  const code = $('j-code').value.trim().toUpperCase();
  if (code.length !== 4) { $('j-msg').textContent = 'Vul de 4 letters van de racecode in.'; return; }
  $('j-msg').textContent = 'Verbinden…';
  $('b-dojoin').disabled = true;
  count('/kamer/meedoen', '', true);
  room = new Room(code, false, { name: P.name, color: P.color, ftp: P.ftp, kg: P.weight, lvl: levelOf(groupTotals(store).xp) });
  wireRoom();
  const r = room;
  r.onClosed = () => {};
  try {
    await r.open();
    wireRoom();
    show('setup'); renderSetup();
  } catch (e) { r.close(); room = null; $('j-msg').textContent = e.message; }
  $('b-dojoin').disabled = false;
};
$('b-copy').onclick = async () => {
  if (HOSTED) { try { await navigator.clipboard.writeText(room.code); toast('Code gekopieerd'); } catch (e) { toast(room.code); } return; }
  // Een vriend zonder code rijdt mee in de demo.
  shareNow(shareMsg({ kind: 'race', name: P.name, room: room.code, ed: ED }), 'race');
};

// ---------- race ----------
const banners = [];
let bannerT = 0, wake = null;
function emit(type, data) {
  switch (type) {
    case 'count': popCount(data); audio.sfx('count'); break;
    case 'go': popCount('GO!'); audio.sfx('go'); break;
    case 'banner': if (banners.length < 3) banners.push(data); break;
    case 'radio': if (wk) { (wk.radioQ ||= []).push(data); if (wk.radioQ.length > 3) wk.radioQ.shift(); } break; // koerstraining: de ploegleider, één bericht tegelijk (zie wkHud)
    case 'sfx': audio.sfx(data); break;
    case 'shake': renderer.shake = Math.max(renderer.shake, data); break;
    case 'flash': renderer.flash = { color: data, a: 1 }; break;
    case 'stage': if (wk) finishWorkout(); else nextStage(); break;
    case 'finish': {
      audio.sfx('finish'); renderer.party();
      if (!wk && !(training && training.stages[training.idx + 1]?.kind === 'stage')) rideEnd('klaar');
      const r = race;
      if (!wk) noteEfforts(r, r.stats.secs); // eFTP: ook een race telt
      if (wk?.game) { // workout-game: finish na het laatste zware blok; de uitslag volgt na de cooling-down
        banners.push({ text: `🏁 FINISH! ${r.me.rank}e plaats`, sub: 'nu rustig uitrijden · de uitslag volgt na je workout', color: '#ffd166' });
        break;
      }
      // Na de laatste etappe eerst nog uitrijden; de uitslag komt daarna.
      if (training && training.stages[training.idx + 1]?.kind === 'cool') {
        banners.push({ text: r.riders.length > 1 ? `🏁 ${r.me.rank}e plaats!` : '🏁 Finish!', sub: fmtTime(r.me.finishTime, 2), color: '#ffd166' });
        setTimeout(() => { if (race === r) nextStage(); }, 3500);
      } else setTimeout(showResults, 1800);
      break;
    }
  }
}
function popCount(v) {
  const el = $('h-count');
  el.textContent = v;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}

// Vermogen: zie power.js (trainer, of alleen in een demo-rit het toetsenbord; na traineruitval 0 W).
function demoPower(dt) {
  if (wk && race?.state === 'race') { // demo-workout: het vermogen volgt vanzelf het doel
    const tg = wkTarget() ?? P.ftp * 0.6, s = performance.now() / 1000;
    if (wk.ramp && !wk.rampDone && tg > P.ftp * 1.3) return { power: tg * 0.45, cadence: 30 }; // demo: ergens moet je opgeven
    wk.demo = (wk.demo ?? tg) + (tg * (1 + 0.025 * Math.sin(s * 1.3) + 0.015 * Math.sin(s * 0.37)) - (wk.demo ?? tg)) * Math.min(1, dt * 1.5);
    return { power: wk.demo, cadence: 88 + 4 * Math.sin(s / 3) };
  }
  const p = input.demoPower(dt, P.ftp);
  return { power: p, cadence: p > 20 ? 60 + (p / P.ftp) * 28 : 0 };
}
function getPower(dt) {
  return readPower({ trainer, hr: hrm.value, realRide: race?.ns === 'real', demo: () => demoPower(dt) });
}
// Naar het volgende kanaal: Club Blitz, 8bit Blitz, daarna de radiozenders. Staat de muziek uit, dan gaat hij weer aan.
function nextTrack() {
  const name = audio.nextChannel();
  P.channel = audio.channel(); save();
  if (!P.music) setMusic(true);
  toast(name);
}
$('h-music').addEventListener('pointerdown', (e) => { e.preventDefault(); nextTrack(); });
$('h-music').addEventListener('click', (e) => { if (e.detail === 0) nextTrack(); });
$('h-mute').addEventListener('pointerdown', (e) => { e.preventDefault(); setMusic(!P.music); });
$('h-mute').addEventListener('click', (e) => { if (e.detail === 0) setMusic(!P.music); });

// Muziek: vertel de muziekmotor wat er gebeurt (sprint, klim, kasseien, laatste ronde, workoutblok, opbouw).
function musicState() {
  const r = race, me = r.me, az = r.activeZone?.zone?.type;
  const st = {
    intensity: me.power / (P.ftp * 1.5),
    zone: me.onCobble || me.inGutter ? 'cobble' : az === 'sprint' || az === 'climb' ? az : null,
    lastLap: r.laps > 1 && r.laps < 900 && !me.finished && Math.floor(Math.max(0, me.dist) / r.L) === r.laps - 1,
    finale: false, wkLevel: null, wkFree: false, riser: 0,
    done: r.state === 'done' && !(wk && !wk.ended),
  };
  if (wk && !wk.ended) {
    const p = wkAt(wk.w, wkTime());
    if (p.done) st.done = true;
    else {
      const f = blockFrac(wk.w, p.b, P.ftp), nx = p.next[0];
      st.wkLevel = f; st.wkFree = f == null;
      st.finale = wk.game && p.i === wk.finalIdx && !me.finished;
      // opbouw in de laatste 4 seconden vóór een zwaarder blok
      if (nx && p.left <= 4 && (blockFrac(wk.w, nx, P.ftp) ?? 0.6) > (f ?? 0.6) + 0.1) st.riser = p.left;
    }
  }
  audio.setState(st);
}

// ---------- workout tijdens de rit ----------
const wkTime = () => (race ? Math.max(0, race.time - race.t0 + race.wkOffset) : 0);
function wkTarget() { if (!wk || !race || wk.ended) return null; const p = wkAt(wk.w, wkTime()); return p.done ? null : targetW(wk.w, p.b, p.tIn, P.ftp, wk.bias); }
// Elke frame: piepjes bij de blokwissel, gemiddeld vermogen en een logregel per seconde.
function wkTick(dt) {
  if (!wk || wk.ended || paused || !(race.state === 'race' || (wk.game && race.state === 'done'))) return;
  const t = wkTime(), p = wkAt(wk.w, t), me = race.me;
  wk.p3 += (me.power - wk.p3) * Math.min(1, dt / 1.5); // ~3 s gemiddeld
  if (p.i !== wk.bi) {
    if (wk.bi >= 0) { audio.sfx('zone'); wk.flash = 1; }
    wk.bi = p.i; wk.beep = 4;
    if (wk.game && p.i === wk.finalIdx && !race.me.finished) banners.push({ text: '🏁 FINALE!', sub: 'laatste zware blok · aan het eind ligt de streep', color: '#ff3fa4' });
  }
  const l = Math.ceil(p.left);
  if (l <= 3 && l >= 1 && l < wk.beep && p.i < wk.w.blocks.length - 1) { wk.beep = l; audio.sfx('count'); }
  if (wk.ramp && !wk.rampDone) { // ramptest: de schaduw haakt af, en wie opgeeft gaat naar de cooling-down
    const tg = targetW(wk.w, p.b, p.tIn, P.ftp, wk.bias);
    if (!wk.shadowGone && wk.shadowW && t > RAMP_WARM && tg >= wk.shadowW) { wk.shadowGone = true; audio.sfx('pr'); banners.push({ text: '👤 SCHADUW AFGEHAAKT!', sub: 'nu ben je beter dan je FTP · hou vol', color: '#39ffb0' }); }
    if (rampGaveUp(wk.log) || p.b.kind === 'cool') rampEnd();
  }
  const sec = Math.floor(t);
  if (sec > wk.sec) { wk.sec = sec; wk.log.push({ t: sec, p: Math.round(me.power), tgt: targetW(wk.w, p.b, p.tIn, P.ftp, wk.bias), hr: me.hr || 0, cad: Math.round(me.cadence), bi: p.i }); }
}
// Ramptest voorbij (opgegeven, of alle treden gehad): uitslag uitrekenen en door naar de cooling-down.
function rampEnd() {
  if (!wk?.ramp || wk.rampDone) return;
  wk.rampDone = true; wk.rampRes = rampResult(wk.log);
  const cool = wk.w.blocks[wk.w.blocks.length - 1], left = cool.t0 - wkTime();
  if (left > 0) race.wkOffset += left;
  audio.sfx('lap');
  banners.push({ text: `🏁 ${wk.rampRes.best1} W`, sub: `beste minuut · FTP ${wk.rampRes.ftp} W${wk.shadowGone ? ' · schaduw verslagen' : ''} · rustig uitrijden`, color: '#ffd166' });
}
function wkBias(d) {
  // koerstraining: het doel ligt vast, geen −5%/+5%
  if (wk.koers) return;
  wk.bias = clamp(Math.round((wk.bias + d) * 100) / 100, -0.3, 0.3);
  audio.sfx('tick'); toast(wk.bias ? `Doel ${wk.bias > 0 ? '+' : ''}${Math.round(wk.bias * 100)}%` : 'Doel weer zoals gepland');
}
function wkErg() {
  if (!wk || wk.koers) return;
  wk.erg = !wk.erg;
  toast(wk.erg ? 'ERG aan: de trainer houdt het doel vast' : 'ERG uit: je voelt weer de helling');
}
// Knoppen op het scherm (reageren meteen, ook als er al een vinger op TRAP staat). Overslaan vraagt een tweede tik.
let skipArm = 0;
$('wk-easy').addEventListener('pointerdown', (e) => { e.preventDefault(); if (wk) wkBias(-0.05); });
$('wk-hard').addEventListener('pointerdown', (e) => { e.preventDefault(); if (wk) wkBias(0.05); });
$('wk-skip').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const b = $('wk-skip');
  if (performance.now() < skipArm) { skipArm = 0; b.classList.remove('confirm'); b.textContent = '⏭'; wkSkip(); return; }
  skipArm = performance.now() + 3000; b.classList.add('confirm'); b.textContent = 'Zeker? ⏭';
  setTimeout(() => { if (performance.now() >= skipArm) { b.classList.remove('confirm'); b.textContent = '⏭'; } }, 3100);
});
function wkSkip() {
  if (!wk || wk.koers || !race || race.state !== 'race') return;
  if (room) { toast('Tegen vrienden rijdt iedereen tegelijk: overslaan kan niet'); return; }
  const p = wkAt(wk.w, wkTime());
  if (p.done) return;
  if (wk.ramp && !wk.rampDone && wkTime() > RAMP_WARM) { rampEnd(); return; } // ramptest: overslaan = stoppen
  race.wkOffset += p.left + 0.01;
  toast(`${blockName(p.b)} overgeslagen`);
}
function wkHud() {
  const r = race, me = r.me, w = wk.w, t = Math.min(w.total, wkTime()), p = wkAt(w, t), b = p.b;
  const tg = p.done ? null : targetW(w, b, p.tIn, P.ftp, wk.bias), f = blockFrac(w, b, P.ftp);
  const bias = wk.bias ? ` (${wk.bias > 0 ? '+' : ''}${Math.round(wk.bias * 100)}%)` : '';
  setText($('wk-blk'), `${blockName(b).toUpperCase()}${f != null ? ` · ${w.unit === 'w' ? Math.round((b.a + b.b) / 2) + ' W' : Math.round(f * 100) + '% FTP'}` : ''}${bias}${wk.erg && tg != null && trainer.connected ? '' : tg != null && trainer.connected ? ' · ERG uit' : ''}`);
  const cue = cueAt(w, t), kt = wk.koers ? r.kt : null, tnow = performance.now();
  // Ploegleider: berichten na elkaar, elk minstens 5 s in beeld. Zit je achter de groep, dan past het geplande bericht
  // niet en zegt hij iets anders (cue.alt). Daaronder blijft de opdracht van het blok staan (of hoe ver je achter de groep zit).
  if (wk.radioQ?.length && (!wk.radio || tnow > wk.radio.until - 3000)) { wk.radio = { text: wk.radioQ.shift(), until: tnow + 8000 }; audio.sfx('radio'); }
  const radio = wk.radio && tnow < wk.radio.until ? wk.radio.text : null;
  const taskTxt = kt && !r.me.finished && r.state === 'race' && !p.done ? (kt.dropped ? `⚠️ ${Math.round(kt.gap / Math.max(3, kt.vP))} s achter: terug naar de groep` : b.task ? `🎯 ${b.task}` : '') : '';
  setText($('wk-task'), taskTxt); $('wk-task').classList.toggle('hidden', !taskTxt); $('wk-task').classList.toggle('warn', !!kt?.dropped);
  const shadowTxt = wk.ramp && !wk.rampDone && wk.shadowW ? (wk.shadowGone ? '👤 Schaduw afgehaakt: elke trede is winst' : `👤 Schaduw haakt af bij ${wk.shadowW} W`) : '';
  setText($('wk-cue'), radio || (cue ? (cue.alt && kt?.dropped ? cue.alt : cue.text) : shadowTxt || (kt ? '' : b.a == null ? 'Vrij rijden: trap wat je wilt' : b.cad ? `Cadans rond de ${b.cad}` : '')));
  setText($('wk-cd'), clock(p.left));
  $('wk-bar').style.width = `${(p.tIn / b.dur) * 100}%`;
  const pw = Math.round(wk.p3), now = $('wk-now');
  setHTML(now, `${pw}<small>W</small>`);
  const dev = tg ? pw / tg - 1 : 0;
  now.className = tg == null ? 'free' : Math.abs(dev) <= 0.05 ? '' : dev < 0 ? 'low' : 'high';
  setHTML($('wk-tgt'), tg == null ? '–' : `${tg}<small>W</small>`);
  setText($('wk-tgt-l'), `DOEL${bias}`);
  $('wk-c').classList.toggle('free', tg == null);
  if (wk.zen && wk.zc !== p.i) { wk.zc = p.i; $('zen-bg').style.setProperty('--zc', b.a == null ? '#5b5675' : zoneColor(f)); } // zen: achtergrond gloeit in de zonekleur
  $('wk-gauge').style.left = `${clamp(50 + (dev / 0.4) * 100, 0, 100)}%`;
  const cad = Math.round(me.cadence);
  setHTML($('wk-cad'), b.cad && Math.abs(cad - b.cad) > 8 ? `<span class="warn">${cad}</span>` : String(cad));
  setText($('wk-hr'), me.hr ? me.hr : '–');
  setText($('wk-tot1'), `${wk.koers ? 'KOERS' : 'WORKOUT'} · ${clock(t)} / ${clock(w.total)}`);
  setText($('wk-tot2'), `nog ${clock(w.total - t)}`);
  setHTML($('wk-next'), p.next.map((n, i) => { const nt = targetW(w, n, 0, P.ftp, wk.bias), nt2 = targetW(w, n, n.dur, P.ftp, wk.bias);
    return `<div><i style="background:${zoneColor(blockFrac(w, n, P.ftp))}"></i>${i ? 'dan' : 'straks'} ${esc(blockName(n).toLowerCase())} · ${clock(n.dur)}${nt == null ? '' : ` · ${nt === nt2 ? nt : nt + '→' + nt2} W`}</div>`; }).join(''));
  if (performance.now() - (wk.chartAt || 0) > 500) {
    wk.chartAt = performance.now();
    // Canvas volgt de getoonde maat (liggend, rechtop, zen), zodat de grafiek nooit uitgerekt is.
    const cv = $('wk-chart'), k = Math.min(2, devicePixelRatio || 1), cw = Math.round(cv.clientWidth * k), ch = Math.round(cv.clientHeight * k);
    if (cw && ch && (cv.width !== cw || cv.height !== ch)) { cv.width = cw; cv.height = ch; }
    drawWorkout(cv, w, { pad: 7 * k, top: 9 * k, bottom: 3 * k, now: t, log: wk.log, ftpLine: true, line: 1.5 * k, finish: wk.finish });
  }
}
// Zen: je ziet de weg niet, dus de renner stuurt zelf netjes over het midden.
const getSteer = (dt) => (wk?.zen && race ? clamp(-race.me.x * 2.5, -1, 1) : clamp(input.steer(dt) + sterzo.steer + gyro.steer + remote.steer, -1, 1));

let profielTop;
const PHONE = matchMedia('(max-height: 500px) and (orientation: landscape)'); // zelfde grens als in styles.css
function startRace(cfg) {
  mark('startRace'); frameN = 0; rideShots = []; lobbyReady = false; rerenderResults = null;
  if (gyro.on) gyro.calibrate(); // telefoonstuur: zoals je hem nu houdt is rechtdoor
  wk = cfg.workout ? { w: cfg.workout, mode: cfg.wkMode || (cfg.zen ? 'zen' : cfg.wgame ? 'game' : 'ride'), bias: 0, erg: store.wkErg ?? true, zen: !!cfg.zen, game: !!cfg.wgame,
    finish: cfg.wkFinish || 0, finalIdx: cfg.wkFinish ? cfg.workout.blocks.findIndex((b) => Math.abs(b.t0 + b.dur - cfg.wkFinish) < 0.5) : -1, log: [], sec: -1, bi: -1, p3: 0, beep: 4,
    ramp: !!cfg.workout.ramp, shadowFtp: cfg.shadowFtp || 0, shadowW: cfg.shadowW || 0, shadowGone: false, rampDone: false, rampRes: null } : null;
  if (wk && cfg.koers) Object.assign(wk, { koers: true, erg: false }); // koerstraining: altijd de helling, nooit ERG (zelf doseren)
  $('hud').classList.toggle('zen', !!wk?.zen); document.body.classList.toggle('zen', !!wk?.zen);
  $('hud').classList.toggle('workout', !!wk); $('hud').classList.toggle('wkgame', !!wk && !!cfg.wgame); $('hud').classList.toggle('koers', !!cfg.koers);
  $('wk').classList.toggle('hidden', !wk);
  $('wk-skip').classList.toggle('hidden', !!room); // in een kamer rijdt iedereen tegelijk
  lastCfg = cfg;
  rideNow = { kind: rideKind(cfg, raceKind(cfg)), src: trainer.connected ? 'trainer' : 'demo', room: !!room, ended: !!cfg.trial };
  // Stuur proberen (eerste keer) telt niet als rit.
  if (cfg.trial) count('/eerste/stuur-proberen', '', true);
  else {
    count(slug('rit', 'start', rideNow.kind, rideNow.src, rideNow.room && 'kamer'), '', true);
    count(rideNow.room ? `/spel/multiplayer/${room.players.length}-spelers` : '/spel/solo', rideNow.room ? 'Multiplayer' : 'Solo', true);
    for (const t of rideTracks(cfg)) count(slug('parcours', t.id), 'Parcours: ' + (t.name || TRACK_DEFS.find((d) => d.id === t.id)?.name || t.id), true);
  }
  mark('na tellen'); hideOverlay();
  training = null;
  if (cfg.plan) {
    const stages = [];
    if (cfg.warm) stages.push({ kind: 'warm', track: cfg.plan[0].track, laps: 1 });
    cfg.plan.forEach((s, i) => stages.push({ kind: 'stage', track: s.track, laps: s.laps, n: i + 1 }));
    if (cfg.cool) stages.push({ kind: 'cool', track: cfg.plan[cfg.plan.length - 1].track, laps: 1 });
    training = { stages, idx: 0, gone: new Set(), count: cfg.plan.length, courseLen: cfg.plan.reduce((a, s) => a + getTrack(s.track).length * s.laps, 0) };
  }
  paused = false;
  banners.length = 0; bannerT = 0;
  input.clear();
  renderer.confetti = [];
  mark('launch'); launch(cfg, null); mark('launch klaar');
  $('ui').classList.add('ingame');
  $('hud').classList.remove('hidden');
  $('h-count').textContent = '';
  renderer.resize(); mark('resize klaar');
  if (P.vshift && trainer.connected && !trainer.canControl) toast('Je trainer accepteert geen weerstandsopdrachten, dus virtueel schakelen werkt niet.');
  if (P.music) { mark('muziek'); audio.startMusic(); mark('muziek klaar'); }
  navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {});
}

// Start één race, of de huidige etappe van een training (carry = toestand uit de vorige etappe).
function launch(cfg, carry) {
  const st = training ? training.stages[training.idx] : { kind: 'race', track: cfg.track, laps: cfg.laps };
  if (cfg.koers) registerTrack(cfg.koers.def); // koerstraining: eigen baan, meegestuurd in cfg (ook naar de kamer)
  const track = getTrack(st.track);
  const meId = room ? room.me.id : 'p0';
  const iRunBots = !room || room.isHost;
  const riders = [
    ...cfg.roster.filter((p) => !training?.gone.has(p.id)).map((p) => ({ ...p, kind: p.id === meId ? 'me' : 'remote' })),
    ...cfg.bots.map((b) => ({ ...b, kind: iRunBots ? 'bot' : 'remote' })),
  ];
  const n = ns();
  const gk = raceKind(cfg); // tijdrit en ploegentijdrit hebben hun eigen PR-spook
  const ghost = !training && !cfg.workout && P.ghostRace ? getGhost(n, `${track.id}|${gk === 'race' ? 'ghost' : gk + 'ghost'}|${cfg.laps}`) : null;
  let extra = {};
  if (cfg.workout) extra = { mode: 'workout', timed: cfg.workout.total, wgame: !!cfg.wgame, wk: cfg.workout, wkFinish: cfg.wkFinish || 0, shadowW: cfg.shadowW || 0 };
  // Stuur proberen: meteen rijden (geen aftellen), geen spoken en geen records (zie trial in game.js).
  if (cfg.trial) extra = { trial: true, rolling: true, ghost: null, ghostLap: false, ghostSeg: false };
  if (training) {
    const all = training.stages, i = training.idx;
    const next = all.slice(i + 1).find((s) => s.kind === 'stage');
    const before = all.slice(0, i).filter((s) => s.kind === 'stage').reduce((a, s) => a + getTrack(s.track).length * s.laps, 0);
    const free = st.kind !== 'stage';
    extra = {
      mode: st.kind, training: true, stageIdx: i, stageN: st.n, stageCount: training.count, carry,
      open: st.kind === 'stage' && !!next,
      timed: free ? WARM_SECS : 0,
      rolling: free || (!!carry && all[i - 1].kind === 'stage'), // eerste etappe: aftellen; daarna vliegend door
      distOffset: st.kind === 'warm' ? -1e6 : st.kind === 'cool' ? training.courseLen : before,
      courseLen: training.courseLen,
      portalArch: next ? { text: '⚡ TELEPORT → ' + getTrack(next.track).name.toUpperCase(), color: '#7df9ff', portal: true } : null,
    };
    const mins = Math.round(WARM_SECS / 60);
    banners.push(st.kind === 'warm' ? { text: 'WARMING-UP', sub: `${mins} minuten rustig indraaien`, color: '#7df9ff' }
      : st.kind === 'cool' ? { text: 'COOLING-DOWN', sub: `${mins} minuten uitrijden`, color: '#7df9ff' }
      : { text: `ETAPPE ${st.n}/${training.count} · ${track.name.toUpperCase()}`, sub: `${st.laps} ronde${st.laps > 1 ? 's' : ''}`, color: '#ffd166' });
    if (carry) { renderer.flash = { color: '#ffffff', a: 1.4 }; audio.sfx('boost'); }
  }
  mark('new Race'); race = new Race({
    teams: cfg.workout && !cfg.koers ? null : cfg.teams || null, // koerstraining: jouw ploeg tegen een andere; vrije rit: ook in ploegen
    koers: cfg.koers?.race || null,
    ttt: cfg.workout || (training && st.kind !== 'stage') ? null : cfg.ttt || null, // training: alleen de etappes als tijdrit, in- en uitrijden samen
    track, laps: st.laps, seed: cfg.seed + (training ? training.idx : 0), riders, room, isHost: iRunBots, ns: n,
    jury: cfg.jury !== false, profile: { ...P, fair: cfg.fair, assist: assistFor(cfg) }, difficulty: cfg.diff, rubber: !!cfg.rubber, ghost, ghostLap: P.ghostLap, ghostSeg: P.ghostSeg, getPower, getSteer, emit, ...extra,
  });
  race.multi = !!room; mark('Race klaar');
  audio.setScene(wk?.zen ? 'zen' : track.music || track.id); // elke baan zijn eigen muziek
  // Training: de muziek van de volgende baan alvast klaarzetten, zodat hij na de teleport meteen wisselt.
  const nxt = training?.stages.slice(training.idx + 1).find((s) => s.track !== st.track);
  if (nxt) { const r = race; setTimeout(() => { if (race === r) audio.prepare(nxt.track); }, 10000); }
  profielTop = drawProfile($('h-prof'), track);
  $('h-dots').innerHTML = '';
}

function nextStage() {
  if (!race || !training) return;
  const carry = race.carryOut();
  training.idx++;
  if (training.idx >= training.stages.length) { training.idx--; race.state = 'done'; showResults(); return; }
  launch(lastCfg, carry);
}

function endRace() {
  boxClear();
  wk = null; $('wk').classList.add('hidden'); $('hud').classList.remove('workout', 'wkgame', 'zen'); document.body.classList.remove('zen');
  rerenderResults = null; lobbyReady = false;
  if (race) race.savePower();
  flushSave();
  training = null;
  race = null;
  clearInterval(resultsTimer);
  hideOverlay();
  audio.stopMusic();
  $('hud').classList.add('hidden');
  $('ui').classList.remove('ingame');
  trainer.release();
  wake?.release().catch(() => {}); wake = null;
}

// ---------- eerste keer: stuur proberen op de baan (WB-125) ----------
// Neon Polder met drie rustige bots (iemand om je vuurpijl op af te schieten). Vier vinkjes, dan naar het menu.
let trial = null;
function startTrial() {
  const free = COLORS.filter((c) => c !== P.color);
  const bots = [0, 1, 2].map((i) => ({ id: 'b' + i, name: BOT_NAMES[i + 1], color: free[i], skill: 0 }));
  startRace({ track: FIRST_RIDE.track, laps: 20, diff: 'makkelijk', fair: true, rubber: false, jury: false, seed: (Math.random() * 1e9) | 0,
    roster: [{ id: 'p0', name: P.name, color: P.color }], bots, trial: true });
  trial = { checks: {}, had: true };
  race.me.item = 'rocket';
  $('try').classList.remove('hidden'); $('hud').classList.add('try');
  tryRender();
}
function tryRender() {
  const c = trial.checks, rem = remote.connected;
  // Zonder stuur om recht te zetten (telefoon weg) hoeft dat vinkje niet.
  if (!rem && !sterzo.connected && !gyro.on) c.center = true;
  const how = rem ? { center: '🎯 op je telefoon', steer: 'links en rechts', hop: 'links op je telefoon', rocket: 'rechts op je telefoon' }
    : { center: 'C', steer: '← →', hop: 'J', rocket: 'spatie' };
  setHTML($('try-checks'), TRY_CHECKS.map(([k, l]) => `<div class="${c[k] ? 'ok' : ''}"><b>${c[k] ? '✓' : ''}</b><span>${l}<small>${how[k]}</small></span></div>`).join(''));
  const done = tryDone(c);
  $('try-done').classList.toggle('hidden', !done); $('try').classList.toggle('done', done);
}
function tryTick() {
  const c = trial.checks, me = race.me, was = tryDone(c);
  trySteer(c, me.steer || 0);
  if (me.hopT > 0) c.hop = true;
  if (trial.had && me.item !== 'rocket') c.rocket = true;
  trial.had = me.item === 'rocket';
  tryRender();
  if (!was && tryDone(c)) audio.sfx('pr');
}
function endTrial() {
  trial = null;
  $('try').classList.add('hidden'); $('hud').classList.remove('try');
  endRace();
  firstNext('try');
}
$('try-done').onclick = endTrial;
$('try-skip').onclick = endTrial;
// Kaart "Je eerste rit": Neon Polder, 1 ronde, 5 renners. De keuzes in het setupscherm blijven zoals ze waren.
$('hf-track').textContent = getTrack(FIRST_RIDE.track).name;
$('hf-sub').textContent = `${FIRST_RIDE.laps} ronde · ${FIRST_RIDE.bots + 1} renners`;
$('hm-first').onclick = () => {
  const keep = { mode: sel.mode, track: sel.track, laps: sel.laps, bots: sel.bots, botsOn: sel.botsOn, ttt: sel.ttt };
  Object.assign(sel, { mode: 'race', track: FIRST_RIDE.track, laps: FIRST_RIDE.laps, bots: FIRST_RIDE.bots, botsOn: true, ttt: false });
  $('b-start').onclick();
  Object.assign(sel, keep);
};

function quitToMenu() {
  rideEnd('gestopt');
  endRace();
  if (room?.isHost) { room.toLobby(); show('setup'); renderSetup(); }
  else if (room) { leaveRoom(); show('home'); }
  else { show('setup'); renderSetup(); }
}

function overlay(html) { const c = $('overlay-card'); c.innerHTML = html; c._v = null; $('overlay').classList.remove('hidden'); }
function hideOverlay() { $('overlay').classList.add('hidden'); clearInterval(resultsTimer); }

// Rit als .tcx-bestand opslaan; dat bestand kun je bij Strava uploaden.
const SAVE_BTN = '<button class="ghost act" id="ov-save"><span class="ic">💾</span> Rit opslaan voor Strava</button>';
const SHOT_BTN = '<button class="ghost act" id="ov-shot"><span class="ic">📸</span> Foto\'s downloaden</button>';
let rideShots = []; // momentopnames: kort na de start, halverwege en bij de finish

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function rideImages(r) {
  const st = r.stats, me = r.me, secs = st.secs.length;
  const avgP = secs ? st.secs.reduce((a, w) => a + w, 0) / secs : 0;
  const when = new Date(r.startedAt || Date.now()).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
  const where = r.wkName ? `Workout · ${r.wkName}` : r.training ? `Vrije rit · ${training ? training.count : ''} etappes` : r.track.name;
  const stats = [[`${(st.km || 0).toFixed(1)} km`, 'afstand'], [fmtTime(secs, 0), 'tijd'], [`${Math.round(avgP)} W`, 'gemiddeld'], [`${Math.round(st.hm || 0)} m`, 'hoogtemeters']];
  if (me.finished && r.riders.length > 1) stats.push([`${me.rank}/${r.riders.length}`, 'plaats']);
  const shots = r.zenShot ? [r.zenShot] : rideShots.slice(0, 3);
  if (!r.zenShot && shots.length < 3) shots.push(grab($('game'))); // ontbreekt er nog een: het beeld van nu
  if (!shots.length) shots.push(grab($('game')));
  return shots.map((s) => compose(s, `${where} · ${when}`, stats));
}
const canSave = (r) => r.ns === 'real' && r.stats.log.length > 5;
function wireSave(r) {
  const sb = $('ov-shot');
  // Eerst een voorbeeld van de foto's; per foto kies je of je hem downloadt.
  if (sb) sb.onclick = () => {
    const box = document.createElement('div');
    box.className = 'shots';
    rideImages(r).forEach((c, i, all) => {
      const f = document.createElement('figure'), b = document.createElement('button');
      b.className = 'ghost'; b.textContent = '⬇ Download';
      b.onclick = () => c.toBlob((blob) => {
        download(blob, tcxFilename(r.startedAt || Date.now()).replace('.tcx', all.length > 1 ? `-${i + 1}.jpg` : '.jpg'));
        b.textContent = '✓ Gedownload';
      }, 'image/jpeg', 0.92);
      f.append(c, b);
      box.append(f);
    });
    sb.replaceWith(box);
  };
  const b = $('ov-save');
  if (!b) return;
  b.onclick = () => {
    const tcx = buildTcx({ startedAt: r.startedAt, log: r.stats.log, name: `Watt Blitz – ${r.wkName || r.track.name}` });
    if (!tcx) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tcx], { type: 'application/vnd.garmin.tcx+xml' }));
    a.download = tcxFilename(r.startedAt);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    b.outerHTML = '<p class="small" id="ov-saved">Opgeslagen in je downloads. Upload het bestand op <a href="https://www.strava.com/upload/select" target="_blank" rel="noopener">strava.com/upload/select</a>.</p>';
    r.saved = true;
  };
}

// Spindown (kalibratie) van de trainer, vanuit de pauze (solo). Alleen als de trainer het via de game kan.
function showSpinDown() {
  let step = 'intro', low = 0, high = 0, reason = '', tick = 0;
  const back = '<button class="big" id="sp-back">Terug naar de pauze</button>';
  const draw = () => {
    const v = trainer.speedKmh || 0, inR = low && v >= low && v <= high + 3;
    const body = {
      intro: `<p>De trainer meet hoe snel het vliegwiel uitrolt en stelt zich daarop af.</p><p class="small">Tip: het beste resultaat krijg je als je trainer warm is, na zo'n 10 minuten rijden.</p><div class="menu"><button class="big" id="sp-go">Start</button><button class="ghost" id="sp-back">Terug</button></div>`,
      speed: `<p class="spin-do">Trap op tot <b>${low ? `${Math.round(low)}–${Math.round(high)}` : '…'} km/u</b></p><div class="spin-v${inR ? ' ok' : ''}">${v.toFixed(1)}<small> km/u</small></div><div class="menu"><button class="ghost" id="sp-stop">Afbreken</button></div>`,
      stop: `<p class="spin-do"><b>Stop met trappen</b></p><div class="spin-v">${v.toFixed(1)}<small> km/u</small></div><p class="small">Laat het wiel uitrollen tot de trainer klaar is.</p>`,
      ok: `<p class="spin-do">✅ Gekalibreerd</p><div class="menu">${back}</div>`,
      fail: `<p class="spin-do">❌ Kalibratie mislukt</p><p class="small">${esc(reason || 'onbekende fout')}. Probeer het nog eens, of gebruik de app van je trainer.</p><div class="menu"><button class="ghost" id="sp-go">Nog eens</button>${back}</div>`,
    }[step];
    overlay(`<h2>🔧 Kalibreren</h2>${body}`);
    if ($('sp-go')) $('sp-go').onclick = start;
    if ($('sp-back')) $('sp-back').onclick = () => { clearInterval(tick); hideOverlay(); paused = false; togglePause(); }; // terug naar het pauzemenu
    if ($('sp-stop')) $('sp-stop').onclick = () => trainer.cancelSpinDown();
  };
  const start = () => {
    step = 'speed'; low = high = 0; draw();
    clearInterval(tick); tick = setInterval(() => { if (step === 'speed' || step === 'stop') draw(); else clearInterval(tick); }, 250);
    trainer.spinDown((s) => { step = s.step; if (s.low) { low = s.low; high = s.high; } reason = s.reason || ''; if (s.step === 'ok') audio.sfx('pr'); draw(); });
  };
  draw();
}
function togglePause() {
  if (!race || race.state === 'done') return;
  if (trial) { endTrial(); return; }
  flushSave(); // pauze: een goed moment om weg te schrijven
  if (!$('overlay').classList.contains('hidden')) { paused = false; hideOverlay(); return; }
  paused = !room;
  if (paused) trainer.release(); // pauze: de weerstand eraf (ook een ERG-doel)
  overlay(`<h2>${room ? 'Race verlaten?' : 'Pauze'}</h2><div class="menu">
    <button class="big" id="ov-resume">Verder rijden</button>
    ${room ? '' : '<button class="ghost" id="ov-restart">Opnieuw</button>'}
    ${race.timed && (race.mode === 'cool' || race.mode === 'warm') && (race.mode === 'cool' || !room) ? `<button class="ghost" id="ov-skip">${race.mode === 'warm' ? 'Warming-up' : 'Cooling-down'} overslaan</button>` : ''}
    ${wk && !wk.koers ? `${room ? '' : '<button class="ghost" id="ov-wkskip">⏭ Blok overslaan</button>'}<button class="ghost" id="ov-erg">ERG ${wk.erg ? 'uitzetten' : 'aanzetten'}</button><button class="ghost" id="ov-easy">−5%</button><button class="ghost" id="ov-hard">+5%</button>` : ''}
    ${sterzo.connected || gyro.on ? '<button class="ghost" id="ov-center">🎯 Stuur recht zetten</button>' : ''}${!room && trainer.connected && trainer.canSpinDown ? '<button class="ghost" id="ov-spin">🔧 Kalibreren</button>' : ''}<button class="ghost" id="ov-dev">🔌 Apparaten</button><button class="ghost" id="ov-quit">Stoppen</button></div><div class="menu">${canSave(race) ? SAVE_BTN : ''}${race.stats.secs.length > 5 ? SHOT_BTN : ''}</div>`);
  wireSave(race);
  $('ov-resume').onclick = () => { paused = false; hideOverlay(); };
  $('ov-dev').onclick = openDevices;
  if ($('ov-spin')) $('ov-spin').onclick = showSpinDown;
  if ($('ov-center')) $('ov-center').onclick = () => { centerSteer(); paused = false; hideOverlay(); };
  if (!room) $('ov-restart').onclick = () => startRace({ ...lastCfg, seed: (Math.random() * 1e9) | 0 });
  $('ov-quit').onclick = quitToMenu;
  if ($('ov-skip')) $('ov-skip').onclick = () => { const r = race; paused = false; hideOverlay(); r.timed = 0.001; };
  if (wk) {
    if ($('ov-wkskip')) $('ov-wkskip').onclick = () => { paused = false; hideOverlay(); wkSkip(); };
    if ($('ov-erg')) $('ov-erg').onclick = () => { paused = false; hideOverlay(); wkErg(); };
    if ($('ov-easy')) $('ov-easy').onclick = () => wkBias(-0.05);
    if ($('ov-hard')) $('ov-hard').onclick = () => wkBias(0.05);
    if (race.time - race.t0 > 60 && !room) $('ov-quit').onclick = () => finishWorkout(true); // gestopt: toch even nabespreken
  }
}

// ---------- workout klaar: nabespreking ----------
function finishWorkout(partial = false) {
  if (!race || !wk || wk.ended) return;
  const r = race, w = wk.w, log = wk.log;
  wk.ended = true; wk.partial = partial;
  rideEnd(partial ? 'gestopt' : 'klaar');
  r.state = 'done'; r.ended = true; r.wkName = w.name; paused = false;
  hideOverlay();
  const raced = wk.game && r.me.finished && r.riders.length > 1;
  addStats(store, { km: Math.max(0, r.stats.km || 0), xp: Math.round((log.length / 60) * 3), races: raced ? 1 : 0, wins: raced && r.me.rank === 1 ? 1 : 0 }, r.ns === 'real');
  if (wk.ramp && !wk.rampDone && log.length > RAMP_WARM + 60) rampEnd(); // gestopt via het menu: toch een uitslag
  noteEfforts(r, log.map((e) => e.p), wk.rampRes);
  r.savePower(); save();
  if (wk.game && r.me.finished) { audio.sfx('lap'); showResults(); return; } // game: eerst de uitslag (met jury), de nabespreking zit eronder
  audio.sfx('finish'); if (!partial) renderer.party();
  showWkSummary();
}
// eFTP: na elke echte rit (met trainer) de beste inspanningen bewaren; een ramptest telt apart mee.
function noteEfforts(r, secs, ramp = null) {
  if (r.ns !== 'real' || r.effortsNoted) return;
  r.effortsNoted = true;
  store.efforts = addRide(store.efforts, bestEfforts(secs), Date.now(), ramp && ramp.ftp ? { ftp: ramp.ftp } : null);
}
// Lijkt je FTP gestegen? Een regel met een knop om hem over te nemen (in de uitslag en de nabespreking).
// Na een rit wél met een knop om hem over te nemen (op het startscherm alleen de schatting).
const ftpTipHtml = () => { const e = estimate(store.efforts); return improved(e, P.ftp) ? `<p class="ftp-tip">📈 Je FTP lijkt gestegen: <b>${e.ftp} W</b> (was ${P.ftp} W, uit ${esc(e.src)}). <button class="ghost" id="ov-ftp" data-ftp="${e.ftp}">Overnemen</button></p>` : ''; };
function wireFtpTip() { const b = $('ov-ftp'); if (b) b.onclick = () => { setFtp(+b.dataset.ftp); save(); $('p-ftp').value = P.ftp; b.parentElement.innerHTML = `✓ Je FTP is nu <b>${P.ftp} W</b>.`; }; }
// Nabespreking van de workout (ook bereikbaar vanaf de uitslag in de Game-modus).
function showWkSummary() {
  const r = race, w = wk.w, log = wk.log, partial = wk.partial;
  const ftp = P.ftp, m = metrics(log.map((e) => e.p), ftp);
  const hrs = log.filter((e) => e.hr > 0).map((e) => e.hr);
  const work = (b) => !['warm', 'cool', 'free'].includes(b.kind) && b.label !== 'Herstel' && b.dur >= 30;
  const rows = [];
  let inAll = 0, nAll = 0;
  w.blocks.forEach((b, i) => {
    const es = log.filter((e) => e.bi === i);
    if (!es.length) return;
    const tg = es.filter((e) => e.tgt), avg = es.reduce((a, e) => a + e.p, 0) / es.length;
    const inZ = tg.length ? tg.filter((e) => Math.abs(e.p / e.tgt - 1) <= 0.05).length / tg.length : null;
    if (work(b) && inZ != null) { inAll += inZ * tg.length; nAll += tg.length; }
    const medal = !work(b) || inZ == null ? '' : inZ >= 0.9 ? '🥇' : inZ >= 0.75 ? '🥈' : inZ >= 0.5 ? '🥉' : '';
    const tAvg = tg.length ? Math.round(tg.reduce((a, e) => a + e.tgt, 0) / tg.length) : null;
    rows.push(`<tr><td><i class="wk-sw" style="background:${zoneColor(blockFrac(w, b, ftp))}"></i>${esc(blockName(b))}</td><td>${clock(es.length)}</td><td>${tAvg ?? '–'}${tAvg ? ' W' : ''}</td><td><b>${Math.round(avg)} W</b></td><td>${inZ == null ? '–' : Math.round(inZ * 100) + '%'}</td><td class="wk-medal">${medal}</td></tr>`);
  });
  const zone = nAll ? Math.round((inAll / nAll) * 100) : null;
  overlay(`<h2>${partial ? '⏹ Workout gestopt' : '✅ Workout klaar!'}</h2><p class="rv-sub">${esc(w.name)} · ${clock(log.length)}${partial ? ` van ${clock(w.total)}` : ''}${zone != null ? ` · ${zone}% in de zone` : ''}</p>
    ${wk.ramp && wk.rampRes ? rampHtml(wk) : ''}${ftpTipHtml()}
    <canvas id="wk-sum-chart" width="1200" height="220" style="width:100%;height:auto;border-radius:12px;background:#0d0626"></canvas>
    <div class="statgrid">
      <div><b>${Math.round(m.avg)} W</b>gemiddeld</div><div><b>${Math.round(m.np)} W</b>NP</div><div><b>${m.if.toFixed(2)}</b>IF</div><div><b>${Math.round(m.tss)}</b>TSS</div>
      <div><b>${Math.round(log.reduce((a, e) => a + e.p, 0) / 1000)} kJ</b>arbeid</div>${hrs.length ? `<div><b>${Math.round(hrs.reduce((a, h) => a + h, 0) / hrs.length)}</b>❤ gemiddeld</div><div><b>${Math.max(...hrs)}</b>❤ max</div>` : ''}<div><b>${(r.stats.km || 0).toFixed(1)}</b>km</div>
    </div>
    <p><b>Per blok</b></p><table class="wk-sum"><tr><th>Blok</th><th>Tijd</th><th>Doel</th><th>Gereden</th><th>In zone</th><th></th></tr>${rows.join('')}</table>
    <p class="small">In de zone = binnen 5% van je doel. 🥇 90% of meer · 🥈 75% · 🥉 50%. NP, IF en TSS zeggen hoe zwaar de workout was (een uur op je FTP = 100 TSS).</p>
    ${r.ns === 'demo' ? '<p class="small">Demo-modus: het vermogen volgde vanzelf het doel.</p>' : ''}
    ${rateFor(r) ? '<div id="ov-rate" class="rate"></div>' : ''}
    <div class="menu">${canSave(r) ? (r.saved ? '<p class="small">Rit opgeslagen.</p>' : SAVE_BTN) : ''}${SHOT_BTN}</div>
    <div class="menu">${wk.game && r.me.finished ? '<button class="big" id="ov-res">🏆 Uitslag</button>' : ''}${room ? '' : `<button class="${wk.game && r.me.finished ? 'ghost' : 'big'}" id="ov-again">Nog een keer</button>`}<button class="ghost" id="ov-quit">${room ? 'Race verlaten' : 'Menu'}</button></div>`);
  drawWorkout($('wk-sum-chart'), w, { pad: 16, top: 14, bottom: 8, log, ftpLine: true, line: 3, avg: 10, finish: wk.finish });
  if ($('ov-res')) $('ov-res').onclick = () => showResults('final');
  if (wk.zen) { // zen: de grafiek is de ritfoto
    const shot = document.createElement('canvas'); shot.width = 1600; shot.height = 900;
    const g = shot.getContext('2d'), ch = document.createElement('canvas'); ch.width = 1400; ch.height = 520;
    drawWorkout(ch, w, { pad: 10, top: 16, bottom: 4, log, ftpLine: true, line: 4, avg: 10 });
    g.fillStyle = '#0a0418'; g.fillRect(0, 0, 1600, 900); g.drawImage(ch, 100, 190);
    r.zenShot = shot;
  }
  if ($('ov-again')) $('ov-again').onclick = () => startRace({ ...lastCfg, seed: (Math.random() * 1e9) | 0 });
  $('ov-quit').onclick = quitToMenu;
  wireFtpTip();
  mountRate(r);
  if ($('ov-rampftp')) $('ov-rampftp').onclick = (e) => { setFtp(+e.target.dataset.ftp); save(); $('p-ftp').value = P.ftp; e.target.outerHTML = `<b>✓ Je FTP is nu ${P.ftp} W</b>`; };
  wireSave(r);
}
// Uitslag van de ramptest: beste minuut, nieuwe FTP, en of je je schaduw versloeg.
function rampHtml(w) {
  const res = w.rampRes, demo = race.ns === 'demo', up = res.ftp - P.ftp;
  return `<div class="ramp-res"><div><b>${res.best1} W</b>beste minuut</div><div><b>${res.ftp} W</b>FTP (75%)</div><div><b>${up >= 0 ? '+' : ''}${up} W</b>t.o.v. nu</div></div>
    <p class="rv-sub">${w.shadowGone ? `👤 Schaduw (${w.shadowFtp} W) verslagen!` : `👤 Je schaduw (${w.shadowFtp} W) hield het langer vol: hij haakte af bij ${w.shadowW} W.`}</p>
    ${demo ? '<p class="small">Demo: je FTP wordt niet aangepast.</p>' : res.ftp && res.ftp !== P.ftp ? `<div class="menu"><button class="big" id="ov-rampftp" data-ftp="${res.ftp}">Opslaan als mijn FTP (${res.ftp} W)</button></div>` : ''}`;
}

// Uitslag in stappen: eerst de voorlopige uitslag (zonder jury), dan de jurybeslissing per renner,
// en dan de definitieve uitslag met wie er stegen of zakten, de segmentwinnaars en de eindtruien.
// Het scherm hangt niet af van de host: gaat die terug naar de kamer of weg, dan blijft het gewoon staan.
const WAIT_MAX = 90, PRE_SECS = 3.5, JURY_STEP = 2.2;
function showResults(jump) {
  if (!race) return;
  flushSave(); // nu staat het beeld stil: de tijden en spoken van deze race wegschrijven
  shareBoard(); // nieuwe tijden meteen delen met de kamer
  const r = race;
  const rv = { phase: jump || 'wait', t: performance.now(), mine: performance.now(), shown: -1 };
  const go = (phase) => { rv.phase = phase; rv.t = performance.now(); rv.shown = -1; };
  const secs = () => (performance.now() - rv.t) / 1000;
  const fmt = (x) => (x != null ? fmtTime(x, 2) : '…');
  const dot = (x) => `<span style="color:${esc(x.color)}">●</span>`;
  const penList = (x) => {
    const g = {};
    for (const p of x.pens) { const k = juryWhat(p.why, null); (g[k] ||= { n: 0, secs: 0, vic: [] }); g[k].n++; g[k].secs += p.secs; if (p.vic) g[k].vic.push(p.vic); }
    return Object.entries(g).map(([k, v]) => `${v.n > 1 ? v.n + '× ' : ''}${esc(k)}${v.vic.length ? ` <small>(${esc([...new Set(v.vic)].join(', '))})</small>` : ''} <b>+${v.secs} s</b>`).join('<br>');
  };
  const buttons = () => room
    ? room.isHost ? '<button class="big" id="ov-lobby">Terug naar de lobby</button>'
      : lobbyReady ? '<button class="big" id="ov-room">Naar de lobby</button><button class="ghost" id="ov-quit">Verlaten</button>'
        : '<p class="small">Wacht op de organisator voor de volgende race… Dit scherm blijft staan.</p><button class="ghost" id="ov-quit">Verlaten</button>'
    : r.multi ? '<button class="big" id="ov-quit">Menu</button>'
      : '<button class="big" id="ov-again">Nog een keer</button><button class="ghost" id="ov-quit">Menu</button>';
  const render = () => {
    if (race !== r) return;
    const res = r.results(), st = r.stats, me = r.me;
    const done = res.filter((x) => x.finished);
    const pending = res.some((x) => !x.finished && !x.dnf);
    // fases doorlopen
    if (rv.phase === 'wait' && (!pending || (performance.now() - rv.mine) / 1000 > WAIT_MAX)) go('pre');
    const judged = done.filter((x) => x.penalty > 0).sort((a, b) => a.raw - b.raw);
    const jury = !r.ttt && r.jury !== false; // in een tijdrit of met de jury uit: meteen de uitslag
    if (rv.phase === 'pre' && (secs() > PRE_SECS || !jury)) go(judged.length && jury ? 'jury' : 'final');
    if (rv.phase === 'jury') {
      const n = Math.min(judged.length, Math.floor(secs() / JURY_STEP) + 1);
      if (n > rv.shown) { rv.shown = n; audio.sfx('whistle'); }
      if (secs() > judged.length * JURY_STEP + 1.5) go('final');
    }
    const preRank = new Map([...done].sort((a, b) => a.raw - b.raw).map((x, i) => [x.id, i + 1]));
    let body;
    if (rv.phase === 'wait' || rv.phase === 'pre') {
      const preT = timeCells(res, 'raw');
      const rows = [...res].sort((a, b) => (a.finished && b.finished ? a.raw - b.raw : a.finished ? -1 : b.finished ? 1 : 0))
        .map((x) => `<tr class="${x.me ? 'me' : ''}"><td>${x.finished ? preRank.get(x.id) : x.dnf ? '–' : ''}</td><td>${dot(x)} ${esc(x.name)}</td><td>${x.finished || x.dnf ? preT.get(x.id) : 'nog onderweg…'}</td></tr>`).join('');
      body = `<h2>🏁 Binnen!</h2><p class="rv-sub">${rv.phase === 'wait' ? 'Voorlopige uitslag · wachten op de rest van het veld…' : (jury ? 'Voorlopige uitslag · de jury beraadt zich… ⚖️' : 'Voorlopige uitslag')}</p>
        <table class="rv-table">${rows}</table>
        <div class="menu"><button class="ghost" id="ov-skip">${rv.phase === 'wait' ? 'Uitslag nu' : 'Overslaan'} ⏭</button></div>`;
    } else if (rv.phase === 'jury') {
      const items = judged.slice(0, rv.shown).map((x, i) => `<div class="jury-item${i === rv.shown - 1 ? ' new' : ''}${x.me ? ' me' : ''}"><div>${dot(x)} <b>${esc(x.name)}</b></div><div>${penList(x)}</div></div>`).join('');
      body = `<div class="jury"><div class="jury-title">⚖️ JURYBESLISSING</div><p class="rv-sub">De jury heeft de beelden bekeken en deelt tijdstraffen uit.</p>${items}</div>
        <div class="menu"><button class="ghost" id="ov-skip">Overslaan ⏭</button></div>`;
    } else {
      const cl = r.classification();
      const icons = (id) => (cl.green?.id === id ? JERSEY_SVG : '') + (cl.kom?.id === id ? POLKA_SVG : '') + (cl.cass?.id === id ? CASS_SVG : '');
      const tcell = timeCells(res); // de winnaar met zijn tijd, de rest met het verschil
      const rows = res.map((x, i) => {
        const mv = x.finished && preRank.get(x.id) != null ? preRank.get(x.id) - x.rank : 0;
        return `<tr class="rv-row${x.me ? ' me' : ''}"${rv.still ? '' : ` style="animation-delay:${(res.length - 1 - i) * 0.25}s"`}><td>${x.rank ?? '–'}</td><td>${dot(x)} ${x.bib ? `<small>#${x.bib}</small> ` : ''}${esc(x.name)} ${icons(x.id)}</td>
          <td>${tcell.get(x.id)}${x.penalty ? ` <small class="pen">⚖️ +${x.penalty} s</small>` : ''}</td><td class="mv ${mv > 0 ? 'up' : mv < 0 ? 'down' : ''}">${mv > 0 ? '▲' + mv : mv < 0 ? '▼' + -mv : ''}</td></tr>`;
      }).join('');
      const win = me.rank === 1 && res.length > 1;
      const myRow = res.find((x) => x.me);
      const ts = r.teamStandings(); // ploegenklassement (alle renners opgeteld), of null
      if (ts && !pending) saveTeamRecords(r, ts);
      const teamBlock = ts ? `<p><b>${r.ttt ? '⏱️ Ploegentijdrit · de laatste renner telt' : '👥 Ploegenklassement'}</b>${ts.some((t) => !t.done) ? ' <small>· voorlopig, nog niet iedereen is binnen</small>' : ''}</p><table class="rv-table">${ts.map((t, i) => `<tr class="rv-row${t.id === me.team ? ' me' : ''}"><td>${i ? i + 1 : '🏆'}</td>
        <td><span class="tdot" style="background:${esc(t.color)}"></span><b>${esc(t.name)}</b><br><small>${t.riders.map((x) => `#${x.bib} ${esc(x.name)}${x.dnf ? ' (gestopt: +30 s)' : ''}`).join(' · ')}</small></td><td>${i ? fmtGap(t.gap) : fmtTime(t.total, 2)}</td></tr>`).join('')}</table>
        ${ts[0].id === me.team && ts.length > 1 && !ts.some((t) => !t.done) ? `<p class="small">🏆 Je ploeg ${esc(ts[0].name)} wint ${r.ttt ? 'de ploegentijdrit' : 'het ploegenklassement'}!</p>` : ''}` : '';
      const ico = { sprint: '⚡', climb: '⛰️', cobble: '🪨' };
      const segs = cl.segs.map((g) => `<li>${ico[g.type]} ${esc(g.zone)}: <b>${esc(g.name)}</b> ${g.type === 'sprint' ? `(${g.wins}× gewonnen)` : fmtTime(g.t, 1)}</li>`).join('');
      const jer = [[cl.green, JERSEY_SVG, 'Groene trui', (n) => `${n} sprint${n > 1 ? 's' : ''}`], [cl.kom, POLKA_SVG, 'Bolletjestrui', (n) => `${n} klim${n > 1 ? 'men' : ''}`], [cl.cass, CASS_SVG, 'Gouden Kassei', (n) => `${n} strook${n > 1 ? 'en' : ''}`]]
        .filter(([w]) => w).map(([w, svg, label, what]) => `<div class="jer">${svg}<span>${label}</span><b>${esc(w.name)}</b><small>${what(w.n)}</small></div>`).join('');
      // wat je bereikt hebt, als badges onder de grote cijfers: records en je eigen trui
      const pn = { 5: '5 s', 60: '1 min', 300: '5 min' };
      const rec = recordBadges(r.prs);
      const badges = [
        ...[[cl.green, JERSEY_SVG, 'Groene trui'], [cl.kom, POLKA_SVG, 'Bolletjestrui'], [cl.cass, CASS_SVG, 'Gouden Kassei']].filter(([w]) => w?.id === me.id).map(([, svg, l]) => `<span class="badge j">${svg}${l}</span>`),
        ...rec.shown.map((p) => `<span class="badge">🏆 ${esc(p.label)} ${fmtTime(p.t, 2)} <small>${fmtDelta(p.t - p.prev)}</small></span>`),
        ...(r.powerPRs || []).map((w) => `<span class="badge">🏆 ${pn[w]} ${Math.round(st.best[w])} W</span>`),
      ];
      const badgeHtml = badges.slice(0, 3).join('') + (badges.length > 3 || rec.more ? `<span class="badge more">+${Math.max(badges.length - 3, 0) + rec.more}</span>` : '');
      const prList = [...rec.all.map((p) => `<li>${esc(p.label)}: ${fmtTime(p.t, 2)}${p.prev ? ` (${fmtDelta(p.t - p.prev)})` : ''}</li>`), ...(r.powerPRs || []).map((w) => `<li>Vermogen ${pn[w]}: ${Math.round(st.best[w])} W</li>`)].join('');
      const avgP = st.n ? st.sumP / st.n : 0;
      const myPens = myRow?.pens.length ? `<p><b>⚖️ Jouw straffen</b></p><p class="small">${penList(myRow)}</p>` : '';
      const tPlace = ts ? ts.findIndex((t) => t.id === me.team) + 1 : 0;
      const title = r.ttt && ts ? (tPlace === 1 && !ts.some((t) => !t.done) ? '🏆 PLOEG WINT!' : `Je ploeg: ${tPlace}e`) : win ? '🥇 GEWONNEN!' : me.rank + 'e plaats';
      // Koerstraining: wie won er (jij, je kopman, je ploeg) en hoe goed deed je je werk.
      const kr = r.kt?.result, myTeam = r.teams?.find((t) => t.id === r.me.team)?.name || '', pct = (v) => `${Math.round(v * 100)}%`;
      const ktHtml = kr ? `<p class="kt-res">${[kr.meWon && '🥇 Jij wint', kr.kopWon && `🏆 ${esc(kr.kop)} wint${kr.score >= 0.7 ? ' dankzij jou' : ''}`, kr.teamWon && `👥 Ploeg ${esc(myTeam)} wint`].filter(Boolean).join(' · ') || `❌ ${esc(kr.winner || '')} wint`}</p>
        <p class="small">In je doelband ${pct(kr.band)} · bij de groep op de sleutelmomenten ${pct(kr.key)}</p>` : '';
      const myTime = myRow?.finished ? fmtTime(myRow.time, 2) : fmtTime(st.secs.length, 0);
      const savedP = '<p class="small act-note">Rit opgeslagen. Upload het bestand op <a href="https://www.strava.com/upload/select" target="_blank" rel="noopener">strava.com/upload/select</a>.</p>';
      // drie even grote knoppen naast elkaar: Strava, ritfoto's en een vriend uitdagen
      const acts = [
        canSave(r) && !r.saved ? SAVE_BTN : '',
        SHOT_BTN,
        !HOSTED ? '<button class="ghost act" id="ov-share"><span class="ic">📣</span> Vriend uitdagen</button>' : '',
      ].join('') + (canSave(r) && r.saved ? savedP : '') + (wk?.game ? '<button class="ghost act2" id="ov-wksum">📈 Workout-nabespreking</button>' : '');
      // hooguit één tip tegelijk: de FTP-tip, anders de weg naar alle banen
      const tip = ftpTipHtml() || (LIMITS ? '<div class="menu"><button class="ghost" id="ov-full">🔓 Alle banen, workouts en koerstraining</button></div>' : '');
      const tab = rv.tab || 'u';
      const detail = `${r.ttt ? '' : teamBlock}${myPens}
        ${prList ? `<p><b>🏆 Nieuwe records</b></p><ul class="prlist">${prList}</ul>` : ''}
        ${jer ? `<p><b>Eindtruien</b></p><div class="jers">${jer}</div>` : ''}
        ${segs ? `<p><b>Segmenten</b></p><ul class="segs">${segs}</ul>` : ''}
        <div class="statgrid">
          <div><b>${Math.round(st.maxP)} W</b>piek</div><div><b>${Math.round(st.best[5])} W</b>beste 5 s</div>
          <div><b>${(((r.wk ? me.finishDist || me.dist : r.courseLen) / Math.max(1, r.wk ? r.wkFinish || me.finishTime : me.finishTime)) * 3.6).toFixed(1)}</b>km/u gem.</div>
          <div><b>${(st.maxV * 3.6).toFixed(0)}</b>km/u top</div><div><b>${Math.round(st.hm || 0)}</b>hoogtemeters</div>${st.nHr ? `<div><b>${Math.round(st.sumHr / st.nHr)}</b>❤ gemiddeld</div><div><b>${st.maxHr}</b>❤ max</div>` : ''}<div><b>${Math.round(st.secs.reduce((a, w) => a + w, 0) / 1000)} kJ</b>arbeid</div>
        </div>
        ${r.training ? `<p class="small">Vrije rit: de tijd is die van de etappes samen, zonder in- en uitrijden.</p>` : ''}
        ${r.ns === 'demo' ? '<p class="small">Demo-modus: tijden tellen apart van je trainer-records.</p>' : ''}
        ${r.rubber ? '<p class="small">Rubber banding stond aan: een tijd telt alleen als de rubber band je in dat stuk niet hielp.</p>' : ''}`;
      const main = `${r.ttt ? teamBlock : ''}<table class="rv-table">${rows}</table>
        <div class="acts">${acts}</div>${tip}${rateFor(r) ? '<div id="ov-rate" class="rate"></div>' : ''}`;
      body = `<h2>${title}</h2><p class="rv-sub">${r.ttt ? (r.teams ? 'Ploegentijdrit · ' : 'Tijdrit · ') : ''}${r.training ? `Vrije rit · ${training ? training.count : ''} etappe(s) · ${(r.courseLen / 1000).toFixed(1)} km` : 'Definitieve uitslag'}${judged.length || !jury ? '' : ' · de jury zag niets bijzonders ✓'}${pending ? ' · nog niet iedereen is binnen' : ''}</p>${ktHtml}
        <div class="big3"><div><b>${myTime}</b>tijd</div><div><b>${Math.round(avgP)} W</b>gemiddeld</div><div><b>${(st.km || 0).toFixed(1)}</b>km</div></div>
        ${badgeHtml ? `<div class="badges">${badgeHtml}</div>` : ''}
        <div class="tabs"><button data-tab="u" class="${tab === 'u' ? 'on' : ''}">Uitslag</button><button data-tab="d" class="${tab === 'd' ? 'on' : ''}">Details</button></div>
        ${tab === 'u' ? main : detail}
        <div class="menu ov-foot">${buttons()}</div>`;
    }
    const card = $('overlay-card');
    if (card._v === body && !$('overlay').classList.contains('hidden')) return; // niets veranderd: laten staan (geen animaties opnieuw)
    overlay(body);
    card._v = body;
    for (const b of card.querySelectorAll('.tabs button')) b.onclick = () => { rv.tab = b.dataset.tab; rv.still = true; render(); };
    if ($('ov-skip')) $('ov-skip').onclick = () => {
      if (rv.phase === 'wait') r.finishBots(); // solo tegen bots: de bots rijden in één klap uit (echte tijden en straffen)
      go(rv.phase === 'wait' ? 'pre' : 'final'); render();
    };
    if ($('ov-wksum')) $('ov-wksum').onclick = () => { clearInterval(resultsTimer); showWkSummary(); };
    if ($('ov-lobby')) $('ov-lobby').onclick = quitToMenu;
    if ($('ov-room')) $('ov-room').onclick = () => { endRace(); show('setup'); renderSetup(); };
    if ($('ov-again')) $('ov-again').onclick = () => startRace({ ...lastCfg, seed: (Math.random() * 1e9) | 0 });
    if ($('ov-quit')) $('ov-quit').onclick = quitToMenu;
    wireFtpTip();
    wireSave(r);
    mountRate(r);
    if ($('ov-full')) $('ov-full').onclick = () => { clearInterval(resultsTimer); showAccess('uitslag'); };
    if ($('ov-share')) $('ov-share').onclick = () => {
      const me = r.me, win = me.rank === 1 && r.results().length > 1;
      const time = win ? fmtTime(me.finishTime, 1) : r.prs[0] ? fmtTime(r.prs[0].t, 1) : '';
      const track = !win && !r.prs[0] ? '' : win || !r.prs[0] ? r.track.name : `${r.track.name} (${r.prs[0].label})`; // geen prestatie: een gewone uitnodiging
      shareNow(shareMsg({ kind: 'uitslag', name: P.name, ed: ED, track, time, win }), 'uitslag');
    };
  };
  rerenderResults = render;
  render();
  clearInterval(resultsTimer);
  resultsTimer = setInterval(render, 250);
}

// ---------- HUD ----------
let hudSlow = 0, rouletteTick = 0;
const itemKeys = Object.keys(ITEMS);
// Eerste rit van een nieuwe speler (WB-125): bij het aftellen wat je knoppen doen, en één keer een hint bij je eerste power-up.
function firstHints(r, me) {
  const on = firstOpen() && !trial && !room;
  // Met de telefoon als stuur altijd; anders alleen met een toetsenbord (op een aanraakscherm staan de knoppen in beeld).
  const cd = on && r.state === 'countdown' && (remote.connected || !document.body.classList.contains('touchy'));
  $('h-first').classList.toggle('hidden', !cd);
  if (cd) {
    const rem = remote.connected;
    setText($('hf-l'), rem ? '◀ telefoon' : 'J'); setText($('hf-m'), rem ? 'je stuur' : '← →'); setText($('hf-r'), rem ? 'telefoon ▶' : 'spatie');
  }
  if (on && !P.hintItem && me.item && r.state === 'race') {
    P.hintItem = true; save();
    const how = remote.connected ? 'rechts op je telefoon' : document.body.classList.contains('touchy') ? 'tik op de knop rechtsonder' : 'spatiebalk';
    banners.unshift({ text: `${ITEMS[me.item].icon} ${ITEMS[me.item].name.toUpperCase()}!`, sub: how, color: '#ffd166' });
  }
}
function hud(dt) {
  const r = race, me = r.me;
  if (wk) wkHud();
  $('h-watt').firstChild.nodeValue = Math.round(me.power);
  setText($('h-spd'), (me.v * 3.6 * (me.prog ?? 1)).toFixed(0)); // echte voortgang: berm, lijn, truien, lek en bidon tellen mee
  setText($('h-time'), fmtTime(r.time));
  const it = $('h-item');
  if (me.roulette > 0) {
    rouletteTick -= dt;
    if (rouletteTick <= 0) { rouletteTick = 0.08; setText($('h-item-i'), ITEMS[itemKeys[Math.floor(Math.random() * itemKeys.length)]].icon); audio.sfx('tick'); }
    it.classList.remove('has');
  } else {
    setText($('h-item-i'), me.item ? ITEMS[me.item].icon : '');
    it.classList.toggle('has', !!me.item);
  }
  firstHints(r, me);
  // banners
  bannerT -= dt;
  const bn = $('h-banner');
  if (bannerT <= 0 && banners.length) {
    const b = banners.shift();
    bn.innerHTML = (b.icon ? ICONS[b.icon] || '' : '') + esc(b.text) + (b.sub ? `<small>${esc(b.sub)}</small>` : '');
    bn.style.color = b.color || '#fff';
    bn.classList.add('show');
    bannerT = 2.2;
  } else if (bannerT <= 0.3) bn.classList.remove('show');

  hudSlow -= dt;
  if (hudSlow > 0) return;
  hudSlow = 0.2;
  const total = r.riders.length;
  // Binnen: plaats en stand verbergen, anders verklapt de HUD de uitslag voordat de jury beslist.
  const over = r.state === 'done';
  for (const id of ['h-pos', 'h-rank', 'h-feed']) $(id).classList.toggle('gone', over);
  if (r.ttt && r.teamTable) { const tp = r.teamTable.findIndex((t) => t.id === me.team) + 1; setHTML($('h-pos'), `${tp}<small>/${r.teamTable.length}</small>`); } // tijdrit: plek van je ploeg
  else setHTML($('h-pos'), `${me.rank}<small>/${total}</small>`);
  const left = r.timed ? fmtTime(Math.ceil(Math.max(0, r.timed - (r.time - r.t0))), 0) : '';
  setText($('h-lap'), r.mode === 'warm' ? `WARMING-UP · nog ${left}` : r.mode === 'cool' ? `COOLING-DOWN · nog ${left}`
    : `${r.training ? `Etappe ${r.stageN}/${r.stageCount} · ` : ''}Ronde ${clamp(Math.floor(Math.max(0, me.dist) / r.L) + 1, 1, r.laps)}/${r.laps} · ${(Math.max(0, r.total - me.dist) / 1000).toFixed(2)} km`);
  setText($('h-cad'), Math.round(me.cadence));
  // weinig vermogen: pas na LOW_POWER_SECS aan één stuk, terwijl de race loopt en de trainer verbonden is
  if (trainer.connected && r.state === 'race' && !me.finished && me.power < 5) lowSince ??= performance.now(); else lowSince = null;
  const low = lowSince != null && performance.now() - lowSince > LOW_POWER_SECS * 1000;
  if (low !== lowShown) { lowShown = low; $('h-low').classList.toggle('hidden', !low); }
  setText($('h-grade'), r.track.segAt(me.dist).grade.toFixed(1));
  setText($('h-bolts'), `⚡ ${me.bolts}/10${me.bolts >= 10 ? ' FULL BLITZ' : ''}`);
  const lost = [trainer, sterzo, hrm, ...pads].filter((d) => d._wantConnected && !d.connected);
  $('h-dev').classList.toggle('hidden', !lost.length);
  setText($('h-dev'), lost.length ? `⚠️ ${lost.map((d) => d.label).join(', ')} kwijt – opnieuw verbinden…` : '');
  const w = r.warn;
  $('h-warn').classList.toggle('hidden', !w);
  if (w) setText($('h-warn'), w.text);
  const kom = r.komId === me.id;
  $('h-kom').classList.toggle('hidden', !kom);
  if (kom) setHTML($('h-kom'), POLKA_SVG + (me.fx.kom > 0 ? `Bolletjestrui · +5% nog ${Math.ceil(me.fx.kom)} s` : 'Bolletjestrui'));
  const cass = r.cassId === me.id;
  $('h-cass').classList.toggle('hidden', !cass);
  if (cass) setHTML($('h-cass'), CASS_SVG + (me.fx.antilek > 0 ? `Gouden Kassei · antilekband nog ${Math.ceil(me.fx.antilek)} s` : 'Gouden Kassei'));
  const green = r.greenId === me.id;
  $('h-green').classList.toggle('hidden', !green);
  if (green) setHTML($('h-green'), JERSEY_SVG + (me.fx.sprint > 0 ? `Groene trui · +5% nog ${Math.ceil(me.fx.sprint)} s` : 'Groene trui'));
  $('h-rubber').classList.toggle('hidden', !(me.rubber > 0.005));
  if (me.rubber > 0.005) setText($('h-rubber'), `🪢 Rubber band +${Math.round(me.rubber * 100)}%`);
  $('h-gear').classList.toggle('hidden', !P.vshift);
  setText($('h-gear'), `⚙ ${getGear()}/${GEARS}`);
  $('h-bolts').title = `${me.bolts * 2}% minder luchtweerstand`;
  $('h-hr').classList.toggle('hidden', !me.hr);
  setText($('h-hr-v'), me.hr || '');
  $('h-draft').classList.toggle('hidden', !me.draft && !me.inScooter);
  setText($('h-draft'), me.inScooter ? '🛵 SLIPSTREAM SCOOTER −50%' : `💨 SLIPSTREAM −${Math.round((1 - (me.draftCut ?? 0.7)) * 20) * 5}%`); // hoe dicht op het wiel
  // Eén regel voor je lijn: berm (kost), short cut (winst) of binnen-/buitenbocht.
  const ln = $('h-line'), gain = me.finished && !r.free ? 0 : me.line || 0;
  const cut = me.onCut && me.cutValid && Math.abs(me.x) > 1;
  ln.classList.toggle('hidden', !me.berm && !me.onCobble && !me.inGutter && Math.abs(gain) < 0.012);
  ln.classList.toggle('bad', me.berm || me.onCobble || (!me.inGutter && gain < 0));
  setText(ln, me.berm ? `⚠️ BERM −${Math.round(-me.line * 100)}%` : me.onCobble ? '🪨 KASSEIEN −15%' : me.inGutter ? '🪨 GOOTJE'
    : cut ? `🔀 SHORT CUT +${(gain * 100).toFixed(0)}%`
    : gain > 0 ? `↪ BINNENBOCHT +${(gain * 100).toFixed(0)}%` : `BUITENBOCHT −${(-gain * 100).toFixed(0)}%`);
  setText($('h-tot'), `${(r.stats.km || 0).toFixed(2)} km · ${Math.round(r.stats.hm || 0)} hm`);
  setText($('h-item-n'), me.item ? ITEMS[me.item].name : 'spatie');
  // De springknop zit overal; op de veldrit laat hij zien wat hij nu doet (springen, afstappen of opstappen).
  setText($('h-hop'), hopIcon(r, me));
  const d = $('h-delta');
  if (r.ghostDelta != null) {
    setText(d, `${fmtDelta(r.ghostDelta)} vs PR ${r.ghostLabel}`);
    d.className = r.ghostDelta <= 0 ? 'ahead' : 'behind';
  } else setText(d, '');
  const z = $('h-zone');
  z.classList.toggle('hidden', !r.activeZone);
  if (r.activeZone) {
    const a = r.activeZone;
    setText(z, `${a.zone.name} ${fmtTime(r.time - a.t0)}${a.pr ? ' · PR ' + fmtTime(a.pr) : ''}`);
    z.style.borderColor = a.zone.type === 'sprint' ? r.track.theme?.sprint || '#39ffb0' : '#ff7b1c';
  }
  // Op een telefoon: alleen de koploper en wie vlak voor en achter je rijdt.
  // Ploegentijdrit: alleen je eigen ploeg, met het verschil tot jullie voorste renner.
  const own = r.ttt && r.teams ? r.order.filter((x) => x === me || r.mate(me, x)) : null;
  // Koerstraining op een telefoon nog compacter: koploper, wie vlak voor je rijdt, en jij (past boven de knoppen).
  const rows = own || (PHONE.matches ? r.order.filter((x) => x.rank === 1 || (r.kt ? x.rank === me.rank - 1 || x === me : Math.abs(x.rank - me.rank) <= 1)) : r.order);
  const tcol = (x) => r.teams?.find((t) => t.id === x.team)?.color;
  setHTML($('h-rank'), rows.map((x) => {
    const g = own ? (x === own[0] ? 0 : x.finished ? 0 : Math.max(0, own[0].dist - x.dist) / Math.max(5, own[0].v || 5)) : r.gapToLeader(x);
    const gap = (x.finished ? ' 🏁' : '') + ((own ? x === own[0] : x.rank === 1) || (own && x.finished) ? '' : ` ${fmtDelta(g)}`); // achterstand in tijd
    return `<div class="${x === me ? 'me' : ''}"${r.teams ? ` style="border-right:4px solid ${esc(tcol(x) || 'transparent')}"` : ''}><span style="color:${esc(x.color)}">●</span> ${x.rank}. ${esc(x.name)}${gap}</div>`; // jurystraffen pas in de uitslag
  }).join(''));
  // Ploegenklassement live: alleen het tijdsverschil met de leidende ploeg.
  $('h-teams').classList.toggle('hidden', !r.teamTable);
  if (r.teamTable) setHTML($('h-teams'), '<div class="th">PLOEGEN</div>' + r.teamTable.map((t, i) => `<div class="t${t.id === me.team ? ' me' : ''}"><i style="background:${esc(t.color)}"></i>${esc(t.name)} <b>${i ? fmtDelta(t.gap) : '—'}</b></div>`).join(''));
  setHTML($('h-feed'), r.feed.filter((f) => r.clock - f.at < 6).map((f) => `<div>${f.icon ? ICONS[f.icon] || '' : ''}${esc(f.text)}</div>`).join(''));
  // stippen op het profiel
  const dots = $('h-dots');
  const list = [...r.riders, ...r.ghostRiders.filter((g) => !g.hidden)];
  while (dots.children.length < list.length) dots.appendChild(document.createElement('i'));
  while (dots.children.length > list.length) dots.lastChild.remove();
  list.forEach((x, i) => {
    const el = dots.children[i], f = mod(x.dist, r.L) / r.L;
    el.style.left = f * 100 + '%';
    el.style.top = profielTop(r.track.yAt(x.dist)) + '%';
    el.style.background = x.color;
    el.className = x === me ? 'me' : '';
    el.style.opacity = x.kind === 'ghost' ? 0.5 : 1;
  });
}

// Power-up: een tik terwijl de box nog draait stopt het draaien meteen (dan staat je power-up direct klaar).
function itemTap() {
  const me = race.me;
  if (me.roulette > 0) { me.roulette = Math.min(me.roulette, 0.001); return; }
  race.useItem();
}

// ---------- hoofdlus ----------
let last = performance.now(), rattleT = 0;
const UPRIGHT = matchMedia('(orientation: portrait) and (max-width: 600px)');
let frameN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dbg = race && frameN < 6;
  if (dbg) mark('beeld ' + frameN);
  // Wedstrijdklok (clock.js): in een kamer wordt een hapering ingehaald (iedereen dezelfde tijd); solo is een lang gat een pauze.
  const raw = (now - last) / 1000;
  last = now;
  // WB-124: telefoon rechtop (draaimelding, zelfde grens als in styles.css): solo staan aftellen en klok stil.
  const held = !!race && screenHold({ portrait: UPRIGHT.matches, zen: !!wk?.zen, inRoom: !!room });
  let dt = simBudget(raw, !!room, held);
  if (race && !room && raw > SOLO_GAP && race.state === 'race' && !paused) togglePause();
  if (input.take('fullscreen')) toggleFullscreen();
  const center = input.take('center');
  if (center && trial) trial.checks.center = true;
  if (center && (sterzo.connected || gyro.on)) centerSteer();
  if (input.take('music')) setMusic(!P.music);
  if (!race) { input.clear(); return; }
  if (input.take('pause')) togglePause();
  if (input.take('item')) itemTap();
  if (input.take('elbow')) race.elbow();
  if (input.take('hop')) race.hop(); // veldrit: springen / afstappen / opstappen
  const gu = input.take('gearUp'), gd = input.take('gearDown');
  if (input.take('skip')) wkSkip();
  if (input.take('track')) nextTrack();
  if (input.take('erg')) wkErg();
  const ktHill = !!wk?.koers && !wk.erg; // koerstraining op de helling: gewoon schakelen
  if (wk && !ktHill && (gu || gd)) wkBias(gu ? 0.05 : -0.05); // workout: schakelknoppen maken het 5% zwaarder of lichter
  else if (P.vshift && (gu || gd) && shift(gu ? 1 : -1)) {
    audio.sfx('tick');
    const el = $('h-gear'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
  const frameDt = Math.min(dt, 0.25); // voor beeld, geluid en camera: geen reuzensprongen
  if (!paused && !held) {
    // Wat na de eerste 0,1 s van dit beeld nog komt, is inhalen na een hapering (zie Race.catchup: de game stuurt dan voor je).
    for (let used = 0; dt > 0.0001 && race; ) { const step = Math.min(dt, 0.04); race.catchup = used >= 0.1; race.update(step); dt -= step; used += step; }
    if (race) race.catchup = false;
    if (!race) return;
    if (trial) tryTick();
    musicState();
    const wkOn = wk && !wk.ended && (race.state === 'race' || (wk.game && race.state === 'done'));
    const ergW = wkOn && wk.erg ? wkTarget() : null;
    if (ergW != null) trainer.setTargetPower(ergW); // ERG: de trainer houdt het doel vast
    else if (wk?.koers) trainer.setGrade((race.state === 'race' ? race.trainerGrade : 0) + (P.vshift ? gearOffset() : 0)); // koerstraining: de trainer volgt de helling van de koers
    else trainer.setGrade(wk?.game ? 0 : (race.state === 'race' ? race.trainerGrade : 0) + (P.vshift && !wk ? gearOffset() : 0)); // game: het spel raakt nooit de weerstand
    wkTick(frameDt);
  }
  if (!paused && !held && race.me.onCobble) { // schudden en geratel op de kasseien
    renderer.shake = Math.max(renderer.shake, 2.2);
    if ((rattleT -= frameDt) <= 0) { rattleT = 0.13; audio.sfx('rattle'); }
  }
  if (dbg) mark('tekenen');
  if (!wk?.zen) renderer.draw(race, paused || held ? 0 : frameDt); // zen: geen wereld tekenen (scheelt ook stroom)
  if (dbg) mark('getekend');
  boxTick(frameDt);
  // Ritfoto: kort na de start (bij een training: na de start van de eerste etappe), op een moment
  // dat er iemand vlak voor je rijdt; lukt dat niet binnen 12 seconden, dan alsnog.
  // Daarna nog twee: halverwege en vlak na de finish.
  if (rideShots.length < 3 && (race.state === 'race' || race.state === 'done') && !race.free && !wk?.zen) {
    const t = race.time - race.t0, me = race.me;
    const ahead = race.riders.some((o) => o !== me && o.dist - me.dist > 3 && o.dist - me.dist < 40);
    if (!rideShots.length) { if ((t >= 3 && ahead) || t >= 12) rideShots.push(grab($('game'))); }
    else if (rideShots.length === 1) { if (me.dist >= 0.5 * race.total && (ahead || me.dist >= 0.6 * race.total)) rideShots.push(grab($('game'))); }
    else if (me.finished && race.time - me.finishTime >= 0.8) rideShots.push(grab($('game')));
  }
  hud(frameDt);
  if (dbg) { mark('beeld ' + frameN + ' klaar'); frameN++; }
}
requestAnimationFrame(frame);

function toggleFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  else el.webkitRequestFullscreen?.();
}
// Formaatwijzigingen samenvoegen: bij fullscreen of in- en uitschuivende balken komen er vaak vele achter elkaar.
let resizeT = 0;
const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => renderer.resize(), 200); };
window.addEventListener('resize', onResize);
document.addEventListener('fullscreenchange', onResize);
document.addEventListener('webkitfullscreenchange', onResize);
// iPhone: geen knijp-zoom tijdens het spelen (Safari negeert user-scalable=no).
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && race) navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {});
});
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touchy');
bindTouch($('t-left'), 'left'); bindTouch($('t-right'), 'right'); bindTouch($('t-pedal'), 'pedal');
$('t-left').classList.add('on'); $('t-right').classList.add('on');
// Power-upknop op 'pointerdown': een 'click' komt op een tablet niet door zolang er al een andere vinger
// op het scherm staat (bijv. op TRAP). De click alleen nog voor toetsenbordbediening (detail 0).
// Op een telefoon direct op 'touchstart' (komt het betrouwbaarst door, ook met een tweede vinger); muis en pen via pointerdown.
const fireItem = (e) => { e.preventDefault(); input.trigger('item'); const el = $('h-item'); el.classList.add('tap'); setTimeout(() => el.classList.remove('tap'), 140); };
$('h-item').addEventListener('touchstart', fireItem, { passive: false });
$('t-zone').addEventListener('touchstart', fireItem, { passive: false });
$('h-item').addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') fireItem(e); });
$('h-item').addEventListener('click', (e) => { if (e.detail === 0) input.trigger('item'); });
for (const [id, act] of [['h-elbow', 'elbow'], ['h-hop', 'hop']]) $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); input.trigger(act); const el = $(id); el.classList.add('tap'); setTimeout(() => el.classList.remove('tap'), 140); });
$('h-menu').onclick = () => togglePause();
// Stuur recht zetten midden in de rit: op pointerdown (komt ook door met een vinger op TRAP), met een tikje als bevestiging.
$('h-center').addEventListener('pointerdown', (e) => { e.preventDefault(); input.trigger('center'); audio.sfx('tick'); const el = $('h-center'); el.classList.add('tap'); setTimeout(() => el.classList.remove('tap'), 140); });
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

// Uitgesplitste onderdelen starten (na alles wat ze van main.js nodig hebben).
Object.assign(M, initWorkoutPick({ P, humans, leaveRoom, renderSetup, sel, show, stepBack, startRace, teamPlan, toast, koersOf: (...a) => M.koersOf(...a) }, S));
Object.assign(M, initRecords({ trainer }, S));
Object.assign(M, initKoersPick({ P, sel, pushSettings }, S));

// Start: het welkomstscherm alleen bij het openen (niet na een automatische update, een kamerlink of de stuur-QR).
const join = new URLSearchParams(location.search).get('join') || (/^#join-([a-z]{4})$/i.exec(location.hash) || [])[1];
const rcHash = /^#remote(?:-([a-z]{4}))?$/i.exec(location.hash); // QR-code of koppellink van "telefoon als stuur", of wattblitz.nl/stuur
const rcCode = rcHash?.[1];
const syncCode = (/^#sync-([a-z]{4})$/i.exec(location.hash) || [])[1]; // QR-code van "apparaten samenvoegen"
let updated = false;
try { updated = sessionStorage.getItem('wb-updated') === '1'; sessionStorage.removeItem('wb-updated'); } catch {}
if (updated || rcHash || join || syncCode) show('home');
else {
  $('wl-name').textContent = P.onboarded ? P.name.toUpperCase() : 'NIEUW';
  $('wl-lvl').textContent = levelOf(groupTotals(store).xp);
  show('welcome');
}
$('s-welcome').onclick = () => { audio.unlock(); show('home'); }; // overal tikken mag
autoResume();
// ---------- automatisch bijwerken ----------
// Elke 5 minuten (en als je terugkomt in de app) kijken of de bestanden online veranderd zijn. Zo ja: herladen
// zodra je in het menu staat en niets aan het doen bent (zie update.js).
if (location.protocol === 'https:' && !rcHash) {
  const files = () => ['index.html', 'styles.css', ...new Set(performance.getEntriesByType('resource').map((e) => e.name)
    .filter((u) => u.startsWith(location.origin) && /\.(m?js|css)(\?|$)/.test(u)).map((u) => u.split('?')[0]))];
  let base = null, pending = false;
  const check = async () => {
    if (pending) return;
    const now = await fingerprint(files());
    if (!base) { base = now; return; }
    if (changedFiles(base, now).length) pending = true;
  };
  setTimeout(check, 8000);
  setInterval(check, 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(() => {
    if (!pending) return;
    const scr = [...document.querySelectorAll('.screen')].find((x) => !x.classList.contains('hidden'))?.id.slice(2);
    const ok = shouldReload({ screen: scr, overlay: !$('overlay').classList.contains('hidden'), race: !!race, room: !!room,
      typing: /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''),
      bleConnected: [trainer, sterzo, hrm, ...pads].some((d) => d.connected), canResume: !!navigator.bluetooth?.getDevices && !pads.some((d) => d.connected) });
    if (!ok) return;
    try { sessionStorage.setItem('wb-updated', '1'); } catch {}
    location.reload();
  }, 3000);
}
if (rcHash) {
  // Via de koppellink: de code staat er al; één tik op Verbinden (een iPhone vraagt dan toestemming voor de bewegingssensor).
  if (rcCode) { $('rc-code').value = rcCode.toUpperCase(); $('rc-how').textContent = 'Tik op Verbinden. Daarna zet je je telefoon vast op je stuur.'; }
  else $('rc-how').textContent = 'Vul de code in die op je tablet of laptop staat.';
  show('remote');
}
if (join) { $('j-code').value = join.toUpperCase().slice(0, 4); if (P.onboarded) show('join'); }
if (syncCode) { history.replaceState(null, '', location.pathname + location.search); show('profile'); showSync(syncCode); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (HOSTED) { $('b-copy').textContent = 'Code kopiëren'; $('b-share').classList.add('hidden'); }
// Net binnen met de code uit de welkomstmail: één keer laten zien dat alles open staat.
try {
  const acc = window.WBGate?.info(localStorage);
  if (acc?.nieuw && !acc.told && !LIMITS) {
    window.WBGate.grant(localStorage, { ...acc, told: true });
    overlay(`<div class="fb"><p class="fb-thanks">🔓</p><h2>Je bent binnen!</h2><p class="small" style="text-align:center">Alle banen, workouts, koerstraining en records staan open. Welkom bij de bètatesters.</p><div class="menu"><button class="big" id="ov-close">Rijden ⚡</button></div></div>`);
    $('ov-close').onclick = hideOverlay;
  }
} catch { /* geen opslag */ }
window.__wb = { get race() { return race; }, get wk() { return wk; }, sel, trainer, sterzo, hrm, gyro, remote, rc, renderer, store }; // voor testen/debuggen
