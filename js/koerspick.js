// Koerstraining kiezen: lengte, focus, koersen als kaartjes met hoogteprofiel, en daarna de briefing van de ploegleider.
import { $, clock, esc } from './dom.js';
import { save, store } from './storage.js';
import { plannedTss, zoneColor } from './workout.js';
import { registerTrack } from './track.js';
import { buildKoers, FOCUS, KOERSEN, LENGTHS, lineup } from './koers.js';

// Kleur per koersmoment (zelfde als de lijnstijl in het ontwerp).
const MC = { pel: '#39ffb0', klim: '#ffb020', waaier: '#5cc8ff', kassei: '#b58cf0', jacht: '#ff8a3d', aanloop: '#ff6fa8', sprint: '#ff3fa4' };

// d = dingen uit main.js; S = de lopende toestand.
export function initKoersPick(d, S) {
  const { P, sel, drawProfile, drawWorkout, pushSettings } = d;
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
    const focs = Object.entries(FOCUS);
    $('kt-foc').innerHTML = focs.map(([id, f]) => `<button class="ghost sel" data-f="${id}">${f.icon} ${esc(f.name)}</button>`).join('');
    $('kt-list').innerHTML = '';
    for (const k of KOERSEN) {
      const x = get(k.id, sel.ktLen), tr = registerTrack(x.def);
      const b = document.createElement('button');
      b.className = 'track kt-card';
      b.innerHTML = `<b>${esc(k.name)}</b><canvas width="300" height="54"></canvas>
        <span class="kt-st">${km(x.ride)} km · ↑ ${x.up} m · TSS ${Math.round(plannedTss(x.workout, P.ftp))}</span>
        <span class="small">${FOCUS[k.focus].icon} ${esc(k.type)} · ${esc(k.desc)}</span>`;
      b.onclick = () => { sel.kt = k.id; sel.ktStep = 'brief'; store.kt = k.id; save(); pushSettings(); };
      $('kt-list').appendChild(b);
      drawProfile(b.querySelector('canvas'), tr);
    }
  }

  function renderBrief() {
    const x = get(sel.kt, sel.ktLen), k = x.k, tr = registerTrack(x.def), erg = !!store.ktErg;
    $('kt-title').textContent = `${k.name} · ${x.len} min`;
    $('kt-intro').textContent = x.intro;
    $('kt-doel').textContent = x.doel;
    // Ploeg en tegenstanders (zelfde verdeling als bij de start, zie lineup)
    const humans = S.room ? S.room.players : [{ id: 'p0', name: P.name }];
    const nb = sel.botsOn ? Math.min(sel.bots, 6 - humans.length) : 0, l = lineup(k, humans, nb), [t0, t1] = l.teams || [];
    const row = (ic, name, role, me) => `<div class="m${me ? ' me' : ''}"><span>${ic}</span>${esc(name)}<em>${esc(role)}</em></div>`;
    $('kt-team').innerHTML = `<div style="--c:${t0?.color || '#ffd166'}"><b>Jouw ploeg${t0 ? ' · ' + esc(t0.name) : ''}</b>${row(k.role.icon, 'Jij', k.role.name.toLowerCase(), true)}`
      + l.humans.slice(1).map((h) => row('🚴', h.name, 'knecht')).join('') + l.mates.map((m) => row(m.ic, m.name, m.role)).join('')
      + (l.mates.length ? '' : row('🏆', k.kop, 'kopman (zet bots aan)')) + '</div>'
      + (t1 ? `<div style="--c:${t1.color}"><b>Tegenstanders · ${esc(t1.name)}</b>${l.rivals.map((r) => row('🤖', r.name, '')).join('')}</div>` : '');
    drawProfile($('kt-prof'), tr);
    drawWorkout($('kt-wk'), x.workout, {});
    $('kt-stats').textContent = `${km(x.ride)} km · ↑ ${x.up} m · ${x.len} min · TSS ${Math.round(plannedTss(x.workout, P.ftp))}`;
    $('kt-plan').innerHTML = x.moments.map((m) => {
      const what = m.reps ? `${m.reps}× 30 s · ${Math.round(m.p * 100)}%` : `${clock(m.dur)} · ${Math.round(m.p * 100)}%`;
      return `<li><i style="background:${MC[m.m] || zoneColor(m.p)}">${m.n}</i><em>${clock(m.t0)}</em><span>${esc(m.label)}</span><em>${what}</em></li>`;
    }).join('');
    for (const b of $('kt-erg').children) { const on = (b.dataset.e === '1') === erg; b.classList.toggle('sel', on); b.setAttribute('aria-checked', on); }
    $('kt-erg-note').textContent = erg ? 'De trainer houdt het doelvermogen vast.' : 'De trainer volgt de helling. Schakel zelf naar je doel.';
  }

  $('kt-len').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b || !canEdit()) return; sel.ktLen = store.ktLen = +b.dataset.l; save(); pushSettings(); };
  $('kt-back').onclick = () => { sel.ktStep = 'pick'; pushSettings(); };
  $('kt-erg').onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; store.ktErg = b.dataset.e === '1'; save(); renderBrief(); };
  return { renderKoers, koersOf: () => get(sel.kt, sel.ktLen) };
}
