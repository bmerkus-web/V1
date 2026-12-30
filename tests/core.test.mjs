import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseIndoorBikeData, parseCyclingPower, simParamsCommand } from '../js/ble.js';
import { TRACK_DEFS, getTrack, SEG } from '../js/track.js';
import { steadySpeed } from '../js/physics.js';
import { simulate } from './sim.mjs';
import { axes, heading, wrap } from '../js/gyro.js';

const dv = (bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('FTMS Indoor Bike Data: snelheid, cadans en vermogen', () => {
  // flags 0x0044 = cadans + vermogen (snelheid aanwezig want bit0 = 0)
  const d = parseIndoorBikeData(dv([0x44, 0x00, 0x10, 0x0e, 0xb4, 0x00, 0xfa, 0x00]));
  assert.equal(d.speedKmh, 36);
  assert.equal(d.cadence, 90);
  assert.equal(d.power, 250);
});

test('FTMS Indoor Bike Data: tussenliggende velden worden overgeslagen', () => {
  // flags: gem. snelheid(2) + cadans(4) + afstand(16) + weerstand(32) + vermogen(64) = 0x76
  const d = parseIndoorBikeData(dv([0x76, 0x00, 0, 0, 9, 9, 0xa0, 0x00, 1, 2, 3, 5, 0, 0x2c, 0x01]));
  assert.equal(d.cadence, 80);
  assert.equal(d.power, 300);
});

test('Cycling Power: vermogen en cadans uit crankomwentelingen', () => {
  const a = parseCyclingPower(dv([0x20, 0x00, 0xc8, 0x00, 10, 0, 0x00, 0x04]), null);
  assert.equal(a.power, 200);
  // 1 omwenteling later, 682/1024 s verder => ~90 rpm
  const b = parseCyclingPower(dv([0x20, 0x00, 0xd2, 0x00, 11, 0, 0xaa, 0x06]), a.crank);
  assert.equal(b.power, 210);
  assert.ok(Math.abs(b.cadence - 90) < 0.5);
});

test('Helling-commando voor de trainer (FTMS 0x11)', () => {
  const b = new Uint8Array(simParamsCommand(4.5).buffer);
  assert.deepEqual([...b], [0x11, 0, 0, 0xc2, 0x01, 40, 51]);
  assert.equal(new DataView(simParamsCommand(-3).buffer).getInt16(3, true), -300);
  assert.equal(new DataView(simParamsCommand(99).buffer).getInt16(3, true), 2000);
});

test('Sterzo-codetabel is compleet', () => {
  assert.equal(fs.statSync(new URL('../data/sterzo-challenge-codes.dat', import.meta.url)).size, 131072);
});

test('Banen sluiten als lus en hebben zones en objecten', () => {
  for (const d of TRACK_DEFS) {
    const t = getTrack(d.id);
    assert.equal(t.n * SEG, t.length);
    assert.ok(Math.abs(t.segs[t.n - 1].y2) < 0.01, `${d.id} sluit niet`);
    assert.ok(t.zones.length >= 2);
    assert.ok(t.objects.some((o) => o.type === 'box') && t.objects.some((o) => o.type === 'bolt') && t.objects.some((o) => o.type === 'pad'));
    for (const s of t.segs) assert.ok(Math.abs(s.grade) < 12);
  }
});

test('Fysica: meer watt is sneller, klimmen is trager', () => {
  const v200 = steadySpeed(200), v300 = steadySpeed(300);
  assert.ok(v200 > 8 && v200 < 11, `200 W op vlak = ${v200} m/s`);
  assert.ok(v300 > v200);
  assert.ok(steadySpeed(200, 8) < v200 * 0.75);
});

test('Complete race: iedereen finisht, PR en spook worden opgeslagen', () => {
  const { race, results, events } = simulate({ track: 'polder', laps: 1 });
  assert.ok(results.every((r) => r.time > 200 && r.time < 900));
  assert.equal(race.state, 'done');
  assert.ok(race.prs.some((p) => p.label === 'Race'));
  assert.ok(race.prs.some((p) => p.label === 'Dijksprint'));
  assert.ok(race.rec.length > 100);
  assert.ok(events.some(([t]) => t === 'finish'));
});

test('Items: vuurpijl raakt de voorganger, schild blokt', () => {
  const { race } = simulate({ laps: 1, maxTime: 30, useItems: false });
  const [first, second] = race.order;
  second.item = 'rocket';
  const v = first.v;
  race.useItem(second);
  for (let i = 0; i < 400 && race.rockets.length; i++) race.update(0.04);
  assert.equal(race.rockets.length, 0);
  assert.ok(first.fx.spin > 0 || first.v < v * 0.8, 'voorganger is geraakt');
  first.fx.shield = 5;
  race.hit(first, 'glue', second.id);
  assert.equal(first.fx.shield, 0);
  assert.equal(first.fx.slow, 0);
});

test('Hartslagmeting: 8- en 16-bits', async () => {
  const { parseHeartRate } = await import('../js/ble.js');
  assert.equal(parseHeartRate(dv([0x00, 142])), 142);
  assert.equal(parseHeartRate(dv([0x01, 0x2c, 0x01])), 300);
});

test('Watt per kilo: zwaardere renner is trager bij gelijk vermogen', () => {
  const light = simulate({ fair: false, weight: 65, bots: 0, useItems: false }).results[0].time;
  const heavy = simulate({ fair: false, weight: 90, bots: 0, useItems: false }).results[0].time;
  assert.ok(heavy > light * 1.05, `${light} vs ${heavy}`);
});

test('Zwift-knoppen: Play, Click en Ride', async () => {
  const { parseZwiftPad } = await import('../js/ble.js');
  const u = (...b) => Uint8Array.from(b);
  // Play links (veld 1 = 1), pijl links ingedrukt (veld 3 = 0), rest los
  const idle = { left: 0, right: 0, item: false, elbow: false, up: false, down: false, hop: false, la: false };
  let a = parseZwiftPad(u(0x07, 0x08, 1, 0x10, 1, 0x18, 0, 0x20, 1, 0x28, 1, 0x30, 1, 0x38, 1));
  assert.deepEqual(a, { ...idle, kind: 'play', left: 1, la: true });
  // Play rechts (veld 1 = 0), A ingedrukt (veld 4 = 0), flipper half (zigzag 100 = 50)
  a = parseZwiftPad(u(0x07, 0x08, 0, 0x10, 1, 0x18, 1, 0x20, 0, 0x28, 1, 0x30, 1, 0x38, 1, 0x40, 100));
  assert.equal(a.item, true); assert.equal(a.elbow, false); assert.equal(a.right, 0.5);
  // Alles los
  a = parseZwiftPad(u(0x07, 0x08, 0, 0x10, 1, 0x18, 1, 0x20, 1, 0x28, 1, 0x30, 1, 0x38, 1));
  assert.deepEqual(a, { ...idle, kind: 'play' });
  assert.equal(parseZwiftPad(u(0x07, 0x08, 0, 0x10, 1, 0x18, 1, 0x20, 1, 0x28, 1, 0x30, 1, 0x38, 0)).up, true); // zijknop rechts
  assert.equal(parseZwiftPad(u(0x07, 0x08, 1, 0x10, 1, 0x18, 1, 0x20, 1, 0x28, 1, 0x30, 1, 0x38, 0)).down, true); // zijknop links
  // Click: plus = rechts, beide = power-up
  a = parseZwiftPad(u(0x37, 0x08, 0, 0x10, 1));
  assert.ok(a.right === 1 && a.up && !a.down);
  assert.equal(parseZwiftPad(u(0x37, 0x08, 0, 0x10, 0)).item, true);
  // Ride: alle bits aan = niets ingedrukt; bit 0x1 uit = links
  assert.deepEqual(parseZwiftPad(u(0x23, 0x08, 0xff, 0xff, 0x0f)), { ...idle, kind: 'ride' });
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xfe, 0xff, 0x0f)).left, 1); // pijl links
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xef, 0xff, 0x0f)).right, 1); // A (0x10) = rechts sturen
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xff, 0xfe, 0x0f)).left, 1); // Z (0x80) = links sturen
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xbf, 0xff, 0x0f)).item, true); // Y (0x40)
  a = parseZwiftPad(u(0x23, 0x08, 0xff, 0xdf, 0x0f)); // + rechts (0x1000)
  assert.ok(a.up && !a.down && !a.item);
  a = parseZwiftPad(u(0x23, 0x08, 0xff, 0xfd, 0x0f)); // − links (0x100)
  assert.ok(a.down && !a.up && !a.item);
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xff, 0xf7, 0x0f)).item, true); // power-up-knop links (0x400)
  assert.equal(parseZwiftPad(u(0x23, 0x08, 0xdf, 0xff, 0x0f)).hop, true); // B (0x20): springen (elders het elleboogje)
  // Onbekend type (bv. batterij) wordt genegeerd
  assert.equal(parseZwiftPad(u(0x19, 0x10, 80)), null);
});

test('TCX-export: geldig bestand met vermogen, hartslag en afstand', async () => {
  const { buildTcx, tcxFilename } = await import('../js/export.js');
  const { race } = simulate({ laps: 1, bots: 0, useItems: false });
  assert.ok(race.startedAt > 0);
  const log = race.stats.log;
  assert.ok(log.length > 300 && log[log.length - 1][1] > 3900);
  log[10][4] = 150;
  const tcx = buildTcx({ startedAt: Date.UTC(2026, 0, 2, 3, 4, 5), log, name: 'Test <&>' });
  assert.equal((tcx.match(/<Trackpoint>/g) || []).length, log.length);
  assert.ok(tcx.includes('<Id>2026-01-02T03:04:05Z</Id>'));
  assert.ok(tcx.includes('<ns3:Watts>184</ns3:Watts>'));
  assert.ok(tcx.includes('<HeartRateBpm><Value>150</Value></HeartRateBpm>'));
  assert.ok(!tcx.includes('Test <&>'));
  // een oproep om het zelf gratis te proberen in de beschrijving
  assert.match(tcx, /<Notes>[^<]*wattblitz\.nl[^<]*<\/Notes>/);
  assert.match(tcxFilename(Date.now()), /^watt-blitz-\d{8}-\d{4}\.tcx$/);
  assert.equal(buildTcx({ startedAt: 0, log: [], name: '' }), null);
});

test('Kwak: naar een buurman sturen kost hem een blitzje en snelheid', () => {
  const { race } = simulate({ laps: 1, bots: 1, maxTime: 20, useItems: false });
  const me = race.me, o = race.riders[1];
  const place = () => { o.dist = me.dist + 0.5; o.x = 0.2; me.x = 0; o.kwakSafe = 0; me.kwakCd = 0; o.kwakCd = 9; };
  // rechtdoor sturen: niets
  place(); o.bolts = 3;
  race.getSteer = () => 0; race.update(0.04);
  assert.equal(o.fx.kwak, 0);
  // naar rechts sturen (naar hem toe): kwak
  place(); o.bolts = 3; const v = o.v;
  race.getSteer = () => 1; race.update(0.04);
  assert.ok(o.fx.kwak > 2, 'buurman is gekwakt');
  assert.equal(o.bolts, 2);
  assert.ok(o.v < v && o.x > 0.35, 'trager en opzij geduwd');
  // meteen daarna nog eens: beschermd, en ik heb afkoeltijd
  const b = o.bolts; o.x = me.x + 0.2; o.dist = me.dist; race.update(0.04);
  assert.equal(o.bolts, b);
  // schild blokt
  place(); o.fx.shield = 5; o.fx.kwak = 0; o.bolts = 3;
  race.update(0.04);
  assert.equal(o.fx.shield, 0); assert.equal(o.fx.kwak, 0); assert.equal(o.bolts, 3);
  // van de verkeerde kant sturen (van hem af): niets
  place(); o.fx.kwak = 0; race.getSteer = () => -1; race.update(0.04);
  assert.equal(o.fx.kwak, 0);
});

test('Ideale lijn: binnendoor ben je sneller rond dan buitenom', () => {
  const run = (x) => {
    const { race } = simulate({ track: 'kosmo', laps: 1, bots: 0, maxTime: 10, useItems: false });
    const t = race.track, me = race.me;
    const seg = t.segs.reduce((a, s) => (s.curve > a.curve ? s : a)); // scherpste bocht naar rechts
    me.dist = seg.i * 5 - 20; me.v = 10;
    const d0 = me.dist;
    for (let i = 0; i < 50; i++) { me.x = x; race.update(0.04); }
    return me.dist - d0;
  };
  const inside = run(0.8), mid = run(0), outside = run(-0.8);
  assert.ok(inside > mid * 1.03 && mid > outside * 1.03, `${inside} ${mid} ${outside}`);
  assert.ok(inside < mid * 1.12, 'winst blijft bescheiden');
});

test('Zonder stuurhulp duwt een bocht je naar buiten', () => {
  const { race } = simulate({ track: 'kosmo', laps: 1, bots: 0, maxTime: 10, useItems: false });
  race.profile.assist = false;
  const seg = race.track.segs.reduce((a, s) => (s.curve > a.curve ? s : a));
  race.me.dist = seg.i * 5 - 10; race.me.v = 12; race.me.x = 0;
  for (let i = 0; i < 25; i++) race.update(0.04);
  assert.ok(race.me.x < -0.1, `x = ${race.me.x}`); // bocht naar rechts duwt naar links
});

test('Short cut: oprit sluit aan op de weg, pad loont, ernaast is berm', () => {
  for (const d of TRACK_DEFS) {
    if (d.cx) continue; // veldrit: geen short cut
    const t = getTrack(d.id), cut = t.cut;
    assert.ok(cut && cut.end - cut.start >= 120, d.id);
    const cs = t.segs.filter((s) => s.cut);
    assert.ok(Math.abs(cs[0].cut.a) < 1 && Math.abs(cs[cs.length - 1].cut.b) < 1, 'op- en afrit beginnen op de weg');
    assert.ok(cs.every((s) => Math.sign(s.cut.a) === cut.side && Math.sign(s.curve) === cut.side), 'pad ligt in de binnenbocht');
    // aaneengesloten: einde van elk stukje = begin van het volgende
    for (let i = 1; i < cs.length; i++) assert.ok(Math.abs(cs[i].cut.a - cs[i - 1].cut.b) < 1e-9);
  }
  // gemeten als tijd over hetzelfde stuk: minder tijd = sneller
  const timeOver = (follow, hopAt) => {
    const { race } = simulate({ track: 'kosmo', laps: 1, bots: 0, maxTime: 10, useItems: false });
    const cut = race.track.cut, me = race.me, side = cut.side;
    me.dist = cut.start - 4; me.v = 10; me.x = side * 0.8;
    const t0 = race.time; let berm = 0, valid = null;
    while (me.dist < cut.start + 110) {
      const s = race.track.segAt(me.dist + 0.5).cut;
      if (follow === 'path' && s && (hopAt == null || me.dist > cut.start + hopAt)) me.x = (s.a + s.b) / 2;
      else me.x = side * (follow === 'path' ? 0.95 : follow);
      me.v = 10; race.update(0.04);
      if (me.berm) berm++;
      if (me.onCut && valid == null && me.dist > cut.start + 15) valid = me.cutValid;
    }
    return { t: race.time - t0, berm, valid };
  };
  const viaRamp = timeOver('path'), edge = timeOver(0.95), hop = timeOver('path', 40), berm = timeOver(1.08);
  assert.equal(viaRamp.valid, true, 'via de oprit telt');
  assert.equal(hop.valid, false, 'dwars door de berm het pad op telt niet');
  assert.ok(viaRamp.t < edge.t * 0.93, `pad ${viaRamp.t} vs binnenkant weg ${edge.t}`);
  assert.ok(hop.t > edge.t * 0.99 && hop.t > viaRamp.t * 1.05, `inspringen ${hop.t} levert niets op (rand ${edge.t}, oprit ${viaRamp.t})`);
  assert.ok(berm.t > edge.t * 1.4, 'in de berm verlies je 40%');
});

test('Training: etappes sluiten op elkaar aan via de teleportboog', async () => {
  const { Race } = await import('../js/game.js');
  const mk = (track, extra) => {
    const ev = [];
    const riders = [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Bot', color: '#000', kind: 'bot', skill: 0.5 }];
    const race = new Race({ track: getTrack(track), laps: 1, seed: 3, riders, room: null, isHost: true, ns: 'demo', training: true,
      profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: (t) => ev.push(t), ...extra });
    return { race, ev };
  };
  const run = (o, secs) => { for (let i = 0; i < secs * 25 && !o.race.ended && o.race.state !== 'done'; i++) o.race.update(0.04); };

  // warming-up: tijdgestuurd, geen items, niemand finisht
  const w = mk('polder', { mode: 'warm', timed: 20, rolling: true });
  w.race.me.item = 'turbo'; w.race.useItem();
  assert.equal(w.race.me.item, 'turbo', 'geen power-ups tijdens de warming-up');
  run(w, 60);
  assert.ok(w.ev.includes('stage') && Math.abs(w.race.time - 20) < 0.1);
  assert.ok(w.race.riders.every((r) => !r.finished));
  const c1 = w.race.carryOut();
  assert.equal(c1.time, 0); assert.ok(Math.abs(c1.logT - 20) < 0.1);

  // etappe 1 (open): aftellen, daarna door de boog zonder te finishen
  const s1 = mk('polder', { mode: 'stage', open: true, carry: c1 });
  assert.equal(s1.race.state, 'countdown');
  run(s1, 6);
  const { me } = s1.race, bot = s1.race.riders[1];
  me.dist = s1.race.total - 30; me.v = 10; me.bolts = 3; me.item = 'shield'; bot.dist = me.dist - 12; bot.v = 9;
  run(s1, 30);
  assert.ok(s1.ev.includes('stage') && !me.finished && !bot.finished);
  const c2 = s1.race.carryOut();
  assert.ok(c2.riders.b0.gap < -5 && c2.riders.p0.gap >= 0);

  // etappe 2 (laatste): vliegende start, toestand gaat mee, finish telt
  const s2 = mk('kosmo', { mode: 'stage', rolling: true, carry: c2, courseLen: 8500, distOffset: 4000 });
  assert.equal(s2.race.state, 'race');
  assert.ok(Math.abs(s2.race.time - c2.time) < 1e-9);
  assert.equal(s2.race.me.bolts, c2.riders.p0.bolts); assert.ok(c2.riders.p0.bolts >= 3); assert.equal(s2.race.me.item, 'shield');
  assert.ok(s2.race.riders[1].dist < -5 && s2.race.me.v > 5);
  s2.race.me.dist = s2.race.total - 30; s2.race.riders[1].dist = s2.race.total - 50; s2.race.riders[1].v = 8;
  run(s2, 30);
  assert.ok(s2.ev.includes('finish') && s2.race.me.finished);
  // logboek loopt door over de etappes heen
  const log = s2.race.stats.log;
  for (let i = 1; i < log.length; i++) assert.ok(log[i][0] > log[i - 1][0] && log[i][1] >= log[i - 1][1] - 0.01, `logregel ${i}`);

  // cooling-down: ik ben al gefinisht en rijd vrij; de bot finisht nog op de streep (afstand 0)
  const cd = mk('kosmo', { mode: 'cool', timed: 30, rolling: true, carry: s2.race.carryOut() });
  assert.equal(cd.race.me.finished, true);
  const d0 = cd.race.me.dist;
  run(cd, 12);
  assert.ok(cd.race.me.dist > d0 + 50, 'ik rijd zelf tijdens het uitrijden');
  assert.ok(cd.race.riders[1].finished && cd.race.riders[1].finishTime > cd.race.me.finishTime);
});

test('Ronde- en segmentspook: beste poging rijdt mee en geeft het tijdsverschil', async () => {
  const { getGhost, getTime } = await import('../js/storage.js');
  const opts = { track: 'kosmo', laps: 2, bots: 0, useItems: false, extra: { ghostLap: true, ghostSeg: true, ns: 'real' } }; // eigen 'boek', los van de andere tests
  // 1e rit: zet de tijden en de spoken
  const a = simulate({ ...opts, effort: 1.0 });
  const lap = getGhost('real', 'kosmo|lapghost'), seg = getGhost('real', 'kosmo|segghost|lanceerbaan');
  assert.ok(lap && seg, 'spoken opgeslagen');
  assert.ok(Math.abs(lap.t - getTime('real', 'kosmo|lap')) < 0.01, 'rondespook hoort bij het ronde-PR');
  assert.ok(Math.abs(lap.s[lap.s.length - 2] - 4500) < 15 && lap.s[0] === 0, 'spook beslaat één ronde');
  for (let i = 3; i < lap.s.length; i += 3) assert.ok(lap.s[i] > lap.s[i - 3] && lap.s[i + 1] >= lap.s[i - 2]);
  assert.ok(a.race.prs.some((p) => p.label === 'Ronde'));

  // 2e rit, trager: de spoken rijden mee en ik loop achter
  const seen = { lap: 0, seg: 0, lapBehind: 0, segLabel: 0, maxLapDelta: 0 };
  const b = simulate({ ...opts, effort: 0.85, onTick: (r) => {
    const gl = r.ghostRiders.find((g) => g.gk === 'lap'), gs = r.ghostRiders.find((g) => g.gk === 'seg');
    if (gl) { seen.lap++; if (gl.delta > 0) seen.lapBehind++; seen.maxLapDelta = Math.max(seen.maxLapDelta, gl.delta || 0); }
    if (gs) { seen.seg++; if (r.ghostLabel === 'segment') seen.segLabel++; assert.ok(r.activeZone, 'segmentspook alleen binnen het segment'); }
  } });
  assert.ok(seen.lap > 1000 && seen.seg > 100, JSON.stringify(seen));
  assert.ok(seen.lapBehind > seen.lap * 0.8 && seen.maxLapDelta > 5, JSON.stringify(seen));
  assert.ok(seen.segLabel > 50, 'in een segment gaat het segmentverschil voor');
  assert.ok(Math.abs(getGhost('real', 'kosmo|lapghost').t - lap.t) < 1e-9, 'een tragere rit vervangt het spook niet');
  assert.ok(!b.race.prs.some((p) => p.label === 'Ronde'));

  // uitgevinkt: geen spoken
  let any = 0;
  simulate({ ...opts, effort: 0.9, maxTime: 120, extra: { ghostLap: false, ghostSeg: false, ns: 'real' }, onTick: (r) => { any += r.ghostRiders.length; } });
  assert.equal(any, 0);
});

test('Botsing: achterop iemand rijden kost snelheid, ernaast rijden niet', () => {
  const { race, events } = simulate({ laps: 1, bots: 1, maxTime: 20, useItems: false });
  const me = race.me, o = race.riders[1];
  const place = (dx) => { o.dist = me.dist + 1.2; o.x = me.x + dx; o.v = 7; me.v = 11; me.bumpCd = 0; me.fx.bump = 0; o.kwakCd = 9; };
  place(0.4); race.update(0.04);
  assert.equal(me.fx.bump, 0, 'naast elkaar: geen botsing');
  place(0.05); race.update(0.04);
  assert.ok(me.fx.bump > 1 && me.v < 8.5, `achterop: v=${me.v}`); // een kwart van je snelheid kwijt
  assert.ok(events.some(([t, d]) => t === 'banner' && d.text.includes('BOTSING')));
  const v = me.v; place(0.05); me.v = v; me.bumpCd = 2; race.update(0.04);
  assert.ok(me.v > v * 0.9, 'niet twee keer achter elkaar gestraft');
});

test('Berm: meteen 40% minder voortgang, trainer wordt zwaarder en je krijgt een melding', () => {
  const { race, events } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const g0 = race.trainerGrade, me = race.me;
  me.x = 1.3; me.v = 10;
  const d0 = me.dist;
  race.update(0.04);
  assert.equal(me.berm, true);
  assert.ok(Math.abs(me.line + 0.4) < 1e-9);
  assert.ok(Math.abs((me.dist - d0) - me.v * 0.04 * 0.6) < 0.02, 'direct 40% minder vooruit');
  race.update(0.04);
  assert.ok(race.trainerGrade > g0 + 3.5, 'trainer voelt de berm');
  assert.ok(events.some(([t, d]) => t === 'banner' && d.text.includes('BERM')));
});

test('Ritstatistiek: kilometers en hoogtemeters lopen mee', () => {
  const { race } = simulate({ track: 'vulkaan', laps: 1, bots: 0, useItems: false });
  assert.ok(Math.abs(race.stats.km - 5) < 0.1, `km ${race.stats.km}`);
  assert.ok(Math.abs(race.stats.hm - getTrack('vulkaan').climbTotal) < 3, `hm ${race.stats.hm}`);
});

test('Klassement: tijden van anderen samenvoegen en sorteren', async () => {
  const { mergeEntry, boardRows, myEntry } = await import('../js/board.js');
  const { store } = await import('../js/storage.js');
  store.pr.real['polder|lap'] = { t: 400 };
  assert.equal(myEntry().recs['polder|lap'], 400);
  assert.equal(mergeEntry({ pid: 'x1', name: 'Tim', recs: { 'polder|lap': 390, 'polder|seg|dijksprint': 31, 'nep|lap': 1, 'polder|race|2': 5 } }), true);
  mergeEntry({ pid: 'x2', name: '<b>Lisa</b> met een veel te lange naam', recs: { 'polder|lap': 410 } });
  mergeEntry({ pid: 'x1', name: 'Tim', recs: { 'polder|lap': 395 } }); // trager: telt niet
  mergeEntry({ pid: 'x3', name: 'Vals', recs: { 'polder|lap': 0.5 } }); // onmogelijke tijd
  assert.equal(mergeEntry({ pid: store.pid, name: 'ik', recs: { 'polder|lap': 1 } }), false);
  const rows = boardRows('polder|lap');
  assert.deepEqual(rows.map((r) => [r.name.slice(0, 3), r.t, r.me]), [['Tim', 390, false], [store.profile.name.slice(0, 3), 400, true], ['<b>', 410, false]]);
  assert.ok(rows[2].name.length <= 14);
  assert.equal(Object.keys(store.board.x1.recs).length, 2, 'alleen bekende ronde- en segmentsleutels');
});

test('TCX: hoogte uit het bestand wordt door Strava gebruikt', async () => {
  const { buildTcx } = await import('../js/export.js');
  const tcx = buildTcx({ startedAt: 0, log: [[1, 0, 200, 90, 0, 8, -0.4], [2, 8, 200, 90, 0, 8, 12.3]], name: 'x' });
  assert.ok(tcx.includes('<Name>Watt Blitz with barometer</Name>'));
  assert.ok(tcx.includes('<AltitudeMeters>49.6</AltitudeMeters>') && tcx.includes('<AltitudeMeters>62.3</AltitudeMeters>'));
});

test('Virtueel schakelen: 24 versnellingen, begrensd, en de trainer voelt het verschil', async () => {
  const { GEARS, NEUTRAL, getGear, shift, gearOffset } = await import('../js/gears.js');
  const { simParamsCommand } = await import('../js/ble.js');
  assert.equal(getGear(), NEUTRAL);
  assert.equal(gearOffset(), 0);
  for (let i = 0; i < 30; i++) shift(1);
  assert.equal(getGear(), GEARS);
  assert.equal(shift(1), false, 'niet verder dan de zwaarste');
  assert.ok(gearOffset() > 5);
  for (let i = 0; i < 30; i++) shift(-1);
  assert.equal(getGear(), 1);
  assert.ok(gearOffset() < -5);
  // zwaarste versnelling op 2% helling gaat als ruim 8% naar de trainer
  const g = new DataView(simParamsCommand(2 + gearOffset(GEARS)).buffer).getInt16(3, true);
  assert.equal(g, 800);
  while (getGear() < NEUTRAL) shift(1);
});

// Nep-Bluetooth-knop om het (her)verbinden te testen zonder hardware.
function fakePad(name = 'Zwift Click') {
  const chars = { async: new EventTarget(), tx: new EventTarget(), rx: { writes: 0, writeValueWithoutResponse: async () => { chars.rx.writes++; } } };
  for (const c of [chars.async, chars.tx]) c.startNotifications = async () => {};
  const dev = new EventTarget();
  Object.assign(dev, { name, connects: 0, failNext: 0 });
  const server = { getPrimaryService: async () => ({ getCharacteristic: async (u) => (u.endsWith('2-19ca-4651-86e5-fa29dcdd09d1') ? chars.async : u.startsWith('00000003') ? chars.rx : chars.tx) }) };
  dev.gatt = {
    connected: false,
    connect: async () => { dev.connects++; if (dev.failNext > 0) { dev.failNext--; throw new Error('niet bereikbaar'); } dev.gatt.connected = true; return server; },
    disconnect: () => { if (!dev.gatt.connected) return; dev.gatt.connected = false; setTimeout(() => dev.dispatchEvent(new Event('gattserverdisconnected')), 0); },
  };
  const send = (...bytes) => { const e = new Event('characteristicvaluechanged'); Object.defineProperty(e, 'target', { value: { value: new DataView(Uint8Array.from(bytes).buffer) } }); chars.async.dispatchEvent(e); };
  return { dev, chars, send, drop: () => dev.gatt.disconnect() };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('Zwift-knop: stopbericht en elke minuut ongemerkt vernieuwen, zonder dubbele berichten', async () => {
  const { ZwiftPad, PAD_REFRESH_MS } = await import('../js/ble.js');
  const f = fakePad();
  globalThis.navigator ??= {};
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: { requestDevice: async () => f.dev }, configurable: true });
  const pad = new ZwiftPad();
  let msgs = 0, lost = 0;
  pad.onpad = () => msgs++;
  pad.onlost = () => lost++;
  await pad.connect();
  assert.ok(pad.connected && f.dev.connects === 1 && f.chars.rx.writes === 1);
  // stopbericht: volledig opnieuw verbinden, zonder alarm
  f.send(0xff, 0x05, 0x00, 0xea, 0x05);
  await wait(400);
  assert.equal(f.dev.connects, 2); assert.equal(f.chars.rx.writes, 2); assert.equal(lost, 0); assert.ok(pad.connected);
  // na herverbinden komt elk bericht één keer binnen
  f.send(0x23, 0x08, 0xbf, 0xff, 0x0f);
  assert.equal(msgs, 1); assert.equal(pad.kind, 'ride'); assert.ok(pad.pressed);
  // elke minuut: niet terwijl een knop is ingedrukt, wel daarna
  assert.equal(pad.keepAlive(performance.now() + PAD_REFRESH_MS + 1), false);
  f.send(0x23, 0x08, 0xff, 0xff, 0x0f);
  assert.equal(pad.keepAlive(performance.now() + PAD_REFRESH_MS + 1), true);
  await wait(400);
  assert.equal(f.dev.connects, 3); assert.equal(lost, 0);
  pad.disconnect();
});

test('Apparaat: na wegvallen blijft het opnieuw proberen tot het lukt', async () => {
  const { ZwiftPad } = await import('../js/ble.js');
  const f = fakePad('Zwift Play');
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: { requestDevice: async () => f.dev }, configurable: true });
  const pad = new ZwiftPad();
  let lost = 0, back = 0;
  pad.onlost = () => lost++; pad.onback = () => back++;
  await pad.connect();
  f.dev.failNext = 2; // de eerste twee pogingen mislukken (bv. knop slaapt)
  f.drop();
  await wait(50);
  assert.equal(lost, 1); assert.equal(pad.connected, false);
  await wait(3600);
  assert.equal(back, 1); assert.ok(pad.connected); assert.equal(f.dev.connects, 4);
  assert.ok(pad.log.some(([, e]) => e.includes('poging 1 mislukt')) && pad.log.some(([, e]) => e.includes('weer verbonden (poging 3)')));
  assert.equal(pad.needsRefresh, false, 'Play hoeft niet elke minuut vernieuwd');
  pad.disconnect();
});

test('Kwak: geen automatische terugkwak, wel bewust na 2 seconden; botsing blijft mogelijk', async () => {
  const { Race } = await import('../js/game.js');
  const setup = () => {
    const { race } = simulate({ laps: 1, bots: 1, maxTime: 15, useItems: false });
    const me = race.me, o = race.riders[1];
    const hits = [];
    const orig = race.hit.bind(race);
    race.hit = (r, kind, by, dir) => { if (kind === 'kwak') hits.push([+race.time.toFixed(2), r === me ? 'mij' : 'bot']); return orig(r, kind, by, dir); };
    o.ai.kwakT = 0; o.kwakCd = 9; me.kwakCd = 0; me.kwakSafe = 0; o.kwakSafe = 0;
    o.dist = me.dist + 0.3; o.x = -0.15; me.x = 0.05; o.v = me.v = 9;
    race._kwak(o, me, 1); // de bot kwakt mij naar rechts
    return { race, me, o, hits };
  };
  // ik stuur meteen terug naar links (naar de bot toe): geen terugkwak in de eerste 2 s
  let { race, me, o, hits } = setup();
  for (let i = 0; i < 45; i++) { o.x = -0.15; o.dist = me.dist + 0.3; race.getSteer = () => (me.x > o.x + 0.1 ? -1 : 0); race.update(0.04); }
  assert.deepEqual(hits.map((h) => h[1]), ['mij'], JSON.stringify(hits));
  // daarna wel, als ik er bewust naartoe stuur
  for (let i = 0; i < 25; i++) { o.x = me.x - 0.2; o.dist = me.dist + 0.3; race.getSteer = () => -1; race.update(0.04); }
  assert.ok(hits.some((h) => h[1] === 'bot' && h[0] >= race.time - 1.1), JSON.stringify(hits));
  // botsing: de gever rijdt kort na de kwak achterop de ontvanger en wordt wel gestraft
  ({ race, me, o } = setup());
  o.dist = me.dist - 1.2; o.x = me.x; o.v = me.v + 2; o.bumpCd = 0;
  race.update(0.04);
  assert.ok(o.fx.bump > 0, 'gever krijgt botsingsstraf');
});

test('Multiplayer: wat een ander pakt, verdwijnt ook bij mij', async () => {
  const { Race } = await import('../js/game.js');
  const sent = [];
  const room = { send: (m) => sent.push(m) };
  const mk = (meId) => new Race({ track: getTrack('polder'), laps: 1, seed: 1, room, isHost: meId === 'p0', ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: meId === 'p0' ? 'me' : 'remote' }, { id: 'p1', name: 'B', color: '#000', kind: meId === 'p1' ? 'me' : 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const a = mk('p0'), b = mk('p1');
  for (const r of [a, b]) { r.countdown = 0; r.update(0.04); }
  // A rijdt over een blitzje
  const bolt = a.track.objects.find((o) => o.type === 'bolt');
  a.me.dist = bolt.d - 1; a.me.x = bolt.x; a.me.v = 10;
  a.update(0.2);
  assert.equal(a.me.bolts, 1);
  const msg = sent.find((m) => m.t === 'pick');
  assert.ok(msg && msg.o === bolt.id);
  // B ontvangt het bericht: het blitzje is weg, B kan het niet meer pakken
  b.onNet(msg);
  b.me.dist = bolt.d - 1; b.me.x = bolt.x; b.me.v = 10;
  b.update(0.2);
  assert.equal(b.me.bolts, 0);
  // onzin wordt genegeerd
  b.onNet({ t: 'pick', o: 99999, c: 15 }); b.onNet({ t: 'pick', o: 'x', c: 15 }); b.onNet({ t: 'pick', o: 1, c: 15, st: 3 });
  assert.equal(b.objCool[1], 0);
});

test('Groene trui: eerste onder de sprintboog wint, 5% sneller voor 30 s, ook in multiplayer', async () => {
  const { Race } = await import('../js/game.js');
  const sent = [];
  const room = { send: (m) => sent.push(m) };
  const mk = (meId) => new Race({ track: getTrack('polder'), laps: 2, seed: 1, room, isHost: meId === 'p0', ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: meId === 'p0' ? 'me' : 'remote' }, { id: 'p1', name: 'B', color: '#000', kind: meId === 'p1' ? 'me' : 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const a = mk('p0'), b = mk('p1');
  for (const r of [a, b]) { r.countdown = 0; r.update(0.04); }
  const z = a.track.zones.find((q) => q.type === 'sprint');
  // A komt als eerste onder de boog
  a.me.dist = z.end - 1; a.me.v = 10; a.me.x = 0;
  a.update(0.2);
  assert.equal(a.greenId, 'p0'); assert.ok(a.me.fx.sprint > 29);
  const msg = sent.find((m) => m.t === 'sprint');
  assert.ok(msg && msg.id === 'p0');
  // B komt later onder dezelfde boog, maar kreeg het bericht van A al: geen trui voor B
  b.onNet(msg);
  assert.equal(b.greenId, 'p0');
  b.me.dist = z.end - 1; b.me.v = 10; b.update(0.2);
  assert.equal(b.greenId, 'p0'); assert.equal(b.me.fx.sprint, 0);
  // voordeel: 5% meer voortgang
  const d0 = a.me.dist, v = a.me.v; a.update(0.04);
  assert.ok((a.me.dist - d0) / (a.me.v * 0.04) > 1.04 && (a.me.dist - d0) / (a.me.v * 0.04) < 1.07);
  // volgende ronde wint B: trui gaat over
  b.me.dist = a.L + z.end - 1; b.update(0.2);
  assert.equal(b.greenId, 'p1'); assert.ok(b.me.fx.sprint > 29);
  // onzin wordt genegeerd
  b.onNet({ t: 'sprint', key: 5, id: 'p0', at: 1 }); b.onNet({ t: 'sprint', key: 'x', id: 'nobody', at: 1 });
  assert.equal(b.greenId, 'p1');
});

test('Waarschuwing: vuurpijl richt eerst, tegenwind komt na een korte waarschuwing; schild blokt dan nog', async () => {
  const { race, events } = simulate({ laps: 1, bots: 1, maxTime: 20, useItems: false });
  const me = race.me, bot = race.riders[1];
  // vuurpijl van de bot op mij
  bot.dist = me.dist - 20; bot.v = me.v = 9; race.rank();
  bot.item = 'rocket'; race.useItem(bot);
  race.update(0.04);
  assert.match(race.warn?.text || '', /VUURPIJL/);
  assert.ok(events.some(([t, d]) => t === 'sfx' && d === 'alarm'));
  me.item = 'shield'; race.useItem(me); // op tijd het schild erin
  for (let i = 0; i < 100 && race.rockets.length; i++) race.update(0.04);
  assert.equal(me.fx.spin, 0, 'schild hield de vuurpijl tegen');
  // tegenwind
  bot.item = 'storm'; race.useItem(bot);
  race.update(0.04);
  assert.match(race.warn?.text || '', /TEGENWIND/);
  assert.equal(me.fx.storm, 0, 'nog niet meteen');
  for (let i = 0; i < 45; i++) race.update(0.04);
  assert.ok(me.fx.storm > 0, 'na de waarschuwing komt hij');
});

test('Bolletjestrui: snelste klimtijd in de race, af te pakken met een snellere tijd', async () => {
  const { Race } = await import('../js/game.js');
  const sent = [];
  const room = { send: (m) => sent.push(m) };
  const mk = (meId) => new Race({ track: getTrack('vulkaan'), laps: 2, seed: 1, room, isHost: meId === 'p0', ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: meId === 'p0' ? 'me' : 'remote' }, { id: 'p1', name: 'B', color: '#000', kind: meId === 'p1' ? 'me' : 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const a = mk('p0'), b = mk('p1');
  for (const r of [a, b]) { r.countdown = 0; r.update(0.04); }
  const z = a.track.zones.find((q) => q.type === 'climb');
  const climb = (race, secs, lap = 0) => {
    race.me.dist = lap * race.L + z.start - 0.5; race.me.v = 10; race.update(0.1);
    race.time += secs - 0.2;
    race.me.dist = lap * race.L + z.end - 0.5; race.update(0.1);
  };
  climb(a, 240);
  assert.equal(a.komId, 'p0'); assert.ok(a.me.fx.kom > 29);
  const m1 = sent.find((m) => m.t === 'kom');
  assert.ok(m1 && Math.abs(m1.time - 240) < 0.5);
  b.onNet(m1);
  assert.equal(b.komId, 'p0');
  climb(b, 250); // trager: geen trui
  assert.equal(b.komId, 'p0'); assert.equal(b.me.fx.kom, 0);
  climb(b, 230, 1); // sneller: trui over
  assert.equal(b.komId, 'p1'); assert.ok(b.me.fx.kom > 29);
  a.onNet(sent.filter((m) => m.t === 'kom').pop());
  assert.equal(a.komId, 'p1');
  // halverwege de klim instappen telt niet
  const c = mk('p0'); c.countdown = 0; c.update(0.04);
  c.me.dist = z.end - 0.5; c.me.v = 10; c.update(0.1);
  assert.equal(c.komId, undefined);
});

test('Gouden Kassei: snelste over de kasseien, antilekband stopt lek, berm half zo erg', async () => {
  const { Race } = await import('../js/game.js');
  const sent = [];
  const room = { send: (m) => sent.push(m) };
  const mk = (meId) => new Race({ track: getTrack('polder'), laps: 2, seed: 1, room, isHost: meId === 'p0', ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: meId === 'p0' ? 'me' : 'remote' }, { id: 'p1', name: 'B', color: '#000', kind: meId === 'p1' ? 'me' : 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const a = mk('p0'), b = mk('p1');
  for (const r of [a, b]) { r.countdown = 0; r.update(0.04); }
  const z = a.track.zones.find((q) => q.type === 'cobble');
  const ride = (race, secs, lap = 0) => {
    race.me.dist = lap * race.L + z.start - 0.5; race.me.v = 10; race.update(0.1);
    race.time += secs - 0.2;
    race.me.dist = lap * race.L + z.end - 0.5; race.update(0.1);
  };
  a.me.fx.flat = 4; // net lek
  ride(a, 60);
  assert.equal(a.cassId, 'p0');
  assert.ok(a.me.fx.antilek > 29, 'antilekband');
  assert.equal(a.me.fx.flat, 0, 'het lek is meteen weg');
  a._flat(a.me, 'punaises');
  assert.equal(a.me.fx.flat + a.me.fx.wheel, 0, 'geen lek met een antilekband, ook niet van punaises');
  assert.ok(a.me.mask & 4096, 'te zien voor de anderen');
  // berm: half zo veel verlies
  a.me.dist = 200; a.me.x = 1.3; a.update(0.05);
  assert.ok(a.me.berm); assert.ok(Math.abs(a.me.line + 0.2) < 1e-9);
  const m1 = sent.find((m) => m.t === 'cass');
  b.onNet(m1);
  assert.equal(b.cassId, 'p0');
  ride(b, 70); // trager: niets
  assert.equal(b.cassId, 'p0'); assert.equal(b.me.fx.antilek, 0);
  ride(b, 55, 1); // sneller: kassei over
  assert.equal(b.cassId, 'p1'); assert.ok(b.me.fx.antilek > 29);
  a.onNet(sent.filter((m) => m.t === 'cass').pop());
  assert.equal(a.cassId, 'p1');
  // na 30 s is de band weer gewoon
  a.me.x = 0; for (let i = 0; i < 320; i++) a.update(0.1);
  assert.equal(a.me.fx.antilek, 0);
});

test('Nieuwe power-ups: muur ervoor of erachter, punaises geven lek, schild helpt', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 1, maxTime: 20, useItems: false });
  const me = race.me, bot = race.riders[1];
  // niet op kop: muur 30 m voor de renner vóór je
  bot.dist = me.dist + 20; bot.x = 0.3; race.rank();
  me.item = 'wall'; race.useItem(me);
  let w = race.hazards.find((h) => h.type === 'wall');
  assert.ok(w.front && Math.abs(w.d - (bot.dist + 30) % race.L) < 1 && w.life === 10);
  // de bot knalt erop: 70% snelheid kwijt
  const v = bot.v = 10; bot.dist = w.d - 1; bot.x = w.x + 0.4; bot.fx.shield = 0; race._pickups(bot, w.d - 2);
  assert.ok(bot.v < v * 0.35 && bot.fx.spin > 0, 'muur raakt over de halve weg');
  // ik kom er zelf ook langs: mijn eigen muur ervoor raakt mij ook
  me.v = 10; me.fx.shield = 0; me.dist = w.d - 1; me.x = w.x - 0.4; race._pickups(me, w.d - 2);
  assert.ok(me.v < 3.5, 'eigen muur ervoor raakt je ook');
  // op kop: muur achter je
  race.hazards = []; me.dist = bot.dist + 50; race.rank();
  me.item = 'wall'; race.useItem(me);
  w = race.hazards.find((h) => h.type === 'wall');
  assert.ok(!w.front && w.life === 20 && mod(me.dist - w.d, race.L) < 4);
  // punaises: lek, schild beschermt
  race.hazards = []; bot.item = 'tacks'; race.useItem(bot);
  const tk = race.hazards.find((h) => h.type === 'tacks');
  me.fx.shield = 5; me.fx.flat = me.fx.wheel = 0; me.dist = tk.d - 1; me.x = tk.x + 0.45; race._pickups(me, tk.d - 2);
  assert.equal(me.fx.flat + me.fx.wheel, 0, 'schild houdt punaises tegen');
  tk.hitBy = []; me.fx.shield = 0; race._pickups(me, tk.d - 2);
  assert.ok(me.fx.flat > 0 || me.fx.wheel > 0, 'lek door punaises');
});
function mod(a, n) { return ((a % n) + n) % n; }

test('Lek: 30% trager tot de sealant dicht, kans groeit met berm-tikjes en tijd in de berm', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const me = race.me;
  race.rng = () => 0.9; // geen wielwissel
  race._flat(me, 'berm');
  assert.equal(me.fx.flat, 6);
  me.x = 0; me.v = 10; const d0 = me.dist; race.update(0.04);
  assert.ok(Math.abs((me.dist - d0) / (me.v * 0.04) - 0.7) < 0.03, '30% trager');
  for (let i = 0; i < 160; i++) race.update(0.04);
  assert.equal(me.fx.flat, 0, 'na 6 s dicht');
  race.rng = () => 0.1; me.fx.flat = 0; race._flat(me, 'berm');
  assert.equal(me.fx.wheel, 3, 'soms een wielwissel');
  // berm-slijtage: elk tikje telt, en de tijd erin ook
  me.fx.wheel = 0; me.bermWear = 0; race.rng = () => 0.99;
  for (let k = 0; k < 5; k++) { me.x = 1.2; race.update(0.04); me.x = 0; race.update(0.04); }
  assert.ok(me.bermWear > 4.5, `5 tikjes: ${me.bermWear}`);
  const w0 = me.bermWear; me.x = 1.2; for (let i = 0; i < 25; i++) { me.x = 1.2; race.update(0.04); }
  assert.ok(me.bermWear > w0 + 1.3, '1 s in de berm telt ook');
});

test('Plakbidon en scooter: voordeel alleen met goed sturen', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const me = race.me;
  race.rng = () => 0.99; // jury kijkt weg
  me.x = 0.7; me.item = 'bottle'; race.useItem(me);
  assert.equal(me.towSide, 1);
  me.v = 10; let d0 = me.dist; race.update(0.04);
  assert.ok(me.towing && (me.dist - d0) / (me.v * 0.04) > 1.3, 'mee getrokken');
  race.getSteer = () => -1; for (let i = 0; i < 20; i++) race.update(0.04);
  assert.equal(me.fx.tow, 0, 'te ver van de rand: bidon los');
  race.getSteer = () => 0;
  // scooter: halve luchtweerstand recht erachter
  me.x = 0; me.item = 'scooter'; race.useItem(me);
  race.update(0.04);
  assert.ok(me.inScooter);
  me.x = 0.5; race.update(0.04);
  assert.ok(!me.inScooter, 'naast de scooter geen voordeel');
});

test('Jury: tijdstraf bij plakbidon en kwak, telt mee in de eindtijd', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 1, maxTime: 10, useItems: false });
  const me = race.me, o = race.riders[1];
  race.rng = () => 0.01; // jury ziet alles
  me.x = 0.7; me.item = 'bottle'; race.useItem(me);
  assert.equal(me.penalty, 7);
  // vuile kwak (de berm in) en gewone kwak
  o.fx.shield = 0; o.x = 0.85; o.dist = me.dist; race._kwak(me, o, 1);
  assert.equal(me.penalty, 12);
  o.x = 0; o.fx.kwak = 0; o.kwakSafe = 0; race._kwak(me, o, 1);
  assert.equal(me.penalty, 13);
  // eindtijd inclusief straf
  me.dist = race.total - 1; me.v = 10; race.update(0.2);
  assert.ok(me.finished && me.finishTime > race.time + 12.5, `eindtijd ${me.finishTime} bij tijd ${race.time}`);
  assert.equal(race.results().find((x) => x.me).penalty, 13);
});

test('Plakbidon: de ploegwagen houdt je uit de berm aan zijn kant', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const me = race.me;
  race.rng = () => 0.99;
  me.x = 0.8; me.item = 'bottle'; race.useItem(me);
  race.getSteer = () => 1; // hard naar de berm sturen
  for (let i = 0; i < 25; i++) race.update(0.04);
  assert.ok(me.x <= 0.96 && !me.berm && me.towing, `x=${me.x}`);
});

test('Rubber banding: achterblijvers sneller, koploper niet, tijden tellen dan niet', async () => {
  const { getTime } = await import('../js/storage.js');
  const { race } = simulate({ track: 'kosmo', laps: 1, bots: 1, maxTime: 10, useItems: false, extra: { rubber: true, ns: 'real' } });
  const me = race.me, bot = race.riders[1];
  bot.dist = me.dist + 200; race.rank();
  race.update(0.04);
  assert.ok(Math.abs(me.rubber - 0.1) < 1e-9, `ver achter: ${me.rubber}`);
  assert.equal(bot.rubber, 0, 'koploper krijgt niets');
  bot.dist = me.dist + 85; race.rank(); race.update(0.04);
  assert.ok(me.rubber > 0.04 && me.rubber < 0.06, `halverwege: ${me.rubber}`);
  bot.dist = me.dist + 10; race.rank(); race.update(0.04);
  assert.equal(me.rubber, 0, 'dichtbij geen bonus');
  // tijden tellen niet
  const before = getTime('real', 'kosmo|seg|lanceerbaan');
  race._time('kosmo|seg|lanceerbaan', 1, 'Test');
  assert.equal(getTime('real', 'kosmo|seg|lanceerbaan'), before);
});

test('Berm: korte klap op de trainer, ook bij een tikje', () => {
  const { race } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const me = race.me;
  me.x = 0; race.update(0.04);
  const g0 = race.trainerGrade;
  me.x = 1.2; race.update(0.04);
  assert.ok(race.trainerGrade > g0 + 11.5, `klap: ${race.trainerGrade - g0}`);
  me.x = 0; race.update(0.04); // meteen weer de weg op
  assert.ok(race.trainerGrade > g0 + 7.5, 'klap duurt nog even na een tikje');
  for (let i = 0; i < 30; i++) race.update(0.04);
  assert.ok(Math.abs(race.trainerGrade - g0) < 1, 'daarna weer normaal');
  for (let i = 0; i < 30; i++) { me.x = 1.2; race.update(0.04); }
  assert.ok(race.trainerGrade > g0 + 3.5 && race.trainerGrade < g0 + 4.5, 'lang in de berm: +4%');
});

test('Kasseien: smallere weg, gootje op volle snelheid, midden 15% trager, meer lek en hobbelende trainer', () => {
  const t = getTrack('polder'), c = t.cobbles[0];
  assert.equal(c.name, 'De Hel van de Polder');
  assert.ok(Math.abs(t.wAt(c.start + 200) - 0.6) < 1e-9 && t.wAt(c.start - 30) === 1, 'smaller op de kasseien');
  assert.ok(t.zones.some((z) => z.type === 'cobble' && z.start === c.start), 'eigen segment');
  assert.equal(t.objects.filter((o) => o.d > c.start && o.d < c.end).length, 0, 'geen boxen of blitzjes op de kasseien');
  assert.equal(getTrack('vulkaan').cobbles[0].name, 'Basaltmuur');

  const { race } = simulate({ track: 'polder', laps: 1, bots: 0, maxTime: 10, useItems: false });
  const me = race.me; race.rng = () => 0.99;
  const step = (x) => { me.dist = c.start + 200; me.v = 10; me.x = x; const d0 = me.dist; race.update(0.04); return (me.dist - d0) / (me.v * 0.04); };
  const mid = step(0), gut = step(0.53), berm = step(0.75);
  assert.ok(me.berm === true, 'op 0,75 zit je al in de berm (weg is smaller)');
  assert.ok(Math.abs(mid - 0.85) < 0.03, `midden ${mid}`);
  assert.ok(gut > 0.97, `gootje ${gut}`);
  assert.ok(berm < 0.65, `berm ${berm}`);
  // hobbelende trainer midden op de stenen
  const grades = []; for (let i = 0; i < 30; i++) { me.dist = c.start + 200; me.x = 0; race.update(0.04); grades.push(race.trainerGrade); }
  assert.ok(Math.max(...grades) - Math.min(...grades) > 3.5, 'trainer hobbelt');
  // meer kans op lek: midden op de stenen
  race.rng = () => 0.0001; me.fx.flat = me.fx.wheel = 0; me.dist = c.start + 200; me.x = 0; race.update(0.04);
  assert.ok(me.fx.flat > 0 || me.fx.wheel > 0, 'lek op de kasseien');
});

test('Uitslag: straffen met reden, segmentwinnaars en eindtruien', async () => {
  const { Race } = await import('../js/game.js');
  const race = new Race({ track: getTrack('polder'), laps: 2, seed: 1, room: null, isHost: true, ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: 'me' }, { id: 'b0', name: 'B', color: '#000', kind: 'bot', skill: 0.5 }, { id: 'b1', name: 'C', color: '#888', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const [a, b, c] = race.riders;
  // straf met slachtoffer
  race.rng = () => 0;
  race._kwak(a, b, 1);
  assert.equal(a.pens.length, 1); assert.equal(a.pens[0].vic, 'B');
  // segmenten
  race._claimSprint('0|s1|0', 'b0', 100, 'Molensprint'); race._claimSprint('0|s1|1', 'p0', 400, 'Molensprint');
  race._claimSprint('0|s2|0', 'b0', 200, 'Dijksprint');
  race._claimKom('0|brug', 'b1', 40, 'De Brug');
  race._claimCass('0|hel', 'p0', 62, 'Hel'); race._claimCass('0|hel', 'b1', 60, 'Hel');
  const cl = race.classification();
  assert.equal(cl.green.id, 'b0'); assert.equal(cl.green.n, 2);
  assert.equal(cl.kom.id, 'b1'); assert.equal(cl.cass.id, 'b1');
  const mol = cl.segs.find((s) => s.zone === 'Molensprint');
  assert.equal(mol.id, 'p0', 'gelijk aantal zeges: de laatste winnaar');
  assert.equal(cl.segs.find((s) => s.zone === 'Hel').t, 60);
  // uitslag: tijd zonder straf apart
  a.finished = true; a.penalty = 5; a.finishTime = 105;
  const r0 = race.results().find((x) => x.id === 'p0');
  assert.equal(r0.raw, 100); assert.equal(r0.penalty, 5);
  // wie al binnen is en weggaat, blijft in de uitslag
  race.onNet({ t: 'left', id: 'p0' });
  assert.ok(race.results().some((x) => x.id === 'p0'));
});

test('Workouts: .zwo, .erg en .mrc inlezen, tijdlijn en TSS', async () => {
  const W = await import('../js/workout.js');
  const zwo = `<workout_file><author>X</author><name>Test &amp; zo</name><description>Kort</description><sportType>bike</sportType><workout>
    <Warmup Duration="300" PowerLow="0.40" PowerHigh="0.70"/>
    <SteadyState Duration="600" Power="0.90" Cadence="90"><textevent timeoffset="10" message="Hou vol"/></SteadyState>
    <IntervalsT Repeat="3" OnDuration="60" OffDuration="30" OnPower="1.2" OffPower="0.5"/>
    <FreeRide Duration="120" FlatRoad="1"/>
    <Cooldown Duration="300" PowerLow="0.30" PowerHigh="0.60"/>
  </workout></workout_file>`;
  const w = W.parseWorkout(zwo, 'test.zwo');
  assert.equal(w.name, 'Test & zo');
  assert.equal(w.blocks.length, 1 + 1 + 6 + 1 + 1);
  assert.equal(w.total, 300 + 600 + 270 + 120 + 300);
  assert.deepEqual([w.blocks.at(-1).a, w.blocks.at(-1).b], [0.6, 0.3], 'cooling-down loopt af');
  assert.equal(w.cues[0].t, 310); assert.equal(w.cues[0].text, 'Hou vol');
  assert.equal(W.blockName(w.blocks[2]), 'VO2max 1/3');
  assert.equal(w.blocks[1].cad, 90);
  // tijdlijn
  const p = W.at(w, 300 + 600 + 70);
  assert.equal(p.b.kind, 'off'); assert.equal(p.left, 20);
  assert.equal(W.targetW(w, w.blocks[0], 150, 200), Math.round(0.55 * 200));
  assert.equal(W.targetW(w, w.blocks[1], 0, 200, 0.05), Math.round(180 * 1.05));
  assert.equal(W.targetW(w, w.blocks[8], 10, 200), null, 'vrij rijden');
  assert.ok(W.at(w, 99999).done);
  // .erg in watt en .mrc in procent
  const erg = `[COURSE HEADER]\nVERSION = 2\nUNITS = ENGLISH\nDESCRIPTION = Mijn ERG\nMINUTES WATTS\n[END COURSE HEADER]\n[COURSE DATA]\n0.00\t100\n5.00\t150\n5.00\t250\n10.00\t250\n[END COURSE DATA]\n[COURSE TEXT]\n300\tGas erop\t5\n[END COURSE TEXT]`;
  const e = W.parseWorkout(erg, 'x.erg');
  assert.equal(e.unit, 'w'); assert.equal(e.name, 'Mijn ERG'); assert.equal(e.total, 600);
  assert.equal(W.targetW(e, e.blocks[1], 0, 300), 250, 'watt blijft watt');
  assert.equal(e.cues[0].text, 'Gas erop');
  const mrc = `[COURSE HEADER]\nMINUTES PERCENT\n[END COURSE HEADER]\n[COURSE DATA]\n0 50\n10 50\n10 100\n20 100\n[END COURSE DATA]`;
  const m = W.parseWorkout(mrc, 'y.mrc');
  assert.equal(m.unit, 'ftp'); assert.equal(W.targetW(m, m.blocks[1], 0, 240), 240);
  assert.throws(() => W.parseWorkout('hallo', 'z.txt'), /Onbekend/);
  assert.throws(() => W.parseWorkout('', 'z.fit'), /fit/);
  // NP/IF/TSS: een uur op FTP = 100 TSS
  const r = W.metrics(new Array(3600).fill(250), 250);
  assert.ok(Math.abs(r.tss - 100) < 0.01 && Math.abs(r.if - 1) < 1e-9);
  for (const b of W.BUILTIN) assert.ok(b.total > 0 && b.blocks.every((x) => x.label));
});

test('ERG: FTMS Set Target Power-opdracht', async () => {
  const { targetPowerCommand } = await import('../js/ble.js');
  assert.deepEqual([...targetPowerCommand(250)], [0x05, 250, 0]);
  assert.deepEqual([...targetPowerCommand(300)], [0x05, 0x2c, 0x01]);
});

test('Workout-game: finish na het laatste zware blok, snelheid volgt het doel, tijdsverschil bij de finish', async () => {
  const W = await import('../js/workout.js');
  const ss = W.BUILTIN.find((w) => w.id === 'b-ss');
  assert.equal(W.raceEnd(ss).t, 600 + 600 + 300 + 600 + 300 + 600, 'eind van het 3e sweet-spotblok');
  assert.equal(W.raceEnd(W.BUILTIN.find((w) => w.id === 'b-duur')).t, 300 + 2100, 'duurrit: begin cooling-down');
  const vo2 = W.BUILTIN.find((w) => w.id === 'b-vo2');
  assert.equal(W.raceEnd(vo2).t, 600 + 4 * 360 + 180, 'eind van het 5e interval');
  const flat = W.finish({ name: 'x', unit: 'w', blocks: [{ dur: 600, a: 150, b: 150 }], cues: [] });
  assert.equal(W.raceEnd(flat, 250).t, 600, 'niets zwaars en geen cooling-down: aan het eind');
  // snelheid: boven het doel levert niets op, eronder kost het
  const { Race } = await import('../js/game.js');
  const mk = (power) => {
    const r = new Race({ track: getTrack('polder'), laps: 999, seed: 1, room: null, isHost: true, ns: 'demo', mode: 'workout', timed: ss.total, wgame: true, wk: ss, wkFinish: W.raceEnd(ss).t,
      riders: [{ id: 'p0', name: 'A', color: '#fff', kind: 'me' }, { id: 'b0', name: 'B', color: '#000', kind: 'bot', skill: 0.5 }],
      profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power, cadence: 90 }), getSteer: () => 0, emit: () => {} });
    r.countdown = 0; r.update(0.04); r.time = 700; // in het eerste sweet-spotblok: doel 180 W
    for (let i = 0; i < 600; i++) r.update(0.05);
    return r.me.dist;
  };
  const on = mk(180), over = mk(300), under = mk(150);
  assert.ok(over < on * 1.03, 'veel harder trappen dan het doel helpt nauwelijks');
  assert.ok(under < on * 0.95, 'te weinig trappen kost snelheid');
  // finish: iedereen geklasseerd met een tijdsverschil
  const r = new Race({ track: getTrack('polder'), laps: 999, seed: 1, room: null, isHost: true, ns: 'demo', mode: 'workout', timed: ss.total, wgame: true, wk: ss, wkFinish: 100,
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: 'me' }, { id: 'b0', name: 'B', color: '#000', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 100, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  r.countdown = 0; r.update(0.04);
  r.me.dist = 1000; r.riders[1].dist = 980; r.time = 99.99; r.update(0.05);
  assert.ok(r.me.finished && r.riders[1].finished);
  assert.ok(r.me.finishTime < r.riders[1].finishTime);
  assert.equal(r.state, 'done');
  assert.ok(Math.abs(r.riders[1].finishTime - r.me.finishTime - 20 / (1000 / 100)) < 0.5, 'tijdsverschil = afstand / gemiddelde snelheid');
});

test('Muziek: energie volgt race en workout, elke baan heeft een thema', async () => {
  const { energy, THEMES } = await import('../js/music.js');
  for (const id of ['polder', 'vulkaan', 'kosmo', 'zen']) assert.ok(THEMES[id] && THEMES[id].progs.length >= 2, id);
  assert.ok(energy({ intensity: 0.3 }) < energy({ intensity: 0.9 }), 'harder trappen = meer energie');
  assert.ok(energy({ intensity: 0.5, zone: 'sprint' }) > energy({ intensity: 0.5 }), 'sprint geeft extra');
  assert.ok(energy({ intensity: 0.5, lastLap: true }) > energy({ intensity: 0.5 }), 'laatste ronde geeft extra');
  assert.ok(energy({ wkLevel: 0.5 }) < 0.3 && energy({ wkLevel: 1.15 }) > 1, 'workout: herstel rustig, interval vol');
  assert.equal(energy({ done: true, intensity: 1 }), 0.25, 'na afloop rustig');
});

test('telefoonstuur: stuur naar rechts draaien = positieve hoek, hoe de telefoon ook hangt', () => {
  // alpha telt tegen de klok in (van boven gezien); stuur naar rechts = met de klok mee = alpha omlaag.
  const turn = (beta, gamma, axis) => wrap(heading(axes(-10, beta, gamma)[axis]).deg - heading(axes(0, beta, gamma)[axis]).deg);
  for (const [beta, gamma, axis, what] of [[80, 0, 'z', 'rechtop'], [0, -90, 'z', 'liggend rechtop'], [60, -20, 'z', 'scheef'], [0, 0, 'y', 'plat']]) {
    assert.ok(Math.abs(turn(beta, gamma, axis) - 10) < 0.5, `${what}: ${turn(beta, gamma, axis).toFixed(2)}`);
  }
  assert.ok(heading(axes(0, 0, 0).z).flat < 0.01, 'plat: schermnormaal staat verticaal');
  assert.equal(wrap(190), -170); assert.equal(wrap(-190), 170);
});

test('Bluetooth: volledige UUID-teksten en leesbare foutmeldingen (Bluefy)', async () => {
  const { uuid16, errText } = await import('../js/ble.js');
  assert.equal(uuid16(0x1826), '00001826-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid16(0xfc82), '0000fc82-0000-1000-8000-00805f9b34fb');
  assert.equal(errText(new Error('kapot')), 'kapot');
  assert.equal(errText('GATT fout'), 'GATT fout');
  assert.equal(errText({ name: 'NetworkError' }), 'NetworkError');
  assert.equal(errText({ code: 19 }), 'foutcode 19');
  assert.equal(errText(undefined), 'onbekende fout');
});

test('Ploegen: geen kwak of power-ups tegen ploeggenoten, extra slipstream, ploegenklassement opgeteld', async () => {
  const { Race } = await import('../js/game.js');
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }, { id: 't1', name: 'Bliksem', color: '#22d3ff' }];
  const mk = (steer = 0) => new Race({ track: getTrack('polder'), laps: 1, seed: 2, room: null, isHost: true, ns: 'demo', teams,
    riders: [
      { id: 'p0', name: 'Ik', color: '#fff', kind: 'me', team: 't0', bib: 11 },
      { id: 'm1', name: 'Maat', color: '#aaa', kind: 'remote', team: 't0', bib: 12 },
      { id: 'r1', name: 'Rivaal', color: '#000', kind: 'remote', team: 't1', bib: 21 },
      { id: 'r2', name: 'Rivaal2', color: '#111', kind: 'remote', team: 't1', bib: 22 },
    ],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => steer, emit: () => {} });
  const g = mk();
  g.countdown = 0; g.update(0.04); g.time = 10;
  const [me, mate, r1, r2] = g.riders;
  assert.ok(g.mate(me, mate) && g.mate(me, 'm1') && !g.mate(me, r1) && !g.mate(me, me));
  // vuurpijl: ploeggenoot direct voor me wordt overgeslagen
  me.dist = 100; mate.dist = 110; r1.dist = 140; r2.dist = 50; g.rank();
  assert.equal(g.rivalAhead(me), r1);
  me.item = 'rocket'; g.useItem();
  assert.equal(g.rockets[0].to, 'r1');
  // punaises van een ploeggenoot raken me niet, die van een tegenstander wel
  g.hazards.push({ type: 'tacks', id: 'h1', d: me.dist + 0.5, x: me.x, owner: 'm1', age: 5, life: 20, hitBy: [] });
  me.fx.antilek = 0; me.fx.flat = 0;
  g._stepLocal(me, 200, 0, 0.05, false);
  assert.ok(!(me.fx.flat > 0), 'geen lek van punaises van een ploeggenoot');
  // kwak: naast een ploeggenoot sturen doet niets
  const k = mk(1);
  k.countdown = 0; k.update(0.04); k.time = 10;
  const [kme, kmate, kr1] = k.riders;
  kme.dist = 200; kme.x = 0; kmate.dist = 200.5; kmate.x = 0.2; kr1.dist = 400; k.rank();
  k._stepLocal(kme, 200, 1, 0.05, false);
  assert.ok(!(kmate.kwakSafe > 0), 'geen kwak tegen een ploeggenoot');
  kr1.dist = 200.5; kr1.x = 0.2; kmate.dist = 400; kme.kwakCd = 0;
  k._stepLocal(kme, 200, 1, 0.05, false);
  assert.ok(kr1.kwakSafe > 0, 'wel een kwak tegen een tegenstander');
  // slipstream achter een ploeggenoot
  kme.x = 0; kmate.dist = kme.dist + 4; kmate.x = 0; kr1.dist = 900;
  k._stepLocal(kme, 200, 0, 0.05, false);
  assert.ok(kme.draft && kme.draftTeam);
  // ploegenklassement: alle renners opgeteld; uitvaller = laatste + 30 s
  const t = mk();
  for (const [r, ft] of t.riders.map((r, i) => [r, [100, 130, 110, 115][i]])) { r.finished = true; r.finishTime = ft; }
  let st = t.teamStandings();
  assert.deepEqual(st.map((x) => [x.id, x.total, x.gap]), [['t0', 230, 0], ['t1', 225, -5]].sort((a, b) => a[1] - b[1]).map((x, i, arr) => [x[0], x[1], x[1] - arr[0][1]]));
  const gone = t.riders.pop(); gone.finished = false; (t.gone ||= []).push(gone); // Rivaal2 valt uit
  st = t.teamStandings();
  assert.equal(st.find((x) => x.id === 't1').total, 110 + 130 + 30);
  assert.equal(st[0].id, 't0');
});

test('Elleboogje: een bot-ploeggenoot in je wiel neemt over (een tegenstander niet), het gebaar gaat over het netwerk', async () => {
  const { Race } = await import('../js/game.js');
  const sent = [];
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }, { id: 't1', name: 'Bliksem', color: '#22d3ff' }];
  const g = new Race({ track: getTrack('polder'), laps: 2, seed: 4, room: { send: (m) => sent.push(m) }, isHost: true, ns: 'demo', teams,
    riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me', team: 't0', bib: 11 }, { id: 'b0', name: 'Maatje', color: '#aaa', kind: 'bot', skill: 0.5, team: 't0', bib: 12 },
      { id: 'b1', name: 'Rivaal', color: '#000', kind: 'bot', skill: 0.5, team: 't1', bib: 21 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  g.countdown = 0; g.update(0.04); g.time = 20;
  const [me, mate, riv] = g.riders;
  me.dist = 300; me.x = 0; me.v = 10; mate.dist = 295; mate.x = 0.05; mate.v = 10; riv.dist = 296; riv.x = -0.05;
  g.elbow();
  assert.ok(!(riv.ai.takeover > 0), 'een tegenstander neemt niet over');
  riv.dist = 900;
  assert.ok(me.elbow > 0 && sent.some((m) => m.t === 'elbow' && m.id === 'p0'));
  assert.ok(mate.ai.takeover > 0 && mate.ai.takeoverOf === 'p0', 'ploeggenoot komt over');
  g.elbow(); // nog bezig: niet opnieuw
  assert.equal(sent.filter((m) => m.t === 'elbow').length, 1);
  for (let i = 0; i < 25 * 6; i++) { g.update(0.04); me.v = Math.min(me.v, 9); }
  assert.ok(mate.dist > me.dist, `ploeggenoot is voorbij (${mate.dist.toFixed(1)} vs ${me.dist.toFixed(1)})`);
  // een elleboogje van een ander via het netwerk: gebaar zichtbaar
  riv.elbow = 0; g.onNet({ t: 'elbow', id: 'b1' });
  assert.ok(riv.elbow > 0);
});

test('Verschil met de leider in tijd: hoe lang geleden de kop van de race op jouw plek was', async () => {
  const { Race } = await import('../js/game.js');
  const g = new Race({ track: getTrack('polder'), laps: 1, seed: 5, room: null, isHost: true, ns: 'demo',
    riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'r1', name: 'Kop', color: '#000', kind: 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  g.countdown = 0; g.update(0.04);
  const [me, kop] = g.riders;
  // de kop rijdt 10 m/s, ik 10 m/s maar 50 m erachter: 5 s achterstand
  for (let i = 0; i < 200; i++) { g.time += 0.05; kop.dist = 100 + g.time * 10; me.dist = 50 + g.time * 10; g.update(0); }
  g.rank();
  assert.equal(g.order[0], kop);
  assert.ok(Math.abs(g.gapToLeader(me) - 5) < 0.2, `achterstand ${g.gapToLeader(me).toFixed(2)} s`);
  assert.equal(g.gapToLeader(kop), 0);
});

test('Ploegentijdrit: andere ploegen zijn spoken, eigen boxen per ploeg, alleen ploeg-power-ups, de laatste renner telt', async () => {
  const { Race } = await import('../js/game.js');
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }, { id: 't1', name: 'Bliksem', color: '#22d3ff' }];
  const mk = (items) => new Race({ track: getTrack('polder'), laps: 1, seed: 6, room: null, isHost: true, ns: 'demo', teams, ttt: { items },
    riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me', team: 't0', bib: 11 }, { id: 'm1', name: 'Maat', color: '#aaa', kind: 'remote', team: 't0', bib: 12 },
      { id: 'r1', name: 'Rivaal', color: '#000', kind: 'remote', team: 't1', bib: 21 }, { id: 'r2', name: 'Rivaal2', color: '#111', kind: 'remote', team: 't1', bib: 22 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const g = mk('team');
  assert.ok(g.ttt && !g.noItems && g.rubber === false);
  // startopstelling: elke ploeg in een eigen strook
  const [me, mate, r1, r2] = g.riders;
  assert.equal(me.x, mate.x); assert.notEqual(me.x, r1.x);
  g.countdown = 0; g.update(0.04); g.time = 10;
  // slipstream alleen achter een ploeggenoot; een tegenstander is een spook
  me.dist = 200; me.x = 0; r1.dist = 204; r1.x = 0; mate.dist = 600; r2.dist = 700;
  g._stepLocal(me, 200, 0, 0.05, false);
  assert.ok(!me.draft, 'geen slipstream achter een andere ploeg');
  mate.dist = 204.2; mate.x = 0;
  g._stepLocal(me, 200, 0, 0.05, false);
  assert.ok(me.draft && me.draftTeam);
  // boxen en blitzjes per ploeg
  const box = g.track.objects.find((o) => o.type === 'box');
  g._took(box, 5, r1);
  assert.ok(g.coolFor(r1)[box.id] > g.time && !(g.coolFor(me)[box.id] > g.time), 'een box van een andere ploeg blijft voor jou staan');
  // alleen ploeg-power-ups
  const got = new Set();
  for (let i = 0; i < 200; i++) { me.item = null; me.roulette = 0.001; g._stepLocal(me, 200, 0, 0.01, false); if (me.item) got.add(me.item); }
  assert.ok([...got].every((k) => ['turbo', 'magnet', 'scooter', 'bottle'].includes(k)), [...got].join(','));
  // ploegtijd = de laatste renner
  for (const [r, ft] of [[me, 100], [mate, 140], [r1, 120], [r2, 125]]) { r.finished = true; r.finishTime = ft; }
  const st = g.teamStandings();
  assert.deepEqual(st.map((t) => [t.id, t.total]), [['t1', 125], ['t0', 140]]);
  assert.ok(st.every((t) => t.done), 'iedereen binnen: geen voorlopige uitslag');
  // plakbidon in de tijdrit: geen jurystraf
  me.finished = false; me.pens = []; me.penalty = 0; me.item = 'bottle'; g.useItem();
  assert.ok(me.fx.tow > 0 && !me.pens.length && !(me.penalty > 0), 'geen jury in de ploegentijdrit');
  // zonder power-ups: geen boxen te pakken
  const n = mk('off');
  assert.ok(n.noItems);
});

test('Slipstream: vol voordeel tot 1 m achter het wiel, verder in de rij iets meer, de kop krijgt een beetje; scooter vóór de kop', async () => {
  const { Race } = await import('../js/game.js');
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }, { id: 't1', name: 'Bliksem', color: '#22d3ff' }];
  const g = new Race({ track: getTrack('polder'), laps: 1, seed: 7, room: null, isHost: true, ns: 'demo', teams, ttt: { items: 'team' },
    riders: [{ id: 'a', name: 'A', color: '#fff', kind: 'me', team: 't0' }, { id: 'b', name: 'B', color: '#aaa', kind: 'remote', team: 't0' },
      { id: 'c', name: 'C', color: '#888', kind: 'remote', team: 't0' }, { id: 'x', name: 'X', color: '#000', kind: 'remote', team: 't1' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  g.countdown = 0; g.update(0.04); g.time = 10;
  const [a, b, c, x] = g.riders; x.dist = 5000;
  const step = (r) => g._stepLocal(r, 200, 0, 0.0001, false);
  // a achter b: dicht op het wiel = vol, verder weg = minder
  c.dist = 9000; b.dist = 302.5; b.x = 0; a.dist = 300; a.x = 0; step(a);
  assert.ok(Math.abs(a.draftCut - 0.6) < 0.01, `vol (ploeggenoot 40%): ${a.draftCut}`);
  a.dist = 300 - 3.5; step(a);
  const mid = a.draftCut;
  assert.ok(mid > 0.6 && mid < 0.9, `half: ${mid}`);
  a.dist = 300 - 9; step(a);
  assert.ok(a.draftCut > mid, 'nog verder: nog minder');
  // a achter b die zelf in het wiel van c zit: 5% extra
  c.dist = 305; c.x = 0; b.draft = true; a.dist = 300; step(a);
  assert.ok(Math.abs(a.draftCut - 0.55) < 0.01, `derde in de rij: ${a.draftCut}`);
  // de kop (c) met b vlak achter zich: 2,5% minder
  b.dist = 302.4; step(c);
  assert.ok(Math.abs(c.draftCut - 0.975) < 0.001, `kop: ${c.draftCut}`);
  // scooter: de achterste (a) zet hem in, hij rijdt vóór de kop (c)
  a.dist = 300; b.dist = 302.5; c.dist = 305; [a, b, c].forEach((r) => { r.x = 0; });
  g.rank();
  a.item = 'scooter'; g.useItem(a);
  assert.equal(a.scooterFor, 'c');
  step(c);
  assert.ok(c.inScooter, 'de kop rijdt achter de scooter');
  step(b); step(a);
  assert.ok(b.scooterLine && a.scooterLine, 'de rij erachter heeft er ook wat aan');
  assert.ok(a.draftCut < 0.55, `achterste in de scooterrij: ${a.draftCut}`);
});

test('Individuele tijdrit: iedereen naast elkaar, anderen zijn spoken, eigen boxen, geen magneet, eigen PR', async () => {
  const { Race, raceKind } = await import('../js/game.js');
  const g = new Race({ track: getTrack('polder'), laps: 1, seed: 8, room: null, isHost: true, ns: 'demo', ttt: { items: 'team' },
    riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Bot', color: '#000', kind: 'bot', skill: 0.5 }, { id: 'b1', name: 'Bot2', color: '#111', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  assert.ok(g.ttt.solo && !g.teams);
  assert.equal(raceKind({ ttt: {} }), 'tt'); assert.equal(raceKind({ ttt: {}, teams: [{}] }), 'ttt'); assert.equal(raceKind({}), 'race');
  const [me, b0] = g.riders;
  assert.ok(g.riders.every((r) => r.dist === -3) && new Set(g.riders.map((r) => r.x)).size === 3, 'naast elkaar op de streep');
  g.countdown = 0; g.update(0.04); g.time = 10;
  me.dist = 300; me.x = 0; b0.dist = 302.4; b0.x = 0;
  g._stepLocal(me, 200, 0, 0.0001, false);
  assert.ok(!me.draft, 'geen slipstream achter een ander');
  const box = g.track.objects.find((o) => o.type === 'box');
  g._took(box, 5, b0);
  assert.ok(!(g.coolFor(me)[box.id] > g.time), 'een box van een ander blijft voor jou staan');
  const got = new Set();
  for (let i = 0; i < 200; i++) { me.item = null; me.roulette = 0.001; g._stepLocal(me, 200, 0, 0.01, false); if (me.item) got.add(me.item); }
  assert.ok(!got.has('magnet') && [...got].every((k) => ['turbo', 'scooter', 'bottle'].includes(k)), [...got].join(','));
  me.item = 'bottle'; me.pens = []; g.useItem();
  assert.ok(!me.pens.length, 'geen jury bij de plakbidon');
});

test('Botsing: ook voorwiel tegen achterwiel als je naar iemand toe stuurt; naast een ploeggenoot word je opzij geschoven', async () => {
  const { Race } = await import('../js/game.js');
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }, { id: 't1', name: 'Bliksem', color: '#22d3ff' }];
  const mk = (steer) => new Race({ track: getTrack('polder'), laps: 1, seed: 9, room: null, isHost: true, ns: 'demo', teams,
    riders: [{ id: 'a', name: 'A', color: '#fff', kind: 'me', team: 't0' }, { id: 'b', name: 'B', color: '#aaa', kind: 'remote', team: 't0' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => steer, emit: () => {} });
  // schuin achter een ploeggenoot, naar hem toe sturen, even hard: botsing
  let g = mk(1); g.countdown = 0; g.update(0.04); g.time = 10;
  let [a, b] = g.riders;
  a.dist = 300; a.x = 0; a.v = 10; b.dist = 301.2; b.x = 0.2; b.v = 10;
  g._stepLocal(a, 200, 1, 0.01, false);
  assert.ok(a.fx.bump > 0 && a.v <= 10, 'voorwiel tegen achterwiel = botsing');
  assert.ok(!(b.fx.bump > 0), 'de voorste merkt niets');
  // zonder naar hem toe te sturen: niets
  g = mk(0); g.countdown = 0; g.update(0.04); g.time = 10; [a, b] = g.riders;
  a.dist = 300; a.x = 0; a.v = 10; b.dist = 301.2; b.x = 0.2; b.v = 10;
  g._stepLocal(a, 200, 0, 0.01, false);
  assert.ok(!(a.fx.bump > 0));
  // naast elkaar door elkaar heen: rustig opzij
  a.dist = 300; b.dist = 300.2; a.x = 0; b.x = 0.05;
  g._stepLocal(a, 200, 0, 0.1, false);
  assert.ok(a.x < 0, `opzij geschoven: ${a.x}`);
  assert.ok(!(a.fx.bump > 0), 'zonder straf');
});

test('Botsing: stuur je je achterwiel in het voorwiel van een ploeggenoot, dan botst hij (jij niet)', async () => {
  const { Race } = await import('../js/game.js');
  const teams = [{ id: 't0', name: 'Neon', color: '#ff3fa4' }];
  const sent = [];
  const mk = (kind) => new Race({ track: getTrack('polder'), laps: 1, seed: 10, room: { send: (m) => sent.push(m) }, isHost: true, ns: 'demo', teams,
    riders: [{ id: 'a', name: 'A', color: '#fff', kind: 'me', team: 't0' }, { id: 'b', name: 'B', color: '#aaa', kind, skill: 0.5, team: 't0' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  // b (bot) zit links achter me met overlap; ik stuur naar links
  let g = mk('bot'); g.countdown = 0; g.update(0.04); g.time = 10;
  let [a, b] = g.riders;
  a.dist = 301.2; a.x = 0.1; a.v = 10; b.dist = 300; b.x = -0.1; b.v = 10;
  g._stepLocal(a, 200, -1, 0.01, false);
  assert.ok(b.fx.bump > 0 && !(a.fx.bump > 0), 'de ploeggenoot achter me botst, ik niet');
  // naar rechts sturen (van hem af): niets
  g = mk('bot'); g.countdown = 0; g.update(0.04); g.time = 10; [a, b] = g.riders;
  a.dist = 301.2; a.x = 0.1; b.dist = 300; b.x = -0.1;
  g._stepLocal(a, 200, 1, 0.01, false);
  assert.ok(!(b.fx.bump > 0));
  // een menselijke ploeggenoot: bericht naar zijn scherm, daar botst hij
  g = mk('remote'); g.countdown = 0; g.update(0.04); g.time = 10; [a, b] = g.riders;
  a.dist = 301.2; a.x = 0.1; b.dist = 300; b.x = -0.1;
  g._stepLocal(a, 200, -1, 0.01, false);
  const m = sent.find((x) => x.t === 'bump');
  assert.ok(m && m.to === 'b' && m.by === 'a');
  const other = new Race({ track: getTrack('polder'), laps: 1, seed: 10, room: null, isHost: false, ns: 'demo', teams,
    riders: [{ id: 'a', name: 'A', color: '#fff', kind: 'remote', team: 't0' }, { id: 'b', name: 'B', color: '#aaa', kind: 'me', team: 't0' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  other.countdown = 0; other.update(0.04); other.me.v = 10;
  other.onNet(m);
  assert.ok(other.me.fx.bump > 0);
});

test('Obstakels: op een verkeerseiland of wegwerkzaamheden rijden = berm, bots sturen eromheen, drempel geeft een tik', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder');
  assert.ok(tr.obstacles.some((o) => o.type === 'island') && tr.obstacles.filter((o) => o.type === 'works').length >= 2);
  // geen boxen of blitzjes op een obstakel
  for (const ob of tr.objects) assert.ok(!tr.obstacles.some((o) => o.type !== 'bump' && ob.d > o.at - 2 && ob.d < o.at + o.len + 2 && Math.abs(ob.x - o.x) < o.w), `object ${ob.type} op ${ob.d}`);
  const mk = (riders) => new Race({ track: tr, laps: 2, seed: 11, room: null, isHost: true, ns: 'demo', riders,
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const g = mk([{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Bot', color: '#000', kind: 'bot', skill: 0.6 }]);
  g.countdown = 0; g.update(0.04); g.time = 10;
  const [me, bot] = g.riders;
  const isl = tr.obstacles.find((o) => o.type === 'island');
  me.dist = isl.at + 10; me.x = isl.x; me.v = 9;
  g._stepLocal(me, 200, 0, 0.01, false);
  assert.ok(me.onObs && me.berm, 'op het eiland = berm');
  // drempel: tik op de trainer
  const bump = tr.obstacles.find((o) => o.type === 'bump');
  me.dist = bump.at - 0.5; me.x = 0; me.v = 9; me.bumpKick = 0;
  g._stepLocal(me, 200, 0, 0.1, false);
  assert.ok(me.bumpKick > 0);
  // bot door de chicane: (bijna) nooit op de wegwerkzaamheden
  const w0 = tr.obstacles.find((o) => o.type === 'works');
  me.dist = 99999; bot.dist = w0.at - 80; bot.x = w0.x; bot.v = 9;
  let on = 0, n = 0;
  while (bot.dist < w0.at + 160 && n < 4000) { g._bot(bot, 0.02); if (bot.onObs) on++; n++; }
  assert.ok(on < 10, `bot ${on} keer op een obstakel`);
});

test('Veldrit: kaart sluit, legs kruisen alleen via de brug, ondergrond remt, trap en balk remmen af, bots ontwijken', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('modder');
  assert.ok(tr.m7 && tr.n > 150);
  assert.ok(tr.segs[0].surf === 'asphalt' && tr.segs.slice(-6).every((s) => s.leg === 0), 'start op het rechte stuk');
  assert.ok(Math.max(...tr.segs.filter((s) => s.open).map((s) => s.y1)) > 3.6, 'brug hoog genoeg om onderdoor te kijken');
  const step = tr.step, S = tr.segs;
  for (let k = 0; k < tr.n; k++) { const a = S[k], b = S[(k + 1) % tr.n]; const ch = Math.hypot(b.wx - a.wx, b.wy - a.wy); assert.ok(ch < step + 0.05 && ch > step * 0.85, `gat bij ${k}`); } // in een krappe bocht is de koorde iets korter
  // Geen twee stukken parcours over elkaar, behalve onder de brug door
  for (let i = 0; i < tr.n; i++) for (let j = i + 6; j < tr.n; j++) {
    if (Math.abs(i - j) > tr.n - 6) continue;
    const a = S[i], b = S[j], gap = Math.hypot(a.wx - b.wx, a.wy - b.wy) - (a.wA + b.wA) * 4.5;
    if (a.open || b.open || Math.max(a.y1, b.y1) > 1) continue;
    assert.ok(gap > 1.5, `legs ${a.leg} en ${b.leg} te dicht (${gap.toFixed(1)} m)`);
  }
  for (const s of S) assert.ok(s.wA > 0.25 && s.wA < 0.9);
  assert.ok(new Set(S.map((s) => s.surf)).size >= 5);
  const mk = () => new Race({ track: tr, laps: 2, seed: 3, room: null, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Bot', color: '#000', kind: 'bot', skill: 0.6 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const g = mk(); g.countdown = 0; g.update(0.04); g.time = 10;
  const [me, bot] = g.riders;
  const ride = (surf) => { const s = S.find((x) => x.surf === surf && !x.puddle && !x.obs && !x.stairs && Math.abs(x.grade) < 0.5); me.dist = s.i * SEG; me.x = 0; me.v = 6; for (let i = 0; i < 20; i++) { g._stepLocal(me, 200, 0, 0.05, false); me.dist = s.i * SEG; me.x = 0; } return me.v; };
  const vA = ride('asphalt'), vS = ride('sand'), vG = ride('grass');
  assert.ok(vS < vG && vG < vA, `asfalt ${vA}, gras ${vG}, zand ${vS}`);
  const st = S.find((s) => s.stairs); me.dist = st.i * SEG; me.x = 0; me.v = 7; g._stepLocal(me, 300, 0, 0.05, false);
  assert.ok(me.v <= 2.5, 'trap: lopen');
  assert.ok(me.run, 'na de klap tegen de trap ren je verder');
  const pl = tr.obstacles.find((o) => o.type === 'plank');
  me.run = false; me.dist = pl.at - 0.3; me.x = 0; me.v = 8; g._stepLocal(me, 300, 0, 0.1, false);
  assert.ok(me.v < 3 && me.bumpKick > 0 && me.run, 'balk zonder te drukken: klap, daarna rennen');
  // springen: op tijd en snel genoeg = eroverheen zonder snelheidsverlies
  g.state = 'race'; me.run = false; me.hopT = 0; me.hopCd = 0; me.bumpKick = 0;
  me.dist = pl.at - 1.5; me.v = 7; g.hop();
  assert.ok(me.hopT > 0, 'springt');
  for (let i = 0; i < 10; i++) g._stepLocal(me, 300, 0, 0.03, false);
  assert.ok(me.dist > pl.at && me.v > 6 && !me.run, `sprong: v ${me.v.toFixed(1)}`);
  // een tweede en derde sprong moeten opnieuw beginnen (hopAge terug op 0), anders ziet de speler ze niet
  for (let n = 0; n < 3; n++) {
    me.hopT = 0; me.hopCd = 0; me.run = false; me.v = 7; me.hopAge = 0.45; me.dist = 10;
    g.hop();
    assert.ok(me.hopT > 0 && me.hopAge === 0 && me.hopCd > 0, `sprong ${n + 1}: hopAge ${me.hopAge}, hopCd ${me.hopCd}`);
  }
  // langzaam bij een balk = afstappen; daarna (voorbij de balk) weer opstappen met dezelfde knop
  me.hopT = 0; me.hopCd = 0; me.dist = pl.at - 5; me.v = 3; g.hop();
  assert.ok(me.run, 'afstappen');
  me.dist = pl.at + 1.5; me.hopCd = 0; g.hop(); assert.ok(!me.run, 'opstappen kan altijd (ook tussen de balken)');
  me.v = 3; g._stepLocal(me, 150, 0, 0.05, false); me.dist = pl.at + 3.9; g._stepLocal(me, 150, 0, 0.1, false);
  assert.ok(me.run, 'op de fiets tegen de tweede balk: klap en weer rennen'); me.run = true;
  { const open_ = S.find((x) => x.surf === 'grass' && !x.obs && !x.stairs && Math.abs(x.grade) < 0.5 && !g._cxAhead({ dist: x.i * SEG }).plank && g._cxAhead({ dist: x.i * SEG }).stairs == null);
    me.run = false; me.hopT = 0; me.hopCd = 0; me.dist = open_.i * SEG; me.v = 3; g.hop(); assert.ok(me.run, 'langzaam op een gewoon stuk: afstappen (hele parcours rennen kan)');
    me.hopCd = 0; g.hop(); me.v = 6; me.hopCd = 0; g.hop(); assert.ok(me.hopT > 0 && !me.run, 'snel op een gewoon stuk: springen'); me.hopT = 0; }
  const runV = (P, stairs) => { const s0 = S.find((x) => !!x.stairs === stairs && !x.obs && !x.puddle); me.run = true; me.hopT = 0; me.v = 2; for (let i = 0; i < 60; i++) { me.dist = s0.i * SEG + 1; g._stepLocal(me, P, 0, 0.05, false); } return me.v; };
  const r100 = runV(100, false), r250 = runV(250, false), rTrap = runV(250, true);
  assert.ok(r250 <= 2.79 && r250 > 2.7 && r100 < r250 * 0.6 && r100 > 0.5 && rTrap < r250, `rennen: 100 W ${r100.toFixed(2)}, 250 W ${r250.toFixed(2)}, trap ${rTrap.toFixed(2)}`);
  me.dist = pl.at + 4.5; me.hopCd = 0;
  if (!g._cxClear(me)) me.dist += 4; // dubbele balk: voorbij de tweede
  g.hop(); assert.ok(!me.run, 'weer opgestapt');
  me.run = false;
  me.dist = 99999;
  let on = 0;
  for (const o of tr.obstacles.filter((x) => x.block)) {
    bot.dist = o.at - 40; bot.x = o.x; bot.v = 7; let n = 0;
    while (bot.dist < o.at + o.len + 5 && n < 3000) { g._bot(bot, 0.02); if (bot.onObs) on++; n++; }
  }
  assert.ok(on < 15, `bot ${on} keer op een obstakel`);
});

test('Zwift-knop wakker houden: meet de slaaptijd, seintje 10 s eerder, stopt als het niet helpt', async () => {
  const { ZwiftPad } = await import('../js/ble.js');
  const pad = new ZwiftPad();
  pad._reconnect = () => {}; pad.onlost = () => {};
  pad.wake = { on: true, T: 0, bad: false };
  pad._wantConnected = true; pad.connected = true;
  const writes = []; pad._rx = { writeValueWithoutResponse: (m) => { writes.push(m); return Promise.resolve(); } };
  pad.lastPress = performance.now() - 120000; // 2 minuten niets gedrukt, dan valt hij in slaap
  pad._onDisconnect();
  assert.ok(Math.abs(pad.wake.T - 120000) < 1000, `T = ${pad.wake.T}`);
  pad.connected = true; const t0 = performance.now(); pad.lastPress = t0; pad._lastPing = 0;
  pad.keepAlive(t0 + 100000); assert.equal(writes.length, 0, 'nog geen seintje');
  pad.keepAlive(t0 + 111000); assert.equal(writes.length, 1, 'seintje ~10 s voor het inslapen');
  pad.keepAlive(t0 + 115000); assert.equal(writes.length, 1, 'niet meteen nog een');
  pad._onDisconnect(); // toch in slaap terwijl er net een seintje was
  assert.equal(pad.wake.bad, true);
});

test('Maanhoven: sneeuwnachtcross met de Kuil en een schuine kant waar je afglijdt', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('maanhoven'), S = tr.segs;
  assert.ok(tr.m7 && tr.length > 950 && tr.theme.snow);
  for (let i = 0; i < tr.n; i++) for (let j = i + 6; j < tr.n; j++) {
    if (Math.abs(i - j) > tr.n - 6) continue;
    const a = S[i], b = S[j]; if (a.open || b.open || Math.max(a.y1, b.y1) > 1) continue;
    assert.ok(Math.hypot(a.wx - b.wx, a.wy - b.wy) - (a.wA + b.wA) * 4.5 > 1.5, `legs ${a.leg} en ${b.leg} te dicht`);
  }
  assert.ok(Math.min(...S.map((s) => s.y1)) < -4, 'de Kuil gaat diep');
  const kz = tr.zones.find((z) => z.type === 'cobble'); assert.ok(kz && kz.name === 'Maankeien' && S[kz.start / SEG].cobble, 'kasseienstrook de Maankeien');
  assert.ok(!tr.objects.some((o) => tr.segAt(o.d).cobble), 'geen boxen of blitzjes op de keien');
  assert.ok(S.some((s) => s.stairs && s.y1 < -1), 'de trap uit de Kuil');
  const cs = S.find((s) => s.camber > 0.4);
  assert.ok(cs, 'schuine kant');
  const lo = tr.world(cs.i * SEG, 0.3).z, hi = tr.world(cs.i * SEG, -0.3).z;
  assert.ok(hi - lo > 0.4, 'de linkerkant ligt hoger');
  const g = new Race({ track: tr, laps: 2, seed: 5, room: null, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Bot', color: '#000', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  g.countdown = 0; g.update(0.04); g.time = 10;
  const [me, bot] = g.riders;
  me.dist = cs.i * SEG; me.x = 0; me.v = 6; for (let i = 0; i < 10; i++) { g._stepLocal(me, 200, 0, 0.05, false); me.dist = cs.i * SEG; }
  assert.ok(me.x > 0.1, `zonder tegensturen glijd je naar rechts (${me.x.toFixed(2)})`);
  me.x = 0; me.run = true; for (let i = 0; i < 10; i++) { g._stepLocal(me, 200, 0, 0.05, false); me.dist = cs.i * SEG; }
  assert.ok(Math.abs(me.x) < 0.05, 'rennend glijd je niet weg'); me.run = false;
  // een bot houdt de hoge kant aan en blijft op de baan
  me.dist = 99999; const c0 = S.findIndex((s) => s.camber > 0.05); bot.dist = c0 * SEG - 20; bot.x = 0; bot.v = 6;
  let berm = 0, n = 0; while (bot.dist < c0 * SEG + 50 && n < 4000) { g._bot(bot, 0.02); if (bot.berm) berm++; n++; }
  assert.ok(berm < 20, `bot ${berm} keer in de berm op de schuine kant`);
});

test('Veldrit: zonder sturen ga je in een bocht rechtdoor (ook langzaam en rennend), met sturen houd je de bocht', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('modder'), S = tr.segs;
  const wrapA = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const kap = (s) => wrapA(S[(s.i + 1) % tr.n].hd - s.hd) / tr.step;
  const k0 = S.findIndex((s, i) => i > 5 && kap(s) > 0.1); // begin van een krappe bocht rechtsaf
  const mk = () => new Race({ track: tr, laps: 2, seed: 3, room: null, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const ride = (v, run, steerFn) => {
    const g = mk(); g.countdown = 0; g.update(0.04); g.time = 10; const me = g.me;
    me.dist = (k0 - 1) * SEG; me.x = 0; me.cxd = 0; me.run = run;
    for (let i = 0; i < 400 && me.dist < (k0 + 3) * SEG; i++) { me.v = v; g._stepLocal(me, 200, steerFn(me), 0.02, false); me.v = v; }
    return me.x;
  };
  for (const [v, run] of [[7, false], [3, false], [2.5, true]]) {
    const x = ride(v, run, () => 0);
    assert.ok(x < -0.3, `v ${v}${run ? ' rennend' : ''}: niet sturen in een bocht rechtsaf = naar links (buiten), x ${x.toFixed(2)}`);
    const xs = ride(v, run, (me) => Math.max(-1, Math.min(1, (kap(tr.segAt(me.dist)) * me.v) / 1.6 - me.cxd * 2 - me.x * 2)));
    assert.ok(Math.abs(xs) < 0.3, `v ${v}: met sturen blijf je op de baan, x ${xs.toFixed(2)}`);
  }
});

// ---------- Pakket 1: trainer en invoer betrouwbaar ----------
const mockCp = () => ({
  listeners: [], writes: [], mode: 'ok',
  addEventListener(t, f) { this.listeners.push(f); },
  async writeValueWithResponse(d) {
    const b = d instanceof DataView ? new Uint8Array(d.buffer) : d;
    this.writes.push([...b]);
    if (this.mode === 'throw') throw new Error('GATT-fout');
    const code = this.mode === 'deny' ? 5 : this.mode === 'fail' ? 4 : 1;
    setTimeout(() => { const dv = new DataView(new Uint8Array([0x80, b[0], code]).buffer); this.listeners.forEach((f) => f({ target: { value: dv } })); }, 3);
  },
});
const mkTrainer = async (Trainer, mode = 'ok') => {
  const t = new Trainer(), cp = mockCp(); cp.mode = mode;
  t.connected = true; t._cp = cp; cp.addEventListener('characteristicvaluechanged', t._onCp); t._indicate = true;
  await t._takeControl();
  return { t, cp };
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('Trainer: bediening pas "aan" na bevestiging; weigering zichtbaar (bv. andere app)', async () => {
  const { Trainer } = await import('../js/ble.js');
  const ok = await mkTrainer(Trainer);
  assert.equal(ok.t.ctl, 'ok'); assert.equal(ok.t.canControl, true);
  const no = await mkTrainer(Trainer, 'deny');
  assert.equal(no.t.ctl, 'denied'); assert.equal(no.t.canControl, false);
  const dead = await mkTrainer(Trainer, 'throw');
  assert.equal(dead.t.ctl, 'error');
});

test('Trainer: mislukte helling wordt opnieuw gestuurd (niet overgeslagen); gelukte niet dubbel', async () => {
  const { Trainer } = await import('../js/ble.js');
  const { t, cp } = await mkTrainer(Trainer);
  t.setGrade(5); await pause(40);
  assert.deepEqual(t._applied, { kind: 'grade', v: 5 });
  const n = cp.writes.length; t.setGrade(5); await pause(300); assert.equal(cp.writes.length, n, 'dezelfde helling niet opnieuw');
  cp.mode = 'fail'; t.setGrade(6); await pause(300);
  assert.deepEqual(t._applied, { kind: 'grade', v: 5 }, 'mislukt = nog niet toegepast');
  cp.mode = 'ok'; await pause(1300);
  assert.deepEqual(t._applied, { kind: 'grade', v: 6 }, 'na de pauze opnieuw geprobeerd en gelukt');
  t.setTargetPower(250); await pause(40);
  assert.deepEqual(t._applied, { kind: 'erg', v: 250 });
  t.release(); await pause(40);
  assert.deepEqual(t._applied, { kind: 'grade', v: 0 }, 'pauze: weerstand vrij, ook na ERG');
  clearTimeout(t._pt);
});

test('Invoer: na traineruitval 0 W (geen toetsenbordwatts in een echte rit); verouderde meetwaarde = 0', async () => {
  const { readPower } = await import('../js/power.js');
  const demo = () => ({ power: 517, cadence: 95 });
  const now = 100000;
  assert.equal(readPower({ trainer: { connected: false }, realRide: true, demo, now }).power, 0);
  assert.equal(readPower({ trainer: { connected: false }, realRide: false, demo, now }).power, 517);
  const tr = { connected: true, power: 250, cadence: 90, powerAt: now - 500, cadenceAt: now - 5000 };
  const r = readPower({ trainer: tr, realRide: true, demo, now });
  assert.equal(r.power, 250); assert.equal(r.cadence, 0, 'cadans ouder dan 3 s telt niet');
  assert.equal(readPower({ trainer: { ...tr, powerAt: now - 4000 }, demo, now }).power, 0, 'verbonden maar geen data = 0 W');
});

test('Te korte Bluetooth-pakketjes geven geen crash', async () => {
  const { parseIndoorBikeData, parseCyclingPower, parseHeartRate } = await import('../js/ble.js');
  assert.deepEqual(parseIndoorBikeData(dv([0x44])), {});
  assert.deepEqual(parseIndoorBikeData(dv([0x44, 0x00, 0x10])), {}); // snelheid past niet meer
  assert.equal(parseIndoorBikeData(dv([0x44, 0x00, 0x10, 0x0e, 0xb4])).speedKmh, 36); // cadans/vermogen ontbreken
  assert.deepEqual(parseCyclingPower(dv([0x00, 0x00])), {});
  assert.equal(parseHeartRate(dv([0x01, 0x50])), 0);
});

test('Trainergevoel 0% = vlak, ook met berm en effecten; altijd binnen de grenzen', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder');
  const mk = (feel) => new Race({ track: tr, laps: 1, seed: 1, room: null, isHost: true, ns: 'real', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: false, trainerFeel: feel }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  for (const [feel, expectMax] of [[0, 0], [100, 18]]) {
    const g = mk(feel); g.countdown = 0; g.update(0.04); g.time = 10;
    const flat = g.track.segs.findIndex((s) => Math.abs(s.grade) < 0.1 && !s.cobble);
    g.me.dist = flat * SEG; g.me.x = 1.3; g.me.v = 8; g.me.fx.slow = 2; g.me.bumpKick = 0.4; // berm + lijm + drempel
    g.update(0.05);
    assert.ok(g.trainerGrade >= -8 && g.trainerGrade <= expectMax, `gevoel ${feel}%: ${g.trainerGrade}`);
    if (feel === 0) assert.equal(g.trainerGrade, 0);
  }
});

test('Geen code achter een //-commentaar (dat ging drie keer mis)', () => {
  const files = fs.readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f);
  const bad = [];
  for (const f of files) fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const m = /(^|[^:'"`\\/])\/\/(.*)$/.exec(line); // geen https:// of strings
    if (!m) return;
    const c = m[2];
    // code-achtig: een toewijzing aan een veld (r.hopAge = 0;) of objectvelden met operatoren (green: !o.ghost && …, polka:)
    if (/[\w$]+\.[\w$.]+\s*(=|\+=|-=)\s*[^=\s][^;]*;/.test(c) || /\b\w+: [^,]*(===|!==|&&|\|\|)[^,]*,\s*\w+:/.test(c)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
  });
  assert.deepEqual(bad, []);
});

// ---------- Pakket 2: wedstrijdklok en finish ----------
test('Klok: een hapering wordt in een kamer ingehaald (niet weggegooid); solo is een lang gat een pauze', async () => {
  const { simBudget } = await import('../js/clock.js');
  assert.equal(simBudget(1.5, true), 1.5);
  assert.equal(simBudget(0.016, false), 0.016);
  assert.equal(simBudget(5, false), 0);
  assert.equal(simBudget(-1, true), 0);
});

test('WB-124: op een telefoon rechtop wacht de race (aftellen en klok) tot het scherm liggend staat', async () => {
  const { Race } = await import('../js/game.js');
  const { simBudget, screenHold } = await import('../js/clock.js');
  assert.equal(screenHold({ portrait: true, zen: false, inRoom: false }), true);
  assert.equal(screenHold({ portrait: false, zen: false, inRoom: false }), false);
  // Zen kan rechtop; in een kamer loopt de gedeelde klok door
  assert.equal(screenHold({ portrait: true, zen: true, inRoom: false }), false);
  assert.equal(screenHold({ portrait: true, zen: false, inRoom: true }), false);
  const g = new Race({ track: getTrack('modder'), laps: 1, seed: 2, room: null, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const ride = (secs, portrait) => {
    for (let w = 0; w < secs; w += 0.016) {
      let dt = simBudget(0.016, false, screenHold({ portrait, zen: false, inRoom: false }));
      while (dt > 0.0001) { const st = Math.min(dt, 0.04); g.update(st); dt -= st; }
    }
  };
  ride(10, true);
  assert.equal(g.state, 'countdown');
  assert.equal(g.countdown, 5);
  ride(7, false);
  assert.equal(g.state, 'race');
  const t = g.time, d = g.me.dist;
  ride(5, true);
  assert.equal(g.time, t);
  assert.equal(g.me.dist, d);
});

test('Een haperende browser verandert de winnaar niet (zelfde benen = zelfde finishtijd)', async () => {
  const { Race } = await import('../js/game.js');
  const { simBudget } = await import('../js/clock.js');
  const tr = getTrack('modder');
  const run = (stall, budget) => {
    const g = new Race({ track: tr, laps: 1, seed: 2, room: null, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }],
      profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
    let wall = 0;
    while (!g.me.finished && wall < 600) {
      const raw = stall && Math.floor(wall / 3) !== Math.floor((wall + 0.016) / 3) ? 1.5 : 0.016; // elke 3 s een hapering van 1,5 s
      wall += raw;
      let dt = budget(raw);
      while (dt > 0.0001) { const st = Math.min(dt, 0.04); g.update(st); dt -= st; }
    }
    return g.me.finishTime;
  };
  const smooth = run(false, (r) => simBudget(r, true)), stalled = run(true, (r) => simBudget(r, true));
  assert.ok(Math.abs(smooth - stalled) < 0.5, `vloeiend ${smooth.toFixed(2)} s, haperend ${stalled.toFixed(2)} s`);
  const oldWay = run(true, (r) => Math.min(0.25, r)); // zo ging het: tijd weg = snellere finishtijd
  assert.ok(oldWay < smooth - 10, 'de oude manier gaf de haperaar een betere tijd');
});

test('Gedeelde klok: client zet het aftellen gelijk met de host; finishtijd in de tijd van de host', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder');
  const sent = [];
  const c = new Race({ track: tr, laps: 1, seed: 1, room: { send: (m) => sent.push(m) }, isHost: false, ns: 'demo', riders: [{ id: 'p1', name: 'Ik', color: '#fff', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  c.update(0.01);
  const q = sent.find((m) => m.t === 'tq'); assert.ok(q, 'client vraagt de klok');
  // host begon 0,4 s eerder: zijn wedstrijdtijd is -4,6 terwijl de mijne -4,99 is; rondreis 0,1 s
  c.onNet({ t: 'ta', to: 'p1', c: performance.now() - 100, ht: -4.6 });
  assert.ok(Math.abs(c.countdown - 4.55) < 0.05, `aftellen gelijkgezet: ${c.countdown.toFixed(3)}`);
  // tijdens de race: host 0,3 s voor; ik finish → finishtijd in host-tijd
  c.state = 'race'; c.countdown = 0; c.time = 100; c.sync.n = 0; c.sync.rtt = Infinity;
  c.onNet({ t: 'ta', to: 'p1', c: performance.now(), ht: 100.3 });
  assert.ok(Math.abs(c.tOff - 0.3) < 0.02, `offset ${c.tOff}`);
  const me = c.me; me.dist = c.finishAt - 0.01; me.v = 10;
  c._stepLocal(me, 200, 0, 0.05, false);
  assert.ok(me.finished && Math.abs(me.finishTime - (c.time + 0.3)) < 0.1, `finishtijd ${me.finishTime} bij tijd ${c.time}`);
  // de host beantwoordt klokvragen met zijn wedstrijdtijd
  const hs = []; const h = new Race({ track: tr, laps: 1, seed: 1, room: { send: (m) => hs.push(m) }, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Host', color: '#000', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 0, cadence: 0 }), getSteer: () => 0, emit: () => {} });
  h.onNet({ t: 'tq', id: 'p1', c: 123 });
  assert.deepEqual(hs.find((m) => m.t === 'ta'), { t: 'ta', to: 'p1', c: 123, ht: -5 });
});

// ---------- Pakket 3: multiplayer opruimen ----------
test('Netwerk: alleen namens jezelf, eindige getallen, grenzen en tempo', async () => {
  const { checkMsg, RateLimit } = await import('../js/netmsg.js');
  assert.equal(checkMsg({ t: 'fin', id: 'p1', time: 300 }, 'p1'), true);
  assert.equal(checkMsg({ t: 'fin', id: 'p0', time: 300 }, 'p1'), false, 'namens een ander');
  assert.equal(checkMsg({ t: 'fin', id: 'p1', time: -5 }, 'p1'), false, 'negatieve finishtijd');
  assert.equal(checkMsg({ t: 'fin', id: 'p1', time: NaN }, 'p1'), false);
  assert.equal(checkMsg({ t: 'st', a: [['p1', 100, 0.2, 9, 200, 0, 3, 90]] }, 'p1'), true);
  assert.equal(checkMsg({ t: 'st', a: [['p1', 10040, 99, 1000, 99999, 0, 0, 0]] }, 'p1'), false, 'vervalste stand (x 99, v 1000, 99999 W)');
  assert.equal(checkMsg({ t: 'st', a: [['p0', 100, 0, 9, 200, 0, 0, 0]] }, 'p1'), false, 'stand van een ander');
  assert.equal(checkMsg({ t: 'bump', by: 'p0', to: 'p2' }, 'p1'), false);
  assert.equal(checkMsg({ t: 'onbekend' }, 'p1'), false);
  assert.equal(checkMsg(null, 'p1'), false);
  assert.equal(checkMsg({ t: 'pick', o: 3, c: 5, st: 0 }, 'p1'), true);
  assert.equal(checkMsg({ t: 'pick', o: 1e9, c: 5, st: 0 }, 'p1'), false);
  const lim = new RateLimit(); let ok = 0;
  for (let i = 0; i < 20; i++) if (checkMsg({ t: 'fin', id: 'p1', time: 300 }, 'p1', lim, 1000)) ok++;
  assert.equal(ok, 4, 'hooguit 4 per seconde');
  assert.equal(checkMsg({ t: 'fin', id: 'p1', time: 300 }, 'p1', lim, 2500), true, 'na een seconde weer ruimte');
});

test('Kamer: dubbele hello telt niet als nieuwe speler; host stuurt alleen geldige berichten door', async () => {
  globalThis.location ??= { search: '' }; globalThis.window ??= globalThis; // net.js leest de adresbalk
  const { Room } = await import('../js/net.js');
  const room = new Room('ABCD', true, { name: 'Host', color: '#fff', ftp: 200, kg: 75, lvl: 1 });
  const out = [], got = [];
  room.t = { mesh: false, send: (to, m) => out.push([to, m]), close() {} };
  room.onGame = (m) => got.push(m); room.onRoster = () => {};
  room._recv('c1', { t: 'hello', name: 'Gast', color: '#000' });
  room._recv('c1', { t: 'hello', name: 'Gast', color: '#000' });
  assert.equal(room.players.length, 2, 'één gast, niet twee');
  room._recv('c1', { t: 'fin', id: 'p0', time: 1 }); // doet alsof hij de host is
  room._recv('c1', { t: 'fin', id: 'p1', time: 200 });
  assert.equal(got.length, 1); assert.equal(got[0].id, 'p1'); assert.equal(got[0].from, 'p1');
  room.close();
});

test('Boxen: de host geeft een box die twee spelers bijna tegelijk pakken aan de eerste', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder'), sent = [];
  const h = new Race({ track: tr, laps: 1, seed: 1, room: { send: (m) => sent.push(m) }, isHost: true, ns: 'demo', riders: [{ id: 'p0', name: 'Host', color: '#000', kind: 'me' }, { id: 'p1', name: 'A', color: '#f00', kind: 'remote' }, { id: 'p2', name: 'B', color: '#0f0', kind: 'remote' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 0, cadence: 0 }), getSteer: () => 0, emit: () => {} });
  h.time = 50;
  h.onNet({ t: 'pick', o: 4, c: 5, st: 0, from: 'p1' });
  h.time = 50.2;
  h.onNet({ t: 'pick', o: 4, c: 5, st: 0, from: 'p2' });
  assert.deepEqual(sent.filter((m) => m.t === 'nopick'), [{ t: 'nopick', to: 'p2', o: 4, st: 0 }]);
  h.time = 52; h.onNet({ t: 'pick', o: 4, c: 5, st: 0, from: 'p2' }); // veel later: geen conflict
  assert.equal(sent.filter((m) => m.t === 'nopick').length, 1);
  // de client die de box niet kreeg, laat zijn roulette vallen
  const c = new Race({ track: tr, laps: 1, seed: 1, room: { send() {} }, isHost: false, ns: 'demo', riders: [{ id: 'p2', name: 'B', color: '#0f0', kind: 'me' }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 0, cadence: 0 }), getSteer: () => 0, emit: () => {} });
  c.me.roulette = 1.3; c.onNet({ t: 'nopick', to: 'p2', o: 4, st: 0 });
  assert.equal(c.me.roulette, 0);
});

test('Veldritcamera: op een recht stuk zwiept het beeld niet bij een klein stuurtje, in een haarspeld draait hij volledig mee', async () => {
  const { buildCx, SNOW_DEF } = await import('../js/cx.js');
  const { bend7, swing7 } = await import('../js/floor7.js');
  const t = buildCx(SNOW_DEF);
  const ks = Array.from({ length: Math.floor(t.length / 5) }, (_, i) => ({ d: i * 5, k: bend7(t, i * 5) }));
  const straight = ks.find((e) => e.k === 0), hairpin = ks.find((e) => e.k > 0.15);
  assert.ok(straight && hairpin, 'recht stuk en haarspeld gevonden');
  // Zelfde rekensom als de camera: stuurtje van 0,5 gedurende 0,3 s bij 8 m/s, grootste uitslag van de camera.
  const swing = (k) => {
    const sw = swing7(k); let lv = 0, yaw = 0, max = 0;
    for (let i = 0; i < 120; i++) {
      const dt = 1 / 60, st = i < 18 ? 0.5 : 0;
      lv += (st * 1.15 * 4.5 - lv) * Math.min(1, dt * 6);
      yaw += (Math.atan2(lv, 8) * sw.lat - yaw) * Math.min(1, dt * sw.rate);
      max = Math.max(max, Math.abs(yaw));
    }
    return (max * 180) / Math.PI;
  };
  assert.ok(swing(straight.k) < 2.5, `recht stuk: ${swing(straight.k).toFixed(1)}°`);
  assert.equal(swing7(hairpin.k).lat, 1);
  assert.equal(swing7(hairpin.k).rate, 10);
  assert.ok(swing(hairpin.k) > 3 * swing(straight.k));
});

test('Veldrit deelt nooit een scooter uit; de slipstream-vlag staat ook achter de scooter', async () => {
  const { Race } = await import('../js/game.js');
  const { fxMask } = await import('../js/physics.js');
  assert.ok(fxMask({ fx: {}, inScooter: true }) & 64);
  assert.ok(!(fxMask({ fx: {}, draft: false }) & 64));
  const src = (await import('node:fs')).readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  assert.match(src, /cx && \(k === 'bottle' \|\| k === 'scooter'\)/);
  assert.match(src, /scooter: cx \? 0/);
  assert.ok(Race);
});

test('Veldrit: lichtere jurystraffen dan op de weg', async () => {
  const { JURY, JURY_CX } = await import('../js/game.js');
  assert.ok(JURY_CX.dirty[1] < JURY.dirty[1] && JURY_CX.kwak[1] < JURY.kwak[1]);
  assert.ok(JURY_CX.dirty[0] < JURY.dirty[0]);
  for (const k of Object.keys(JURY)) assert.ok(JURY_CX[k][1] > 0 && JURY_CX[k][1] <= 10);
});

const soloRace = async (extra = {}) => {
  const { Race } = await import('../js/game.js');
  const riders = [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, ...[0, 1, 2].map((i) => ({ id: 'b' + i, name: 'Bot' + i, color: '#000', kind: 'bot', skill: 0.2 * i }))];
  const ev = [];
  const race = new Race({ track: getTrack('polder'), laps: 1, seed: 5, riders, room: null, isHost: true, ns: 'demo',
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 600, cadence: 90 }), getSteer: () => 0, emit: (t) => ev.push(t), ...extra });
  for (let i = 0; i < 25 * 3600 && race.state !== 'done'; i++) race.update(0.04);
  return { race, ev };
};

test('Solo tegen bots: "Uitslag nu" laat alle bots meteen echt uitrijden', async () => {
  const { race, ev } = await soloRace();
  assert.equal(race.state, 'done');
  assert.ok(race.riders.some((r) => !r.finished), 'er rijden nog bots als ik binnen ben');
  const myTime = race.me.finishTime, n = ev.length;
  assert.equal(race.finishBots(), true);
  assert.ok(race.riders.every((r) => r.finished || r.dnf), 'iedereen binnen');
  assert.ok(race.riders.filter((r) => r !== race.me).every((r) => r.finishTime > 0 && r.finishTime < 3600));
  assert.equal(race.me.finishTime, myTime, 'mijn tijd verandert niet');
  assert.equal(ev.length, n, 'geen geluiden of meldingen tijdens het doorspoelen');
});

test('Jury uit: kwakken kost geen tijd', async () => {
  const { race } = await soloRace({ jury: false });
  for (let i = 0; i < 200; i++) race._jury(race.riders[1], 'dirty');
  assert.equal(race.riders[1].penalty || 0, 0);
  const { race: on } = await soloRace();
  for (let i = 0; i < 200; i++) on._jury(on.riders[1], 'dirty');
  assert.ok(on.riders[1].penalty > 0, 'met jury wel');
});

test('Cross in het Bos: pontons over de Bosbaan en onder de brug door, geen decor in het water', async () => {
  const { buildCx, BOS_DEF, SURF } = await import('../js/cx.js');
  const t = buildCx(BOS_DEF);
  assert.ok(t.length > 1000 && t.length < 1400, `ronde ${t.length} m`);
  assert.ok(SURF.ponton && t.segs.filter((s) => s.surf === 'ponton').length > 20);
  const pon = t.segs.filter((s) => s.surf === 'ponton'), brug = t.segs.filter((s) => s.open);
  assert.ok(brug.some((b) => pon.some((p) => Math.hypot(p.wx - b.wx, p.wy - b.wy) < 4) && b.y1 > 4), 'de brug ligt hoog boven de pontons');
  assert.ok(brug.some((b) => b.pillar === false), 'geen pilaar op het pontonpad');
  const [x0, y0, x1, y1] = t.water[0], inW = (f) => f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1;
  assert.ok(t.free.filter(inW).every((f) => ['boat', 'pont', 'rondvaart', 'waterfiets'].includes(f.k)), 'alleen boten op het water');
  for (const k of ['pont', 'rondvaart', 'waterfiets', 'molen', 'struis', 'ei', 'wallen', 'dam']) assert.ok(t.free.some((f) => f.k === k), `decor ${k}`);
  assert.ok(t.obstacles.filter((o) => o.type === 'toerist').length >= 4 && t.obstacles.filter((o) => o.type === 'toerist').every((o) => o.block), 'toeristen versperren het pad');
  assert.ok(t.segs.some((sg) => sg.camber > 0.3), 'een schuine kant');
  for (const k of ['paal', 'goat', 'goat2', 'grachten', 'tower', 'patat', 'blossom']) assert.ok(t.free.some((f) => f.k === k), `decor ${k}`);
  assert.ok(t.zones.some((z) => z.name === 'Hazenheuvel') && t.cobbles.some((c) => c.name === 'Grachtenklinkers'));
});

test('Tramspoor: bijna evenwijdig; rechtdoor of er langs glijden = vast in de groef, stevig kruisen of springen gaat goed', async () => {
  const { Race } = await import('../js/game.js');
  const { buildCx, BOS_DEF, RAIL_ANGLE } = await import('../js/cx.js');
  const tr = buildCx(BOS_DEF), rails = tr.obstacles.filter((o) => o.type === 'rail');
  assert.equal(rails.length, 2);
  const ang = Math.abs(Math.atan(rails[0].k * 4.5));
  assert.ok(ang > 0.1 && ang < RAIL_ANGLE, `bijna evenwijdig (${((ang * 180) / Math.PI).toFixed(1)}°), rechtdoor is dus te schuin`);
  // de tram staat op het verlengde van het spoor, naast het pad
  const tm = tr.trams[0], r0 = rails[0], lat = (dd) => (r0.x0 + r0.k * (dd - r0.at) + rails[1].x0 + rails[1].k * (dd - r0.at)) / 2;
  assert.ok(Math.abs(lat(tm.d0) - tm.x0) < 0.01 && Math.abs(lat(tm.d1) - tm.x1) < 0.01, 'tram op de rails');
  for (const [dd, x] of [[tm.d0, tm.x0], [tm.d1, tm.x1]]) assert.ok(Math.abs(x) - 1.2 / 4.5 > tr.wAt(dd) + 0.1, 'tram naast het pad');
  const ride = (v, plan) => {
    const race = new Race({ track: tr, laps: 3, seed: 1, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }], room: null, isHost: true, ns: 'demo',
      profile: { ftp: 250, fair: true, weight: 75, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power: 0, cadence: 90 }), getSteer: () => race._st || 0, emit: () => {} });
    race.state = 'race'; race.time = 10;
    const me = race.me; me.dist = r0.at - 2; me.x = 0; me.v = v; me.cxd = 0;
    let crashed = false;
    for (let t = 0; t < 8 && me.dist < r0.at + r0.len; t += 0.02) {
      race._st = 0; plan(me, race);
      const wasRun = me.run; race.update(0.02); me.v = v; me.run = false; me.cxd = 0;
      if (!wasRun && me.fx.spin > 0) { crashed = true; break; }
    }
    return crashed;
  };
  assert.equal(ride(6, () => {}), true, 'rechtdoor: vast in de groef');
  assert.equal(ride(6, (me, race) => { if (me.x < 0.85) race._st = 0.5; }), false, 'stevig naar de overkant sturen: goed');
  assert.equal(ride(6, (me, race) => { if (me.x > -0.35) race._st = -0.12; }), true, 'zachtjes met het spoor mee: vast');
  assert.equal(ride(6, (me, race) => { for (const o of rails) { const s = me.dist - o.at, d = (o.x0 + o.k * s - me.x) / -o.k; if (d > 0 && d < 1.4) race.hop(); } }), false, 'springen: goed');
});

test("Sprong over 't Ij: gat in de brug; vanaf de schans met vaart eroverheen, anders een knal", async () => {
  const { Race } = await import('../js/game.js');
  const { buildCx, BOS_DEF, AIR_KICK } = await import('../js/cx.js');
  const tr = buildCx(BOS_DEF), g = tr.gaps[0];
  assert.ok(g && g.len >= 4, 'er zit een gat in de brug');
  assert.ok(tr.segAt(g.at + 1).open && tr.segAt(g.at + 1).gap && tr.segAt(g.at - 1).kick, 'gat midden op de brug, schans ervoor');
  const ride = (v, plan) => {
    const race = new Race({ track: tr, laps: 3, seed: 1, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }], room: null, isHost: true, ns: 'demo',
      profile: { ftp: 250, fair: true, weight: 75, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power: 0, cadence: 90 }), getSteer: () => 0, emit: () => {} });
    race.state = 'race'; race.time = 10;
    const me = race.me; me.dist = g.at - 8; me.x = 0; me.v = v;
    for (let t = 0; t < 3 && me.dist < g.at + g.len + 2; t += 0.02) {
      plan(me, race); race.update(0.02);
      if (me.fx.spin > 0) return 'knal';
      me.v = v;
    }
    return 'gehaald';
  };
  const jumpAt = (m) => (me, race) => { if (g.at - me.dist <= m) race.hop(); };
  assert.equal(ride(8, () => {}), 'knal', 'niet springen');
  assert.equal(ride(4.5, jumpAt(0.6)), 'knal', 'te langzaam');
  assert.equal(ride(7, jumpAt(0.6)), 'gehaald', 'met vaart vanaf de schans');
  assert.equal(ride(7, jumpAt(5)), 'knal', 'te vroeg (nog niet op de schans): te kort');
  assert.ok(AIR_KICK > 1.5 * 0.45, 'vanaf de schans ben je langer in de lucht');
});

test('Hapering op de veldrit: tijdens het inhalen stuurt de game voor je (niet de berm in, geen klap)', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('bos');
  const mk = () => { const race = new Race({ track: tr, laps: 3, seed: 1, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }], room: null, isHost: true, ns: 'demo',
    profile: { ftp: 250, fair: true, weight: 75, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 250, cadence: 90 }), getSteer: () => 0, emit: () => {} }); race.state = 'race'; race.time = 10; return race; };
  // een bocht: het eerste segment met flinke kromming
  const bend = tr.segs.find((s) => Math.abs(s.curve) > 1.5 && !s.open && s.y1 === 0);
  const run = (catchup) => { const race = mk(), me = race.me; me.dist = bend.i * 5 - 6; me.x = 0; me.v = 6; race.catchup = catchup; for (let i = 0; i < 40; i++) race.update(0.04); return me; };
  assert.ok(Math.abs(run(false).x) > 0.5, 'gewoon niet sturen in de bocht: je gaat rechtdoor (zo hoort het)');
  assert.ok(Math.abs(run(true).x) < 0.35, 'tijdens het inhalen van een hapering: netjes op het pad');
  // een balk tijdens het inhalen: geen klap
  const race = mk(), me = race.me, plank = tr.obstacles.find((o) => o.type === 'plank');
  me.dist = plank.at - 3; me.v = 6; race.catchup = true; for (let i = 0; i < 30; i++) race.update(0.04);
  assert.ok(!(me.fx.spin > 0) && !me.run, 'geen klap tegen de balk tijdens het inhalen');
});

test('Opslaan: tijdens het rijden niets wegschrijven (geeft haperingen), pas daarna in één keer', async () => {
  const st = await import('../js/storage.js');
  const { Race } = await import('../js/game.js');
  const writes = []; const orig = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem: (k, v) => writes.push(v.length), removeItem() {} };
  try {
    const riders = [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }];
    const race = new Race({ track: getTrack('bos'), laps: 2, seed: 2, riders, room: null, isHost: true, ns: 'demo',
      profile: { ftp: 250, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
      getPower: () => ({ power: 900, cadence: 90 }), getSteer: () => 0, emit: () => {} });
    for (let i = 0; i < 25 * 1200 && race.state !== 'done'; i++) { race.catchup = true; race.update(0.04); } // catchup: de game stuurt, dan komt hij rond
    assert.equal(race.state, 'done', 'race uitgereden');
    assert.ok(Object.keys(st.store.pr.demo).some((k) => k.includes('lapghost')), 'er zijn spoken en tijden bijgehouden');
    assert.equal(writes.length, 0, 'tijdens het rijden niets weggeschreven');
    st.flushSave();
    assert.equal(writes.length, 1, 'daarna in één keer');
    st.flushSave();
    assert.equal(writes.length, 1, 'niets nieuws: niet nog een keer');
  } finally { globalThis.localStorage = orig; }
});

test('Cross in het Bos: de klassementen zijn lang genoeg om iets te betekenen; gelijke tijd = "= PR"', async () => {
  const { buildCx, BOS_DEF } = await import('../js/cx.js');
  const t = buildCx(BOS_DEF), len = (n) => { const z = t.zones.find((q) => q.name === n); return z.end - z.start; };
  assert.ok(len('Hazenheuvel') >= 40, `Hazenheuvel ${len('Hazenheuvel')} m`);
  assert.ok(len('Grachtenklinkers') >= 40);
  const src = (await import('node:fs')).readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  assert.match(src, /'= PR'/);
});

test('Cross in het Bos: de tribune van het Bostheater is een trap omhoog met zitrijen ernaast', async () => {
  const { buildCx, BOS_DEF } = await import('../js/cx.js');
  const t = buildCx(BOS_DEF);
  const trap = t.obstacles.find((o) => o.type === 'stairs');
  assert.ok(trap, 'er zit een trap in de baan');
  const st = t.segs.filter((s) => s.stairs);
  assert.ok(st.length >= 1 && st.every((s) => s.y2 > s.y1), 'de trap gaat alleen omhoog');
  const hoog = Math.max(...st.map((s) => s.y2));
  assert.ok(hoog >= 2.2 && hoog < 2.5, `trap ${hoog} m hoog (kort)`);
  const z = t.zones.find((q) => q.name === 'Bostheater');
  assert.ok(z && z.end - z.start >= 4.5 && t.segAt(z.start + 1).stairs, 'klassement = de trap');
  assert.ok(t.segs.some((s) => s.stage) && t.segAt(z.end).stage, 'bovenaan de toneelboog');
  assert.ok(t.segs.some((s) => s.y1 > 2.2 && !s.stairs), 'bovenop een plateau (het podium)');
  assert.ok(t.free.filter((f) => f.k === 'amfi').length >= 2 && t.free.filter((f) => f.k === 'amfi').every((f) => f.z > 2), 'zitrijen op podiumhoogte');
  assert.ok(!t.free.some((f) => f.k === 'podium'), 'het losse podium is weg');
});

test('Bostheater: breed stenen trap met publiek er ìn, geen trap naast de tribune', async () => {
  const { buildCx, BOS_DEF } = await import('../js/cx.js');
  const t = buildCx(BOS_DEF), st = t.segs.filter((s) => s.stairs);
  assert.ok(st.every((s) => s.wA >= 0.7), `breed genoeg: ${Math.min(...st.map((s) => s.wA)).toFixed(2)}`);
  assert.ok(t.theme.stairTread && t.theme.stairRiser, 'steen, geen hout');
  const fans = t.free.filter((f) => f.k === 'fans');
  assert.ok(fans.length >= 8 && fans.every((f) => f.z > 0.2), 'publiek op de treden, op hoogte');
});

test('Waaier (wegbaan): zijwind duwt je opzij; beste slipstream schuin achter aan de luwe kant; zonder dekking extra zwaar', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder'), w = tr.winds?.[0];
  assert.ok(w && w.len >= 300, 'er is een waaierstrook');
  const mid = w.start + w.len / 2, wd = tr.segAt(mid).wind;
  assert.ok(wd === 1 || wd === -1);
  const mk = () => { const race = new Race({ track: tr, laps: 1, seed: 1, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }, { id: 'b0', name: 'Kop', color: '#000', kind: 'bot', skill: 0.5 }], room: null, isHost: true, ns: 'demo',
    profile: { ftp: 250, fair: true, weight: 75, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} }); race.state = 'race'; race.time = 10; return race; };
  // duwen: zonder sturen schuif je naar de kant waar de wind heen waait
  { const race = mk(), me = race.me, b = race.riders[1]; b.dist = mid + 200; me.dist = mid; me.x = 0; me.v = 9; for (let i = 0; i < 25; i++) race.update(0.04); assert.ok(me.x * wd < -0.05, `geduwd naar de luwe kant (${me.x.toFixed(2)})`); }
  // slipstream: zelfde afstand achter de kop, recht erachter vs schuin aan de luwe kant
  const draftAt = (dx) => { const race = mk(), me = race.me, b = race.riders[1]; b.dist = mid + 2; b.x = 0.2 * wd; b.v = 9; me.dist = mid; me.x = b.x + dx; me.v = 9; race._stepLocal(me, 0, 0, 0.001, true); return me.draftCut; };
  const behind = draftAt(0), echelon = draftAt(-wd * 0.26), exposed = draftAt(wd * 0.6);
  assert.ok(echelon < behind - 0.1, `schuin achter (${echelon.toFixed(2)}) beter dan recht erachter (${behind.toFixed(2)})`);
  assert.ok(exposed > 1, `in de wind zonder dekking zwaarder dan normaal (${exposed.toFixed(2)})`);
});

test('Waaiers: op de Neon Polder (wind van rechts) en in de Kosmodroom (wind van links), nergens op de kasseien of bij de finish', async () => {
  for (const [id, dir] of [['polder', 1], ['kosmo', -1]]) {
    const t = getTrack(id), w = t.winds[0];
    assert.equal(w.dir, dir);
    assert.ok(t.segs.filter((s) => s.wind === dir).length >= 80, `${id}: waaierstrook`);
    assert.ok(!t.segs.some((s) => s.wind && (s.cobble || s.cut)), `${id}: niet op kasseien of short cut`);
    assert.ok(w.end < t.length - 50 && w.start > 100, `${id}: niet bij de start of finish`);
  }
});

test('eFTP: beste inspanningen per rit, schatting uit 20 min, CP-model of ramptest; oude ritten tellen niet', async () => {
  const f = await import('../js/ftp.js');
  // 25 min op 250 W met 5 min op 300 W erin
  const secs = [...Array(600).fill(250), ...Array(300).fill(300), ...Array(600).fill(250)];
  const b = f.bestEfforts(secs);
  assert.equal(b[300], 300); assert.ok(b[1200] > 250 && b[1200] < 300); assert.equal(b[60], 300);
  const now = Date.UTC(2026, 10, 30);
  let list = f.addRide([], b, now - 5 * 864e5);
  let e = f.estimate(list, now);
  assert.ok(e && Math.abs(e.ftp - Math.round(0.95 * b[1200])) <= 1 + 0 || e.src === 'CP-model', `schatting ${JSON.stringify(e)}`);
  // een korte rit zonder 20 minuten levert alleen iets op met genoeg duren voor het CP-model
  assert.equal(f.estimate(f.addRide([], { 60: 400 }, now), now), null);
  // CP-model: 3, 5, 8 en 12 minuten van iemand met CP 260 en W' 15 kJ
  const cpb = Object.fromEntries([180, 300, 480, 720].map((d) => [d, Math.round(260 + 15000 / d)]));
  e = f.estimate(f.addRide([], cpb, now), now);
  assert.equal(e.src, 'CP-model'); assert.ok(Math.abs(e.ftp - Math.round(0.97 * 260)) <= 3, `CP ${e.ftp}`);
  // ramptest telt mee; ritten van meer dan 90 dagen geleden niet
  list = f.addRide(list, {}, now - 2 * 864e5, { ftp: 290 });
  assert.equal(f.estimate(list, now).ftp, 290);
  assert.equal(f.estimate(f.addRide([], b, now - 120 * 864e5), now), null);
  assert.ok(f.improved({ ftp: 260 }, 250) && !f.improved({ ftp: 252 }, 250));
});

test('Ramptest: elke minuut 8% zwaarder, schaduw haakt af op FTP/0,75, opgeven herkennen, nieuwe FTP = 75% van de beste minuut', async () => {
  const f = await import('../js/ftp.js');
  const { finish, targetW, at } = await import('../js/workout.js');
  const w = finish(f.rampWorkout()), ftp = 250;
  assert.ok(w.ramp && w.blocks.length > 20);
  assert.equal(targetW(w, at(w, 300 + 30).b, 30, ftp), Math.round((0.5 + 0.08) * ftp));
  assert.equal(targetW(w, at(w, 300 + 60 + 30).b, 30, ftp), Math.round((0.5 + 0.16) * ftp), '20 W per minuut bij 250 W');
  assert.equal(f.shadowLimit(240), 320);
  const t = f.shadowTime(240, ftp), p = at(w, t + 1);
  assert.ok(targetW(w, p.b, 1, ftp) >= 320 && targetW(w, at(w, t - 1).b, 59, ftp) < 320, 'schaduw haakt af op de eerste trede boven 320 W');
  // rit: volgt het doel tot 340 W, dan stort hij in
  const log = [];
  for (let s = 0; s < 1200; s++) { const pp = at(w, s), tg = targetW(w, pp.b, pp.tIn, ftp); const gave = tg > 340 && s > 300; log.push({ t: s, p: gave ? tg * 0.5 : tg, tgt: tg, cad: gave ? 30 : 90 }); if (f.rampGaveUp(log)) break; }
  const last = log[log.length - 1];
  assert.ok(last.t < 1200 && last.tgt > 340, 'opgeven herkend');
  const res = f.rampResult(log);
  assert.ok(res.best1 >= 320 && res.best1 <= 340 && res.ftp === Math.round(res.best1 * 0.75), JSON.stringify(res));
});

test('Stuurhulp: je blijft echt op de weg, ook als je blijft sturen; zonder stuurhulp kun je de berm in', async () => {
  const { Race } = await import('../js/game.js');
  const run = (assist, steer) => {
    const race = new Race({ track: getTrack('polder'), laps: 1, seed: 1, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }], room: null, isHost: true, ns: 'demo',
      profile: { ftp: 250, fair: true, weight: 75, assist, trainerFeel: 50 }, difficulty: 'normaal', ghost: null, getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => steer, emit: () => {} });
    race.state = 'race'; race.time = 10; const me = race.me; me.dist = 100; me.v = 8;
    let max = 0; for (let i = 0; i < 100; i++) { race.update(0.04); me.v = 8; max = Math.max(max, Math.abs(me.x)); }
    return { max, w: race.track.wAt(me.dist) };
  };
  const a = run(true, 1), z = run(false, 1);
  assert.ok(a.max <= a.w + 0.001, `met stuurhulp op de weg (${a.max.toFixed(2)} <= ${a.w.toFixed(2)})`);
  assert.ok(z.max > z.w + 0.1, `zonder stuurhulp de berm in (${z.max.toFixed(2)})`);
});

test('Spindown (FTMS): alleen als de trainer het kan; doelsnelheid uit het antwoord; stappen tot gelukt of mislukt', async () => {
  const ble = await import('../js/ble.js');
  const dv = (bytes) => new DataView(new Uint8Array(bytes).buffer);
  assert.equal(ble.parseFtmsFeature(dv([0, 0, 0, 0, 0, 0x80, 0, 0])).spinDown, true);
  assert.equal(ble.parseFtmsFeature(dv([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0])).spinDown, false);
  // nep-trainer: antwoordt op 0x13 met doelsnelheid 30,00-32,50 km/u en meldt daarna de stappen
  const t = new ble.Trainer();
  t.connected = true; t.canSpinDown = true; t.ctl = 'ok'; t._indicate = true;
  const status = (b) => t._onStatus({ target: { value: dv(b) } });
  t._cp = { writeValueWithResponse: async (data) => {
    const op = data[0];
    setTimeout(() => {
      t._onCp({ target: { value: dv(op === 0x13 ? [0x80, 0x13, 1, 0xb8, 0x0b, 0xb2, 0x0c] : [0x80, op, 1]) } });
      if (op === 0x13 && data[1] === 1) { setTimeout(() => status([0x14, 1]), 5); setTimeout(() => status([0x14, 4]), 10); setTimeout(() => status([0x14, 2]), 15); }
    }, 1);
  } };
  const steps = [];
  const r = await t.spinDown((s) => steps.push(s));
  assert.deepEqual(steps.map((s) => s.step), ['speed', 'speed', 'stop', 'ok']);
  assert.equal(steps[0].low, 30); assert.equal(steps[0].high, 32.5);
  assert.equal(r.ok, true);
  assert.equal(t._spin, null, 'daarna weer gewoon helling en ERG');
  // trainer zonder spindown: meteen een nette melding
  const t2 = new ble.Trainer(); t2.connected = true; t2._cp = {}; t2.canSpinDown = false;
  const r2 = await t2.spinDown();
  assert.equal(r2.ok, false); assert.match(r2.reason, /ondersteunt/);
});

test('Truien: wie groen én bolletjes heeft, draagt de laatst gewonnen trui', async () => {
  const { Race } = await import('../js/game.js');
  const race = new Race({ track: getTrack('kosmo'), laps: 2, seed: 1, room: null, isHost: true, ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: 'me' }, { id: 'b0', name: 'B', color: '#000', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  const [a, b] = race.riders;
  assert.equal(race.jersey(a), null);
  race._claimSprint('0|s1|0', 'p0', 100, 'Sprint');
  assert.equal(race.jersey(a), 'green');
  // daarna de klim gewonnen: de bolletjestrui gaat aan
  race._claimKom('0|k1', 'p0', 40, 'Klim');
  assert.equal(race.jersey(a), 'polka');
  // weer een sprint: groen
  race._claimSprint('0|s1|1', 'p0', 500, 'Sprint');
  assert.equal(race.jersey(a), 'green');
  // groen kwijt aan B: dan draagt A de bolletjes nog
  race._claimSprint('0|s1|2', 'b0', 900, 'Sprint');
  assert.equal(race.jersey(b), 'green'); assert.equal(race.jersey(a), 'polka');
});

test('Rubber banding: een tijd telt wel als de rubber band je in dat stuk niet hielp', () => {
  const nope = (ev) => ev.filter(([t, d]) => t === 'banner' && /rubber banding/.test(d?.sub || '')).length;
  // sterk: je rijdt vooraan, de rubber band trekt je nooit: ronde, segmenten en race tellen gewoon
  const a = simulate({ track: 'vulkaan', laps: 2, bots: 3, effort: 1.6, useItems: false, extra: { rubber: true } });
  assert.equal(a.race.me.rank, 1);
  assert.equal(nope(a.events), 0, 'geen enkele tijd afgekeurd');
  // zwak: je hangt achteraan en wordt geholpen: dan telt het niet
  const b = simulate({ track: 'vulkaan', laps: 2, bots: 3, effort: 0.6, useItems: false, extra: { rubber: true } });
  assert.ok(b.race.me.rubberSum > 1, 'de rubber band hielp');
  assert.ok(nope(b.events) > 0, 'geholpen tijden tellen niet');
});

test('Zwift-knoppen: welke knop is ingedrukt en aan welke kant (voor het koppelscherm)', async () => {
  const { padKeys } = await import('../js/ble.js');
  const u = (...b) => Uint8Array.from(b);
  assert.deepEqual(padKeys(u(0x23, 0x08, 0xdf, 0xff, 0x0f)), [{ k: 'B', side: 'R' }]);
  assert.deepEqual(padKeys(u(0x23, 0x08, 0xbf, 0xff, 0x0f)), [{ k: 'Y', side: 'R' }]);
  assert.deepEqual(padKeys(u(0x23, 0x08, 0xff, 0xfd, 0x0f)), [{ k: '−', side: 'L' }]);
  assert.deepEqual(padKeys(u(0x23, 0x08, 0xfe, 0xff, 0x0f)), [{ k: '◀', side: 'L' }]);
  assert.deepEqual(padKeys(u(0x23, 0x08, 0xff, 0xff, 0x0f)), []);
  // Play: rechts A, links pijl links
  assert.deepEqual(padKeys(u(0x07, 0x08, 0, 0x10, 1, 0x18, 1, 0x20, 0, 0x28, 1, 0x30, 1, 0x38, 1)), [{ k: 'A', side: 'R' }]);
  assert.deepEqual(padKeys(u(0x07, 0x08, 1, 0x10, 1, 0x18, 0, 0x20, 1, 0x28, 1, 0x30, 1, 0x38, 1)), [{ k: '◀', side: 'L' }]);
  // eerste Click
  assert.deepEqual(padKeys(u(0x37, 0x08, 0, 0x10, 1)), [{ k: '+', side: 'R' }]);
  assert.deepEqual(padKeys(u(0x19, 0x10, 80)), []);
});

test('Springen op de weg: alleen over punaises doet het iets', async () => {
  const { Race } = await import('../js/game.js');
  const mk = () => { const r = new Race({ track: getTrack('polder'), laps: 2, seed: 1, room: null, isHost: true, ns: 'demo',
    riders: [{ id: 'p0', name: 'A', color: '#fff', kind: 'me' }, { id: 'b0', name: 'B', color: '#000', kind: 'bot', skill: 0.5 }],
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {} });
    r.countdown = 0; r.update(0.04); r.me.dist = 300; r.me.v = 10; r.me.x = 0; r.me.fx.antilek = 0; r.me.fx.flat = 0; return r; };
  const tacks = (r) => r.hazards.push({ type: 'tacks', id: 'h1', d: r.me.dist + 0.5, x: 0, owner: 'b0', age: 5, life: 20, hitBy: [] });
  // niet springen: lek
  const a = mk(); tacks(a); a._stepLocal(a.me, 200, 0, 0.05, false);
  assert.ok(a.me.fx.flat > 0, 'zonder sprong een lek');
  // wel springen: je vliegt eroverheen
  const b = mk(); b.hop(); assert.ok(b.me.hopT > 0, 'springen kan ook op de weg'); assert.ok(!b.me.run, 'op de weg niet afstappen');
  tacks(b); b._stepLocal(b.me, 200, 0, 0.05, false);
  assert.ok(!(b.me.fx.flat > 0), 'in de lucht geen lek');
  // een muur blijf je raken
  const c = mk(); c.hop(); c.hazards.push({ type: 'wall', id: 'w1', d: c.me.dist + 0.5, x: 0, owner: 'b0', age: 5, life: 20, hitBy: [], front: true }); const v0 = c.me.v; c._stepLocal(c.me, 200, 0, 0.05, false);
  assert.ok(c.me.v < v0 * 0.9, 'springen helpt niet tegen een muur');
  // de sprong duurt even en kan niet meteen opnieuw
  const d = mk(); d.hop(); const t0 = d.me.hopT; d.hop(); assert.equal(d.me.hopT, t0);
  for (let i = 0; i < 20; i++) d.update(0.04);
  assert.ok(!(d.me.hopT > 0), 'weer geland');
});

test('Profiel: FTP-verloop, beste vermogens en ritlijst', async () => {
  const { ftpSeries, bestPowers, addRideLog, totals } = await import('../js/profile.js');
  const day = 864e5, t0 = Date.UTC(2026, 9, 1);
  const eff = [{ date: t0, best: { 1200: 200 } }, { date: t0 + 10 * day, best: { 1200: 210 } }, { date: t0 + 20 * day, best: {}, ramp: { ftp: 230 } }];
  const s = ftpSeries(eff);
  assert.deepEqual(s.map((p) => p.ftp), [190, 200, 230]);
  assert.equal(s[2].ramp, true);
  // na 100 dagen telt de eerste rit niet meer mee
  assert.equal(ftpSeries([...eff, { date: t0 + 200 * day, best: { 1200: 150 } }]).at(-1).ftp, 143);
  assert.deepEqual(ftpSeries([]), []);
  const b = bestPowers({ 5: { w: 800 }, 300: { w: 300 } }, eff, 80);
  assert.deepEqual(b.map((x) => [x.secs, x.w, x.wkg]), [[5, 800, 10], [300, 300, 3.75], [1200, 210, 2.63]]);
  assert.equal(addRideLog(Array.from({ length: 60 }, (_, i) => ({ i })), { i: 99 }).length, 60);
  assert.equal(totals({ km: 12, hm: 340.6, secs: 5400, races: 3, wins: 1, xp: 90 }).hm, 341);
  assert.equal(totals({ km: 12, secs: 5400 }).hours, 1.5);
});

test('Profiel: renner-type, noteringen, ritfeiten en titels', async () => {
  const { riderType, topPlacings, rideFacts } = await import('../js/profile.js');
  const { titleOf, levelOf } = await import('../js/storage.js');
  // vermogens: 5 s, 1 min, 5 min en FTP; gewicht 75 kg
  const P = (w5, w60, w300) => ({ 5: { w: w5 }, 60: { w: w60 }, 300: { w: w300 } });
  assert.equal(riderType(P(1100, 380, 250), 220, 75).id, 'sprinter');
  assert.equal(riderType(P(800, 520, 280), 230, 75).id, 'aanvaller');
  assert.equal(riderType(P(700, 420, 330), 280, 70).id, 'klimmer');
  assert.equal(riderType(P(560, 330, 250), 240, 75).id, 'tijdrijder');
  assert.equal(riderType(P(800, 410, 290), 225, 72).id, 'allrounder');
  assert.equal(riderType({ 5: { w: 800 } }, 225, 72), null, 'te weinig gegevens');
  assert.equal(riderType(P(800, 410, 290), 225, 72).bars.length, 3);
  // de beste noteringen: alleen met minstens twee deelnemers, laagste plek eerst
  const e = (label, ...me) => ({ label, rows: me.map((m, i) => ({ t: i + 1, me: m })) });
  const top = topPlacings([e('A', true), e('B', false, true), e('C', false, false, true), e('D', false, false, false, true), e('E', true, false)]);
  assert.deepEqual(top.map((x) => [x.label, x.rank, x.of]), [['E', 1, 2], ['B', 2, 2], ['C', 3, 3]]);
  // ritfeiten
  const f = rideFacts([{ track: 'Neon Polder', secs: 100, avgP: 200 }, { track: 'Vulkaanpas', secs: 300, avgP: 250 }, { track: 'Neon Polder', secs: 200, avgP: 210 }]);
  assert.deepEqual([f.fav, f.longest.track, f.bestAvg.avgP], ['Neon Polder', 'Vulkaanpas', 250]);
  assert.equal(rideFacts([]), null);
  // titels met knecht en superknecht
  assert.equal(titleOf(1), 'Nieuweling'); assert.equal(titleOf(levelOf(540)), 'Knecht'); assert.equal(titleOf(levelOf(960)), 'Superknecht'); assert.equal(titleOf(40), 'Legende');
});

test('Profiel: opgegeven FTP-waarden worden bijgehouden', async () => {
  const { addFtpLog } = await import('../js/profile.js');
  let l = addFtpLog([], 200, 1000);
  assert.deepEqual(l, [{ date: 1000, ftp: 200 }]);
  assert.equal(addFtpLog(l, 200, 2000), l, 'zelfde waarde: niets nieuws');
  l = addFtpLog(l, 215, 3000);
  assert.deepEqual(l.map((e) => e.ftp), [200, 215]);
  assert.equal(addFtpLog(Array.from({ length: 40 }, (_, i) => ({ date: i, ftp: 100 + i })), 300, 99).length, 40);
  assert.deepEqual(addFtpLog(undefined, 180, 5), [{ date: 5, ftp: 180 }]);
});

test('Koerstraining: precies de gekozen lengte, baan sluit, momenten op de baan', async () => {
  const { buildKoers, LENGTHS, KOERSEN } = await import('../js/koers.js');
  const { registerTrack } = await import('../js/track.js');
  const { raceEnd } = await import('../js/workout.js');
  for (const k of KOERSEN) for (const len of LENGTHS) {
    const x = buildKoers(k.id, len), t = registerTrack(x.def), w = x.workout;
    assert.equal(w.total, len * 60, `${k.id} ${len}: duur`);
    assert.ok(w.blocks.every((b) => b.dur >= 20), `${k.id} ${len}: geen piepkleine blokken`);
    assert.ok(Math.abs(t.segs.at(-1).y2) < 0.01, `${k.id} ${len}: lus sluit`);
    for (const c of [...t.cobbles, ...t.winds]) { assert.equal(c.start % SEG, 0); assert.ok(c.start + c.len <= t.length); }
    assert.ok(w.cues.every((c) => !/[{}]/.test(c.text)), 'geen losse {placeholders} in de berichten');
    // finale: de race eindigt na de sprint
    const sprint = w.blocks.findLast((b) => b.m === 'sprint');
    assert.equal(raceEnd(w, 250).t, sprint.t0 + sprint.dur, `${k.id} ${len}: finish na de sprint`);
    // wie het doel precies rijdt, is bij elk moment ongeveer op de plek van dat moment (binnen 10%)
    const zones = t.zones.filter((z) => z.type === 'climb' || z.type === 'sprint');
    const r = { v: 8, x: 0, bolts: 0, fx: {}, draft: false };
    let d = 0, s = 0;
    const { stepSpeed, REF_FTP } = await import('../js/physics.js');
    for (const z of zones) {
      const b = w.blocks.find((bb) => bb.label.endsWith(z.name) && bb.m === (z.type === 'climb' ? 'klim' : 'sprint'));
      while (s < b.t0) { const p = w.blocks.find((bb) => s < bb.t0 + bb.dur); const f = p.a + (p.b - p.a) * ((s - p.t0) / p.dur);
        for (let i = 0; i < 4; i++) { r.v = stepSpeed(r, REF_FTP * f, t.segAt(d).grade, 0.25); d += r.v * 0.25; } s++; }
      assert.ok(Math.abs(d - z.start) / z.start < 0.1, `${k.id} ${len}: ${z.name} op ${Math.round(d)} m, gepland ${z.start} m`);
    }
  }
});

test('Koerstraining: ploeg met kopman en knechten, de rest is tegenstander', async () => {
  const { lineup, KOERSEN } = await import('../js/koers.js');
  const k = KOERSEN[0];
  const humans = [{ id: 'p0', name: 'Jij' }];
  const l = lineup(k, humans, 5);
  assert.equal(l.teams.length, 2);
  assert.equal(l.mates[0].name, k.kop, 'de kopman rijdt altijd in je ploeg');
  assert.equal(l.humans[0].team, 't0');
  assert.equal(l.mates.length + 1, l.rivals.length, 'even grote ploegen bij 5 bots');
  assert.ok(l.rivals.every((r) => r.team === 't1') && l.mates.every((m) => m.team === 't0'));
  const names = [...l.mates, ...l.rivals].map((b) => b.name);
  assert.equal(new Set(names).size, names.length, 'geen dubbele namen');
  assert.equal(lineup(k, humans, 1).mates[0].name, k.kop, 'met één bot: alleen de kopman');
  assert.equal(lineup(k, humans, 0).teams, null, 'zonder bots geen ploegen');
});

// Koerstraining zonder beeld: jij (doel × effort(race)) met de ploegopstelling uit lineup.
async function koersSim({ id = 'mix', len = 30, nb = 5, diff = 'zwaar', effort = () => 1, onTick = null, seed = 3 } = {}) {
  const { buildKoers, lineup, koersRace, koersCast } = await import('../js/koers.js');
  const { registerTrack } = await import('../js/track.js');
  const { Race } = await import('../js/game.js');
  const { raceEnd } = await import('../js/workout.js');
  const x = buildKoers(id, len), l = lineup(x.k, [{ id: 'p0', name: 'Ik' }], nb), w = koersCast(x, l);
  const riders = [{ ...l.humans[0], color: '#fff', kind: 'me' }, ...[...l.mates, ...l.rivals].map((b, i) => ({ ...b, id: 'b' + i, color: '#000', kind: 'bot', skill: i / Math.max(1, nb - 1) }))];
  const events = [];
  const race = new Race({
    track: registerTrack(x.def), laps: 999, seed, riders, room: null, isHost: true, ns: 'demo', teams: l.teams,
    profile: { ftp: 250, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: diff, ghost: null, rubber: false, jury: false,
    mode: 'workout', timed: w.total, wgame: true, wk: w, wkFinish: raceEnd(w, 250).t, koers: koersRace(x, l),
    getPower: () => ({ power: (race._wkTarget() ?? 150) * effort(race), cadence: 90 }), getSteer: () => 0,
    emit: (type, data) => events.push([type, data]),
  });
  const dt = 0.05;
  while (!race.ended && race.state !== 'done' && race.time < w.total + 30) { race.update(dt); if (onTick) onTick(race); }
  return { race, events, x, l };
}
const blockNow = (race) => race.wk.blocks.find((b) => race.time - race.t0 < b.t0 + b.dur);

test('Koerstraining: solo mag je 6 bots kiezen (anders rijdt de controleur nooit mee); andere modi en kamers niet', async () => {
  const { botLimit } = await import('../js/koers.js');
  assert.equal(botLimit('koers', 1), 6);
  assert.equal(botLimit('race', 1), 5);
  assert.equal(botLimit('workout', 3), 3);
});

test('Koerstraining: rollen in de opstelling en berichten alleen als die rol meerijdt', async () => {
  const { buildKoers, lineup, koersCast, koersRace } = await import('../js/koers.js');
  const x = buildKoers('mix', 45), me = [{ id: 'p0', name: 'Ik' }];
  const l5 = lineup(x.k, me, 5), l6 = lineup(x.k, me, 6);
  assert.deepEqual(l5.mates.map((m) => m.role), ['kopman', 'bidonhaler']);
  assert.deepEqual(l5.rivals.map((r) => r.role), ['kopman', 'klimmer', 'aanvaller']);
  assert.deepEqual(l6.mates.map((m) => m.role), ['kopman', 'bidonhaler', 'controleur']);
  const names = [...l6.mates, ...l6.rivals].map((b) => b.name);
  assert.equal(new Set(names).size, names.length, 'dubbele naam');
  const jacht = (l) => koersCast(x, l).cues.find((c) => /vlucht weg/.test(c.text)).text;
  assert.ok(/Wout gaat op kop/.test(jacht(l6)), jacht(l6));
  assert.ok(/Jij gaat op kop/.test(jacht(l5)) && !/Wout/.test(jacht(l5)), jacht(l5));
  for (const c of koersCast(x, l5).cues) assert.ok(!c.with && !/\{/.test(c.text), c.text);
  assert.equal(koersRace(x, l5).radio.caught.includes('Wout'), false);
  assert.equal(koersRace(x, lineup(x.k, me, 1)).radio.lostHelp, null, 'zonder bidonhaler geen hulpbericht');
});

test('Koerstraining: de bidonhaler komt je halen als je gelost bent en brengt je terug', async () => {
  let near = false, bram = null;
  const { events } = await koersSim({ effort: (race) => (blockNow(race)?.m === 'klim' ? 0.82 : 1), onTick: (race) => {
    const kt = race.kt;
    if (kt.dropped && kt.helper && Math.abs(kt.helper.dist - race.me.dist) < 10) near = true;
    bram = kt.helper?.name;
  } });
  const radio = events.filter(([t]) => t === 'radio').map(([, d]) => d);
  assert.equal(bram, 'Bidon Bram');
  assert.ok(radio.some((t) => /Bram komt je halen/.test(t)), 'geen hulpbericht: ' + radio.join(' | '));
  assert.ok(near, 'Bram kwam niet terug naar jou');
  assert.ok(radio.some((t) => /Bedankt Bram/.test(t)), 'niet terug met Bram: ' + radio.join(' | '));
  assert.ok(!radio.some((t) => /Je zakt af!/.test(t)), 'gewone losmelding terwijl Bram meerijdt');
});

test('Koerstraining: kopman wint zonder jou = geen "dankzij jou"; al gelost = geen dubbele kritiek', async () => {
  const { race, events } = await koersSim({ nb: 1, effort: (race) => (['klim', 'afd', 'waaier', 'vlak', 'kassei'].includes(blockNow(race)?.m) ? 0.8 : 1) });
  const radio = events.filter(([t]) => t === 'radio').map(([, d]) => d);
  assert.ok(race.kt.result.kopWon, 'zonder tegenstanders wint de kopman');
  assert.ok(radio.some((t) => /zonder jouw hulp/.test(t)) && !radio.some((t) => /Dankzij jouw werk/.test(t)), radio.join(' | '));
  assert.ok(!radio.some((t) => /Op de kasseien verloren we je/.test(t)), 'kritiek op kasseien terwijl je er al niet bij was');
});

test('Koerstraining: zonder bidonhaler kom je langzamer terug dan met', async () => {
  const back = async (nb) => {
    let t0 = null, t1 = null;
    await koersSim({ nb, effort: (race) => (blockNow(race)?.m === 'klim' ? 0.82 : 1), onTick: (race) => {
      if (race.kt.dropped && t0 == null && blockNow(race)?.m !== 'klim') t0 = race.time;
      if (t0 != null && t1 == null && !race.kt.dropped) t1 = race.time;
    } });
    assert.ok(t0 != null && t1 != null, `nb ${nb}: niet gelost of nooit terug`);
    return t1 - t0;
  };
  const with_ = await back(5), without = await back(1);
  assert.ok(with_ < without, `met Bram ${Math.round(with_)} s, zonder ${Math.round(without)} s`);
});

test('Koerstraining: de klimmer van Lava valt aan en is boven terug; de controleur rijdt op kop in de jacht', async () => {
  let klimMax = 0, klimEnd = null, ctlFront = 0, jachtT = 0;
  const { events } = await koersSim({ len: 45, nb: 6, onTick: (race) => {
    const b = blockNow(race), kt = race.kt, tIn = race.time - race.t0 - (b?.t0 ?? 0);
    if (b?.m === 'klim') { klimMax = Math.max(klimMax, kt.climber.dist - kt.P); if (tIn > b.dur - 1) klimEnd = kt.climber.dist - kt.P; }
    if (b?.m === 'jacht' && tIn > 20) {
      jachtT++;
      const chasers = race.riders.filter((r) => r.team === race.me.team && r !== kt.ctl).map((r) => r.dist);
      if (kt.ctl.dist >= Math.max(...chasers)) ctlFront++;
    }
  } });
  assert.ok(klimMax > 30, `geen aanval: ${Math.round(klimMax)} m`);
  assert.ok(klimEnd != null && klimEnd < 15, `klimmer niet terug: ${Math.round(klimEnd)} m`);
  assert.ok(ctlFront / jachtT > 0.8, `controleur niet vooraan: ${Math.round((100 * ctlFront) / jachtT)}%`);
  const radio = events.filter(([t]) => t === 'radio').map(([, d]) => d);
  assert.ok(radio.some((t) => /Kees van Lava valt aan/.test(t)), radio.join(' | '));
  assert.ok(radio.some((t) => /Top geklommen/.test(t)), 'klim niet goed afgesloten: ' + radio.join(' | '));
});

test('Koerstraining: wie zijn doel rijdt, blijft met iedereen in de groep', async () => {
  let worst = 0;
  await koersSim({ onTick: (race) => {
    const b = blockNow(race);
    if (!b || race.time - race.t0 < 60 || ['aanloop', 'sprint', 'cool'].includes(b.m)) return;
    // de klimmer van Lava valt op de klim aan (eigen test hieronder)
    const ds = race.riders.filter((r) => !(b.m === 'klim' && r === race.kt.climber)).map((r) => r.dist);
    worst = Math.max(worst, Math.max(...ds) - Math.min(...ds) - (b.m === 'jacht' || race.wk.blocks[race.wk.blocks.indexOf(b) + 1]?.m === 'jacht' ? 1e9 : 0));
  } });
  assert.ok(worst < 45, `groep viel uit elkaar: ${Math.round(worst)} m`);
});

test('Koerstraining: wie onder zijn doel zakt, moet lossen; de groep blijft bij elkaar', async () => {
  let gapEnd = 0, spread = 0;
  await koersSim({ effort: (race) => (['klim', 'afd', 'waaier'].includes(blockNow(race)?.m) ? 0.82 : 1), onTick: (race) => {
    const b = blockNow(race);
    // de groep zonder de bidonhaler (die komt jou halen)
    if (b?.m === 'waaier') { const bots = race.riders.filter((r) => r !== race.me && r !== race.kt.helper).map((r) => r.dist); gapEnd = Math.min(...bots) - race.me.dist; spread = Math.max(spread, Math.max(...bots) - Math.min(...bots)); }
  } });
  assert.ok(gapEnd > 80, `niet gelost: ${Math.round(gapEnd)} m`);
  assert.ok(spread < 45, `bots uit elkaar: ${Math.round(spread)} m`);
});

test('Koerstraining: de vlucht rijdt weg en wordt in de jacht teruggehaald', async () => {
  let maxAhead = 0, endAhead = null;
  await koersSim({ len: 45, onTick: (race) => {
    const b = blockNow(race), br = race.riders.filter((r) => r.team !== race.me.team);
    const ahead = Math.max(...br.map((r) => r.dist)) - race.me.dist;
    if (b?.m === 'jacht') { maxAhead = Math.max(maxAhead, ahead); if (race.time - race.t0 > b.t0 + b.dur - 1) endAhead = ahead; }
  } });
  assert.ok(maxAhead > 60, `geen vlucht te zien: ${Math.round(maxAhead)} m`);
  assert.ok(endAhead != null && endAhead < 25, `vlucht niet teruggehaald: ${Math.round(endAhead)} m`);
});

test('Koerstraining: goed werk wint meestal (kopman of jijzelf), maar niet altijd; bots pakken ook power-ups', async () => {
  const { KOERSEN } = await import('../js/koers.js');
  const won = { knecht: [0, 0], kop: [0, 0] };
  let botItem = false;
  for (const k of KOERSEN) for (const len of [30, 60]) {
    const res = (await koersSim({ id: k.id, len, nb: 6, onTick: (race) => { if (race.riders.some((r) => r.ai && r.item)) botItem = true; } })).race.kt.result;
    const w = won[k.lead ? 'kop' : 'knecht'];
    w[1]++; if (k.lead ? res.meWon : res.kopWon || res.meWon) w[0]++;
  }
  assert.ok(botItem, 'geen enkele bot met een power-up');
  assert.ok(won.knecht[0] / won.knecht[1] >= 0.8, `kopman won ${won.knecht.join('/')}`);
  assert.ok(won.kop[0] / won.kop[1] >= 0.7, `als kopman won je ${won.kop.join('/')}`);
});

test('Koerstraining als kopman: ploeg werkt voor jou, zelf een gat dichtrijden, en zonder sprint geen winst', async () => {
  const { buildKoers, lineup, koersCast } = await import('../js/koers.js');
  const x = buildKoers('mix-k', 45), me = [{ id: 'p0', name: 'Ik' }];
  const l5 = lineup(x.k, me, 5);
  assert.deepEqual(l5.mates.map((m) => m.role), ['aantrekker', 'bidonhaler'], 'geen bot-kopman als jij kopman bent');
  const cues = koersCast(x, l5).cues.map((c) => c.text);
  assert.ok(cues.some((t) => /Sanne zet je af/.test(t)), cues.join(' | '));
  assert.ok(cues.some((t) => /Zelf dichtrijden/.test(t)), 'geen eigen jacht');
  assert.ok(cues.every((t) => !/[{}]/.test(t) && !/voor jou\b.*\{/.test(t)), cues.join(' | '));
  // goed: in de waaier rijdt je ploeg vóór je, in de eigen jacht rijdt de controleur niet op kop
  let shelter = 0, wT = 0, ctlFront = 0, jT = 0;
  const good = await koersSim({ id: 'mix-k', len: 45, nb: 6, onTick: (race) => {
    const b = blockNow(race), kt = race.kt;
    if (b?.m === 'waaier' && !kt.dropped) { wT++; if (race.riders.some((r) => r.team === race.me.team && r !== race.me && r.dist - race.me.dist > 1 && r.dist - race.me.dist < 8)) shelter++; }
    if (b?.m === 'jacht' && b.self) { jT++; if (kt.ctl.dist > kt.P + 4) ctlFront++; }
  } });
  const radio = good.events.filter(([t]) => t === 'radio').map(([, d]) => d);
  assert.ok(shelter / wT > 0.8, `in de waaier niemand van je ploeg vóór je: ${Math.round((100 * shelter) / wT)}%`);
  assert.ok(jT > 0 && ctlFront / jT < 0.2, 'controleur op kop terwijl jij het zelf moest doen');
  assert.ok(radio.some((t) => /helemaal zelf/.test(t)), radio.join(' | '));
  assert.ok(good.race.kt.result.meWon, `goed gereden maar ${good.race.kt.result.winner} won`);
  // slap gesprint (80% van het doel): dan win je niet
  const weak = await koersSim({ id: 'mix-k', len: 45, nb: 6, effort: (race) => (blockNow(race)?.m === 'sprint' ? 0.8 : 1) });
  assert.ok(!weak.race.kt.result.meWon, 'gewonnen zonder sprint');
  // verliezen na goed werk: de ploegleider zegt wie sneller was
  const wr = weak.events.filter(([t]) => t === 'radio').map(([, d]) => d).at(-1);
  assert.ok(/was sneller/.test(wr), wr);
});

test('Koerstraining: goed werk = je kopman wint de sprint; slecht werk niet', async () => {
  const good = (await koersSim({})).race.kt.result;
  assert.ok(good.kopWon || good.meWon, `goed gewerkt maar ${good.winner} won`);
  const bad = (await koersSim({ effort: (race) => (['waaier', 'kassei', 'klim'].includes(blockNow(race)?.m) ? 0.8 : 1) })).race.kt.result;
  assert.ok(!bad.kopWon, 'slecht gewerkt en toch won de kopman');
});

test('Workouts: elk type heeft een indeling, eigen workouts worden ingedeeld naar het zwaarste blok, lengte in 30/45/60', async () => {
  const { BUILTIN, focusOf, lenOf, parseWorkout } = await import('../js/workout.js');
  const { FOCUS } = await import('../js/koers.js');
  const types = new Set([...Object.keys(FOCUS), 'ftp']);
  for (const w of BUILTIN) assert.ok(types.has(focusOf(w)), `${w.name}: ${focusOf(w)}`);
  assert.deepEqual(BUILTIN.filter((w) => focusOf(w) === 'ftp').map((w) => w.id).sort(), ['b-ftp20', 'b-ramp']);
  const zwo = (body) => parseWorkout(`<workout_file><name>t</name><workout><Warmup Duration="600" PowerLow="0.4" PowerHigh="0.7"/>${body}<Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/></workout></workout_file>`, 't.zwo');
  assert.equal(focusOf(zwo('<IntervalsT Repeat="6" OnDuration="15" OffDuration="60" OnPower="1.8" OffPower="0.5"/>')), 'sprint');
  assert.equal(focusOf(zwo('<IntervalsT Repeat="5" OnDuration="180" OffDuration="180" OnPower="1.15" OffPower="0.5"/>')), 'vo2');
  assert.equal(focusOf(zwo('<SteadyState Duration="1200" Power="0.97"/>')), 'threshold');
  assert.equal(focusOf(zwo('<SteadyState Duration="1200" Power="0.85"/>')), 'tempo');
  assert.equal(focusOf(zwo('<SteadyState Duration="2400" Power="0.65"/>')), 'duur');
  assert.equal(focusOf(zwo('<SteadyState Duration="300" Power="0.83" Cadence="55"/>')), 'kracht');
  assert.equal(lenOf({ total: 900 }), 30); assert.equal(lenOf({ total: 2700 }), 45); assert.equal(lenOf({ total: 3300 }), 60); assert.equal(lenOf({ total: 7200 }), 60);
});

test('Workout starten gebruikt de gekozen workout, niet de koers (koersCast alleen in de koerstak)', async () => {
  // regressie: een vervanging raakte ook de workouttak, waardoor elke workout bij START een fout gaf ("k is not defined")
  const src = (await import('node:fs')).readFileSync(new URL('../js/workoutpick.js', import.meta.url), 'utf8');
  const wkBranch = src.slice(src.indexOf("if (sel.mode === 'workout') {"), src.indexOf('if (w.ramp)'));
  assert.ok(!/koersCast|\bk\.def\b|\bl\.teams\b/.test(wkBranch), 'workouttak verwijst naar de koers');
  assert.ok(/workout: JSON\.parse\(JSON\.stringify\(w\)\)/.test(wkBranch), 'workouttak geeft de gekozen workout mee');
});

test('Workoutlijst: koersintervallen hebben eigen namen per lengte, zonder baan of "uit Koerstraining"', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../js/workoutpick.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('uit Koerstraining'));
  const { KOERSEN } = await import('../js/koers.js');
  const block = src.slice(src.indexOf('const WK_NAMES = {'), src.indexOf('};', src.indexOf('const WK_NAMES = {')));
  for (const k of KOERSEN) {
    assert.ok(block.includes(k.id.includes('-') ? `'${k.id}':` : `${k.id}:`), `naam voor ${k.id}`);
    assert.ok(!block.includes(k.name), `geen koersnaam ${k.name}`);
  }
});

test('Krachtkoersen: alle muren hebben cadans 60, ook als knecht', async () => {
  const { buildKoers, KOERSEN, LENGTHS } = await import('../js/koers.js');
  const muren = { 30: 2, 45: 3, 60: 3 };
  for (const k of KOERSEN.filter((x) => x.focus === 'kracht')) for (const len of LENGTHS) {
    const w = buildKoers(k.id, len).workout;
    assert.ok(w.blocks.filter((b) => b.cad === 60).length >= muren[len], `${k.id} ${len}: muren met cadans 60`);
  }
});

test('Koers: elk blok heeft een vaste opdracht (blijft in beeld), met de naam van de kopman', async () => {
  const { buildKoers, KOERSEN, LENGTHS } = await import('../js/koers.js');
  for (const k of KOERSEN) for (const len of LENGTHS) {
    const w = buildKoers(k.id, len).workout;
    for (const b of w.blocks) assert.ok(b.task && !b.task.includes('{'), `${k.id} ${len} ${b.m}: opdracht`);
  }
  const tk = KOERSEN.find((x) => x.id === 'tempo'), pel = buildKoers('tempo', 45).workout.blocks.find((b) => b.m === 'pel');
  assert.ok(pel.task.includes(tk.kop.split(' ').pop()), pel.task);
  const self = buildKoers('mix-k', 45).workout.blocks.find((b) => b.self);
  assert.match(self.task, /[Zz]elf/);
});

test('Koerstraining: geen ERG, geen −5%/+5% en geen blok overslaan', async () => {
  const fs = await import('node:fs'), rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const html = rd('../index.html'), main = rd('../js/main.js'), pick = rd('../js/workoutpick.js'), kp = rd('../js/koerspick.js'), css = rd('../styles.css');
  assert.ok(!/kt-erg/.test(html + kp), 'ERG-keuze in de briefing');
  assert.ok(!/ktErg/.test(pick + main + kp), 'ERG-instelling voor de koers');
  for (const f of ['wkBias', 'wkErg', 'wkSkip']) {
    const body = main.slice(main.indexOf(`function ${f}(`), main.indexOf('\n}', main.indexOf(`function ${f}(`)));
    assert.match(body, /wk\.koers/, `${f} doet niets in de koers`);
  }
  assert.match(css, /#hud\.koers #wk-ctl/);
});

test('Bluetooth: eerder gekoppeld apparaat opnieuw oppakken zonder keuzevenster (resume)', async () => {
  const { HeartRate } = await import('../js/ble.js');
  const h = new HeartRate();
  h._setup = async () => {};
  let back = 0, tries = 0;
  h.onback = () => back++;
  const dev = { id: 'abc', name: 'HRM', addEventListener() {}, gatt: { connect: async () => { if (++tries < 2) throw new Error('nog niet aan'); return {}; }, disconnect() {} } };
  h.resume(dev);
  assert.equal(h.device, dev);
  assert.equal(h.name, 'HRM');
  await new Promise((r) => setTimeout(r, 1600));
  assert.ok(h.connected, 'verbonden na een tweede poging');
  assert.equal(back, 1);
  h.disconnect();
});

test('Update: alleen herladen als je niet actief bent en geen verbinding kwijtraakt', async () => {
  const { shouldReload, changedFiles } = await import('../js/update.js');
  const idle = { screen: 'home', overlay: false, race: false, room: false, typing: false, bleConnected: false, canResume: false };
  assert.equal(shouldReload(idle), true);
  for (const k of ['overlay', 'race', 'room', 'typing']) assert.equal(shouldReload({ ...idle, [k]: true }), false, k);
  assert.equal(shouldReload({ ...idle, screen: 'setup' }), false);
  assert.equal(shouldReload({ ...idle, screen: 'welcome' }), true);
  assert.equal(shouldReload({ ...idle, bleConnected: true }), false, 'trainer zou loskoppelen');
  assert.equal(shouldReload({ ...idle, bleConnected: true, canResume: true }), true);
  assert.deepEqual(changedFiles({ a: '1', b: '2' }, { a: '1', b: '3' }), ['b']);
  assert.deepEqual(changedFiles({ a: '1' }, { a: '1', c: null }), [], 'onbekend is geen wijziging');
});

// ---------- profiel synchroniseren tussen eigen apparaten ----------
const mkStore = (o = {}) => ({
  profile: { name: 'Anna', color: '#ff3fa4', ftp: 200, weight: 75, at: {} },
  pr: { real: {}, demo: {} }, power: {}, stats: { km: 0, races: 0, wins: 0, xp: 0, hm: 0, secs: 0 },
  rides: [], efforts: [], ftpLog: [], board: {}, pid: 'r' + Math.random().toString(36).slice(2, 8), ...o,
});

test('Sync: alleen koppelen bij dezelfde naam (niet de standaardnaam)', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const a = ensureSync(mkStore(), 'iPad'), b = ensureSync(mkStore({ profile: { name: 'Test', color: '#39ffb0', ftp: 250, weight: 70, at: {} } }), 'iPhone');
  const r = merge(a, payload(b), { pair: true });
  assert.equal(r.ok, false); assert.equal(r.why, 'name'); assert.equal(r.name, 'Test');
  assert.equal(a.sync.gid, null, 'niets veranderd');
  assert.equal(a.profile.ftp, 200);
  b.profile.name = ' anna '; assert.equal(merge(a, payload(b), { pair: true }).ok, true, 'hoofdletters en spaties maken niet uit');
  const c = ensureSync(mkStore({ profile: { name: 'Renner', color: '#ff3fa4', ftp: 200, weight: 75, at: {} } })), d = ensureSync(mkStore({ profile: { name: 'Renner', color: '#ff3fa4', ftp: 200, weight: 75, at: {} } }));
  assert.equal(merge(c, payload(d), { pair: true }).why, 'name', 'twee keer "Renner" is geen bewijs');
});

test('Sync: automatisch alleen binnen je groep; koppelen maakt één groep', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const a = ensureSync(mkStore()), b = ensureSync(mkStore());
  assert.equal(merge(a, payload(b)).why, 'group', 'zonder koppeling geen automatische sync');
  assert.ok(merge(a, payload(b), { pair: true }).ok);
  assert.ok(merge(b, payload(a), { pair: true }).ok);
  assert.ok(a.sync.gid && a.sync.gid === b.sync.gid);
  assert.equal(a.pid, b.pid, 'één renner-id');
  assert.ok(merge(a, payload(b)).ok, 'daarna gaat het vanzelf');
  assert.equal(merge(a, payload(a), { pair: true }).why, 'self');
});

test('Sync: ritten samen zonder dubbele; alleen echte ritten gaan mee; met apparaat', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const a = ensureSync(mkStore(), 'Mozilla (iPad)'), b = ensureSync(mkStore(), 'Mozilla (Windows NT)');
  a.rides = [{ date: 1000, track: 'Ring', secs: 600, avgP: 200, rank: 1, n: 4, real: true }];
  b.rides = [{ date: 2000, track: 'Dijk', secs: 900, avgP: 210, rank: 0, n: 1, real: true }, { date: 3000, track: 'Demo', secs: 60, avgP: 100, rank: 0, n: 1, real: false }];
  assert.equal(merge(a, payload(b), { pair: true }).added.rides, 1);
  assert.equal(merge(b, payload(a), { pair: true }).added.rides, 1);
  assert.equal(merge(a, payload(b)).added.rides, 0, 'nog een keer: niets dubbel');
  assert.deepEqual(a.rides.map((r) => r.date), [1000, 2000]);
  assert.equal(a.rides[1].dev, 'Windows-pc');
  assert.deepEqual(b.rides.map((r) => r.date), [1000, 2000, 3000], 'je eigen demo-rit blijft bij jou');
});

test('Sync: records de snelste (met het spook van die rit), vermogens het hoogst, eFTP over alles', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const { estimate } = await import('../js/ftp.js');
  const now = Date.now(), a = ensureSync(mkStore()), b = ensureSync(mkStore());
  a.pr.real = { 'ring|lap': { t: 60, date: 1 }, 'ring|lapghost': { t: 60, s: ['a'] }, 'ring|race|3': { t: 300, date: 1 }, 'ring|ghost|3': { d: 'A' } };
  b.pr.real = { 'ring|lap': { t: 58, date: 2 }, 'ring|lapghost': { t: 58, s: ['b'] }, 'ring|race|3': { t: 310, date: 2 }, 'ring|ghost|3': { d: 'B' }, 'dijk|tt|1': { t: 400, date: 2 }, 'dijk|ttghost|1': { d: 'B2' } };
  a.power = { 5: { w: 900, date: 1 }, 60: { w: 400, date: 1 } };
  b.power = { 5: { w: 850, date: 2 }, 60: { w: 450, date: 2 } };
  a.efforts = [{ date: now - 2e6, best: { 1200: 250 } }];
  b.efforts = [{ date: now - 1e6, best: { 1200: 270 } }];
  merge(a, payload(b), { pair: true });
  assert.equal(a.pr.real['ring|lap'].t, 58); assert.deepEqual(a.pr.real['ring|lapghost'].s, ['b']);
  assert.equal(a.pr.real['ring|race|3'].t, 300); assert.equal(a.pr.real['ring|ghost|3'].d, 'A', 'eigen spook bij eigen snelste race');
  assert.equal(a.pr.real['dijk|ttghost|1'].d, 'B2');
  assert.equal(a.power[5].w, 900); assert.equal(a.power[60].w, 450);
  assert.equal(a.efforts.length, 2);
  assert.equal(estimate(a.efforts).ftp, Math.round(0.95 * 270));
});

test('Sync: kleur, FTP en gewicht volgen de laatste wijziging; FTP-verloop samen', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const a = ensureSync(mkStore()), b = ensureSync(mkStore());
  a.profile.ftp = 230; a.profile.at.ftp = 200; a.ftpLog = [{ date: 200, ftp: 230 }];
  b.profile.ftp = 240; b.profile.at.ftp = 100; b.profile.weight = 72; b.profile.at.weight = 300; b.ftpLog = [{ date: 100, ftp: 240 }];
  merge(a, payload(b), { pair: true }); merge(b, payload(a), { pair: true });
  for (const s of [a, b]) { assert.equal(s.profile.ftp, 230); assert.equal(s.profile.weight, 72); assert.deepEqual(s.ftpLog.map((e) => e.date), [100, 200]); }
});

test('Sync: totalen tellen per apparaat alleen echte ritten, nooit dubbel, ook via een derde', async () => {
  const { ensureSync, payload, merge, addStats, groupTotals } = await import('../js/sync.js');
  const tab = ensureSync(mkStore()), lap = ensureSync(mkStore()), tel = ensureSync(mkStore());
  addStats(tab, { km: 20, xp: 100, races: 1 }, true);
  addStats(lap, { km: 10, xp: 50 }, true);
  addStats(tel, { km: 5, xp: 30, races: 2 }, false);
  assert.equal(groupTotals(tel).xp, 30, 'los: alles van dit apparaat, zoals altijd');
  merge(tab, payload(lap), { pair: true }); merge(lap, payload(tab), { pair: true });
  merge(tab, payload(tel), { pair: true }); merge(tel, payload(tab), { pair: true });
  merge(tab, payload(lap)); merge(lap, payload(tab));
  for (const s of [tab, lap, tel]) { const t = groupTotals(s); assert.equal(t.km, 30); assert.equal(t.xp, 150); assert.equal(t.races, 1); }
  addStats(lap, { km: 1, xp: 5 }, true);
  merge(tab, payload(lap)); merge(tab, payload(lap));
  assert.equal(groupTotals(tab).xp, 155, 'twee keer synchroniseren telt niet dubbel');
  merge(tel, payload(tab));
  assert.equal(groupTotals(tel).xp, 155, 'de laptop komt via de tablet bij de telefoon');
});

test('Sync: bestaande totalen tellen als echt alleen als het apparaat met een trainer reed', async () => {
  const { ensureSync } = await import('../js/sync.js');
  const demo = ensureSync(mkStore({ stats: { km: 40, races: 3, wins: 1, xp: 300, hm: 0, secs: 0 }, rides: [{ date: 1, secs: 5 }] }));
  assert.equal(demo.statsReal.xp, 0); assert.equal(demo.rides[0].real, false);
  const kickr = ensureSync(mkStore({ stats: { km: 40, races: 3, wins: 1, xp: 300, hm: 0, secs: 0 }, efforts: [{ date: 1, best: { 60: 300 } }], rides: [{ date: 1, secs: 5 }] }));
  assert.equal(kickr.statsReal.xp, 300); assert.equal(kickr.rides[0].real, true);
});

test('Sync: rommel van buiten wordt genegeerd', async () => {
  const { ensureSync, payload, merge } = await import('../js/sync.js');
  const a = ensureSync(mkStore()), b = ensureSync(mkStore()), p = payload(b);
  p.rides = [null, { date: 'x' }, { date: 5, secs: 1e9, avgP: -3 }]; p.power = { 5: { w: 1e9 } }; p.profile = { ftp: 'veel', at: { ftp: 9e9 } };
  assert.ok(merge(a, p, { pair: true }).ok);
  assert.equal(a.rides.length, 1); assert.equal(a.rides[0].secs, 0); assert.equal(a.power[5], undefined); assert.equal(a.profile.ftp, 200);
  assert.equal(merge(a, null).ok, false); assert.equal(merge(a, { v: 2 }).ok, false);
});

// ---------- feedback en anonieme telling ----------
test('Telling: alleen op de echte site, niet lokaal, in de artifact of in tests', async () => {
  const { canCount } = await import('../js/feedback.js');
  const site = { protocol: 'https:', hostname: 'wattblitz.nl', search: '' };
  assert.equal(canCount(site), true);
  assert.equal(canCount({ ...site, protocol: 'http:', hostname: 'localhost' }), false);
  assert.equal(canCount({ ...site, search: '?net=local' }), false);
  assert.equal(canCount(site, { webdriver: true }), false);
  assert.equal(canCount(site, {}, true), false, 'artifact');
});

test('Telling: een eigen apparaat zet de telling uit met ?tel=uit, en weer aan met ?tel=aan', async () => {
  const { canCount, ownDevice } = await import('../js/feedback.js');
  const site = { protocol: 'https:', hostname: 'wattblitz.nl', search: '' };
  const box = new Map();
  const st = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  assert.deepEqual(ownDevice('', st), { uit: false, gewijzigd: false });
  assert.deepEqual(ownDevice('?tel=uit', st), { uit: true, gewijzigd: true });
  assert.deepEqual(ownDevice('', st), { uit: true, gewijzigd: false }, 'blijft bewaard');
  assert.equal(canCount(site, {}, false, true), false);
  assert.deepEqual(ownDevice('?tel=aan', st), { uit: false, gewijzigd: true });
  assert.deepEqual(ownDevice('?tel=uit', null), { uit: true, gewijzigd: true }, 'zonder opslag alleen dit bezoek');
  // Zonder toegang stuurt de poort door naar de landingspagina: de keuze staat dan in ?next=.
  box.clear();
  assert.deepEqual(ownDevice('?via=x&next=%3Ftel%3Duit%23kamer', st), { uit: true, gewijzigd: true });
});

test('Dashboard: minstens zoveel mensen is het drukste pad van de dag, niet de optelsom', async () => {
  const { metMinimum } = await import('../tools/dashboard-data.mjs');
  const rows = [{ dag: '2026-12-29', pad: '/home', n: 3 }, { dag: '2026-12-29', pad: '/welkom/home', n: 1 }, { dag: '2026-12-29', pad: 'rit/start/race/trainer', n: 1 }];
  assert.deepEqual(metMinimum([{ dag: '2026-12-29', bezoekers: 29 }, { dag: '2026-12-30', bezoekers: 0 }], rows),
    [{ dag: '2026-12-29', bezoekers: 29, minstens: 3 }, { dag: '2026-12-30', bezoekers: 0, minstens: 0 }]);
});

test('Telling: soort rit en nette paden', async () => {
  const { rideKind, slug } = await import('../js/feedback.js');
  assert.equal(rideKind({ koers: true, workout: {} }), 'koers');
  assert.equal(rideKind({ workout: { ramp: true } }), 'ramptest');
  assert.equal(rideKind({ workout: {}, zen: true }), 'workout-zen');
  assert.equal(rideKind({ workout: {}, wgame: true }), 'workout-game');
  assert.equal(rideKind({ plan: [] }), 'training');
  assert.equal(rideKind({}, 'tt'), 'tt');
  assert.equal(slug('rit', 'Start', 'workout-zen', 'trainer'), '/rit/start/workout-zen/trainer');
  assert.equal(slug('duim omhoog!', ''), '/duim-omhoog');
});

test('Feedback: na elke rit vragen hoe hij was; bij weinig sterren ook wat er beter kan', async () => {
  const { needsWhy } = await import('../js/feedback.js');
  assert.deepEqual([1, 2, 3, 4, 5].map(needsWhy), [true, true, true, false, false]);
  assert.equal(needsWhy(0), false);
});

test('Uitslag: per record één badge, alleen verbeteringen, hooguit drie', async () => {
  const { recordBadges } = await import('../js/uitslag.js');
  const prs = [{ label: 'Dijk', t: 30.76 }, { label: 'Dijk', t: 30.36, prev: 30.76 }, { label: 'Ronde', t: 420, prev: 436 }, { label: 'Klim', t: 50, prev: 51 }, { label: 'Kei', t: 60, prev: 61 }, { label: 'Race', t: 900 }];
  const r = recordBadges(prs);
  assert.equal(r.all.length, 5);
  assert.deepEqual(r.shown.map((p) => p.label), ['Dijk', 'Ronde', 'Klim']);
  assert.equal(r.shown[0].t, 30.36);
  assert.equal(r.more, 2);
  assert.equal(recordBadges([{ label: 'Race', t: 900 }]).shown.length, 0);
});

test('Uitslag: de winnaar met zijn tijd, de rest met het verschil', async () => {
  const { fmtGap, timeCells } = await import('../js/uitslag.js');
  assert.equal(fmtGap(0.4), '+0.40s');
  assert.equal(fmtGap(0.004), '+0.00s');
  assert.equal(fmtGap(72.5), '+1:12.50');
  const rows = [{ id: 'a', finished: true, time: 1934.25 }, { id: 'b', finished: true, time: 1934.65 }, { id: 'c', finished: true, time: 2010 },
    { id: 'd', finished: false }, { id: 'e', finished: false, dnf: true }];
  const t = timeCells(rows);
  assert.equal(t.get('a'), '32:14.25');
  assert.equal(t.get('b'), '+0.40s');
  assert.equal(t.get('c'), '+1:15.75');
  assert.equal(t.get('d'), '…');
  assert.equal(t.get('e'), 'gestopt');
  // zonder straf (voorlopige uitslag)
  const pre = timeCells([{ id: 'a', finished: true, raw: 100 }, { id: 'b', finished: true, raw: 101.5 }], 'raw');
  assert.equal(pre.get('a'), '1:40.00');
  assert.equal(pre.get('b'), '+1.50s');
});

test('Feedback: browsernaam voor bij een foutmelding', async () => {
  const { browserName } = await import('../js/feedback.js');
  assert.equal(browserName('Mozilla/5.0 (iPhone) AppleWebKit Version/18 Mobile Safari/604.1'), 'Safari');
  assert.equal(browserName('Mozilla/5.0 (iPhone) CriOS/120 Mobile Safari/604.1'), 'Chrome');
  assert.equal(browserName('Mozilla/5.0 (Linux; Android) Chrome/120 Mobile Safari/537.36'), 'Chrome');
  assert.equal(browserName('Mozilla/5.0 (iPad) Bluefy/3 Safari/604.1'), 'Bluefy');
  assert.equal(browserName('Mozilla/5.0 (Windows) Chrome/120 Safari/537.36 Edg/120'), 'Edge');
});

test('Telling: welk parcours een rit gebruikt', async () => {
  const { rideTracks } = await import('../js/feedback.js');
  assert.deepEqual(rideTracks({ track: 'polder' }), [{ id: 'polder' }]);
  assert.deepEqual(rideTracks({ plan: [{ track: 'polder' }, { track: 'kosmo' }, { track: 'polder' }] }), [{ id: 'polder' }, { id: 'kosmo' }], 'elke baan één keer');
  assert.deepEqual(rideTracks({ track: 'polder', koers: { def: { id: 'k-tempo', name: 'Tempo' } } }), [{ id: 'k-tempo', name: 'Tempo' }]);
});

test('Editie: In de Waaier heeft twee banen en zet zijn logo op reclameborden', async () => {
  const { editionOf } = await import('../js/edition.js');
  const { brand, ALL_TRACKS } = await import('../js/track.js');
  const ed = editionOf('indewaaier');
  assert.deepEqual(ed.tracks, ['polder', 'bos']);
  assert.equal(editionOf('onbekend'), null);
  assert.equal(TRACK_DEFS.length, ALL_TRACKS.length, 'zonder editie alle banen');
  const borden = (tr) => {
    const all = [...tr.segs.flatMap((s) => s.sprites || []), ...(tr.free || [])];
    return { ed: all.filter((s) => s.k === 'indewaaier').length, bb: all.filter((s) => s.k === 'billboard').length };
  };
  for (const id of ed.tracks) {
    const vers = JSON.parse(JSON.stringify(getTrack(id)));
    const voor = borden(vers);
    assert.ok(voor.bb > 0, id + ' heeft reclameborden');
    assert.equal(voor.ed, 0, 'volledige versie zonder editieborden');
    const na = borden(brand(vers, ed));
    assert.ok(na.ed > 0, id + ' krijgt editieborden');
    assert.equal(na.ed + na.bb, voor.bb, 'evenveel borden');
  }
});

// Toegangscode: js/gate.js is een gewoon script; we laden het in een eigen context.
async function loadGate() {
  const vm = await import('node:vm');
  const ctx = { WBGATE_NORUN: true };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(new URL('../js/gate.js', import.meta.url), 'utf8'), ctx);
  return ctx.WBGate;
}
const memLS = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const fakeLoc = (href) => { const u = new URL(href); return { hostname: u.hostname, search: u.search, hash: u.hash, replaced: null, replace(t) { this.replaced = t; } }; };

test('Toegang: code controleren zonder op hoofdletters, spaties of streepjes te letten', async () => {
  const G = await loadGate();
  assert.ok(G.checkCode(G.CODES[0]));
  assert.ok(G.checkCode(' ' + G.CODES[0].toLowerCase().split('').join(' ') + ' '));
  assert.ok(!G.checkCode('fout'));
  assert.ok(!G.checkCode(''));
});

test('Toegang: zonder code eerst naar de landingspagina; na Speel nu voortaan meteen naar het spel', async () => {
  const G = await loadGate();
  const ls = memLS();
  const loc = fakeLoc('https://wattblitz.nl/#room-AB12');
  assert.equal(G.run(loc, ls, undefined), false);
  assert.equal(loc.replaced, 'welkom/?next=' + encodeURIComponent('#room-AB12'), 'eerst de landingspagina, met behoud van #-link');
  G.played(ls);
  const again = fakeLoc('https://wattblitz.nl/');
  assert.equal(G.run(again, ls, undefined), true, 'gratis banen');
  assert.equal(again.replaced, null, 'niet meer langs de landingspagina');
  const full = fakeLoc('https://wattblitz.nl/');
  assert.equal(G.run(full, memLS({ 'wb-toegang': '{"code":"X"}' }), undefined), false, 'met code: volledig spel');
  assert.equal(full.replaced, null);
});

test('Toegang: geen demo op je eigen computer, in een speciale editie of zonder opslag', async () => {
  const G = await loadGate();
  assert.equal(G.run(fakeLoc('http://localhost:8093/'), memLS(), undefined), false);
  assert.equal(G.run(fakeLoc('http://localhost:8093/?gate=1'), memLS({ 'wb-demo': '1' }), undefined), true, 'lokaal proberen met ?gate=1');
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/indewaaier/'), memLS(), 'indewaaier'), false, 'een editie heeft eigen sloten');
  const broken = { getItem: () => null, setItem: () => { throw new Error('vol'); }, removeItem() {} };
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/'), broken, undefined), false, 'zonder opslag kan de code niet onthouden worden');
});

test('Toegang: bestaande spelers houden toegang, een profiel uit de demo of een editie niet', async () => {
  const G = await loadGate();
  const prof = JSON.stringify({ profile: { name: 'Anna', onboarded: true } });
  const old = memLS({ wattblitz1: prof });
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/'), old, undefined), false);
  assert.equal(JSON.parse(old.getItem('wb-toegang')).bron, 'bestaand', 'toegang meteen vastgelegd');
  // Nieuw, via Speel nu: na het aanmaken van een profiel blijven het de gratis banen.
  const demo = memLS();
  G.played(demo);
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/'), demo, undefined), true);
  demo.setItem('wattblitz1', prof);
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/'), demo, undefined), true, 'demo-profiel geeft geen toegang');
  assert.equal(G.hasAccess(demo), false, 'ook niet op de landingspagina');
  // Nieuw in de editie: gemarkeerd, en na het aanmaken van een profiel daar op wattblitz.nl de demo.
  const ed = memLS();
  G.run(fakeLoc('https://wattblitz.nl/indewaaier/'), ed, 'indewaaier');
  assert.equal(ed.getItem('wb-editie'), 'indewaaier');
  ed.setItem('wattblitz1', prof);
  const edLoc = fakeLoc('https://wattblitz.nl/');
  G.run(edLoc, ed, undefined);
  assert.equal(edLoc.replaced, 'welkom/', 'profiel uit de editie: naar de landingspagina');
  // Een bestaande speler die eerst de editie opent, houdt toegang.
  const both = memLS({ wattblitz1: prof });
  G.run(fakeLoc('https://wattblitz.nl/indewaaier/'), both, 'indewaaier');
  assert.equal(both.getItem('wb-editie'), null);
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/'), both, undefined), false);
});

test('Toegang: alleen veilige terugadressen en de bron van een bezoeker', async () => {
  const G = await loadGate();
  assert.equal(G.safeNext('#sync-AB12'), '#sync-AB12');
  assert.equal(G.safeNext('?net=local'), '?net=local');
  assert.equal(G.safeNext('//evil.example'), '');
  assert.equal(G.safeNext(null), '');
  const { sourceOf } = await import('../js/feedback.js');
  assert.equal(sourceOf('?via=indewaaier&van=koers'), 'indewaaier');
  assert.equal(sourceOf('?via=Insta Gram!'), 'insta-gram');
  assert.equal(sourceOf('', 'https://wattblitz.nl/indewaaier/'), 'indewaaier');
  assert.equal(sourceOf(''), 'home');
});

test('Delen: race-uitnodiging met naam en zonder toegangscode, de rest naar de landingspagina', async () => {
  const { shareMsg } = await import('../js/share.js');
  const r = shareMsg({ kind: 'race', name: 'Anna', room: 'ABCD' });
  assert.match(r.text, /^Anna daagt je uit/);
  assert.match(r.text, /ABCD/);
  assert.equal(r.url, 'https://wattblitz.nl/?join=ABCD&via=race', 'een vriend rijdt mee in de demo');
  assert.ok(!/BLITZ26|code=/.test(r.url + r.text), 'geen code in de uitnodiging');
  assert.equal(shareMsg({ kind: 'race', name: 'Anna', room: 'ABCD', ed: { id: 'indewaaier', name: 'In de Waaier' } }).url, 'https://wattblitz.nl/indewaaier/?join=ABCD', 'editie: geen code nodig');
  const u = shareMsg({ kind: 'uitslag', name: 'Anna', track: 'Neon Polder', time: '7:12.3', win: true });
  assert.match(u.text, /^Anna won op Neon Polder in 7:12\.3\. Kun jij dat beter\?/);
  assert.equal(u.url, 'https://wattblitz.nl/welkom/?via=vriend');
  assert.match(shareMsg({ name: 'Renner' }).text, /^Een vriend nodigt je uit/, 'standaardnaam niet noemen');
});

test('Toegang: een uitnodigingslink van een vriend geeft geen toegang, ook een oude met code niet', async () => {
  const G = await loadGate();
  const ls = memLS();
  const loc = fakeLoc('https://wattblitz.nl/?join=ABCD&code=' + G.CODES[0].toLowerCase() + '&via=race');
  G.run(loc, ls, undefined);
  assert.equal(ls.getItem('wb-toegang'), null, 'geen toegang via de link');
  assert.equal(loc.replaced, 'welkom/?via=race&next=' + encodeURIComponent('?join=ABCD'), 'via de landingspagina, zonder code, met de kamer en de bron');
  const played = memLS(); G.played(played);
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/?join=ABCD&via=race'), played, undefined), true, 'al eens gespeeld: meteen de race in');
  // Wie al toegang heeft, rijdt gewoon mee in het volledige spel.
  assert.equal(G.run(fakeLoc('https://wattblitz.nl/?join=ABCD&via=race'), memLS({ 'wb-toegang': '{"code":"X"}' }), undefined), false);
});

test('Bron: via ChatGPT-advertenties, en apart: gewone links uit ChatGPT-antwoorden', async () => {
  const { sourceOf } = await import('../js/feedback.js');
  assert.equal(sourceOf('?via=chatgpt'), 'chatgpt', 'de link in de advertentie');
  assert.equal(sourceOf('?via=chatgpt&utm_source=chatgpt.com'), 'chatgpt', 'via gaat voor');
  assert.equal(sourceOf('?utm_source=chatgpt.com'), 'chatgpt-antwoord', 'ChatGPT zet dit achter links in een antwoord');
  assert.equal(sourceOf('', 'https://chatgpt.com/'), 'chatgpt-antwoord');
  const { aanmelding } = await import('../welkom/aanmelding.js');
  assert.match(aanmelding({ name: 'Anna', mail: 'a@b.nl', bron: 'chatgpt' })._subject, /via ChatGPT-advertentie/);
  // Een advertentie die naar wattblitz.nl zelf linkt: de bron gaat mee naar de landingspagina.
  const G = await loadGate();
  const loc = fakeLoc('https://wattblitz.nl/?via=chatgpt');
  G.run(loc, memLS(), undefined);
  assert.equal(loc.replaced, 'welkom/?via=chatgpt');
  const room = fakeLoc('https://wattblitz.nl/?join=ABCD&via=race');
  G.run(room, memLS(), undefined);
  assert.equal(room.replaced, 'welkom/?via=race&next=' + encodeURIComponent('?join=ABCD'));
});

test('Remote stuur: de knop "Deze telefoon als stuur" alleen op een telefoon, niet op een tablet of laptop', async () => {
  const { isPhone } = await import('../js/remote.js');
  assert.ok(isPhone({ w: 412, h: 915, coarse: true }), 'Android-telefoon');
  assert.ok(isPhone({ w: 390, h: 844, coarse: true }), 'iPhone');
  assert.ok(isPhone({ w: 915, h: 412, coarse: true }), 'telefoon gekanteld');
  assert.ok(!isPhone({ w: 1138, h: 712, coarse: true }), 'Android-tablet');
  assert.ok(!isPhone({ w: 800, h: 1280, coarse: true }), 'tablet staand');
  assert.ok(!isPhone({ w: 1440, h: 900, coarse: false }), 'laptop');
});

test('Remote stuur: de telefoon kan bij het verbinden vragen om samen te voegen, en hoort of het lukte', async () => {
  const { RemoteHost, RemoteCtl } = await import('../js/remote.js');
  // Zonder constructor (die start een timer): alleen de berichtafhandeling.
  const host = Object.create(RemoteHost.prototype);
  host._check = () => {};
  const got = [];
  host.onsync = (p, pair) => got.push([p.name, pair]);
  host._recv({ t: 'sy', p: { name: 'Bo' } });
  host._recv({ t: 'sy', p: { name: 'Bo' }, pair: true });
  assert.deepEqual(got, [['Bo', false], ['Bo', true]], 'gewoon bijwerken, of koppelen op verzoek');
  const ctl = new RemoteCtl(null);
  const res = [];
  ctl.onsync = (p) => res.push(['ok', p.name]);
  ctl.onsyncno = (m) => res.push(['nee', m.why, m.name]);
  ctl._data({ t: 'sy', p: { name: 'Bo' } });
  ctl._data({ t: 'sy-no', why: 'name', name: 'Anna' });
  assert.deepEqual(res, [['ok', 'Bo'], ['nee', 'name', 'Anna']]);
});

test('Gratis banen: Neon Polder en Moddermolen open, koers, workouts en records op slot', async () => {
  const { FREE, limitsOf, trackOpen } = await import('../js/edition.js');
  const { ALL_TRACKS } = await import('../js/track.js');
  assert.deepEqual(FREE.tracks, ['polder', 'modder']);
  for (const id of FREE.tracks) assert.ok(ALL_TRACKS.some((d) => d.id === id), id + ' bestaat');
  assert.deepEqual(FREE.locked, ['koers', 'workout', 'records']);
  assert.equal(limitsOf({}), null, 'volledige versie (of je eigen computer): geen sloten');
  const lim = limitsOf({ demo: true });
  assert.deepEqual(lim.tracks, ['polder', 'modder']);
  assert.ok(trackOpen(lim, 'modder') && !trackOpen(lim, 'vulkaan'));
  assert.ok(trackOpen(null, 'vulkaan'));
});

test('Gratis banen: wat je in een editie gratis reed, blijft overal open; met een code staat alles open', async () => {
  const { limitsOf, editionOf } = await import('../js/edition.js');
  const waaier = editionOf('indewaaier'), lsrf = editionOf('lsrf');
  // In de editie zonder code: de gratis banen plus die van de editie (en van eerder bezochte edities).
  assert.deepEqual(limitsOf({ ed: waaier }).tracks, ['polder', 'modder', 'bos']);
  assert.deepEqual(limitsOf({ ed: waaier, seen: ['lsrf'] }).tracks, ['polder', 'modder', 'bos', 'maanhoven']);
  assert.deepEqual(limitsOf({ ed: lsrf }).locked, ['koers', 'workout', 'records'], 'overal dezelfde sloten');
  // Op wattblitz.nl zonder code, na een bezoek aan In de Waaier: Cross in het Bos blijft open.
  assert.deepEqual(limitsOf({ demo: true, seen: ['indewaaier', 'onbekend'] }).tracks, ['polder', 'modder', 'bos']);
  // Met een code: alles open, ook in een editie (die houdt wel haar borden en trui).
  assert.equal(limitsOf({ ed: waaier, access: true }), null);
  assert.equal(limitsOf({ demo: false, access: true, seen: ['lsrf'] }), null);
});

test('Toegang: de browser onthoudt welke edities hij bezocht', async () => {
  const G = await loadGate();
  const ls = memLS({ 'wb-editie': 'lsrf' });
  G.run(fakeLoc('https://wattblitz.nl/indewaaier/'), ls, 'indewaaier');
  G.run(fakeLoc('https://wattblitz.nl/indewaaier/'), ls, 'indewaaier');
  assert.deepEqual([...G.editions(ls)].sort(), ['indewaaier', 'lsrf'], 'ook de editie van vóór deze lijst, en geen dubbele');
  const met = memLS({ 'wb-toegang': '{"code":"X"}' });
  G.run(fakeLoc('https://wattblitz.nl/lsrf/'), met, 'lsrf');
  assert.deepEqual([...G.editions(met)], ['lsrf'], 'ook met code (handig als de code ooit verdwijnt)');
  assert.deepEqual([...G.editions(memLS())], []);
});

test('Editie: LSRF heeft Neon Polder en Maanhoven, eigen borden en sponsoren om en om', async () => {
  const { editionOf, boardSeq, boardsOf } = await import('../js/edition.js');
  const { brand } = await import('../js/track.js');
  const ed = editionOf('lsrf');
  assert.deepEqual(ed.tracks, ['polder', 'maanhoven']);
  assert.ok(ed.kit && ed.kit.base && ed.kit.shorts, 'ploegshirt');
  const seq = boardSeq(ed);
  assert.equal(seq[0], 'lsrf');
  assert.ok(seq.some((k) => k.startsWith('sp-')), 'sponsoren ertussen');
  assert.deepEqual(boardSeq(editionOf('indewaaier')), ['indewaaier'], 'zonder lijst: alleen het logo');
  const keys = new Set(boardsOf(ed).map((b) => b.key));
  for (const id of ed.tracks) {
    const tr = brand(JSON.parse(JSON.stringify(getTrack(id))), ed);
    const ks = [...tr.segs.flatMap((s) => s.sprites || []), ...(tr.free || [])].map((s) => s.k).filter((k) => keys.has(k));
    assert.ok(new Set(ks).size >= 3, id + ': verschillende borden');
  }
  const { sourceOf } = await import('../js/feedback.js');
  assert.equal(sourceOf('', 'https://wattblitz.nl/lsrf/'), 'lsrf');
});

// Aanmeldingen: tools/aanvragen.gs (Google Apps Script) leest de mail van Formspree; we laden het in een eigen context.
async function loadAanvragen() {
  const vm = await import('node:vm');
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(new URL('../tools/aanvragen.gs', import.meta.url), 'utf8'), ctx);
  return ctx;
}

test('Aanmelding: de velden van het formulier komen in het Apps Script weer goed terug', async () => {
  const { aanmelding, ONDERWERP } = await import('../welkom/aanmelding.js');
  const A = await loadAanvragen();
  const f = aanmelding({ name: ' Anna ', mail: 'anna@voorbeeld.nl', bike: 'Wahoo KICKR', why: 'Vanuit de zetel\nelke dag', bron: 'demo', van: 'baan', apparaat: 'Chrome' });
  assert.equal(f.naam, 'Anna');
  assert.equal(f.waarom, 'Vanuit de zetel elke dag', 'één regel');
  assert.equal(f.vragen, 'ja', 'het vinkje is verplicht');
  assert.ok(f._subject.startsWith(ONDERWERP) && f._subject.includes('Anna'), 'naam in het onderwerp');
  assert.equal(A.ONDERWERP, ONDERWERP, 'hetzelfde onderwerp als het script zoekt');
  // Formspree zet de velden als "veld: waarde" of als veld en waarde op twee regels; beide moeten werken.
  const velden = Object.entries(f).filter(([k]) => !k.startsWith('_'));
  const opEen = velden.map(([k, v]) => `${k}: ${v}`).join('\n');
  const opTwee = 'Nieuwe inzending\n\n' + velden.map(([k, v]) => `${k}\n${v}\n`).join('\n');
  for (const tekst of [opEen, opTwee]) {
    const a = A.leesAanmelding(tekst, '');
    assert.equal(a.naam, 'Anna'); assert.equal(a.email, 'anna@voorbeeld.nl'); assert.equal(a.trainer, 'Wahoo KICKR');
    assert.equal(a.waarom, 'Vanuit de zetel elke dag'); assert.equal(a.vragen, 'ja'); assert.equal(a.bron, 'demo'); assert.equal(a.van, 'baan', 'niet de regel die met Van begint');
  }
  const leeg = A.leesAanmelding('naam\nBo\nemail\n\nwaarom\n-', 'Bo <bo@voorbeeld.nl>');
  assert.equal(leeg.email, 'bo@voorbeeld.nl', 'e-mail uit het antwoordadres');
  assert.equal(leeg.waarom, '', 'geen antwoord');
  assert.equal(A.leesAanmelding('iets anders', ''), null, 'geen aanmelding');
});

test('Aanmelding: welkomstmail met code en link, teller zonder namen', async () => {
  const A = await loadAanvragen();
  const m = A.welkom('Anna', 'BLITZ26');
  assert.match(m.tekst, /^Hoi Anna,/);
  assert.match(m.tekst, /https:\/\/wattblitz\.nl\/welkom\/\?code=BLITZ26#code/);
  assert.ok(!/BLITZ26/.test(A.bevestiging('Anna').tekst), 'de bevestiging bevat nog geen code');
  const rij = (mail, toegang) => [new Date(), 'X', mail, '', '', 'ja', 'home', '-', toegang, '', ''];
  assert.equal(JSON.stringify(A.teller([rij('a@b.nl', false), rij('c@d.nl', true), rij('e@f.nl', ''), rij('', false)])), JSON.stringify({ wachtend: 2, toegang: 1, totaal: 3 }));
});

test('Dashboard: backlog wordt een bord met korte titels per kolom', async () => {
  const { parseBacklog, shortTitle, groupOf } = await import('../tools/dashboard-data.mjs');
  assert.equal(shortTitle('Workouts: medailles en bogen op de weg. Meer tekst.'), 'Workouts: medailles en bogen op de weg');
  assert.equal(shortTitle('Eigen iPhone-app (bijv. met Capacitor), alleen als Bluefy tegenvalt. Vraagt een account.'), 'Eigen iPhone-app (bijv. met Capacitor), alleen als Bluefy tegenvalt');
  assert.equal(shortTitle('**Pakket 4, vervolg.** Verder opdelen'), 'Pakket 4, vervolg');
  const md = '## Jij aan zet\n\n| # | Wat | Bron | Grootte |\n|---|---|---|---|\n| WB-1 | Mail sturen. Daarna wachten. | zelf | S |\n\n## Publieke beta\n\n| # | Wat | Grootte |\n|---|---|---|\n| WB-2 | Naam checken. | S |\n\n## Gedaan (recent)\n- **WB-3 Iets moois** (zelf): uitleg\n- 📊 Telling (zelf): uitleg\n';
  const c = parseBacklog(md);
  assert.deepEqual(c.map((x) => [x.id, x.kolom, x.titel, x.bron, x.grootte]), [
    ['WB-1', 'Jij: regelen', 'Mail sturen', 'zelf', 'S'],
    ['WB-2', 'Later', 'Naam checken', '', 'S'],
    ['WB-3', 'Klaar', 'Iets moois', '', ''],
    ['klaar-2', 'Klaar', '📊 Telling', '', ''],
  ]);
  assert.equal(groupOf('/code/aangevraagd/indewaaier'), 'Code aangevraagd');
  assert.equal(groupOf('/deel/uitslag'), 'Gedeeld');
  // GoatCounter bewaart gebeurtenissen zonder voorloopslash en met de editie ervoor
  const { splitPath } = await import('../tools/dashboard-data.mjs');
  assert.equal(groupOf('code/aangevraagd/home'), 'Code aangevraagd');
  assert.deepEqual(splitPath('lsrf/slot/koers'), { editie: 'lsrf', groep: 'Op slot geklikt', detail: 'koers' });
  assert.deepEqual(splitPath('/indewaaier/home'), { editie: 'indewaaier', groep: 'Scherm', detail: 'home' });
  assert.deepEqual(splitPath('/welkom/indewaaier'), { editie: '', groep: 'Landingspagina', detail: 'indewaaier' });
  assert.deepEqual(splitPath('code/aangevraagd/home'), { editie: '', groep: 'Code aangevraagd', detail: 'home' });
  assert.deepEqual(splitPath('/welcome'), { editie: '', groep: 'Scherm', detail: 'welcome' });
});

test('dashboard-analytics: telpaden worden ritten, banen, sterren en schermen', async () => {
  const { parseEvent } = await import('../tools/dashboard-data.mjs');
  const ev = (editie, soort, wat = '', extra = '', kamer = false) => ({ editie, soort, wat, extra, kamer });
  assert.deepEqual(parseEvent('rit/start/race/trainer'), ev('', 'rit-start', 'race', 'trainer'));
  assert.deepEqual(parseEvent('rit/klaar/workout-zen/demo/kamer'), ev('', 'rit-klaar', 'workout-zen', 'demo', true));
  assert.deepEqual(parseEvent('demo/rit/gestopt/tt/demo'), ev('demo', 'rit-gestopt', 'tt', 'demo'));
  assert.deepEqual(parseEvent('parcours/polder'), ev('', 'parcours', 'polder'));
  assert.deepEqual(parseEvent('spel/multiplayer/3-spelers'), ev('', 'spel', 'multiplayer', '3-spelers'));
  assert.deepEqual(parseEvent('spel/solo'), ev('', 'spel', 'solo'));
  assert.deepEqual(parseEvent('lsrf/ster/4/race'), ev('lsrf', 'ster', '4', 'race'));
  assert.deepEqual(parseEvent('code/ingevuld/indewaaier'), ev('', 'code-ingevuld', 'indewaaier'));
  assert.deepEqual(parseEvent('welkom/knop/speel'), ev('', 'landing-knop', 'speel'));
  assert.deepEqual(parseEvent('/welkom/chatgpt'), ev('', 'landing', 'chatgpt'));
  assert.deepEqual(parseEvent('/demo/home'), ev('demo', 'scherm', 'home'));
  assert.deepEqual(parseEvent('/setup'), ev('', 'scherm', 'setup'));
  assert.deepEqual(parseEvent('indewaaier/toegang/open/menu'), ev('indewaaier', 'toegang', 'menu'));
  assert.deepEqual(parseEvent('deel/uitslag'), ev('', 'deel', 'uitslag'));
  assert.deepEqual(parseEvent('remote-verbonden'), ev('', 'gebeurtenis', 'remote-verbonden'));
});

// ---------- muziekkanalen: mute en volgende ----------
test('muziekkanalen: Club Blitz, 8bit Blitz en dan de radiozenders één voor één, en weer van voren af', async () => {
  const { audio, CHANNELS, STATIONS } = await import('../js/audio.js');
  assert.deepEqual(CHANNELS.slice(0, 2).map((c) => c.name), ['Club Blitz', '8bit Blitz']);
  assert.deepEqual(CHANNELS.slice(2).map((c) => c.id), Object.keys(STATIONS));
  audio.setChannel('club');
  const seen = [audio.channel()];
  for (let i = 0; i < CHANNELS.length; i++) { audio.nextChannel(); seen.push(audio.channel()); }
  assert.deepEqual(seen, [...CHANNELS.map((c) => c.id), 'club'], 'na de laatste zender weer Club Blitz');
  assert.match(audio.nextChannel(), /8bit Blitz/);
  assert.match(audio.nextChannel(), /FIP Groove · funk/);
  audio.setChannel('bestaat-niet');
  assert.equal(audio.channel(), 'club');
});

test('muziekkanalen: de oude keuze "soort muziek" wordt een kanaal', async () => {
  const { channelOf } = await import('../js/audio.js');
  assert.equal(channelOf({}), 'club');
  assert.equal(channelOf({ sound: 'club' }), 'club');
  assert.equal(channelOf({ sound: 'arcade' }), 'arcade');
  assert.equal(channelOf({ sound: 'radio' }), 'fipgroove');
  assert.equal(channelOf({ channel: 'kexp', sound: 'arcade' }), 'kexp');
  assert.equal(channelOf({ channel: 'weg', sound: 'arcade' }), 'arcade');
});

test('muziekkanalen: in beeld een mute- en een volgende-knop, in de instellingen alleen volume en een overzicht', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="h-mute"/);
  assert.match(html, /id="h-music"/);
  assert.match(html, /data-a="music"/, 'ook op de telefoon als stuur');
  assert.match(html, /data-a="track"/);
  assert.doesNotMatch(html, /id="p-sound"|id="p-music"/, 'geen muziekkeuze meer in de instellingen');
  assert.match(html, /id="p-mvol"/);
  assert.match(html, /id="p-channels"/);
  const { REMOTE_ACTIONS } = await import('../js/remote.js');
  assert.ok(REMOTE_ACTIONS.includes('music') && REMOTE_ACTIONS.includes('track'));
});

test('telefoon als stuur: rechtzetten is een grote knop onderin en alles past ook liggend met adresbalk', async () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const from = html.indexOf('<div class="rc-mid">');
  const mid = html.slice(from, html.indexOf('</div>', from));
  assert.ok(!mid.includes('id="rc-center"'), 'rechtzetten staat niet meer tussen de kleine knoppen');
  assert.match(html, /id="rc-center" class="rc-wide"/);
  assert.equal((mid.match(/<button/g) || []).length, 8, 'twee rijen van vier');
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 380px\)/, 'compacte stand voor weinig hoogte');
  assert.match(css, /\.rc-wide \{ grid-column: 1 \/ -1; grid-row: 3; \}/);
});

test('telefoon als stuur: in een workout is de elleboogknop de knop om een blok over te slaan', async () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const { REMOTE_ACTIONS } = await import('../js/remote.js');
  assert.ok(REMOTE_ACTIONS.includes('skip'), 'de telefoon mag overslaan sturen');
  assert.match(html, /<button id="rc-elbow"(?![^>]*data-a)/, 'de knop kiest zelf tussen elleboogje en overslaan');
  assert.match(main, /sk: !!wk && !wk\.koers && !room/, 'alleen in een workout, niet in koerstraining of kamer');
  assert.match(main, /rc\.press\('skip'\)/);
});

// ---------- WB-125: de eerste 5 minuten ----------
test('WB-125: nieuwe speler op tablet of laptop koppelt eerst zijn telefoon; op een telefoon of in de artifact niet', async () => {
  const { firstSteps, nextStep } = await import('../js/eerste.js');
  assert.deepEqual(firstSteps({ phone: false, hosted: false }), ['rider', 'dev', 'phone', 'fix', 'try', 'menu']);
  assert.deepEqual(firstSteps({ phone: true, hosted: false }), ['rider', 'dev', 'menu']);
  assert.deepEqual(firstSteps({ phone: false, hosted: true }), ['rider', 'dev', 'menu']);
  assert.equal(nextStep('dev', { phone: false, hosted: false }), 'phone');
  assert.equal(nextStep('dev', { phone: true, hosted: false }), 'menu');
  assert.equal(nextStep('try', { phone: false, hosted: false }), 'menu');
  assert.equal(nextStep('onbekend', { phone: false, hosted: false }), 'menu');
});

test('WB-125: kaart "Je eerste rit" tot er een rit op staat', async () => {
  const { firstRide, FIRST_RIDE } = await import('../js/eerste.js');
  assert.equal(firstRide({ races: 0, km: 0 }), true);
  assert.equal(firstRide({ races: 1, km: 0 }), false);
  assert.equal(firstRide({ races: 0, km: 2.5 }), false);
  assert.deepEqual(FIRST_RIDE, { track: 'polder', laps: 1, bots: 4 });
  assert.ok(getTrack(FIRST_RIDE.track));
});

test('WB-125: koppellink /k/CODE opent meteen het stuur', async () => {
  const { koppelUrl, koppelCode } = await import('../js/eerste.js');
  assert.equal(koppelUrl('https://wattblitz.nl/', 'JTHV'), 'https://wattblitz.nl/k/JTHV');
  assert.deepEqual(koppelCode('/k/jthv'), { base: '/', code: 'JTHV' });
  assert.deepEqual(koppelCode('/V1/k/ABCD/'), { base: '/V1/', code: 'ABCD' });
  assert.equal(koppelCode('/k/AB1'), null);
  assert.equal(koppelCode('/welkom/'), null);
  // de 404-pagina stuurt door naar de game met #remote-CODE
  const html = fs.readFileSync(new URL('../404.html', import.meta.url), 'utf8');
  assert.match(html, /#remote-/);
});

test('WB-125: de koppellink gaat niet langs de landingspagina (ook zonder toegangscode)', async () => {
  const G = await loadGate();
  for (const h of ['#remote-JTHV', '#remote']) {
    const loc = fakeLoc('https://wattblitz.nl/' + h);
    assert.equal(G.run(loc, memLS(), undefined), true, 'gratis banen, geen volledig spel');
    assert.equal(loc.replaced, null, h);
  }
});

test('WB-125: stuur proberen telt pas als alle vier de vinkjes staan', async () => {
  const { trySteer, tryDone } = await import('../js/eerste.js');
  const t = {};
  trySteer(t, -0.8);
  assert.ok(!t.steer, 'alleen links is nog niet gestuurd');
  trySteer(t, 0.9);
  assert.ok(t.steer);
  assert.equal(tryDone(t), false);
  Object.assign(t, { center: true, hop: true, rocket: true });
  assert.equal(tryDone(t), true);
});

test('WB-125: stuur proberen begint meteen en zet geen records of spoken (ook niet na een hele ronde)', async () => {
  const { Race } = await import('../js/game.js');
  const tr = getTrack('polder');
  const g = new Race({ track: tr, laps: 20, seed: 3, room: null, isHost: true, ns: 'demo', trial: true, rolling: true, riders: [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }],
    profile: { ftp: 250, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'makkelijk', ghost: null, ghostLap: false, ghostSeg: false,
    getPower: () => ({ power: 400, cadence: 90 }), getSteer: () => 0, emit: () => {} });
  assert.equal(g.state, 'race');
  for (let i = 0; i < 40000 && g.me.dist < tr.length * 1.2; i++) g.update(0.04);
  assert.ok(g.me.dist >= tr.length * 1.2, 'een ronde gereden');
  assert.deepEqual(g.prs, []);
  assert.equal(g.lastLap ?? null, null, 'geen rondetijd');
});

test('WB-127 vrije rit: duur van een parcours met de fietsfysica van het spel', async () => {
  const { planStats, lapSecs, effWatt } = await import('../js/vrijerit.js');
  // Eerlijk: iedereen op zijn eigen FTP is even snel; zonder eerlijk telt watt per kilo.
  assert.equal(effWatt({ ftp: 300, weight: 75, fair: true }), effWatt({ ftp: 180, weight: 75, fair: true }));
  assert.ok(effWatt({ ftp: 300, weight: 75, fair: false }) > effWatt({ ftp: 200, weight: 75, fair: false }));
  // Klimmen kost tijd: de Vulkaanpas (5 km, bergop) is per km trager dan de vlakke Neon Polder.
  const w = effWatt();
  assert.ok(lapSecs('vulkaan', w) / 5 > lapSecs('polder', w) / 4);
  // Meer vermogen = sneller rond.
  assert.ok(lapSecs('polder', 200) < lapSecs('polder', 140));
  const st = planStats([{ track: 'polder', laps: 2 }, { track: 'modder', laps: 3 }], { watt: w, warm: true, cool: true });
  assert.equal(st.inUit, 14);
  assert.ok(Math.abs(st.km - (getTrack('polder').length * 2 + getTrack('modder').length * 3) / 1000) < 1e-9);
  assert.equal(st.min, Math.round(st.rideMin) + 14);
  assert.ok(st.rideMin > 10 && st.rideMin < 40, `rijtijd ${st.rideMin}`);
});

test('WB-127 vrije rit: Verras me maakt een parcours op maat', async () => {
  const { suggestPlan, planStats, effWatt } = await import('../js/vrijerit.js');
  const w = effWatt(), cx = (id) => !!TRACK_DEFS.find((d) => d.id === id).cx;
  for (const ter of ['weg', 'veld', 'mix']) for (const dur of [30, 60, 90]) for (let seed = 1; seed <= 12; seed++) {
    const p = suggestPlan({ dur, ter, climb: 'mid', warm: true, cool: true, watt: w, seed });
    assert.ok(p.length >= 1 && p.length <= 8);
    // nooit twee keer dezelfde baan achter elkaar (dan worden het meer rondes)
    for (let i = 1; i < p.length; i++) assert.notEqual(p[i].track, p[i - 1].track);
    for (const e of p) assert.ok(e.laps >= 1 && e.laps <= (cx(e.track) ? 5 : 3));
    if (ter === 'weg') assert.ok(p.every((e) => !cx(e.track)));
    if (ter === 'veld') assert.ok(p.every((e) => cx(e.track)));
    const m = planStats(p, { watt: w, warm: true, cool: true }).min;
    assert.ok(m >= dur * 0.75 && m <= dur * 1.3, `${ter} ${dur} min: ${m}`);
  }
  // hetzelfde zaadje = hetzelfde voorstel; een ander zaadje meestal iets anders
  const a = JSON.stringify(suggestPlan({ seed: 5 })), b = JSON.stringify(suggestPlan({ seed: 5 }));
  assert.equal(a, b);
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map((seed) => JSON.stringify(suggestPlan({ seed })))).size > 3);
  // Meer klimmen = gemiddeld meer hoogtemeters
  const hm = (climb) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].reduce((s, seed) => s + planStats(suggestPlan({ ter: 'weg', climb, seed }), { watt: w }).hm, 0);
  assert.ok(hm('high') > hm('low'));
  // Alleen open banen (bijvoorbeeld in de demo)
  const p = suggestPlan({ ter: 'mix', open: ['polder', 'modder'], seed: 3 });
  assert.ok(p.every((e) => ['polder', 'modder'].includes(e.track)));
});

test('WB-132 de balk onderin staat in Safari niet onder de rand (sticky zonder negatieve bottom)', async () => {
  const css = (await import('node:fs')).readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const rules = [...css.matchAll(/\.setup-bar\s*\{([^}]*)\}/g)].map((m) => m[1]).join(';');
  // sticky binnen #ui viel op de iPhone onder de rand: vast aan het scherm, met ruimte voor de thuisbalk
  assert.match(rules, /position:\s*fixed/);
  assert.match(rules, /bottom:\s*0/);
  assert.match(rules, /safe-area-inset-bottom/);
  assert.doesNotMatch(rules, /bottom:\s*calc\(-/, 'negatieve bottom: Safari rekent sticky vanaf de rand, niet de padding');
  assert.doesNotMatch(rules, /margin[^;]*calc\(-1/, 'negatieve marge onder de balk');
});

test('Stuurhulp: zonder stuur standaard aan, tot je zelf kiest (nieuwe speler fietste in de berm)', async () => {
  const { assistOn } = await import('../js/storage.js');
  assert.equal(assistOn({ assist: false }, false), true, 'geen stuur, nooit gekozen: aan');
  assert.equal(assistOn({ assist: false }, true), false, 'stuur gekoppeld, nooit gekozen: uit');
  assert.equal(assistOn({ assist: false, assistSet: true }, false), false, 'zelf uitgezet blijft uit');
  assert.equal(assistOn({ assist: true, assistSet: true }, true), true, 'zelf aangezet blijft aan');
});

test('Stuurhulp: zonder sturen rustig net links of rechts van het midden, niet langs de rand', async () => {
  const { Race } = await import('../js/game.js');
  const riders = [{ id: 'p0', name: 'Ik', color: '#fff', kind: 'me' }];
  const race = new Race({ track: getTrack('polder'), laps: 3, seed: 3, riders, room: null, isHost: true, ns: 'demo', training: true,
    profile: { ftp: 200, fair: true, weight: 75, assist: true, trainerFeel: 50 }, difficulty: 'normaal', ghost: null,
    getPower: () => ({ power: 200, cadence: 90 }), getSteer: () => 0, emit: () => {}, mode: 'warm', timed: 400, rolling: true });
  race.me.x = -0.95;
  const xs = [];
  for (let i = 0; i < 120 * 25; i++) { race.update(0.04); if (i % 25 === 0) xs.push(race.me.x); }
  const late = xs.slice(20);
  assert.ok(late.every((x) => Math.abs(x) < 0.45), `te ver van het midden: ${Math.max(...late.map(Math.abs)).toFixed(2)}`);
  assert.ok(late.some((x) => x < -0.1) && late.some((x) => x > 0.1), 'wisselt van links naar rechts');
  const step = Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i])));
  assert.ok(step < 0.35, `rustig: ${step.toFixed(2)} per seconde`);
});

test('Foutvanger: korte regel met bestand en regel, en hooguit de laatste paar fouten bewaard', async () => {
  const vm = await import('node:vm');
  const ctx = { WBFOUT_NORUN: true };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(new URL('../js/fouten.js', import.meta.url), 'utf8'), ctx);
  const F = ctx.WBFout;
  assert.equal(F.line('TypeError: x is null', 'https://wattblitz.nl/js/main.js?v=3', 120, 7), 'TypeError: x is null @main.js:120:7');
  assert.equal(F.line('', '', 0, 0), 'onbekende fout');
  let list = [];
  for (let i = 0; i < F.MAX + 3; i++) list = F.add(list, 'f' + i);
  assert.equal(list.length, F.MAX);
  assert.equal(list.at(-1), 'f' + (F.MAX + 2));
  const ls = memLS({ [F.KEY]: 'kapot{' });
  assert.deepEqual([...F.read(ls)], []);
  // in index.html vóór de game geladen, zodat ook laadfouten van de modules gevangen worden
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('js/fouten.js') > 0 && html.indexOf('js/fouten.js') < html.indexOf('js/main.js'));
});

test('WB-138: Verder en Eerste rit tekenen hun hoogteprofiel zonder extra canvas', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['sum-prof', 'h-prof']) {
    const tag = html.match(new RegExp('<(\\w+) id="' + id + '"'))?.[1];
    assert.equal(tag, 'svg', id);
  }
});

test('WB-138: de baan en de renners gebruiken dezelfde hoogteschaal, ook op een vlak parcours', async () => {
  const { hoogteprofiel } = await import('../js/hoogteprofiel.js');
  const vlak = hoogteprofiel({ segs: [{ y1: 5 }, { y1: 5 }] }, 46);
  assert.equal(vlak.y(5), 41);
  assert.equal(vlak.paden.length, 1);
  for (const d of TRACK_DEFS) {
    const track = getTrack(d.id);
    const { y, paden } = hoogteprofiel(track, 46);
    assert.ok(paden.length > 0);
    for (const s of track.segs) assert.ok(y(s.y1) >= 9 && y(s.y1) <= 41, d.id);
    assert.ok(paden.every(p => !/NaN|Infinity/.test(p.d)));
    assert.ok(paden.some(p => p.d.startsWith('M0,46V')));
    assert.ok(paden.at(-1).d.endsWith(`H${track.n}V46Z`));
  }
});

test('WB-138: het hoogteprofiel sluit kleurvlakken aan op de grens van elk segment', async () => {
  const { hoogteprofiel } = await import('../js/hoogteprofiel.js');
  const segs = [{ y1: 10 }, { y1: 16 }, { y1: 22, zone: 'sprint' }, { y1: 16, zone: 'climb', cobble: true }];
  const { paden } = hoogteprofiel({ segs, theme: { sprint: '#ff3fa4' } }, 46);
  assert.deepEqual(paden, [
    { kleur: '#7a5cff', d: 'M0,46V41H1V25H2V46Z' },
    { kleur: '#ff3fa4', d: 'M2,46V9H3V46Z' },
    { kleur: '#c9631a', d: 'M3,46V25H4V46Z' },
  ]);
});

test('WB-138: Safari kiest kant-en-klare clubklanken zonder lokale audiorender', async () => {
  const { gebruikClubBestand } = await import('../js/clubsound.js');
  assert.equal(gebruikClubBestand('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1.15 Mobile/15E148'), true);
  assert.equal(gebruikClubBestand('Mozilla/5.0 (iPad) AppleWebKit/605.1.15 CriOS/135.0 Mobile/15E148 Safari/604.1'), true);
  assert.equal(gebruikClubBestand('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'), true);
  assert.equal(gebruikClubBestand('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'), false);
});

test('WB-138: voorbereiden en starten delen één download, bij fouten kan het opnieuw', async () => {
  const { makeClub } = await import('../js/clubsound.js');
  let n = 0;
  const ctx = { currentTime: 0, createGain: () => ({ connect() {}, gain: { setTargetAtTime() {} } }) };
  const club = makeClub(ctx, {}, async () => {
    n++;
    if (n === 1) throw Error('offline');
    return {};
  });
  await assert.rejects(club.prepare('disco'), /offline/);
  await Promise.all([club.prepare('disco'), club.setStyle('disco')]);
  assert.equal(n, 2);
  assert.equal(club.style, 'disco');
});

test('WB-138: elke Club Blitz-stijl heeft een audiobestand', async () => {
  const { CLUB_ORDER } = await import('../js/clubsound.js');
  for (const style of CLUB_ORDER) {
    const file = new URL('../data/club/' + style + '.mp3', import.meta.url);
    assert.ok(fs.statSync(file).size > 0, style);
  }
});

test('Remote stuur: verbinden probeert het een paar keer, en de melding gaat over je tablet of laptop (geen race of game)', async () => {
  globalThis.location ??= { search: '' }; globalThis.window ??= globalThis;
  const { RemoteCtl, rcError } = await import('../js/remote.js');
  // Lukt het pas bij de derde poging (de tablet was net opnieuw aangemeld), dan is de telefoon gewoon verbonden.
  const ctl = new RemoteCtl(null);
  ctl.retryWait = 0;
  let n = 0;
  ctl._join = async () => { if (++n < 3) throw rcError('weg'); };
  await ctl.connect('abcd', 'Bo');
  ctl.stop();
  assert.equal(n, 3);
  // Lukt het steeds niet: een duidelijke melding, per soort fout, zonder 'game' of 'race' (dat leek op meedoen aan een race).
  const ctl2 = new RemoteCtl(null);
  ctl2.retryWait = 0;
  let m = 0;
  ctl2._join = async () => { m++; throw rcError('traag'); };
  await assert.rejects(ctl2.connect('ABCD', 'Bo'), (e) => e.kind === 'traag' && !/game|race/i.test(e.message));
  assert.equal(m, 3);
  for (const k of ['weg', 'traag', 'net']) {
    const e = rcError(k);
    assert.equal(e.kind, k);
    assert.match(e.message, /tablet of laptop/);
    assert.doesNotMatch(e.message, /game|race/i);
  }
});

test('WB-140: apparaten koppelen kan ook vanuit het keuzescherm en het pauzemenu, als venster', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const top = html.slice(html.indexOf('class="setup-top"'), html.indexOf('id="lobby-box"'));
  assert.match(top, /id="setup-devs"/, 'chips bovenin het keuzescherm');
  assert.match(html, /id="dev-sheet"/);
  assert.ok(html.indexOf('id="dev-sheet"') < html.indexOf('id="overlay"'), 'QR-code en diagnose (overlay) komen boven het venster');
  const body = html.slice(html.indexOf('id="dev-body"'), html.indexOf('id="b-dev-skip"'));
  for (const id of ['b-trainer', 'b-hr', 'b-remote', 'b-diag']) assert.ok(body.includes(`id="${id}"`), id + ' zit in het koppelblok');
  assert.match(main, /id="ov-dev"/, 'knop in het pauzemenu');
  assert.match(main, /\$\('setup-devs'\)\.onclick = openDevices/);
  assert.match(main, /\$\('ov-dev'\)\.onclick = openDevices/);
});

test('Kop van het keuzescherm in twee lagen: terug en apparaten op één regel, daaronder de titel groot', async () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const top = html.slice(html.indexOf('class="setup-top"'), html.indexOf('id="lobby-box"'));
  const nav = top.slice(top.indexOf('class="st-nav"'), top.indexOf('id="setup-title"'));
  assert.match(nav, /id="b-back"/);
  assert.match(nav, /<button[^>]*id="setup-devs"/, 'apparaten als één knop naast terug');
  assert.match(top, /<h1 id="setup-title" class="setup-h"/, 'de titel is de kop van het scherm');
  const { devPill } = await import('../js/devpill.js');
  // Zonder trainer: demo-modus en koppelen; wat wel verbonden is, staat er groen bij.
  const demo = devPill({ trainer: false, steer: '', hr: false });
  assert.equal(demo.cls, 'demo');
  assert.match(demo.html, /Demo-modus/); assert.match(demo.html, /Koppelen/);
  const half = devPill({ trainer: false, steer: 'Telefoon', hr: false });
  assert.match(half.html, /class="on"[^<]*Telefoon/);
  // Met trainer: groen, met wat er verbonden is.
  const ok = devPill({ trainer: true, steer: 'Telefoon', hr: true });
  assert.equal(ok.cls, 'ok');
  assert.match(ok.html, /Trainer/); assert.match(ok.html, /Telefoon/); assert.doesNotMatch(ok.html, /Demo|Koppelen/);
  const seek = devPill({ trainer: false, seeking: true, steer: '', hr: false });
  assert.match(seek.html, /Zoeken/);
});

test('Remote stuur: bij een mislukte verbinding een korte samenvatting van wat WebRTC probeerde (voor de statistieken)', async () => {
  globalThis.location ??= { search: '' }; globalThis.window ??= globalThis;
  const { iceSummary } = await import('../js/net.js');
  const stats = [
    { type: 'local-candidate', candidateType: 'host' }, { type: 'local-candidate', candidateType: 'srflx' },
    { type: 'remote-candidate', candidateType: 'host' },
    { type: 'candidate-pair', state: 'failed' },
  ];
  assert.equal(iceSummary('failed', stats), 'ice-failed/hier-host-srflx/daar-host/geen-relay');
  // Een tussenstation (TURN) gevonden: dat staat er dan bij.
  assert.equal(iceSummary('checking', [{ type: 'local-candidate', candidateType: 'relay' }]), 'ice-checking/hier-relay/daar-geen/relay');
  assert.equal(iceSummary(undefined, []), 'ice-onbekend/hier-geen/daar-geen/geen-relay');
});

test('Sturen met de bewegingssensor of een Sterzo: een knop in beeld om het stuur recht te zetten', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const btns = html.slice(html.indexOf('class="h-btns"'), html.indexOf('</div>', html.indexOf('class="h-btns"')));
  assert.match(btns, /<button id="h-center"[^>]*class="hidden"[^>]*aria-label="Stuur recht zetten"/);
  assert.match(main, /\$\('h-center'\)\.classList\.toggle\('hidden', !\(sterzo\.connected \|\| gyro\.on\)\)/, 'alleen met een stuur dat je recht kunt zetten');
  assert.match(main, /\$\('h-center'\)\.addEventListener\('pointerdown'/);
});

test('WB-141: eigen tussenstation gaat voor dat van PeerJS; de gebruikte route wordt geteld', async () => {
  globalThis.location ??= { search: '' }; globalThis.window ??= globalThis;
  const { iceServers, routeOf, OWN_TURN } = await import('../js/net.js');
  const own = { urls: ['turn:relay.voorbeeld:443'], username: 'u', credential: 'c' };
  assert.ok(iceServers([own]).includes(own));
  assert.doesNotMatch(JSON.stringify(iceServers([own])), /peerjs/);
  assert.match(JSON.stringify(iceServers([])), /turn\.peerjs\.com/);
  assert.ok(Array.isArray(OWN_TURN));
  const rows = (type) => [{ type: 'transport', selectedCandidatePairId: 'p' }, { id: 'p', type: 'candidate-pair', localCandidateId: 'l', remoteCandidateId: 'r' },
    { id: 'l', type: 'local-candidate', candidateType: type }, { id: 'r', type: 'remote-candidate', candidateType: 'host' }];
  assert.equal(routeOf(rows('relay')), 'relay');
  assert.equal(routeOf(rows('host')), 'direct');
  assert.equal(routeOf([]), '');
});

test('WB-141: tegoed van het tussenstation: percentage, waarschuwing en kaart op het dashboard', async () => {
  const { summarize } = await import('../tools/turn-tegoed.mjs');
  const { tegoedKaart } = await import('../tools/dashboard-data.mjs');
  const now = new Date('2027-01-10T06:00:00Z');
  const ok = summarize({ quotaInGB: 20, usageInGB: 2, overageInGB: 0 }, now);
  assert.equal(ok.procent, 10);
  assert.equal(tegoedKaart(ok, now), null);
  const vol = summarize({ quotaInGB: 20, usageInGB: 15, overageInGB: 0 }, now);
  assert.equal(vol.procent, 75);
  assert.equal(tegoedKaart(vol, now).kolom, 'Jij: regelen');
  assert.match(tegoedKaart(vol, now).titel, /75%/);
  // Al drie dagen niet gemeten: ook melden.
  assert.match(tegoedKaart(ok, new Date('2027-01-14T06:00:00Z')).titel, /niet gemeten/);
  assert.equal(tegoedKaart(null, now), null);
  assert.throws(() => summarize({ error: 'x' }, now));
});

test('WB-141: het eigen tussenstation staat ingevuld, ook via poort 443 en versleuteld; geen geheime sleutel', async () => {
  globalThis.location ??= { search: '' }; globalThis.window ??= globalThis;
  const { iceServers, OWN_TURN } = await import('../js/net.js');
  const urls = OWN_TURN.flatMap((s) => s.urls);
  assert.ok(urls.includes('turn:global.relay.metered.ca:443'));
  assert.ok(urls.includes('turns:global.relay.metered.ca:443?transport=tcp'), 'voor netwerken die alleen versleuteld verkeer doorlaten');
  for (const s of OWN_TURN) assert.ok(s.username && s.credential);
  // Chrome wordt traag bij te veel adressen.
  assert.ok(iceServers().flatMap((s) => s.urls).length <= 5);
  assert.doesNotMatch(fs.readFileSync(new URL('../js/net.js', import.meta.url), 'utf8'), /secretKey=/);
});

test('WB-141: een geweigerde tegoedmeting zegt wat er mis kan zijn, zonder de sleutel te tonen; spaties tellen niet mee', async () => {
  const { meet } = await import('../tools/turn-tegoed.mjs');
  let url = '';
  const weigert = async (u) => { url = u; return { ok: false, status: 401, text: async () => '{"message":"Invalid API Key abc123geheim"}' }; };
  await assert.rejects(meet(' mijnapp\n', ' abc123geheim \n', weigert), (e) => {
    assert.match(e.message, /401/); assert.match(e.message, /12 tekens/); assert.match(e.message, /Developers/);
    assert.match(e.message, /Invalid API Key/); assert.doesNotMatch(e.message, /abc123geheim/);
    return true;
  });
  assert.equal(url, 'https://mijnapp.metered.live/api/v1/turn/current_usage?secretKey=abc123geheim');
  // Het hele adres ingevuld in plaats van alleen de naam: ook goed.
  await assert.rejects(meet('https://mijnapp.metered.live/', 'x', weigert));
  assert.match(url, /^https:\/\/mijnapp\.metered\.live\/api/);
  await assert.rejects(meet('evil.com', 'x', weigert), /METERED_APP/);
});
