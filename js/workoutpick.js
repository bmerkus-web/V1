// Workouts kiezen en importeren: de bibliotheek in het instellingenscherm, het staafjesplaatje en het lezen van bestanden.
import { audio } from './audio.js';
import { $, clock, esc } from './dom.js';
import { BOT_NAMES } from './game.js';
import { COLORS, save, store } from './storage.js';
import { estimate, shadowLimit } from './ftp.js';
import { botLimit, buildKoers, FOCUS, koersCast, koersRace, KOERSEN, LENGTHS, lineup } from './koers.js';
import { BUILTIN, focusOf, lenOf, loadWorkouts, parseWorkout, plannedTss, raceEnd, saveWorkouts, zoneColor } from './workout.js';

// d = dingen uit main.js (alleen lezen), S = de lopende toestand (altijd actueel).
export function initWorkoutPick(d, S) {
  const { P, humans, leaveRoom, renderSetup, sel, show, stepBack, startRace, teamPlan, toast } = d;
  const koersOf = (...a) => d.koersOf(...a);
  let myWorkouts = loadWorkouts();
  // De intervallen van elke koerstraining staan ook als gewone workout in de lijst (zonder ploegleider-berichten).
  // Namen naar de opbouw (30, 45 en 60 minuten), niet naar de baan: die kies je hier zelf.
  const WK_NAMES = {
    mix: ['Allround: blokken, 30/30 en sprint'],
    duur: ['Duurrit met tempostukken'],
    tempo: ['Tempo 2×7', 'Tempo 2×10', 'Tempo 2×12 + 8'],
    threshold: ['Drempel 2×7', 'Drempel 2×10', 'Drempel 2×10 + 8'],
    vo2: ['VO2max 4×2', 'VO2max 5×2,5', 'VO2max 6×3'],
    sprint: ['Sprints 4×20 s', 'Sprints 6×20 s', 'Sprints 9×20 s'],
    kracht: ['Klimblokken 4-4-2,5', 'Klimblokken 5-5-3-4', 'Klimblokken 6-6-3-3-5'],
    'duur-k': ['Duurrit met 3 sprints', 'Duurrit met 4 sprints', 'Duurrit met 5 sprints'],
    'tempo-k': ['Tempo 2×5 + drempel', 'Tempo 2×8 + 5 + drempel', 'Tempo 2×10 + 8 + drempel'],
    'threshold-k': ['Drempel 2×5', 'Drempel 3×6', 'Drempel 3×6 + 7'],
    'vo2-k': ['VO2max 30/30 ×8 + 4 min', 'VO2max 30/30 ×16 + 5 min', 'VO2max 30/30 ×20 + 5 min'],
    'sprint-k': ['Topsprints 4×20 s', 'Topsprints 6×20 s', 'Topsprints 8×20 s'],
    'kracht-k': ['Lage cadans 2×5', 'Lage cadans 3×5', 'Lage cadans 4×5'],
    'mix-k': ['Allround: 30/30, drempel en sprint'],
  };
  let koersWk = null;
  const koersWorkouts = () => koersWk || (koersWk = KOERSEN.flatMap((k) => LENGTHS.map((len, i) => {
    const w = buildKoers(k.id, len).workout, nm = WK_NAMES[k.id];
    return { ...w, name: nm ? nm[i] || nm[0] : k.name, desc: k.doel, focus: k.focus, cues: [] };
  })));
  const allWorkouts = () => [...BUILTIN, ...koersWorkouts(), ...myWorkouts];
  // Types zoals bij de koerstraining, plus FTP (tests) en je eigen geïmporteerde workouts.
  const WK_FOCUS = { ...FOCUS, ftp: { icon: '🎯', name: 'FTP' } };
  // ---------- workouts kiezen en importeren ----------
  // Workout als staafjes in zonekleuren (kaartje, HUD-grafiek en nabespreking).
  function drawWorkout(cv, w, o = {}) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, pad = o.pad ?? 0, top = o.top ?? 2, base = H - (o.bottom ?? 0);
    const ftp = P.ftp, maxF = Math.max(1.3, ...w.blocks.map((b) => (b.a == null ? 0 : Math.max(b.a, b.b) * (w.unit === 'w' ? 1 / ftp : 1)))) * 1.05;
    const x = (t) => pad + (t / w.total) * (W - 2 * pad), y = (f) => base - (f / maxF) * (base - top);
    c.clearRect(0, 0, W, H);
    for (const b of w.blocks) {
      const n = b.a === b.b || b.a == null ? 1 : Math.max(2, Math.round((x(b.t0 + b.dur) - x(b.t0)) / 4));
      for (let i = 0; i < n; i++) {
        const t0 = b.t0 + (b.dur * i) / n, t1 = b.t0 + (b.dur * (i + 1)) / n;
        const f = b.a == null ? 0.5 : (b.a + ((b.b - b.a) * (i + 0.5)) / n) * (w.unit === 'w' ? 1 / ftp : 1);
        c.fillStyle = b.a == null ? '#5b5675' : zoneColor(f);
        c.globalAlpha = o.now != null && t1 <= o.now ? 0.32 : 0.92;
        c.fillRect(x(t0), y(f), x(t1) - x(t0) + 0.6, base - y(f));
      }
    }
    c.globalAlpha = 1;
    if (o.ftpLine) { c.setLineDash([8, 8]); c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 2; c.beginPath(); c.moveTo(pad, y(1)); c.lineTo(W - pad, y(1)); c.stroke(); c.setLineDash([]); }
    if (o.log?.length) { // gereden vermogen
      c.strokeStyle = '#fff'; c.lineWidth = o.line || 2.5; c.beginPath();
      let k = 0, acc = 0, n = 0;
      o.log.forEach((e, i) => { acc += e.p; n++; if (n >= (o.avg || 5) || i === o.log.length - 1) { const px = x(e.t), py = y(acc / n / ftp); if (k++) c.lineTo(px, py); else c.moveTo(px, py); acc = 0; n = 0; } });
      c.stroke();
    }
    if (o.finish && o.finish < w.total - 1) { // 🏁 waar de race eindigt (Game-modus)
      const fx = x(o.finish), sq = Math.max(3, Math.round((base - top) / 14));
      for (let k = 0; top + k * sq < base; k++) { c.fillStyle = k % 2 ? '#fff' : '#111'; c.fillRect(fx - sq / 2, top + k * sq, sq, sq); }
      c.font = `${Math.max(12, (base - top) * 0.32)}px sans-serif`; c.textAlign = 'center'; c.fillText('🏁', fx, Math.max(12, top + (base - top) * 0.3)); c.textAlign = 'start';
    }
    if (o.now != null) { c.fillStyle = '#fff'; c.fillRect(x(o.now) - 2, top - 6, 4, base - top + 6); c.beginPath(); c.moveTo(x(o.now) - 9, top - 12); c.lineTo(x(o.now) + 9, top - 12); c.lineTo(x(o.now), top - 1); c.fill(); }
  }
  // Ramptest: tegen wie rij je? Standaard je huidige FTP; ook je geschatte FTP, iets hoger, of een eigen doel.
  const shadowFtp = () => { const est = estimate(store.efforts); const v = sel.shadow || '0';
    return Math.round(v === 'own' ? (+sel.shadowW || P.ftp) : v === 'e' && est ? est.ftp : P.ftp * (1 + (+v || 0) / 100)); };
  function renderRamp() {
    const w = allWorkouts().find((x) => x.id === sel.wk), on = sel.mode === 'workout' && !!w?.ramp;
    $('ramp-box').classList.toggle('hidden', !on);
    if (!on) return;
    const est = estimate(store.efforts), dt = (d) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    const opts = [['0', `je huidige FTP (${P.ftp} W)`], ...(est ? [['e', `je geschatte FTP (${est.ftp} W)`]] : []), ['3', `+3% (${Math.round(P.ftp * 1.03)} W)`], ['5', `+5% (${Math.round(P.ftp * 1.05)} W)`], ['own', 'een eigen doel']];
    if (!opts.some(([v]) => v === (sel.shadow || '0'))) sel.shadow = '0';
    $('o-shadow').innerHTML = opts.map(([v, t]) => `<option value="${v}"${v === (sel.shadow || '0') ? ' selected' : ''}>${esc(t)}</option>`).join('');
    $('o-shadow-w').classList.toggle('hidden', sel.shadow !== 'own'); $('o-shadow-w').value = sel.shadowW || P.ftp;
    const s = shadowFtp();
    $('ramp-note').textContent = `Je schaduw (${s} W) haakt af bij ${shadowLimit(s)} W. Rij je langer door, dan versla je hem.${est ? ` Geschat uit je ritten: ${est.ftp} W (${est.src}, ${dt(est.date)}).` : ''}${sel.wkMode === 'zen' ? '' : ' Op de baan rijdt hij naast je.'}`;
  }
  $('o-shadow').onchange = (e) => { sel.shadow = e.target.value; renderRamp(); };
  $('o-shadow-w').onchange = (e) => { sel.shadowW = Math.max(80, Math.min(600, Math.round(+e.target.value) || P.ftp)); renderRamp(); };
  function renderWorkouts() {
    renderRamp();
    const guest = S.room && !S.room.isHost;
    const list = guest ? (sel.wkObj ? [sel.wkObj] : []) : allWorkouts();
    if (!guest && !list.some((w) => w.id === sel.wk)) sel.wk = list[0].id;
    // eerst kiezen, dan details, baan en instellingen (gasten in een kamer zien alleen de details)
    const detail = guest || sel.wkStep === 'detail';
    $('wk-pick').classList.toggle('hidden', detail);
    $('wk-detail').classList.toggle('hidden', !detail);
    $('wk-back').parentElement.classList.toggle('hidden', guest);
    if (!detail) for (const el of [$('tracks'), document.querySelector('.card.opts'), $('b-start')]) el.classList.add('hidden');
    const game = sel.wkMode === 'game';
    if (detail) { renderDetail(list.find((w) => w.id === sel.wk), game); return; }
    // filters: lengte (30/45/60 of alles) en type; met eigen workouts ook een knop Eigen
    const mine = myWorkouts.length > 0, len = [30, 45, 60].includes(sel.wkLen) ? sel.wkLen : 0;
    const fo = (WK_FOCUS[sel.wkFoc] || (sel.wkFoc === 'eigen' && mine)) ? sel.wkFoc : null, order = Object.keys(WK_FOCUS);
    $('wk-len').classList.toggle('hidden', guest); $('wk-foc').classList.toggle('hidden', guest);
    $('wk-len').innerHTML = [[0, 'Alle'], [30, '30 min'], [45, '45 min'], [60, '60 min']].map(([l, t]) => `<button data-l="${l}" role="radio" class="${l === len ? 'sel' : ''}" aria-checked="${l === len}">${t}</button>`).join('');
    $('wk-foc').innerHTML = `<button class="ghost${fo ? '' : ' sel'}" data-f="">Alle</button>`
      + Object.entries(WK_FOCUS).map(([id, f]) => `<button class="ghost${id === fo ? ' sel' : ''}" data-f="${id}">${f.icon} ${esc(f.name)}</button>`).join('')
      + (mine ? `<button class="ghost${fo === 'eigen' ? ' sel' : ''}" data-f="eigen">📂 Eigen</button>` : '');
    if (!guest) {
      const shown = list.filter((w) => (!len || lenOf(w) === len) && (!fo || (fo === 'eigen' ? w.id.startsWith('u-') : focusOf(w) === fo)))
        .sort((a, b) => order.indexOf(focusOf(a)) - order.indexOf(focusOf(b)) || a.total - b.total);
      list.splice(0, list.length, ...shown);
      if (!list.length) { $('wk-list').innerHTML = '<p class="small">Geen workouts met deze filters.</p>'; return; }
    }
    $('wk-list').innerHTML = list.map((w) => `<button class="wk-card${w.id === sel.wk ? ' sel' : ''}" data-id="${esc(w.id)}"><b>${esc(w.name)}</b><canvas width="420" height="80"></canvas>
      <span class="kt-st">${stats(w, game)}</span>
      <span class="kt-role">${tag(w)}</span>${w.desc ? `<span>${esc(w.desc).slice(0, 90)}</span>` : ''}
      ${w.id.startsWith('u-') ? `<span class="ghost del" data-del="${esc(w.id)}" role="button" aria-label="${esc(w.name)} verwijderen">✕</span>` : ''}</button>`).join('');
    [...$('wk-list').querySelectorAll('canvas')].forEach((cv, i) => drawWorkout(cv, list[i], game ? { finish: raceEnd(list[i], P.ftp).t } : {}));
  }
  const tag = (w) => { const f = WK_FOCUS[focusOf(w)]; return f ? `${f.icon} ${esc(f.name)}${w.id.startsWith('u-') ? ' · eigen' : ''}` : ''; };
  const stats = (w, game) => `${clock(w.total)} · TSS ${Math.round(plannedTss(w, P.ftp))}${w.unit === 'w' ? ' · vaste watts' : ''}${game ? ` · 🏁 na ${clock(raceEnd(w, P.ftp).t)}` : ''}`;
  function renderDetail(w, game) {
    $('wk-title').textContent = w ? w.name : 'De host kiest nog een workout…';
    for (const id of ['wk-tag', 'wk-stats', 'wk-desc', 'wk-prof']) $(id).classList.toggle('hidden', !w);
    if (!w) return;
    $('wk-tag').innerHTML = tag(w);
    $('wk-stats').textContent = stats(w, game);
    $('wk-desc').textContent = w.desc || '';
    drawWorkout($('wk-prof'), w, { ftpLine: true, ...(game ? { finish: raceEnd(w, P.ftp).t } : {}) });
  }
  $('wk-back').onclick = () => { sel.wkStep = 'pick'; renderSetup(); };
  $('wk-len').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b) return; sel.wkLen = store.wkLen = +b.dataset.l; save(); renderWorkouts(); };
  $('wk-foc').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; sel.wkFoc = store.wkFoc = b.dataset.f || null; save(); renderWorkouts(); };
  $('wk-list').onclick = (e) => {
    const d = e.target.closest('[data-del]');
    if (d) {
      const w = myWorkouts.find((x) => x.id === d.dataset.del);
      myWorkouts = myWorkouts.filter((x) => x.id !== d.dataset.del); saveWorkouts(myWorkouts);
      toast(`${w?.name || 'Workout'} verwijderd`); renderWorkouts(); return;
    }
    const c = e.target.closest('.wk-card');
    if (c && !(S.room && !S.room.isHost)) { sel.wk = store.wkSel = c.dataset.id; sel.wkStep = 'detail'; save(); pushSettings(); }
  };
  async function importFiles(files) {
    const ok = [], bad = [];
    for (const f of files) {
      try {
        if (f.size > 2e6) throw new Error('bestand is te groot');
        const w = parseWorkout(await f.text(), f.name);
        w.id = 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); w.added = Date.now();
        myWorkouts.push(w); ok.push(w);
      } catch (err) { bad.push(`${f.name}: ${err.message}`); }
    }
    if (ok.length && !saveWorkouts(myWorkouts)) bad.push('Opslaan lukte niet (opslag vol?)');
    if (ok.length) { sel.wk = store.wkSel = ok[ok.length - 1].id; save(); }
    $('wk-msg').textContent = [ok.length ? `✓ ${ok.map((w) => `${w.name} (${clock(w.total)})`).join(', ')} toegevoegd` : '', ...bad].filter(Boolean).join(' · ');
    renderWorkouts();
  }
  $('wk-import').onclick = () => $('wk-file').click();
  $('wk-file').onchange = (e) => { importFiles([...e.target.files]); e.target.value = ''; };
  for (const ev of ['dragenter', 'dragover']) $('wk-box').addEventListener(ev, (e) => { e.preventDefault(); $('wk-box').classList.add('drop'); });
  $('wk-box').addEventListener('dragleave', () => $('wk-box').classList.remove('drop'));
  $('wk-box').addEventListener('drop', (e) => { e.preventDefault(); $('wk-box').classList.remove('drop'); importFiles([...e.dataTransfer.files]); });
  function pushSettings() {
    if (S.room?.isHost) {
      const w = sel.mode === 'workout' ? allWorkouts().find((x) => x.id === sel.wk) : null;
      sel.wkObj = w ? JSON.parse(JSON.stringify(w)) : null;
      S.room.setSettings({ ...sel });
    }
    renderSetup();
  }
  $('o-laps').onchange = (e) => { sel.laps = +e.target.value; pushSettings(); };
  $('o-bots').onchange = (e) => { sel.bots = +e.target.value; pushSettings(); };
  $('o-botson').onchange = (e) => { sel.botsOn = e.target.checked; pushSettings(); };
  $('o-diff').onchange = (e) => { sel.diff = e.target.value; pushSettings(); };
  $('o-rubber').onchange = (e) => { sel.rubber = e.target.checked; pushSettings(); };
  $('o-jury').onchange = (e) => { sel.jury = e.target.checked; if (!S.room) { store.jury = sel.jury; save(); } pushSettings(); };
  $('o-fair').onchange = (e) => { sel.fair = e.target.checked; if (!S.room) { P.fair = sel.fair; save(); } pushSettings(); };
  for (const [id, k] of [['o-ghost', 'ghostRace'], ['o-ghost-lap', 'ghostLap'], ['o-ghost-seg', 'ghostSeg']]) $(id).onchange = (e) => { P[k] = e.target.checked; save(); };
  $('b-solo').onclick = () => { audio.unlock(); sel.step = 'pick'; show('setup'); renderSetup(); };
  $('b-back').onclick = () => { if (stepBack()) return; leaveRoom(); show('home'); };
  $('b-start').onclick = () => {
    globalThis.WBFout?.mark('START'); audio.unlock(); globalThis.WBFout?.mark('audio aan');
    const roster = S.room ? S.room.players.map((p) => ({ id: p.id, name: p.name, color: p.color })) : [{ id: 'p0', name: P.name, color: P.color }];
    const nb = (sel.mode === 'workout' ? sel.wkMode === 'game' && sel.botsOn : sel.botsOn) ? Math.min(sel.bots, botLimit(sel.mode, roster.length)) : 0;
    const used = new Set(roster.map((p) => p.color));
    const free = COLORS.filter((c) => !used.has(c));
    const off = Math.floor(Math.random() * BOT_NAMES.length);
    const bots = Array.from({ length: nb }, (_, i) => ({
      id: 'b' + i, name: BOT_NAMES[(off + i) % BOT_NAMES.length], color: free[i % Math.max(1, free.length)] || COLORS[i],
      skill: nb > 1 ? i / (nb - 1) : 0.6,
    }));
    const cfg = { track: sel.track, laps: sel.laps, diff: sel.diff, fair: sel.fair, rubber: !!sel.rubber, jury: sel.jury !== false, seed: (Math.random() * 1e9) | 0, roster, bots };
    const plan = teamPlan(humans());
    if (plan) { // ploegen: rugnummers (11, 12… 21, 22…) en bots tot iedereen even groot is
      cfg.bots = []; cfg.teams = plan.teams;
      if (sel.ttt && sel.mode === 'training') { cfg.ttt = { items: sel.tttItems === 'team' ? 'team' : 'off' }; cfg.rubber = false; } // tegen de klok: alleen in een vrije rit
      plan.mem.forEach((m, t) => {
        m.forEach((p, k) => { const r = roster.find((x) => x.id === p.id); if (r) Object.assign(r, { team: 't' + t, bib: (t + 1) * 10 + k + 1 }); });
        for (let k = m.length; k < plan.size; k++) {
          const i = cfg.bots.length;
          cfg.bots.push({ id: 'b' + i, name: BOT_NAMES[(off + i) % BOT_NAMES.length], color: free[i % Math.max(1, free.length)] || COLORS[i % COLORS.length],
            skill: plan.size > 1 ? 0.35 + (0.4 * k) / (plan.size - 1) : 0.55, team: 't' + t, bib: (t + 1) * 10 + k + 1 }); // per plek even sterk in elke ploeg
        }
      });
    }
    else if (sel.ttt && sel.mode === 'training') { cfg.ttt = { items: sel.tttItems === 'team' ? 'team' : 'off' }; cfg.rubber = false; } // individuele tijdrit
    if (sel.mode === 'training') Object.assign(cfg, { plan: sel.plan.map((s) => ({ track: s.track, laps: s.laps })), warm: sel.warm, cool: sel.cool, assistRoom: !!(S.room && sel.assistRoom) });
    if (sel.mode === 'koers') { // koerstraining: een workout op een eigen baan, als race met bots (kopman voorop)
      const k = koersOf(), w = k.workout;
      const l = lineup(k.k, cfg.roster, cfg.bots.length); // jouw ploeg (kopman en knechten) tegen een andere ploeg
      cfg.roster.forEach((r, i) => Object.assign(r, { team: l.humans[i].team, bib: l.humans[i].bib }));
      cfg.bots = [...l.mates, ...l.rivals].map((b, i) => ({ ...cfg.bots[i], name: b.name, team: b.team, bib: b.bib }));
      cfg.teams = l.teams;
      Object.assign(cfg, { workout: koersCast(k, l), wkMode: 'game', wgame: true, zen: false, fair: true, laps: 999, jury: false, rubber: false,
        track: k.def.id, wkFinish: raceEnd(w, P.ftp).t, koers: { def: k.def, race: koersRace(k, l) } });
    }
    if (sel.mode === 'workout') {
      const w = allWorkouts().find((x) => x.id === sel.wk) || BUILTIN[0], mode = S.room ? 'game' : sel.wkMode;
      Object.assign(cfg, { workout: JSON.parse(JSON.stringify(w)), wkMode: mode, wgame: mode === 'game', zen: mode === 'zen', fair: true, laps: 999,
        rubber: mode === 'game' && !!sel.rubber, track: mode === 'zen' ? 'polder' : sel.track, wkFinish: mode === 'game' ? raceEnd(w, P.ftp).t : 0 });
      if (w.ramp) { // ramptest: met je schaduw (op de baan rijdt hij als bot naast je), geen Game-modus
        const s = shadowFtp();
        Object.assign(cfg, { wkMode: mode === 'zen' ? 'zen' : 'ride', wgame: false, wkFinish: 0, rubber: false, shadowFtp: s, shadowW: shadowLimit(s) });
        cfg.bots = mode === 'zen' ? [] : [{ id: 'shadow', name: `Schaduw ${s} W`, color: '#c9ccd6', skill: 0.5, shadow: true }];
      }
    }
    S.room?.start(cfg);
    startRace(cfg);
  };
  return { allWorkouts, drawWorkout, pushSettings, renderWorkouts };
}
