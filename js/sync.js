// Je profiel synchroniseren tussen je eigen apparaten (tablet, laptop, telefoon). Alleen rekenwerk, geen netwerk:
// payload() maakt het pakketje om te versturen, merge() voegt een ontvangen pakketje samen met wat je hebt.
// Regels: ritten optellen (zonder dubbele), records houden de beste waarde, kleur/FTP/gewicht volgen de laatste
// wijziging en de totalen (km, races, XP) zijn per apparaat de laatst bekende stand van alleen echte ritten.
export const STAT_KEYS = ['km', 'races', 'wins', 'xp', 'hm', 'secs'];
const LWW = ['color', 'ftp', 'weight'];
const MAX_RIDES = 60, MAX_EFFORTS = 80, MAX_FTPLOG = 40, MAX_DEVS = 12, MAX_BOARD = 200, WINDOW = 90 * 864e5;

const norm = (s) => String(s || '').trim().toLowerCase();
// Zelfde renner? De naam moet gelijk zijn (hoofdletters maken niet uit) en niet de standaardnaam.
export const sameName = (a, b) => norm(a) === norm(b) && norm(a) !== '' && norm(a) !== 'renner';

// Een herkenbare naam voor dit apparaat, uit de browser.
export function devLabel(ua = '', touch = 0) {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android-telefoon' : 'Android-tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows-pc';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux-pc';
  return 'Apparaat';
}

const zero = () => Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
const num = (v, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
const cleanStats = (s) => Object.fromEntries(STAT_KEYS.map((k) => [k, num(s?.[k])]));

// Zet de velden voor synchroniseren klaar (eenmalig). Bestaande totalen tellen als echt als dit apparaat
// al met een trainer heeft gereden (eFTP-ritten of trainerrecords); een demo-apparaat begint op nul.
export function ensureSync(store, ua = '', touch = 0) {
  store.dev ||= { id: 'd' + Math.random().toString(36).slice(2, 12), label: devLabel(ua, touch) };
  store.sync ||= { gid: null, devs: {} };
  if (!store.profile.at) {
    // nog nooit bijgehouden: een eigen waarde (niet de standaard) gaat vóór de standaard van een nieuw apparaat
    const P = store.profile, last = (store.ftpLog || []).at(-1);
    P.at = { ftp: P.ftp !== 200 ? (last?.ftp === P.ftp ? last.date : 1) : 0, weight: P.weight !== 75 ? 1 : 0, color: P.color !== '#ff3fa4' ? 1 : 0 };
  }
  if (!store.statsReal) {
    const had = (store.efforts || []).length > 0 || Object.keys(store.pr?.real || {}).length > 0;
    store.statsReal = had ? cleanStats(store.stats) : zero();
    for (const r of store.rides || []) if (r.real == null) r.real = had;
  }
  return store;
}

// Statistieken ophogen na een rit; alleen een echte rit (met trainer) telt ook voor de gedeelde totalen.
export function addStats(store, d, real) {
  for (const k of STAT_KEYS) if (d[k]) {
    store.stats[k] = (store.stats[k] || 0) + d[k];
    if (real && store.statsReal) store.statsReal[k] = (store.statsReal[k] || 0) + d[k];
  }
}

// Andere apparaten in je groep.
export const linked = (store) => (store.sync?.gid ? Object.entries(store.sync.devs || {}).map(([id, v]) => ({ id, ...v })) : []);

// Je totalen: los alles van dit apparaat; gekoppeld de echte ritten van alle apparaten samen.
export function groupTotals(store) {
  const others = linked(store);
  if (!others.length) return { ...zero(), ...store.stats };
  const t = cleanStats(store.statsReal);
  for (const o of others) for (const k of STAT_KEYS) t[k] += num(o.real?.[k]);
  return t;
}

// Het pakketje voor een ander apparaat.
export function payload(store, now = Date.now()) {
  const me = store.dev, P = store.profile;
  // oplopend volgnummer (een tijd, maar nooit twee keer dezelfde): het nieuwste pakketje wint
  const upd = (store.sync.upd = Math.max(now, (store.sync.upd || 0) + 1));
  const devs = JSON.parse(JSON.stringify({ ...(store.sync.devs || {}), [me.id]: { label: me.label, real: cleanStats(store.statsReal), upd } }));
  for (const v of Object.values(devs)) delete v.seen;
  return {
    v: 1, name: P.name, gid: store.sync.gid, pid: store.pid, dev: { id: me.id, label: me.label }, devs,
    profile: { color: P.color, ftp: P.ftp, weight: P.weight, at: { ...P.at } },
    rides: (store.rides || []).filter((r) => r.real).map((r) => (r.dev ? r : { ...r, dev: me.label })),
    efforts: store.efforts || [], pr: store.pr, power: store.power || {}, ftpLog: store.ftpLog || [],
    board: Object.entries(store.board || {}).map(([pid, v]) => ({ pid, name: v.name, recs: v.recs })),
  };
}

const arr = (a, n) => (Array.isArray(a) ? a.slice(-n * 2) : []);
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const str = (s, n) => String(s ?? '').slice(0, n);

// Bij een spook zonder eigen tijd hoort de tijd van de race: "x|ghost|3" ↔ "x|race|3", "x|ttghost|2" ↔ "x|tt|2".
const timeKeyOf = (k) => k.replace(/\|(t{0,3})ghost\|/, (_, p) => `|${p || 'race'}|`);

function mergeBook(mine, theirs) {
  let n = 0;
  const before = { ...mine };
  for (const [k, v] of Object.entries(obj(theirs))) {
    if (typeof k !== 'string' || k.length > 80 || !v || typeof v !== 'object') continue;
    const cur = mine[k];
    let take;
    if (typeof v.t === 'number') take = v.t > 0 && v.t < 36000 && !(cur?.t <= v.t);
    else {
      // spook van een race: mee als die race bij hen sneller was (of als wij geen spook hebben)
      const tk = timeKeyOf(k), them = obj(theirs[tk]).t, us = before[tk]?.t;
      take = tk !== k && typeof them === 'number' && (us == null || them < us || (them === us && !cur));
    }
    if (take) { mine[k] = v; n++; }
  }
  return n;
}

// Voegt een ontvangen pakketje samen. opts.pair: handmatig koppelen (mag een nieuwe groep maken of twee
// groepen samenvoegen); anders (automatisch) moet het apparaat al in je groep zitten.
// Geeft { ok, why, other, added } terug; bij ok=false is er niets veranderd.
export function merge(store, p, opts = {}) {
  const now = opts.now ?? Date.now();
  if (!p || typeof p !== 'object' || p.v !== 1 || !p.dev || typeof p.dev.id !== 'string') return { ok: false, why: 'bad' };
  const other = str(p.dev.label, 20) || 'Apparaat';
  if (p.dev.id === store.dev.id) return { ok: false, why: 'self', other };
  if (!sameName(store.profile.name, p.name)) return { ok: false, why: 'name', other, name: str(p.name, 14) };
  const g = store.sync;
  if (!opts.pair && !(g.gid && g.gid === p.gid)) return { ok: false, why: 'group', other };
  // groep: een nieuwe, of bij twee groepen de laagste code (dan komen beide kanten op dezelfde uit)
  const gids = [g.gid, typeof p.gid === 'string' ? p.gid.slice(0, 20) : null].filter(Boolean).sort();
  g.gid = gids[0] || opts.newGid || 'g' + Math.random().toString(36).slice(2, 10);
  const added = { rides: 0, efforts: 0, records: 0 };

  // apparaten: per apparaat de nieuwste stand; je eigen stand beheer je zelf
  for (const [id, v] of Object.entries(obj(p.devs))) {
    if (id === store.dev.id || typeof id !== 'string' || id.length > 20 || !v) continue;
    const cur = g.devs[id];
    if (!cur && Object.keys(g.devs).length >= MAX_DEVS) continue;
    if (!cur || num(v.upd, 1e14) > (cur.upd || 0)) g.devs[id] = { label: str(v.label, 20) || 'Apparaat', real: cleanStats(v.real), upd: num(v.upd, 1e14), seen: cur?.seen };
  }
  if (g.devs[p.dev.id]) g.devs[p.dev.id].seen = now;

  // één renner-id in de groep, en jezelf niet als ander in het klassement
  const pid = [store.pid, typeof p.pid === 'string' && p.pid.length <= 40 ? p.pid : null].filter(Boolean).sort()[0];
  if (pid) store.pid = pid;
  store.board ||= {};
  delete store.board[store.pid]; if (typeof p.pid === 'string') delete store.board[p.pid];

  // ritten: alles samen, dezelfde rit (zelfde eindtijd en duur) maar één keer
  const key = (r) => `${r.date}|${r.secs}`, have = new Set((store.rides || []).map(key));
  const rides = [...(store.rides || [])];
  for (const r of arr(p.rides, MAX_RIDES)) {
    if (!r || typeof r !== 'object' || !num(r.date, 1e14) || have.has(key(r))) continue;
    rides.push({ date: r.date, track: str(r.track, 40), secs: num(r.secs, 1e6), avgP: num(r.avgP, 3000), rank: num(r.rank, 200), n: num(r.n, 200), real: true, dev: str(r.dev, 20) || other });
    have.add(key(r)); added.rides++;
  }
  store.rides = rides.sort((a, b) => a.date - b.date).slice(-MAX_RIDES);

  // eFTP-ritten: samen op datum (alleen echte ritten worden ooit als inspanning bewaard)
  const ed = new Set((store.efforts || []).map((e) => e.date)), efforts = [...(store.efforts || [])];
  for (const e of arr(p.efforts, MAX_EFFORTS)) {
    if (!e || !num(e.date, 1e14) || ed.has(e.date) || now - e.date > WINDOW) continue;
    const best = {};
    for (const [d, w] of Object.entries(obj(e.best))) if (num(w, 3000)) best[d] = w;
    efforts.push(e.ramp && num(e.ramp.ftp, 1000) ? { date: e.date, best, ramp: { ftp: e.ramp.ftp } } : { date: e.date, best });
    ed.add(e.date); added.efforts++;
  }
  store.efforts = efforts.sort((a, b) => a.date - b.date).slice(-MAX_EFFORTS);

  // records en spoken: per soort (echt / demo) de snelste
  for (const ns of ['real', 'demo']) added.records += mergeBook((store.pr[ns] ||= {}), obj(p.pr)[ns]);
  // beste vermogens per duur
  store.power ||= {};
  for (const [s, v] of Object.entries(obj(p.power))) if (num(v?.w, 3000) > (store.power[s]?.w || 0)) store.power[s] = { w: v.w, date: num(v.date, 1e14) };
  // FTP-verloop op datum
  const fd = new Set((store.ftpLog || []).map((e) => e.date));
  store.ftpLog = [...(store.ftpLog || []), ...arr(p.ftpLog, MAX_FTPLOG).filter((e) => e && num(e.date, 1e14) && num(e.ftp, 1000) && !fd.has(e.date)).map((e) => ({ date: e.date, ftp: e.ftp }))]
    .sort((a, b) => a.date - b.date).slice(-MAX_FTPLOG);
  // kleur, FTP en gewicht: de laatste wijziging wint
  const P = store.profile, their = obj(p.profile), at = obj(their.at);
  for (const f of LWW) {
    if (!(num(at[f], 1e14) > (P.at[f] || 0))) continue;
    const v = their[f];
    if (f === 'color' ? typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) : num(v, 500) >= 30) { P[f] = v; P.at[f] = at[f]; }
  }
  // klassement: tijden van anderen die het andere apparaat kent
  for (const e of arr(p.board, MAX_BOARD)) {
    if (!e || typeof e.pid !== 'string' || e.pid.length > 40 || e.pid === store.pid || e.pid === p.pid) continue;
    if (!store.board[e.pid] && Object.keys(store.board).length >= MAX_BOARD) continue;
    const cur = (store.board[e.pid] ||= { name: str(e.name, 14) || 'Renner', recs: {} });
    for (const [k, t] of Object.entries(obj(e.recs))) if (typeof t === 'number' && t > 3 && t < 36000 && k.length <= 80 && !(cur.recs[k] <= t)) cur.recs[k] = t;
  }
  return { ok: true, other, added };
}
