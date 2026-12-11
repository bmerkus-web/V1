// Het profielscherm tekenen: kop, FTP-verloop, beste vermogens, totalen en recente ritten.
import { $, esc, clock } from './dom.js';
import { store, levelOf, titleOf } from './storage.js';
import { ftpSeries, bestPowers, totals, riderType, topPlacings, rideFacts } from './profile.js';
import { TYPE_ART, TYPE_ICON } from './typeart.js';
import { boardKeys, boardRows } from './board.js';
import { estimate } from './ftp.js';
import { fmtTime } from './util.js';
import { TRACK_DEFS } from './track.js';
import { groupTotals, linked } from './sync.js';

const NAMES = { 5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min' };
const fmtDate = (t) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
const tile = (v, l) => `<div class="pf-t"><b>${v}</b><span>${l}</span></div>`;

function drawFtp(cv, series, log, ftp) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth || 600, h = cv.clientHeight || 160;
  cv.width = w * dpr; cv.height = h * dpr;
  const c = cv.getContext('2d'); c.scale(dpr, dpr); c.clearRect(0, 0, w, h);
  // je opgegeven FTP's lopen als trapjes door tot nu
  const now = Date.now(), steps = [...log.map((e) => [e.date, e.ftp]), [now, ftp]];
  const vals = [...series.map((p) => p.ftp), ...steps.map((p) => p[1])], lo = Math.min(...vals) - 10, hi = Math.max(...vals) + 10;
  const t0 = Math.min(series[0]?.date ?? now, steps[0][0]), t1 = Math.max(now, t0 + 864e5 * 14);
  const X = (t) => 36 + ((t - t0) / (t1 - t0)) * (w - 52), Y = (v) => h - 22 - ((v - lo) / (hi - lo)) * (h - 36);
  c.font = '11px system-ui'; c.fillStyle = '#a9a3c9'; c.strokeStyle = 'rgba(255,255,255,.1)'; c.lineWidth = 1;
  for (const v of [Math.ceil(lo / 10) * 10, Math.round((lo + hi) / 20) * 10, Math.floor(hi / 10) * 10]) { c.beginPath(); c.moveTo(34, Y(v)); c.lineTo(w - 8, Y(v)); c.stroke(); c.fillText(v, 2, Y(v) + 4); }
  c.fillText(fmtDate(t0), 36, h - 6); c.textAlign = 'right'; c.fillText(fmtDate(t1), w - 8, h - 6); c.textAlign = 'left';
  c.strokeStyle = '#ffd166'; c.lineWidth = 2.5; c.setLineDash([6, 4]); c.lineJoin = 'round'; c.beginPath();
  steps.forEach(([t, v], i) => { if (!i) c.moveTo(X(t), Y(v)); else { c.lineTo(X(t), Y(steps[i - 1][1])); c.lineTo(X(t), Y(v)); } });
  c.stroke(); c.setLineDash([]);
  c.fillStyle = '#ffd166'; for (const [t, v] of steps.slice(0, -1)) { c.beginPath(); c.rect(X(t) - 4, Y(v) - 4, 8, 8); c.fill(); }
  if (series.length) {
    c.strokeStyle = '#7df9ff'; c.lineWidth = 3; c.beginPath();
    series.forEach((p, i) => (i ? c.lineTo(X(p.date), Y(p.ftp)) : c.moveTo(X(p.date), Y(p.ftp)))); c.stroke();
    for (const p of series) { c.fillStyle = p.ramp ? '#ff3fa4' : '#7df9ff'; c.beginPath(); c.arc(X(p.date), Y(p.ftp), p.ramp ? 6 : 4, 0, 7); c.fill(); }
  }
}

export function renderProfile() {
  const P = store.profile, s = groupTotals(store), t = totals(s), e = estimate(store.efforts), series = ftpSeries(store.efforts);
  const lvl = levelOf(s.xp), next = 60 * lvl * lvl, prev = 60 * (lvl - 1) * (lvl - 1), pct = Math.round(((s.xp - prev) / (next - prev)) * 100);
  $('pf-head').innerHTML = `<i class="pf-dot" style="background:${esc(P.color)}"></i><div><b>${esc(P.name)}${riderType(store.power, P.ftp, P.weight) ? `<i class="pf-icon" title="${riderType(store.power, P.ftp, P.weight).name}">${TYPE_ICON[riderType(store.power, P.ftp, P.weight).id]()}</i>` : ''}</b><span><b class="pf-title">${titleOf(lvl)}</b> · level ${lvl} · ${s.xp} XP</span><div class="pf-xp"><i style="width:${pct}%"></i></div></div>`;
  $('pf-now').innerHTML = [tile(`${(P.ftp / P.weight).toFixed(2)}`, 'W/kg'), tile(e ? `${e.ftp} W` : '–', 'eFTP')].join(''); // FTP en gewicht pas je hierboven aan
  const cv = $('pf-ftp');
  $('pf-ftp-n').textContent = series.length ? '' : 'Je geschatte FTP (blauw) verschijnt na een paar ritten van 20 minuten of een ramptest.';
  requestAnimationFrame(() => drawFtp(cv, series, store.ftpLog || [], P.ftp));
  const bp = bestPowers(store.power, store.efforts, P.weight);
  $('pf-best').innerHTML = bp.length ? bp.map((b) => tile(`${b.w} W`, `${NAMES[b.secs]} · ${b.wkg.toFixed(2)} W/kg`)).join('') : '<p class="small">Rij met een trainer om je beste vermogens te zien.</p>';
  $('pf-tot').innerHTML = [tile(t.km.toFixed(0), 'kilometer'), tile(t.hm || '–', 'hoogtemeters'), tile(t.hours ? t.hours.toFixed(1) : '–', 'uur'), tile(t.races, 'races'), tile(t.wins, 'gewonnen')].join('');
  const rt = riderType(store.power, P.ftp, P.weight);
  $('pf-type').innerHTML = rt ? `${TYPE_ART[rt.id]()}<div><b>${rt.name}</b><p class="small">${rt.text}</p>${rt.bars.map((b) => `<div class="pf-bar"><span>${b.label}</span><i><u style="width:${Math.round(Math.max(0.1, Math.min(1.5, b.v)) / 1.5 * 100)}%"></u></i></div>`).join('')}<p class="small">Je beste vermogens tegenover je FTP, vergeleken met een gemiddelde renner. Een grove indeling.</p></div>` : '<p class="small">Rij een paar ritten met je trainer (5 s, 1 min en 5 min) en ontdek wat voor renner je bent.</p>';
  // noteringen in het klassement, of anders je eigen records en feiten
  const tn = Object.fromEntries(TRACK_DEFS.map((d) => [d.id, d.name]));
  const pl = topPlacings(boardKeys().map((k) => ({ label: `${tn[k.track]} · ${k.label}`, rows: boardRows(k.key) })));
  const ns = Object.keys(store.pr.real).some((k) => k.endsWith('|lap')) ? 'real' : 'demo';
  const laps = TRACK_DEFS.map((d) => [d.name, store.pr[ns][`${d.id}|lap`]?.t]).filter(([, t]) => t);
  const f = rideFacts(store.rides), medal = ['🥇', '🥈', '🥉'];
  $('pf-notes').innerHTML = (pl.length ? `<ul class="pf-list">${pl.map((x) => `<li><div>${medal[x.rank - 1] || x.rank + 'e'} <b>${esc(x.label)}</b></div><span>${x.rank}e van ${x.of}</span></li>`).join('')}</ul>` : '<p class="small">Zodra je met maten in een kamer rijdt, zie je hier waar je het hoogst staat in het klassement.</p>')
    + (laps.length ? `<h3>Beste ronde${ns === 'demo' ? ' (demo)' : ''}</h3><ul class="pf-list">${laps.map(([n, t]) => `<li>${esc(n)}<span>${fmtTime(t)}</span></li>`).join('')}</ul>` : '')
    + (f ? `<h3>Uit je ritten</h3><ul class="pf-list"><li>Favoriete baan<span>${esc(f.fav)}</span></li><li>Langste rit<span>${clock(f.longest.secs)} · ${esc(f.longest.track)}</span></li><li>Hoogste gemiddelde<span>${f.bestAvg.avgP} W · ${esc(f.bestAvg.track)}</span></li></ul>` : '');
  const rides = (store.rides || []).slice().reverse().slice(0, 10);
  const devs = linked(store), dev = (r) => (devs.length ? `<td class="small">${esc(r.dev || store.dev.label)}</td>` : '');
  $('pf-rides').innerHTML = rides.length ? rides.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${esc(r.track)}</td>${dev(r)}<td>${clock(r.secs)}</td><td>${r.avgP} W</td><td>${r.rank ? `${r.rank}/${r.n}` : '–'}</td></tr>`).join('') : '<tr><td class="small">Je ritten verschijnen hier vanaf nu.</td></tr>';
  // je apparaten: dit apparaat en de gekoppelde, met wanneer je ze het laatst samen had
  const ago = (t) => { const m = (Date.now() - t) / 60e3; return m < 2 ? 'net' : m < 90 ? `${Math.round(m)} min geleden` : m < 36 * 60 ? `${Math.round(m / 60)} uur geleden` : fmtDate(t); };
  $('pf-devs').innerHTML = `<ul class="pf-list"><li>📍 ${esc(store.dev.label)}<span>dit apparaat</span></li>${devs.map((d) => `<li>🔗 ${esc(d.label)}<span>${d.seen ? ago(d.seen) : d.upd ? 'via een ander apparaat' : ''}</span></li>`).join('')}</ul>`
    + (devs.length ? '<p class="small">Totalen en level tellen alleen ritten met een trainer, van al je apparaten samen.</p>' : '<p class="small">Rij je ook op een ander apparaat? Voeg ze samen: ritten, records en XP tellen dan op beide.</p>');
}
