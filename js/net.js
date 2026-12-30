// Multiplayer: de host is het middelpunt (ster). Transport is WebRTC via PeerJS,
// of BroadcastChannel (?net=local) om met meerdere tabbladen op één computer te testen.
import { checkMsg, RateLimit } from './netmsg.js';
const PREFIX = 'wattblitz-v1-';
const LOCAL = new URLSearchParams(location.search).get('net') === 'local';

export const makeCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');

function loadPeerJS() {
  if (window.Peer) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/peerjs.min.js';
    s.onload = res;
    s.onerror = () => rej(new Error('PeerJS laden mislukt'));
    document.head.appendChild(s);
  });
}

// --- Transports: beide leveren { send(to|null, msg), close() } en roepen cb.open/peer/data/gone/error aan ---
function bcTransport(code, isHost, cb) {
  const ch = new BroadcastChannel(PREFIX + code);
  const me = isHost ? 'host' : 'c' + Math.random().toString(36).slice(2, 8);
  const peers = new Set();
  ch.onmessage = ({ data }) => {
    if (data.to && data.to !== me) return;
    if (!data.to && !isHost) return; // ongeadresseerd = voor de host
    if (data.sys === 'join' && isHost) { peers.add(data.from); cb.peer(data.from); ch.postMessage({ to: data.from, from: me, sys: 'ok' }); }
    else if (data.sys === 'ok') cb.open();
    else if (data.sys === 'bye') { if (isHost) { peers.delete(data.from); cb.gone(data.from); } else cb.gone('host'); }
    else cb.data(data.from, data.msg);
  };
  setTimeout(() => {
    if (isHost) cb.open();
    else {
      ch.postMessage({ from: me, sys: 'join' });
      setTimeout(() => cb.timeout?.(), 2500);
    }
  }, 30);
  const onHide = () => ch.postMessage({ from: me, sys: 'bye', to: isHost ? undefined : 'host' });
  addEventListener('pagehide', onHide);
  return {
    send(to, msg) {
      if (isHost && !to) for (const p of peers) ch.postMessage({ to: p, from: me, msg });
      else ch.postMessage({ to: isHost ? to : 'host', from: me, msg });
    },
    close() {
      if (isHost) for (const p of peers) ch.postMessage({ to: p, from: me, sys: 'bye' });
      else ch.postMessage({ to: 'host', from: me, sys: 'bye' });
      removeEventListener('pagehide', onHide); // anders blijft er per kamer een luisteraar achter op een gesloten kanaal
      ch.close();
    },
  };
}

// Verbindingsroutes voor WebRTC. STUN: je publieke adres; TURN: een tussenstation voor netwerken die geen directe
// verbinding toelaten (zoals de gratis servers van PeerJS, die hun standaard zijn).
const STUN = { urls: ['stun:stun.l.google.com:19302'] };
const PEERJS_TURN = { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' };
// Eigen tussenstation (WB-141, Metered); nieuwe gegevens maak je in het dashboard van Metered.
// Deze gegevens zijn bedoeld voor de browser en dus zichtbaar; de geheime sleutel (secretKey) hoort hier niet.
export const OWN_TURN = [{
  urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp',
    'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'],
  username: 'fd567486ad647efdbc9ebe7f', credential: '7UQdfLhUPx6/PC2N',
}];
export const iceServers = (own = OWN_TURN) => [STUN, ...(own.length ? own : [PEERJS_TURN])];
// Ging de verbinding direct of via het tussenstation? stats = de rijen van RTCPeerConnection.getStats(); '' = onbekend.
export function routeOf(stats) {
  const get = (id) => stats.find((r) => r.id === id);
  const pair = get(stats.find((r) => r.type === 'transport')?.selectedCandidatePairId)
    ?? stats.find((r) => r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated);
  if (!pair) return '';
  return [pair.localCandidateId, pair.remoteCandidateId].some((id) => get(id)?.candidateType === 'relay') ? 'relay' : 'direct';
}
const rows = async (pc) => { const out = []; (await pc.getStats()).forEach((r) => out.push(r)); return out; };
// Korte samenvatting van een mislukte verbinding: ICE-toestand, welke routes dit apparaat (hier) en het andere (daar)
// vond, en of er een tussenstation (relay) bij was. stats = de rijen van RTCPeerConnection.getStats().
export function iceSummary(state, stats) {
  const kinds = (t) => [...new Set(stats.filter((r) => r.type === t && r.candidateType).map((r) => r.candidateType))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const here = kinds('local-candidate'), there = kinds('remote-candidate');
  return `ice-${state || 'onbekend'}/hier-${here.join('-') || 'geen'}/daar-${there.join('-') || 'geen'}/${here.includes('relay') ? 'relay' : 'geen-relay'}`;
}
const ORDER = ['host', 'srflx', 'prflx', 'relay'];

async function peerTransport(code, isHost, cb) {
  await loadPeerJS();
  const opts = { config: { iceServers: iceServers(), sdpSemantics: 'unified-plan' } };
  const peer = isHost ? new window.Peer(PREFIX + code, opts) : new window.Peer(opts);
  const conns = new Map();
  let closed = false;
  const wire = (conn) => {
    conn.on('data', (d) => cb.data(conn.peer, d));
    conn.on('close', () => { conns.delete(conn.peer); if (!closed) cb.gone(isHost ? conn.peer : 'host'); });
    conn.on('error', () => {});
  };
  peer.on('error', (e) => {
    const msg = e.type === 'unavailable-id' ? 'Deze racecode is al in gebruik' :
      e.type === 'peer-unavailable' ? 'Race niet gevonden. Klopt de code?' : 'Verbindingsfout (' + e.type + ')';
    cb.error(msg);
  });
  peer.on('disconnected', () => { if (!closed) peer.reconnect(); });
  peer.on('open', () => {
    if (isHost) cb.open();
    else {
      const conn = peer.connect(PREFIX + code, { reliable: true });
      conns.set('host', conn);
      conn.on('open', () => {
        cb.open();
        // Even wachten tot de route gekozen is, dan melden (voor de statistieken).
        if (cb.route) setTimeout(async () => { try { const r = routeOf(await rows(conn.peerConnection)); if (r) cb.route(r); } catch { /* geen meting */ } }, 1500);
      });
      wire(conn);
      setTimeout(async () => {
        if (conn.open) return;
        // Waarom lukte het niet? Kort meten voor de melding en de statistieken.
        let why = '';
        try { const pc = conn.peerConnection; why = iceSummary(pc.iceConnectionState, await rows(pc)); } catch { /* geen meting */ }
        if (!conn.open) cb.timeout?.(why);
      }, 12000);
    }
  });
  if (isHost) peer.on('connection', (conn) => {
    conn.on('open', () => { conns.set(conn.peer, conn); cb.peer(conn.peer); });
    wire(conn);
  });
  return {
    send(to, msg) {
      if (isHost && !to) { for (const c of conns.values()) if (c.open) c.send(msg); }
      else { const c = conns.get(isHost ? to : 'host'); if (c?.open) c.send(msg); }
    },
    close() { closed = true; peer.destroy(); },
  };
}

// Gehost als Claude-artifact: daar is geen WebRTC, maar wel een "room" waarin iedereen die de
// pagina open heeft elkaars aanwezigheid ziet. Alles loopt via dat aanwezigheidsobject:
// `st` = laatste positie-update, `q` = korte wachtrij met gebeurtenissen [volgnr, aan, bericht].
// Iedereen hoort iedereen rechtstreeks (mesh), dus de host hoeft niets door te sturen.
async function roomTransport(code, isHost, cb) {
  const api = await window.claude.use('room');
  if (!api) throw new Error('Multiplayer is hier niet beschikbaar (log in bij Claude)');
  const room = await api.join('wb-' + code.toLowerCase());
  const me = isHost ? 'host' : 'c' + Math.random().toString(36).slice(2, 8);
  const seen = new Map(); // id -> { q, st, peer }
  let seq = 0, stN = 0, q = [], opened = false, closed = false;
  const push = () => {
    const now = Date.now();
    q = q.filter((e) => now - e.at < 3000).slice(-14);
    while (q.length > 1 && JSON.stringify(q.map((e) => e.m)).length > 2600) q.shift();
    room.presence({ id: me, q: q.map((e) => [e.n, e.to, e.m]) }).catch(() => {});
  };
  const handle = (p) => {
    const pr = p.presence || {}, id = pr.id;
    if (p.sameTab || typeof id !== 'string' || id === me) return;
    let s = seen.get(id);
    if (!s) {
      s = { q: 0, st: 0, peer: p.peer };
      seen.set(id, s);
      if (isHost) cb.peer(id);
      else if (id === 'host' && !opened) { opened = true; cb.open(); }
    }
    if (Array.isArray(pr.q)) for (const e of pr.q) {
      if (!Array.isArray(e) || !(e[0] > s.q)) continue;
      s.q = e[0];
      if ((e[1] == null || e[1] === me) && e[2] && typeof e[2] === 'object') cb.data(id, e[2]);
    }
    if (pr.st && pr.st.n !== s.st && pr.st.m) { s.st = pr.st.n; cb.data(id, pr.st.m); }
  };
  const off = room.onPeers((ch) => {
    if (closed) return;
    for (const p of ch.joined) handle(p);
    for (const p of ch.updated) handle(p);
    for (const p of ch.left) for (const [id, s] of seen) if (s.peer === p.peer) {
      seen.delete(id);
      if (isHost) cb.gone(id); else if (id === 'host') cb.gone('host');
    }
  }, () => { if (!closed) cb.gone('host'); });
  const timer = setInterval(push, 1000);
  push();
  setTimeout(() => { if (isHost) cb.open(); }, 0);
  if (!isHost) setTimeout(() => { if (!opened && !closed) cb.timeout?.(); }, 8000);
  return {
    mesh: true,
    send(to, msg) {
      if (closed) return;
      if (msg.t === 'st') { room.presence({ st: { n: ++stN, m: msg } }).catch(() => {}); return; }
      q.push({ n: ++seq, to: to || null, m: msg, at: Date.now() });
      push();
    },
    close() { closed = true; clearInterval(timer); off(); room.leave().catch(() => {}); },
  };
}

// Losse verbinding met hetzelfde transport (voor de telefoon als stuur), apart van een race-kamer.
// cb: { open, peer(id), data(from, msg), gone(from), error(msg), timeout }. Geeft { send(to|null, msg), close() }.
export function openLink(code, isHost, cb) {
  const make = window.claude?.use ? roomTransport : LOCAL ? bcTransport : peerTransport;
  return Promise.resolve(make('r' + code, isHost, cb));
}

// Kamer: houdt de spelerslijst bij en routeert berichten.
// Events: onRoster(players), onSettings(s), onStart(cfg), onGame(msg), onLobby(), onClosed(reden)
export class Room {
  constructor(code, isHost, me) {
    this.code = code;
    this.isHost = isHost;
    this.me = { ...me, id: isHost ? 'p0' : null };
    this.players = isHost ? [this.me] : [];
    this.settings = null;
    this.inRace = false;
    this._nextId = 1;
    this._limit = new RateLimit();
    this._ids = new Map(); // transport-peer -> spelers-id
    this._seen = new Map(); // transport-peer -> laatst gehoord
    this.onRoster = this.onSettings = this.onStart = this.onGame = this.onLobby = this.onClosed = () => {};
  }
  open() {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (m) => { if (!done) { done = true; reject(new Error(m)); } else this.onClosed(m); };
      const cb = {
        open: () => {
          if (this.isHost) { done = true; resolve(); }
          else this.t.send(null, { t: 'hello', name: this.me.name, color: this.me.color, ftp: this.me.ftp, kg: this.me.kg, lvl: this.me.lvl });
        },
        peer: () => {},
        data: (from, msg) => {
          if (this.isHost || from === 'host' || !this.t?.mesh) this._seen.set(this.isHost ? from : 'host', Date.now());
          if (msg.t === 'ping') return;
          if (!this.isHost && msg.t === 'welcome') { this.me.id = msg.id; done = true; resolve(); }
          if (!this.isHost && msg.t === 'full' && !done) { fail(msg.why); return; }
          this._recv(from, msg);
        },
        gone: (from) => this._gone(from),
        error: fail,
        timeout: () => { if (!done) fail('Race niet gevonden. Klopt de code?'); },
      };
      const make = window.claude?.use ? roomTransport : LOCAL ? bcTransport : peerTransport;
      Promise.resolve().then(() => make(this.code, this.isHost, cb))
        .then((t) => { this.t = t; }, (e) => fail(e.message));
      // Hartslag: zo merken we ook een weggevallen verbinding (wifi uit, tab dicht).
      this._beat = setInterval(() => {
        if (!this.t || !done) return;
        this.t.send(null, { t: 'ping' });
        const now = Date.now();
        for (const [peer, at] of this._seen) {
          if (now - at < 10000) continue;
          this._seen.delete(peer);
          this._gone(peer);
        }
      }, 2000);
    });
  }
  _recv(from, msg) {
    if (this.isHost) {
      if (msg.t === 'hello') {
        if (this._ids.has(from)) return; // dezelfde verbinding meldt zich nog eens: niet nog een speler
        if (typeof msg.name !== 'string') return;
        if (this.players.length >= 6 || this.inRace) { this.t.send(from, { t: 'full', why: this.inRace ? 'De race is al bezig' : 'De race is vol' }); return; }
        const id = 'p' + this._nextId++;
        this._ids.set(from, id);
        this.players.push({ id, name: String(msg.name).slice(0, 14), color: msg.color, ftp: +msg.ftp || 0, kg: +msg.kg || 0, lvl: +msg.lvl || 1 }); // ftp/kg/lvl: om ploegen eerlijk te verdelen
        this.t.send(from, { t: 'welcome', id });
        if (this.settings) this.t.send(from, { t: 'settings', s: this.settings });
        this._roster();
        return;
      }
      const id = this._ids.get(from);
      if (!id) return;
      if (msg.t === 'ready') { // klaar-knop van een speler (lobby): alleen over jezelf
        const p = this.players.find((x) => x.id === id);
        if (p && this._limit.allow(from, 'ready', 6)) { p.ready = !!msg.v; p.src = msg.src === 'trainer' ? 'trainer' : 'demo'; this._roster(); }
        return;
      }
      // Doorsturen naar de andere spelers (bij mesh hoort iedereen elkaar al).
      if (!checkMsg(msg, id, this._limit)) return; // alleen namens jezelf, met nette getallen en niet te vaak
      if (!this.t.mesh) for (const [peer, pid] of this._ids) if (pid !== id) this.t.send(peer, msg);
      this.onGame({ ...msg, from: id }); // from: wie het stuurde (voor de host, bijv. bij boxen)
      return;
    }
    // Kamerberichten komen alleen van de host, en pas nadat we zijn toegelaten.
    const lobbyMsg = ['welcome', 'full', 'roster', 'settings', 'start', 'lobby', 'left'].includes(msg.t);
    if (lobbyMsg && this.t?.mesh && from !== 'host') return;
    if (!this.me.id && msg.t !== 'welcome' && msg.t !== 'full') return;
    if (msg.t === 'hello') return;
    switch (msg.t) {
      case 'welcome': break;
      case 'full': this.onClosed(msg.why); break;
      case 'roster': this.players = msg.players; this.onRoster(this.players); break;
      case 'settings': this.settings = msg.s; this.onSettings(msg.s); break;
      case 'start': this.inRace = true; this.onStart(msg.cfg); break;
      case 'lobby': this.inRace = false; this.onLobby(); break;
      default: this.onGame(msg);
    }
  }
  _gone(from) {
    this._seen.delete(from);
    this._limit = new RateLimit(); // opnieuw beginnen
    if (!this.isHost) { clearInterval(this._beat); this.onClosed('De organisator heeft de race verlaten'); return; }
    const id = this._ids.get(from);
    if (!id) return;
    this._ids.delete(from);
    this.players = this.players.filter((p) => p.id !== id);
    this._roster();
    this.send({ t: 'left', id });
    this.onGame({ t: 'left', id });
  }
  _roster() {
    this.t.send(null, { t: 'roster', players: this.players });
    this.onRoster(this.players);
  }
  // Ik ben klaar (of niet), en waar mijn vermogen vandaan komt. De host weet het van iedereen via het roster.
  setReady(v) {
    this.me.ready = !!v;
    if (this.isHost) { const p = this.players.find((x) => x.id === this.me.id); if (p) { p.ready = true; } this._roster(); return; }
    this.t?.send(null, { t: 'ready', v: !!v, src: this.me.src === 'trainer' ? 'trainer' : 'demo' });
  }
  // Host-acties
  setSettings(s) { this.settings = s; this.t.send(null, { t: 'settings', s }); }
  start(cfg) { this.inRace = true; this.t.send(null, { t: 'start', cfg }); }
  toLobby() { this.inRace = false; this.t.send(null, { t: 'lobby' }); }
  // Spelbericht naar alle anderen.
  send(msg) { this.t?.send(null, msg); }
  close() { clearInterval(this._beat); this.t?.close(); this.t = null; }
}
