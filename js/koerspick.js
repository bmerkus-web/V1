// Koerstraining kiezen: lengte, focus, koersen als kaartjes met hoogteprofiel, en daarna de briefing van de ploegleider.
import { $, clock, esc } from './dom.js';
import { save, store } from './storage.js';
import { plannedTss, zoneColor } from './workout.js';
import { registerTrack } from './track.js';
import { botLimit, buildKoers, FOCUS, KOERSEN, LENGTHS, lineup } from './koers.js';

// Kleur en lijnstijl per koersmoment (zoals in het ontwerp): klim goud, kasseien gestreept, waaier gestippeld …
const MC = { pel: '#39ffb0', klim: '#ffb020', waaier: '#5cc8ff', kassei: '#b58cf0', jacht: '#ff8a3d', aanloop: '#ff6fa8', sprint: '#ff3fa4' };
const DASH = { kassei: [7, 4], waaier: [2, 5], jacht: [10, 4] };

// Koers als plaatje op een tijdas: de intervallen vaag op de achtergrond, daarvoor het hoogteprofiel; de lijn toont het
// moment. Groot (briefing): ook genummerde momenten.
export function drawKoers(cv, x, track, big = false) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height, w = x.workout, T = w.total, bs = w.blocks;
  c.clearRect(0, 0, W, H);
  const X = (t) => (t / T) * W, top = big ? 34 : 8, base = H - 4;
  // intervallen: staafjes in zonekleur, vaag
  const maxF = Math.max(1.3, ...bs.map((b) => Math.max(b.a, b.b))) * 1.05;
  c.globalAlpha = 0.2;
  for (const b of bs) {
    const n = b.a === b.b ? 1 : 8;
    for (let i = 0; i < n; i++) {
      const f = b.a + ((b.b - b.a) * (i + 0.5)) / n, t0 = b.t0 + (b.dur * i) / n;
      c.fillStyle = zoneColor(f);
      c.fillRect(X(t0), base - (f / maxF) * (base - top), X(b.dur / n) + 0.6, (f / maxF) * (base - top));
    }
  }
  c.globalAlpha = 1;
  // hoogte op tijdstip t: binnen een blok lineair over de afstand van dat blok
  const dAt = (t) => { const i = Math.max(0, bs.findIndex((b) => t < b.t0 + b.dur)); const b = bs[i < 0 ? bs.length - 1 : i]; return x.at[i] + ((t - b.t0) / b.dur) * (x.at[i + 1] - x.at[i]); };
  const N = Math.round(W / 3), pts = [];
  let lo = 1e9, hi = -1e9;
  for (let k = 0; k <= N; k++) { const t = (k / N) * T, y = track.yAt(dAt(t)); pts.push([X(t), y, t]); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const span = Math.max(30, hi - lo), Y = (y) => base - 6 - ((y - lo) / span) * (base - top - 18) * 0.85;
  c.beginPath(); c.moveTo(0, base);
  for (const [px, y] of pts) c.lineTo(px, Y(y));
  c.lineTo(W, base); c.closePath(); c.fillStyle = 'rgba(122, 92, 255, .22)'; c.fill();
  c.lineCap = 'round'; c.lineWidth = big ? 5 : 3;
  for (let k = 1; k < pts.length; k++) {
    const t = (pts[k - 1][2] + pts[k][2]) / 2, b = bs.find((bb) => t < bb.t0 + bb.dur) || bs[bs.length - 1];
    c.strokeStyle = MC[b.m] || '#9a93c8'; c.setLineDash(DASH[b.m] || []);
    c.beginPath(); c.moveTo(pts[k - 1][0], Y(pts[k - 1][1])); c.lineTo(pts[k][0], Y(pts[k][1])); c.stroke();
  }
  c.setLineDash([]);
  if (!big) return;
  // genummerde momenten
  c.font = 'bold 20px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const m of x.moments) {
    const px = Math.max(16, Math.min(W - 16, X(m.t0 + Math.min(m.dur, 60) / 2)));
    c.fillStyle = MC[m.m] || '#ccc'; c.beginPath(); c.arc(px, 17, 14, 0, 7); c.fill();
    c.fillStyle = '#111'; c.fillText(String(m.n), px, 18);
  }
  c.textAlign = 'start'; c.textBaseline = 'alphabetic';
}

// d = dingen uit main.js; S = de lopende toestand.
export function initKoersPick(d, S) {
  const { P, sel, pushSettings } = d;
  const cache = new Map();
  const get = (id, len) => { const key = `${id}|${len}`; if (!cache.has(key)) cache.set(key, buildKoers(id, len)); return cache.get(key); };
  const km = (v) => v.toFixed(1).replace('.', ',');
  const canEdit = () => !S.room || S.room.isHost;

  function renderKoers() {
    if (!LENGTHS.includes(sel.ktLen)) sel.ktLen = 45;
    if (!KOERSEN.some((k) => k.id === sel.kt)) sel.kt = KOERSEN[0].id;
    const brief = sel.ktStep === 'brief' || (S.room && !S.room.isHost);
    $('kt-pick').classList.toggle('hidden', brief);
    $('kt-brief').classList.toggle('hidden', !brief);
    document.querySelector('.card.opts').classList.toggle('hidden', !brief);
    $('b-start').classList.toggle('hidden', !brief || !canEdit());
    $('kt-back').classList.toggle('hidden', !canEdit());
    if (!brief) renderPick(); else renderBrief();
  }

  function renderPick() {
    $('kt-len').innerHTML = LENGTHS.map((l) => `<button data-l="${l}" role="radio" class="${l === sel.ktLen ? 'sel' : ''}" aria-checked="${l === sel.ktLen}">${l} min</button>`).join('');
    // filter op type (geen keuze = alles), kaartjes in de volgorde van de types
    const focs = Object.entries(FOCUS), fo = FOCUS[sel.ktFoc] ? sel.ktFoc : null, order = Object.keys(FOCUS);
    $('kt-foc').innerHTML = `<button class="ghost${fo ? '' : ' sel'}" data-f="">Alle</button>`
      + focs.map(([id, f]) => `<button class="ghost${id === fo ? ' sel' : ''}" data-f="${id}">${f.icon} ${esc(f.name)}</button>`).join('');
    $('kt-list').innerHTML = '';
    // jouw rol: knecht (voor een bot-kopman) of zelf kopman
    const lead = sel.ktRole === 'kop';
    $('kt-role').innerHTML = [['knecht', '🛡️ Knecht'], ['kop', '🏆 Kopman']].map(([id, t]) => `<button data-r="${id}" role="radio" class="${(id === 'kop') === lead ? 'sel' : ''}" aria-checked="${(id === 'kop') === lead}">${t}</button>`).join('');
    const list = KOERSEN.filter((k) => !!k.lead === lead && (!fo || k.focus === fo)).sort((a, b) => order.indexOf(a.focus) - order.indexOf(b.focus));
    for (const k of list) {
      const x = get(k.id, sel.ktLen), tr = registerTrack(x.def);
      const b = document.createElement('button');
      b.className = 'track kt-card';
      b.innerHTML = `<b>${esc(k.name)}</b><canvas width="600" height="108"></canvas>
        <span class="kt-st">${km(x.ride)} km · ↑ ${x.up} m · TSS ${Math.round(plannedTss(x.workout, P.ftp))}</span>
        <span class="small">${FOCUS[k.focus].icon} ${esc(k.type)} · ${esc(k.desc)}</span>`;
      b.onclick = () => { sel.kt = k.id; sel.ktStep = 'brief'; store.kt = k.id; save(); pushSettings(); };
      $('kt-list').appendChild(b);
      drawKoers(b.querySelector('canvas'), x, tr);
    }
  }

  function renderBrief() {
    const x = get(sel.kt, sel.ktLen), k = x.k, tr = registerTrack(x.def), erg = !!store.ktErg;
    $('kt-title').textContent = `${k.name} · ${x.len} min`;
    $('kt-intro').textContent = x.intro;
    $('kt-doel').textContent = x.doel;
    // Ploeg en tegenstanders (zelfde verdeling als bij de start, zie lineup)
    const humans = S.room ? S.room.players : [{ id: 'p0', name: P.name }];
    const nb = sel.botsOn ? Math.min(sel.bots, botLimit('koers', humans.length)) : 0, l = lineup(k, humans, nb), [t0, t1] = l.teams || [];
    const row = (ic, name, role, me) => `<div class="m${me ? ' me' : ''}"><span>${ic}</span>${esc(name)}<em>${esc(role)}</em></div>`;
    $('kt-team').innerHTML = `<div style="--c:${t0?.color || '#ffd166'}"><b>Jouw ploeg${t0 ? ' · ' + esc(t0.name) : ''}</b>${row(k.role.icon, 'Jij', k.role.name.toLowerCase(), true)}`
      + l.humans.slice(1).map((h) => row('🚴', h.name, 'knecht')).join('') + l.mates.map((m) => row(m.ic, m.name, m.role)).join('')
      + (l.mates.length || k.lead ? '' : row('🏆', k.kop, 'kopman (zet bots aan)')) + '</div>'
      + (t1 ? `<div style="--c:${t1.color}"><b>Tegenstanders · ${esc(t1.name)}</b>${l.rivals.map((r) => row(r.ic || '🤖', r.name, r.role || '')).join('')}</div>` : '');
    drawKoers($('kt-prof'), x, tr, true);
    $('kt-stats').textContent = `${km(x.ride)} km · ↑ ${x.up} m · ${x.len} min · TSS ${Math.round(plannedTss(x.workout, P.ftp))}`;
    $('kt-plan').innerHTML = x.moments.map((m) => {
      const what = m.reps ? `${m.reps}× 30 s · ${Math.round(m.p * 100)}%` : `${clock(m.dur)} · ${Math.round(m.p * 100)}%`;
      return `<li><i style="background:${MC[m.m] || zoneColor(m.p)}">${m.n}</i><em>${clock(m.t0)}</em><span>${esc(m.label)}</span><em>${what}</em></li>`;
    }).join('');
    for (const b of $('kt-erg').children) { const on = (b.dataset.e === '1') === erg; b.classList.toggle('sel', on); b.setAttribute('aria-checked', on); }
    $('kt-erg-note').textContent = erg ? 'De trainer houdt het doelvermogen vast.' : 'De trainer volgt de helling. Schakel zelf naar je doel.';
  }

  $('kt-role').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b || !canEdit()) return; sel.ktRole = store.ktRole = b.dataset.r; save(); pushSettings(); };
  $('kt-foc').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b || !canEdit()) return; sel.ktFoc = store.ktFoc = b.dataset.f || null; save(); pushSettings(); };
  $('kt-len').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b || !canEdit()) return; sel.ktLen = store.ktLen = +b.dataset.l; save(); pushSettings(); };
  $('kt-back').onclick = () => { sel.ktStep = 'pick'; pushSettings(); };
  $('kt-erg').onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; store.ktErg = b.dataset.e === '1'; save(); renderBrief(); };
  return { renderKoers, koersOf: () => get(sel.kt, sel.ktLen) };
}
