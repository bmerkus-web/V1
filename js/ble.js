// Bluetooth: Wahoo KICKR (FTMS + Cycling Power) en Elite Sterzo Smart, via Web Bluetooth.
// Standaard-UUID's voluit geschreven: niet elke Web Bluetooth-browser (bijv. Bluefy op iPhone) snapt de korte getallen.
export const uuid16 = (n) => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const FTMS = uuid16(0x1826), CPS = uuid16(0x1818), HRS = uuid16(0x180d);
const INDOOR_BIKE_DATA = uuid16(0x2ad2), FTMS_CONTROL = uuid16(0x2ad9), FTMS_FEATURE = uuid16(0x2acc), FTMS_STATUS = uuid16(0x2ada), CP_MEASUREMENT = uuid16(0x2a63), HR_MEASUREMENT = uuid16(0x2a37);
const STERZO_SVC = '347b0001-7635-408b-8918-8ff3949ce592';
const STERZO_ANGLE = '347b0030-7635-408b-8918-8ff3949ce592';
const STERZO_RX = '347b0031-7635-408b-8918-8ff3949ce592';
const STERZO_TX = '347b0032-7635-408b-8918-8ff3949ce592';

export const bleSupported = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Leesbare foutmelding, ook als een browser iets anders dan een Error gooit (Bluefy doet dat soms).
export function errText(e) {
  if (e == null) return 'onbekende fout';
  if (typeof e === 'string') return e;
  return e.message || e.name || (e.code != null ? 'foutcode ' + e.code : '') || String(e) || 'onbekende fout';
}
// Gooit opnieuw met de stap erbij ("verbinden: ..."), zodat we zien waar het misging. De naam blijft (NotFoundError = geannuleerd).
function stepError(step, e) {
  const err = new Error(`${step}: ${errText(e)}`);
  err.name = (e && e.name) || 'Error';
  return err;
}

// --- Parsers (los getest in tests/) ---
// Leest alleen velden die echt in het pakket zitten: een te kort pakket geeft wat er is, geen crash.
export function parseIndoorBikeData(dv) {
  const out = {};
  if (dv.byteLength < 2) return out;
  const flags = dv.getUint16(0, true), fits = (n) => o + n <= dv.byteLength;
  let o = 2;
  if (!(flags & 1)) { if (!fits(2)) return out; out.speedKmh = dv.getUint16(o, true) / 100; o += 2; }
  if (flags & 2) o += 2;
  if (flags & 4) { if (!fits(2)) return out; out.cadence = dv.getUint16(o, true) / 2; o += 2; }
  if (flags & 8) o += 2;
  if (flags & 16) o += 3;
  if (flags & 32) o += 2;
  if (flags & 64) { if (!fits(2)) return out; out.power = dv.getInt16(o, true); o += 2; }
  return out;
}

export function parseCyclingPower(dv, prev) {
  if (dv.byteLength < 4) return {};
  const flags = dv.getUint16(0, true);
  const out = { power: dv.getInt16(2, true) };
  let o = 4;
  if (flags & 1) o += 1;
  if (flags & 4) o += 2;
  if (flags & 16) o += 6;
  if (flags & 32 && dv.byteLength >= o + 4) {
    const revs = dv.getUint16(o, true), time = dv.getUint16(o + 2, true);
    out.crank = { revs, time };
    if (prev) {
      const dr = (revs - prev.revs) & 0xffff, dt = ((time - prev.time) & 0xffff) / 1024;
      if (dr > 0 && dt > 0) out.cadence = (dr / dt) * 60;
      else if (dr === 0) out.cadenceStale = true;
    }
  }
  return out;
}

export function parseHeartRate(dv) {
  if (dv.byteLength < 2) return 0;
  return dv.getUint8(0) & 1 ? (dv.byteLength >= 3 ? dv.getUint16(1, true) : 0) : dv.getUint8(1);
}
// FTMS Control Point: de trainer antwoordt op elke opdracht met [0x80, opcode, resultaat]; 1 = gelukt.
export const FTMS_RESULT = { 1: 'gelukt', 2: 'niet ondersteund', 3: 'ongeldige waarde', 4: 'mislukt', 5: 'geen toestemming' };
export function parseControlResponse(dv) {
  if (dv.byteLength < 3 || dv.getUint8(0) !== 0x80) return null;
  return { op: dv.getUint8(1), code: dv.getUint8(2), dv };
}
// Spindown (kalibratie) via FTMS. Of de trainer het kan, staat in Fitness Machine Feature (bit 15 van de tweede
// 32 bits: "Spin Down Control Supported"). Start = opdracht 0x13 met 0x01; het antwoord geeft de doelsnelheid
// (van-tot, in 0,01 km/u). Daarna meldt Fitness Machine Status (0x14) de stappen: 1 = versnellen, 4 = stoppen met
// trappen, 2 = gelukt, 3 = mislukt.
export const parseFtmsFeature = (dv) => ({ spinDown: dv.byteLength >= 8 && !!(dv.getUint32(4, true) & (1 << 15)) });
export function parseSpinDownStart(r) {
  if (!r || r.op !== 0x13 || r.code !== 1 || !r.dv || r.dv.byteLength < 7) return null;
  return { low: r.dv.getUint16(3, true) / 100, high: r.dv.getUint16(5, true) / 100 };
}
export const SPIN_STATUS = { 1: 'speed', 2: 'ok', 3: 'fail', 4: 'stop' };
export function parseSpinStatus(dv) {
  if (dv.byteLength < 2 || dv.getUint8(0) !== 0x14) return null;
  return SPIN_STATUS[dv.getUint8(1)] || null;
}

export function simParamsCommand(gradePct, crr = 0.004, cw = 0.51) {
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, 0x11);
  b.setInt16(1, 0, true); // wind
  b.setInt16(3, Math.round(Math.max(-20, Math.min(20, gradePct)) * 100), true);
  b.setUint8(5, Math.round(crr * 10000));
  b.setUint8(6, Math.round(cw * 100));
  return b;
}

// Breekt een Bluetooth-stap af als die blijft hangen (dat gebeurt soms bij een slapend apparaat).
function withTimeout(p, ms, what) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what)), ms); })]).finally(() => clearTimeout(t));
}

class Device {
  constructor(label = 'Apparaat') {
    this.device = null;
    this.connected = false;
    this.name = '';
    this.label = label;
    this.log = []; // [tijd, gebeurtenis] voor het diagnosescherm
    this.onstatus = () => {};
    this.onlost = () => {}; // verbinding onverwacht weg
    this.onback = () => {}; // weer terug na herverbinden
    this._wantConnected = false;
    this._refreshing = false;
    this._reconnecting = false;
  }
  _log(ev) {
    this.log.push([Date.now(), ev]);
    if (this.log.length > 60) this.log.shift();
  }
  async _open(options) {
    try { this.device = await navigator.bluetooth.requestDevice(options); }
    catch (e) { if (e?.name !== 'NotFoundError') this._log('kiezen mislukt: ' + errText(e)); throw stepError('kiezen', e); }
    this.name = this.device.name || 'apparaat';
    this._wantConnected = true;
    this.device.addEventListener('gattserverdisconnected', () => this._onDisconnect());
    try { await this._attach(); }
    catch (e) { this._wantConnected = false; this._log('mislukt: ' + errText(e)); throw e; }
    this._log('verbonden');
  }
  // Een apparaat dat deze site eerder mocht gebruiken (navigator.bluetooth.getDevices) opnieuw oppakken, zonder
  // keuzevenster. Hij blijft op de achtergrond proberen tot het apparaat aan staat (zie _reconnect).
  resume(device) {
    this.device = device;
    this.name = device.name || 'apparaat';
    this._wantConnected = true;
    device.addEventListener('gattserverdisconnected', () => this._onDisconnect());
    this._log('vorige keer gekoppeld: opnieuw zoeken');
    this._reconnect();
  }
  async _attach() {
    let step = 'verbinden';
    try {
      const server = await withTimeout(this.device.gatt.connect(), 10000, 'duurt te lang');
      step = 'opstarten';
      await withTimeout(this._setup(server), 10000, 'duurt te lang');
    } catch (e) {
      try { this.device.gatt.disconnect(); } catch (_) { /* negeer */ }
      const err = stepError(step, e);
      // Gevonden maar niet te verbinden: meestal hangt hij nog aan een andere app (bijv. Wahoo of Zwift op je telefoon).
      if (step === 'verbinden') err.message += ' – is hij nog verbonden met een andere app of telefoon? Verbreek die verbinding en probeer opnieuw.';
      throw err;
    }
    this.connected = true;
    this.onstatus();
  }
  _onDisconnect() {
    if (this._refreshing || !this._wantConnected) return; // zelf verbroken: geen alarm
    this._log('verbinding verbroken');
    this.connected = false;
    this.onstatus();
    this.onlost();
    this._reconnect();
  }
  // Blijft opnieuw proberen zolang de verbinding gewenst is: eerst snel, daarna elke 5 seconden.
  async _reconnect() {
    if (this._reconnecting) return;
    this._reconnecting = true;
    for (let i = 0; this._wantConnected; i++) {
      await sleep([300, 1000, 2000, 3000][i] ?? 5000);
      if (!this._wantConnected) break;
      try {
        await this._attach();
        this._log(`weer verbonden (poging ${i + 1})`);
        this.onback();
        break;
      } catch (e) {
        if (i < 5 || i % 12 === 0) this._log(`poging ${i + 1} mislukt: ${errText(e)}`);
      }
    }
    this._reconnecting = false;
  }
  // Verbreekt de verbinding en maakt hem meteen opnieuw, zonder alarm (voor de Click v2).
  async refresh(reason) {
    if (!this.connected || this._refreshing || this._reconnecting) return;
    this._refreshing = true;
    this._log('vernieuwen: ' + reason);
    try {
      try { this.device.gatt.disconnect(); } catch (_) { /* negeer */ }
      await sleep(250);
      await this._attach();
      this._log('vernieuwd');
      this._refreshing = false;
    } catch (e) {
      this._log('vernieuwen mislukt: ' + errText(e));
      this._refreshing = false;
      this.connected = false;
      this.onstatus();
      this.onlost();
      this._reconnect();
    }
  }
  disconnect() {
    this._wantConnected = false;
    this._log('losgekoppeld');
    try { this.device?.gatt?.disconnect(); } catch (e) { /* negeer */ }
    this.connected = false;
    this.onstatus();
  }
}

// Trainer (Wahoo KICKR e.d.). Data via FTMS of Cycling Power; weerstand via het FTMS Control Point.
// Bediening als toestand (ctl): 'none' (geen FTMS-bediening), 'ok', 'denied' (geen toestemming: hangt hij aan een
// andere app?) of 'error' (reageert niet). Een helling of ERG-doel geldt pas als "toegepast" als de trainer het
// bevestigt; mislukt het, dan proberen we het met een oplopende pauze opnieuw (de nieuwste wens wint altijd).
export class Trainer extends Device {
  constructor() {
    super('Trainer');
    this.power = 0;
    this.cadence = 0;
    this.lastData = 0; // laatste pakket, wat er ook in zat (de verbinding leeft)
    this.powerAt = 0; // laatste vermogen
    this.cadenceAt = 0; // laatste cadans
    this.canControl = false;
    this.ctl = 'none';
    this.onctl = () => {};
    this._cp = null;
    this._indicate = false;
    this._wait = null;
    this._queue = Promise.resolve();
    this._want = null; // wat het spel wil: { kind: 'grade' | 'erg', v }
    this._applied = null; // wat de trainer bevestigd heeft
    this._busy = false;
    this._fails = 0;
    this._sentAt = 0;
    this._pt = null;
    this._crank = null;
    this._crankStale = 0;
    this._onCp = (e) => { const r = parseControlResponse(e.target.value); if (r && this._wait && this._wait.op === r.op) this._wait.res(r); };
    this.canSpinDown = false; // kan deze trainer een spindown via de game? (zie parseFtmsFeature)
    this.speedKmh = 0;
    this._spin = null; // lopende spindown: { onStep, done }
    this._onStatus = (e) => { const s = parseSpinStatus(e.target.value); if (s && this._spin) this._spinStep(s); };
  }
  // Vermogen is "vers" als het minder dan 3 s oud is (verbonden betekent nog niet dat er data binnenkomt).
  get dataFresh() { return this.connected && performance.now() - this.powerAt < 3000; }
  async connect() {
    await this._open({
      filters: [{ services: [FTMS] }, { services: [CPS] }, { namePrefix: 'KICKR' }],
      optionalServices: [FTMS, CPS],
    });
  }
  _gotData(d) {
    const now = performance.now();
    if (d.power != null) { this.power = Math.max(0, d.power); this.powerAt = now; }
    if (d.cadence != null) { this.cadence = d.cadence; this.cadenceAt = now; }
    if (d.speedKmh != null) this.speedKmh = d.speedKmh;
    this.lastData = now;
  }
  async _setup(server) {
    this._cp = null;
    this._setCtl('none');
    let got = false;
    try {
      const svc = await server.getPrimaryService(FTMS);
      const ch = await svc.getCharacteristic(INDOOR_BIKE_DATA);
      ch.addEventListener('characteristicvaluechanged', (e) => this._gotData(parseIndoorBikeData(e.target.value)));
      await ch.startNotifications();
      got = true;
      try {
        this._cp = await svc.getCharacteristic(FTMS_CONTROL);
        this._cp.addEventListener('characteristicvaluechanged', this._onCp);
        this._indicate = await this._cp.startNotifications().then(() => true, () => false);
      } catch (e) { this._cp = null; }
      try { this.canSpinDown = parseFtmsFeature(await (await svc.getCharacteristic(FTMS_FEATURE)).readValue()).spinDown; } catch (e) { this.canSpinDown = false; }
      try { const st = await svc.getCharacteristic(FTMS_STATUS); st.addEventListener('characteristicvaluechanged', this._onStatus); await st.startNotifications(); } catch (e) { /* geen statusmeldingen */ }
    } catch (e) { /* geen FTMS: val terug op Cycling Power */ }
    try {
      const svc = await server.getPrimaryService(CPS);
      const ch = await svc.getCharacteristic(CP_MEASUREMENT);
      ch.addEventListener('characteristicvaluechanged', (e) => {
        const d = parseCyclingPower(e.target.value, this._crank);
        if (d.crank) this._crank = d.crank;
        if (d.cadence == null && d.cadenceStale && ++this._crankStale > 3) d.cadence = 0;
        else if (d.cadence != null) this._crankStale = 0;
        this._gotData(d);
      });
      await ch.startNotifications();
      got = true;
    } catch (e) { /* geen CPS */ }
    if (!got) throw new Error('Geen vermogensdata gevonden op dit apparaat');
    if (this._cp) { // bediening vragen; mislukt dat, dan blijft de data gewoon werken
      this._applied = null; this._fails = 0; this._sentAt = 0; // na (opnieuw) verbinden alles opnieuw sturen
      await this._takeControl();
      this._pump();
    }
  }
  _setCtl(s) {
    if (s === this.ctl) return;
    this.ctl = s; this.canControl = s === 'ok';
    this._log('bediening: ' + s);
    this.onctl(s);
    this.onstatus();
  }
  async _takeControl() {
    const r = await this._cmd(new Uint8Array([0x00])); // bediening aanvragen
    if (!r.ok) { this._setCtl(r.code === 5 ? 'denied' : 'error'); return false; }
    await this._cmd(new Uint8Array([0x07])); // start
    this._setCtl('ok');
    return true;
  }
  // Eén opdracht: schrijven en (als de trainer antwoorden stuurt) wachten op zijn antwoord. Nooit stil inslikken.
  _cmd(data) {
    const cp = this._cp;
    if (!cp) return Promise.resolve({ ok: false, err: 'geen bediening' });
    const op = (data instanceof DataView ? new Uint8Array(data.buffer) : data)[0];
    const run = async () => {
      try {
        const resp = this._indicate ? new Promise((res) => { this._wait = { op, res }; }) : null;
        await withTimeout(cp.writeValueWithResponse ? cp.writeValueWithResponse(data) : cp.writeValue(data), 2000, 'schrijven duurt te lang');
        if (!resp) return { ok: true };
        const r = await withTimeout(resp, 2000, 'geen antwoord van de trainer');
        return { ok: r.code === 1, code: r.code, raw: r };
      } catch (e) { return { ok: false, err: errText(e) }; } finally { this._wait = null; }
    };
    const p = this._queue.then(run);
    this._queue = p.catch(() => {});
    return p;
  }
  // Stuurt de nieuwste wens als die nog niet bevestigd is. Helling hooguit 4x per seconde; een klein ERG-verschil
  // hooguit eens per 2 s; na een fout een oplopende pauze (1, 2, … 5 s).
  async _pump() {
    clearTimeout(this._pt);
    if (this._busy || !this._cp || !this.connected || this._spin) return; // tijdens een spindown sturen we niets
    const w = this._want, a = this._applied;
    if (!w || (a && a.kind === w.kind && a.v === w.v)) return;
    const now = performance.now(), gap = now - this._sentAt;
    const minGap = w.kind === 'erg' ? (a && a.kind === 'erg' && Math.abs(w.v - a.v) < 10 ? 2000 : 0) : 250;
    const wait = Math.max(minGap, this._fails ? Math.min(5000, 1000 * this._fails) : 0);
    if (gap < wait) { this._pt = setTimeout(() => this._pump(), wait - gap + 5); return; }
    this._busy = true; this._sentAt = now;
    let r = { ok: false, code: 5 };
    if (this.ctl === 'ok' || (await this._takeControl())) r = await this._cmd(w.kind === 'erg' ? targetPowerCommand(w.v) : simParamsCommand(w.v));
    this._busy = false;
    if (r.ok) { this._applied = { ...w }; this._fails = 0; }
    else {
      this._fails++;
      this._log(`opdracht mislukt: ${r.err || FTMS_RESULT[r.code] || 'code ' + r.code}`);
      if (r.code === 5) this._setCtl('denied'); else if (this._fails >= 3) this._setCtl('error');
    }
    this._pump();
  }
  // Spindown (kalibratie). onStep({ step, low, high, reason }) met step 'speed' (versnellen tot low-high km/u),
  // 'stop' (stoppen met trappen), 'ok' of 'fail'. Geeft een belofte die afloopt bij 'ok' of 'fail'.
  spinDown(onStep = () => {}) {
    if (!this._cp || !this.connected) return Promise.resolve({ ok: false, reason: 'niet verbonden' });
    if (!this.canSpinDown) return Promise.resolve({ ok: false, reason: 'je trainer ondersteunt dit niet via de game' });
    return new Promise(async (done) => {
      this._spin = { onStep, done, t: setTimeout(() => this._spinStep('fail', 'duurde te lang'), 120000) };
      if (this.ctl !== 'ok' && !(await this._takeControl())) return this._spinStep('fail', 'geen bediening');
      const r = await this._cmd(new Uint8Array([0x13, 0x01]));
      if (!this._spin) return;
      if (!r.ok) return this._spinStep('fail', r.err || FTMS_RESULT[r.code] || 'mislukt');
      const tgt = parseSpinDownStart(r.raw);
      Object.assign(this._spin, tgt || {});
      this._spinStep('speed');
    });
  }
  _spinStep(step, reason) {
    const s = this._spin;
    if (!s) return;
    s.onStep({ step, low: s.low, high: s.high, reason });
    if (step === 'ok' || step === 'fail') {
      clearTimeout(s.t); this._spin = null;
      this._applied = null; this._pump(); // daarna gewoon weer helling/ERG
      s.done({ ok: step === 'ok', reason });
    }
  }
  // Spindown afbreken (de trainer krijgt "negeren", daarna gewoon verder).
  cancelSpinDown() {
    if (!this._spin) return;
    this._cmd(new Uint8Array([0x13, 0x02]));
    this._spinStep('fail', 'afgebroken');
  }
  // Helling (%) naar de trainer (sim-modus).
  setGrade(pct) {
    if (!this._cp || !this.connected) return;
    this._want = { kind: 'grade', v: Math.round(pct * 10) / 10 };
    this._pump();
  }
  // ERG: de trainer houdt zelf dit vermogen vast (FTMS 'Set Target Power').
  setTargetPower(watts) {
    if (!this._cp || !this.connected) return;
    this._want = { kind: 'erg', v: Math.max(0, Math.min(2000, Math.round(watts))) };
    this._pump();
  }
  // Weerstand vrijgeven (pauze, stoppen): meteen vlak, zonder te wachten op de hellingslimiet.
  release() {
    if (!this._cp || !this.connected) return;
    this._want = { kind: 'grade', v: 0 };
    this._sentAt = 0;
    this._pump();
  }
}
export function targetPowerCommand(watts) {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, 0x05);
  b.setInt16(1, Math.round(watts), true);
  return new Uint8Array(b.buffer);
}

export class HeartRate extends Device {
  constructor() {
    super('Hartslagmeter');
    this.bpm = 0;
    this.lastData = 0;
  }
  async connect() {
    await this._open({ filters: [{ services: [HRS] }] });
  }
  async _setup(server) {
    const svc = await server.getPrimaryService(HRS);
    const ch = await svc.getCharacteristic(HR_MEASUREMENT);
    ch.addEventListener('characteristicvaluechanged', (e) => {
      this.bpm = parseHeartRate(e.target.value);
      this.lastData = performance.now();
    });
    await ch.startNotifications();
  }
  // Actuele hartslag, of 0 als er (even) geen meting is.
  get value() { return this.connected && performance.now() - this.lastData < 5000 ? this.bpm : 0; }
}

// --- Zwift-knoppen (Play, Click, Ride/Click v2) ---
// Na het schrijven van "RideOn" sturen de knoppen hun toestand als protobuf-berichtje.
const ZWIFT_SVC = '00000001-19ca-4651-86e5-fa29dcdd09d1', ZWIFT_SVC_RIDE = uuid16(0xfc82);
const ZWIFT_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';
const RIDE_BITS = {
  left: 0x1, up: 0x2, right: 0x4, down: 0x8, a: 0x10, b: 0x20, y: 0x40, z: 0x80,
  shiftUpL: 0x100, shiftDnL: 0x200, powerL: 0x400, shiftUpR: 0x1000, shiftDnR: 0x2000, powerR: 0x4000,
};

function pbFields(bytes) {
  const out = [];
  let i = 0;
  const varint = () => {
    let v = 0, s = 1, b;
    do { b = bytes[i++]; v += (b & 0x7f) * s; s *= 128; } while (b & 0x80 && i < bytes.length);
    return v;
  };
  while (i < bytes.length) {
    const tag = varint(), f = Math.floor(tag / 8), w = tag & 7;
    if (w === 0) out.push([f, varint()]);
    else if (w === 2) { const n = varint(); out.push([f, bytes.subarray(i, i + n)]); i += n; }
    else if (w === 5) i += 4;
    else if (w === 1) i += 8;
    else break;
  }
  return out;
}
const zigzag = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);

// Vertaalt een knoppenbericht naar spelacties, of null:
// { kind, left, right (0..1), item, elbow, up, down }. up/down = de schakelknoppen (zwaarder/lichter);
// wat die doen (schakelen of power-up) bepaalt main.js aan de hand van de instelling.
export function parseZwiftPad(bytes) {
  const type = bytes[0];
  if (type !== 0x07 && type !== 0x37 && type !== 0x23) return null;
  const fields = pbFields(bytes.subarray(1));
  const m = new Map(fields.filter(([, v]) => typeof v === 'number'));
  const on = (f) => (m.get(f) ?? 0) === 0; // 0 (of weggelaten, de protobuf-standaard) = ingedrukt
  const out = { kind: type === 0x07 ? 'play' : type === 0x37 ? 'click' : 'ride', left: 0, right: 0, item: false, elbow: false, up: false, down: false, hop: false, la: false }; // la = pijltje links (los, voor het elleboogje)
  if (type === 0x07) { // Zwift Play
    const rightPad = on(1), paddle = Math.min(1, Math.abs(zigzag(m.get(8) || 0)) / 100);
    if (rightPad) {
      out.item = on(4) || on(3) || on(6); // A, Z, aan/uit-knop
      out.up = on(7); // zijknop rechts = zwaarder
      out.elbow = on(2); // Y
      out.hop = on(5); // B: springen
      out.right = paddle;
    } else {
      out.left = on(3) ? 1 : paddle; // pijl links of flipper
      out.la = on(3);
      out.right = on(4) ? 1 : 0;
      out.item = on(2) || on(6); // pijl omhoog, aan/uit-knop
      out.down = on(7); // zijknop links = lichter
      out.elbow = on(5);
    }
  } else if (type === 0x37) { // Zwift Click: + en -
    const plus = on(1), minus = on(2);
    if (plus && minus) out.item = true;
    else { out.right = plus ? 1 : 0; out.left = minus ? 1 : 0; out.up = plus; out.down = minus; }
  } else { // Zwift Ride / Click v2: bitmasker, 0 = ingedrukt
    if (!m.has(1)) return null;
    // Elk knopje werkt ook los: links ←/→ sturen, ↑ power-up, ↓ elleboogje;
    // rechts Z/A sturen, Y power-up, B springen. De schakelknoppen: links = lichter, rechts = zwaarder.
    const map = m.get(1), p = (k) => (map & RIDE_BITS[k]) === 0;
    out.left = p('left') || p('z') ? 1 : 0;
    out.la = p('left');
    out.right = p('right') || p('a') ? 1 : 0;
    out.item = p('up') || p('y') || p('powerL') || p('powerR');
    out.down = p('shiftUpL') || p('shiftDnL');
    out.up = p('shiftUpR') || p('shiftDnR');
    out.elbow = p('down');
    out.hop = p('b');
    for (const [f, v] of fields) {
      if (f !== 3 || typeof v === 'number') continue;
      const pm = new Map(pbFields(v)), val = Math.min(1, Math.abs(zigzag(pm.get(2) || 0)) / 100);
      if ((pm.get(1) || 0) === 0) out.left = Math.max(out.left, val); else if (pm.get(1) === 1) out.right = Math.max(out.right, val);
    }
  }
  return out;
}

// Welke knoppen zijn ingedrukt, met hun opdruk en kant (L/R)? Voor het koppelscherm: zo zie je welk knopje
// verbonden is. Een Click v2 of Ride stuurt beide kanten over één verbinding (het linker knopje via het rechter).
const RIDE_KEYS = [['left', '◀', 'L'], ['up', '▲', 'L'], ['right', '▶', 'L'], ['down', '▼', 'L'], ['shiftUpL', '−', 'L'], ['shiftDnL', '−', 'L'], ['powerL', '⏻', 'L'],
  ['a', 'A', 'R'], ['b', 'B', 'R'], ['y', 'Y', 'R'], ['z', 'Z', 'R'], ['shiftUpR', '+', 'R'], ['shiftDnR', '+', 'R'], ['powerR', '⏻', 'R']];
const PLAY_KEYS = { R: [[4, 'A'], [3, 'Z'], [2, 'Y'], [5, 'B'], [7, '+'], [6, '⏻']], L: [[3, '◀'], [4, '▶'], [2, '▲'], [5, '▼'], [7, '−'], [6, '⏻']] };
export function padKeys(bytes) {
  const type = bytes[0], out = [];
  if (type !== 0x07 && type !== 0x37 && type !== 0x23) return out;
  const m = new Map(pbFields(bytes.subarray(1)).filter(([, v]) => typeof v === 'number'));
  const on = (f) => (m.get(f) ?? 0) === 0;
  const add = (k, side) => { if (!out.some((o) => o.k === k && o.side === side)) out.push({ k, side }); };
  if (type === 0x07) { const side = on(1) ? 'R' : 'L'; for (const [f, k] of PLAY_KEYS[side]) if (on(f)) add(k, side); }
  else if (type === 0x37) { if (on(1)) add('+', 'R'); if (on(2)) add('−', 'L'); }
  else if (m.has(1)) { const map = m.get(1); for (const [b, k, side] of RIDE_KEYS) if ((map & RIDE_BITS[b]) === 0) add(k, side); }
  return out;
}

// De Click v2 stopt in andere apps dan Zwift na ongeveer een minuut met berichten sturen.
// Het rechter knopje blijft werken als we hem op tijd opnieuw verbinden; dat doen we ongemerkt
// elke 50 seconden, op een moment dat er geen knop is ingedrukt.
export const PAD_REFRESH_MS = 50000;

export class ZwiftPad extends Device {
  constructor() {
    super('Zwift-knop');
    this.onpad = () => {};
    this.kind = null; // 'play' | 'click' | 'ride' (Ride of Click v2), zodra er een bericht is geweest
    this.sides = { L: false, R: false }; // van welke kant kwam er al een knopdruk binnen?
    this.pressed = false;
    this.lastData = 0;
    this._lastRefresh = 0;
    // Vaste functie: zo wordt hij bij herverbinden niet dubbel aan dezelfde kenmerken gehangen.
    this._onData = (e) => {
      const v = e.target.value, bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      if (bytes[0] === 0xff) { this._log('stopbericht van de knop'); this.refresh('stopbericht'); return; }
      const a = parseZwiftPad(bytes);
      if (!a) return;
      const keys = padKeys(bytes);
      for (const k of keys) this.sides[k.side] = true;
      this.kind = a.kind;
      this.pressed = a.left > 0 || a.right > 0 || a.item || a.elbow || a.up || a.down;
      this.lastData = performance.now();
      if (this.pressed) this.lastPress = this.lastData;
      this.onpad(a, keys);
    };
    this._timer = null;
    // Wakker houden (proef): de knop valt na een tijd zonder knopdruk in slaap om zijn batterij te sparen.
    // De eerste keer meten we na hoeveel tijd (T); daarna sturen we ~10 s daarvoor een seintje (de begroeting
    // opnieuw). Valt hij toch in slaap terwijl er net een seintje was, dan werkt het bij deze knop niet: dan stoppen we.
    this.wake = { on: false, T: 0, bad: false };
    this.onwake = () => {};
    this.lastPress = performance.now();
    this._lastPing = 0;
    this._rx = null;
  }
  _onDisconnect() {
    if (!this._refreshing && this._wantConnected && this.wake.on && !this.wake.bad) {
      const now = performance.now(), idle = now - this.lastPress;
      if (this.wake.T && this._lastPing && now - this._lastPing < this.wake.T - 3000) { this.wake.bad = true; this._log('wakker houden werkt niet bij deze knop'); }
      else if (idle > 15000 && (!this.wake.T || idle < this.wake.T)) { this.wake.T = Math.round(idle); this._log(`in slaap na ${Math.round(idle / 1000)} s zonder knopdruk`); }
      this.onwake();
    }
    super._onDisconnect();
  }
  _ping(now) {
    if (!this._rx) return;
    this._lastPing = now;
    const msg = new TextEncoder().encode('RideOn');
    (this._rx.writeValueWithoutResponse ? this._rx.writeValueWithoutResponse(msg) : this._rx.writeValue(msg)).then(() => this._log('seintje (wakker houden)'), () => {});
  }
  get needsRefresh() {
    return /click/i.test(this.name) && this.kind !== 'click'; // Click v2 (de eerste Click heeft dit niet nodig)
  }
  // Wordt elke paar seconden aangeroepen.
  keepAlive(now = performance.now()) {
    const w = this.wake;
    if (this.connected && w.on && !w.bad && w.T && now - Math.max(this.lastPress, this._lastPing) > Math.max(5000, w.T - 10000)) this._ping(now);
    if (!this.connected || !this.needsRefresh || this.pressed) return false;
    if (now - this._lastRefresh < PAD_REFRESH_MS) return false;
    this.refresh('elke minuut (Click v2)');
    return true;
  }
  async connect() {
    await this._open({
      filters: [{ namePrefix: 'Zwift' }, { services: [ZWIFT_SVC] }, { services: [ZWIFT_SVC_RIDE] }],
      optionalServices: [ZWIFT_SVC, ZWIFT_SVC_RIDE],
    });
    clearInterval(this._timer);
    this._timer = setInterval(() => this.keepAlive(), 3000);
  }
  disconnect() {
    clearInterval(this._timer);
    super.disconnect();
  }
  async _setup(server) {
    let svc;
    try { svc = await server.getPrimaryService(ZWIFT_SVC_RIDE); } catch (e) { svc = await server.getPrimaryService(ZWIFT_SVC); }
    const async_ = await svc.getCharacteristic(ZWIFT_ASYNC), rx = await svc.getCharacteristic(ZWIFT_RX), tx = await svc.getCharacteristic(ZWIFT_TX); // na elkaar: niet elke browser kan GATT-stappen tegelijk
    async_.addEventListener('characteristicvaluechanged', this._onData);
    tx.addEventListener('characteristicvaluechanged', this._onData);
    await async_.startNotifications();
    await tx.startNotifications().catch(() => {});
    await (rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(new TextEncoder().encode('RideOn')) : rx.writeValue(new TextEncoder().encode('RideOn')));
    this._rx = rx;
    this.pressed = false;
    this._lastRefresh = performance.now();
  }
}

let codesPromise = null;
const loadCodes = () => (codesPromise ||= fetch('data/sterzo-challenge-codes.dat').then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)));

export class Sterzo extends Device {
  constructor() {
    super('Sterzo');
    this.angle = 0; // graden, + = rechts
    this.center = 0;
    this.range = 24; // graden voorbij de dode zone voor volle uitslag (stuurgevoeligheid)
    this.lastData = 0;
  }
  async connect() {
    await this._open({ filters: [{ namePrefix: 'STERZO' }, { services: [STERZO_SVC] }], optionalServices: [STERZO_SVC] });
  }
  async _setup(server) {
    const codes = await loadCodes();
    const svc = await server.getPrimaryService(STERZO_SVC);
    const angle = await svc.getCharacteristic(STERZO_ANGLE), rx = await svc.getCharacteristic(STERZO_RX), tx = await svc.getCharacteristic(STERZO_TX);
    const challenge = new Promise((resolve, reject) => {
      const h = (e) => {
        const v = e.target.value;
        if (v.byteLength >= 4 && v.getUint8(0) === 0x03 && v.getUint8(1) === 0x10) {
          tx.removeEventListener('characteristicvaluechanged', h);
          resolve(v.getUint16(2, false));
        }
      };
      tx.addEventListener('characteristicvaluechanged', h);
      setTimeout(() => reject(new Error('Sterzo reageert niet')), 8000);
    });
    await tx.startNotifications();
    angle.addEventListener('characteristicvaluechanged', (e) => {
      const a = e.target.value.getFloat32(0, true);
      if (isFinite(a)) { this.angle = a; this.lastData = performance.now(); }
    });
    await angle.startNotifications();
    await rx.writeValue(new Uint8Array([0x03, 0x10]));
    const c = await challenge;
    await rx.writeValue(new Uint8Array([0x03, 0x11, codes[c * 2], codes[c * 2 + 1]]));
    await sleep(600);
    await rx.writeValue(new Uint8Array([0x02, 0x02])).catch(() => {});
  }
  calibrate() { this.center = this.angle; }
  // Genormaliseerde stuuruitslag -1..1 met kleine dode zone.
  get steer() {
    if (!this.connected) return 0;
    const a = this.angle - this.center;
    const dead = 1.5;
    if (Math.abs(a) < dead) return 0;
    return Math.max(-1, Math.min(1, (a - Math.sign(a) * dead) / this.range));
  }
}
