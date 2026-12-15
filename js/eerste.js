// De eerste 5 minuten (WB-125), alleen voor nieuwe spelers (P.onboarded nog niet gezet).
// Tablet of laptop: renner, trainer en hartslag, telefoon als stuur koppelen, vastzetten, stuur proberen, menu.
// Op een telefoon zelf, of waar het remote stuur niet werkt (artifact): zonder de telefoonstappen.
export const FIRST_STEPS = ['rider', 'dev', 'phone', 'fix', 'try', 'menu'];

export function firstSteps({ phone, hosted }) {
  return phone || hosted ? ['rider', 'dev', 'menu'] : FIRST_STEPS;
}
export function nextStep(step, opts) {
  const s = firstSteps(opts), i = s.indexOf(step);
  return i < 0 ? 'menu' : s[Math.min(s.length - 1, i + 1)];
}

// Kaart "Je eerste rit" in het menu: tot er een rit op staat.
export const firstRide = (stats) => !(stats?.races > 0 || stats?.km > 0);
// De eerste rit: Neon Polder, 1 ronde, 5 renners (jij en 4 bots).
export const FIRST_RIDE = { track: 'polder', laps: 1, bots: 4 };

// Koppellink voor de QR-code: opent op de telefoon meteen het stuur (zie 404.html), niet de landingspagina.
// base = de map van de game (bv. https://wattblitz.nl/).
export const koppelUrl = (base, code) => `${base}k/${code}`;
// Uit een pad als /k/JTHV: de map van de game en de code, of null.
export function koppelCode(path) {
  const m = /^(.*\/)k\/([a-z]{4})\/?$/i.exec(path || '');
  return m ? { base: m[1], code: m[2].toUpperCase() } : null;
}

// Stuur proberen: vier vinkjes. Sturen telt pas als je beide kanten op bent geweest.
export const TRY_CHECKS = [['center', 'Recht gezet'], ['steer', 'Gestuurd'], ['hop', 'Gesprongen'], ['rocket', 'Vuurpijl']];
export function trySteer(t, steer) {
  if (steer < -0.45) t.left = true;
  if (steer > 0.45) t.right = true;
  if (t.left && t.right) t.steer = true;
  return t;
}
export const tryDone = (t) => TRY_CHECKS.every(([k]) => !!t[k]);
