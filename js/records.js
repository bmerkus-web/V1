// Klassement in de kamer en records: tijden delen, ploegrecords bewaren en de twee schermen tekenen.
import { boardKeys, boardRows, entriesToShare } from './board.js';
import { $, esc } from './dom.js';
import { save, store } from './storage.js';
import { TRACK_DEFS, getTrack } from './track.js';
import { fmtTime } from './util.js';

// d = dingen uit main.js (alleen lezen), S = de lopende toestand (altijd actueel).
export function initRecords(d, S) {
  const { trainer } = d;
  // ---------- klassement ----------
  // Stuurt mijn tijden (en wat ik van anderen weet) naar de kamer, rustig één voor één.
  let boardTimer = null;
  function shareBoard() {
    if (!S.room) return;
    clearInterval(boardTimer);
    const list = entriesToShare();
    boardTimer = setInterval(() => {
      const e = list.shift();
      if (!e || !S.room) { clearInterval(boardTimer); return; }
      S.room.send({ t: 'board', e });
    }, 450);
  }
  // Ploegrecords (lokaal; iedereen in de kamer slaat dezelfde uitslag op): beste totaaltijd per baan, rondes en ploeggrootte.
  function saveTeamRecords(r, ts) {
    if (r._teamSaved || r.rubber || r.training || r.wk) return;
    r._teamSaved = true;
    const size = ts[0].riders.length, key = `${r.ttt ? 'ttt|' : ''}${r.track.id}|${r.laps}|${size}`;
    const book = (store.teamRecords ||= {}), list = (book[key] ||= []);
    for (const t of ts) {
      if (t.riders.some((x) => x.dnf)) continue;
      const names = t.riders.map((x) => (r.byId(x.id)?.kind === 'bot' ? '🤖 ' : '') + x.name);
      list.push({ team: t.name, color: t.color, riders: names, total: Math.round(t.total * 10) / 10, at: Date.now(), ns: r.ns });
    }
    list.sort((a, b) => a.total - b.total).splice(5);
    save();
  }
  function renderBoard() {
    const keys = boardKeys();
    $('board').innerHTML = TRACK_DEFS.map((d) => `<div class="card board"><h2>${d.name}</h2>${keys.filter((k) => k.track === d.id).map((k) => {
      const rows = boardRows(k.key).slice(0, 8);
      return `<h3>${esc(k.label)}</h3>` + (rows.length ? '<table>' + rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}${r.me ? ' (jij)' : ''}</td><td>${fmtTime(r.t, 2)}</td></tr>`).join('') + '</table>' : '<p class="small">Nog geen tijden.</p>');
    }).join('')}</div>`).join('');
    // 👥 Ploegen: beste ploegtijden (alle renners opgeteld)
    const tb = store.teamRecords || {}, tk = Object.keys(tb).filter((k) => tb[k].length).sort();
    $('board').insertAdjacentHTML('beforeend', `<div class="card board"><h2>👥 Ploegen</h2>${tk.length ? tk.map((k) => {
      const tt = k.startsWith('ttt|'), [tid, laps, size] = (tt ? k.slice(4) : k).split('|'), d = TRACK_DEFS.find((x) => x.id === tid);
      return `<h3>${tt ? '⏱️ Ploegentijdrit · ' : ''}${esc(d ? d.name : tid)} · ${laps} ronde${laps > 1 ? 's' : ''} · ploegen van ${size}</h3><table>${tb[k].map((e, i) => `<tr><td>${i + 1}</td><td><span class="tdot" style="background:${esc(e.color)}"></span><b>${esc(e.team)}</b><br><small>${e.riders.map(esc).join(', ')}${e.ns === 'demo' ? ' · demo' : ''}</small></td><td>${fmtTime(e.total, 1)}</td></tr>`).join('')}</table>`;
    }).join('') : '<p class="small">Nog geen ploegtijden. Rijd een race met ploegen (bij de start: 👥 Ploegen).</p>'}</div>`);
  }

  // ---------- records ----------
  function renderRecords() {
    const n = $('r-ns').value;
    const book = store.pr[n];
    let html = '';
    for (const d of TRACK_DEFS) {
      const tr = getTrack(d.id);
      const rows = [];
      for (const [k, lbl] of [['race', 'Race'], ['tt', '⏱️ Tijdrit'], ['ttt', '⏱️ Ploegentijdrit']]) for (const l of [1, 2, 3, 5]) { const t = book[`${d.id}|${k}|${l}`]?.t; if (t) rows.push([`${lbl} · ${l} ronde${l > 1 ? 's' : ''}`, t]); }
      const lap = book[`${d.id}|lap`]?.t; if (lap) rows.push(['Snelste ronde', lap]);
      for (const z of tr.zones) { const t = book[`${d.id}|seg|${z.id}`]?.t; if (t) rows.push([({ sprint: '⚡ ', climb: '⛰️ ', cobble: '🪨 ' }[z.type] || '') + z.name, t]); }
      html += `<div class="card"><h2>${d.name}</h2>${rows.length ? '<table>' + rows.map(([a, t]) => `<tr><td>${a}</td><td>${fmtTime(t, 2)}</td></tr>`).join('') + '</table>' : '<p class="small">Nog geen tijden.</p>'}</div>`;
    }
    const pw = store.power, names = { 5: '5 seconden', 60: '1 minuut', 300: '5 minuten' };
    const prow = Object.keys(names).filter((k) => pw[k]).map((k) => `<tr><td>${names[k]}</td><td>${pw[k].w} W</td></tr>`).join('');
    html += `<div class="card"><h2>Vermogen (trainer)</h2>${prow ? '<table>' + prow + '</table>' : '<p class="small">Rijd een race met je trainer voor vermogensrecords.</p>'}</div>`;
    $('records').innerHTML = html;
  }
  $('r-ns').onchange = renderRecords;
  return { renderBoard, renderRecords, saveTeamRecords, shareBoard };
}
