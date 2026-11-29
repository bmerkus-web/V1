// Waar het vermogen vandaan komt: de trainer, of (alleen in een demo-rit) het toetsenbord/scherm.
// Regels:
// - Verbonden trainer: vermogen en cadans per meetwaarde; ouder dan 3 s = 0 (verbonden is nog niet "data").
// - Een rit die met een trainer begon (ns 'real') blijft een echte rit: valt de trainer weg, dan 0 W (uitrollen
//   tot hij terug is), nooit toetsenbordvermogen. Zo komt er geen demo-invoer in je echte records.
// - Zonder trainer begonnen: demo-vermogen.
export const STALE_MS = 3000;

export function readPower({ trainer, hr = 0, now = performance.now(), realRide = false, demo }) {
  if (trainer.connected) {
    const p = now - (trainer.powerAt || 0) > STALE_MS ? 0 : trainer.power;
    const c = now - (trainer.cadenceAt || 0) > STALE_MS ? 0 : trainer.cadence;
    return { power: p, cadence: c, hr, src: 'trainer' };
  }
  if (realRide) return { power: 0, cadence: 0, hr, src: 'lost' };
  return { ...demo(), hr, src: 'demo' };
}
