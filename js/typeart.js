// Grappige plaatjes bij je renner-type: een stripfiguur op een fiets met een eigen grap per type.
const SKIN = '#ffcfa0', EDGE = '#12032e';
// Fiets en renner van opzij. o: dikke bovenbenen, platte rug (aero), schijfwiel, opstaan, helm, kleur.
function rider(o = {}) {
  const c = o.color || '#ff3fa4', thigh = o.thigh || 7, lean = o.aero ? 14 : o.stand ? -6 : 0;
  const sx = 98, sy = o.stand ? 52 : 62; // heup
  const hx = sx + 26 + lean * 0.4, hy = sy - 30 + (o.aero ? 14 : 0); // schouders
  const wheel = (x) => (o.disc && x > 100
    ? `<circle cx="${x}" cy="108" r="22" fill="#2b2f4a" stroke="#7df9ff" stroke-width="3"/>`
    : `<circle cx="${x}" cy="108" r="22" fill="none" stroke="#f5f5ff" stroke-width="4"/><circle cx="${x}" cy="108" r="2" fill="#f5f5ff"/>`);
  return `${wheel(58)}${wheel(148)}
    <path d="M58 108 L90 76 L128 76 L148 108 M90 76 L104 108 L58 108 M128 76 L112 108" fill="none" stroke="#7df9ff" stroke-width="4" stroke-linejoin="round"/>
    <path d="M${sx} ${sy + 8} L${sx + 12} ${sy + 26} L${sx + 6} ${sy + 42}" fill="none" stroke="${c}" stroke-width="${thigh}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M${sx} ${sy} L${hx} ${hy} L${hx + 14} ${hy + 8}" fill="none" stroke="${c}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${hx + 6}" cy="${hy - 10}" r="9" fill="${SKIN}" stroke="${EDGE}" stroke-width="2"/>
    ${o.helm || `<path d="M${hx - 3} ${hy - 12} a10 9 0 0 1 20 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/>`}${o.extra || ''}`;
}
const svg = (inner, bg) => `<svg viewBox="0 0 200 140" role="img" aria-hidden="true"><rect width="200" height="140" rx="16" fill="${bg}"/>${inner}</svg>`;
const bolt = (x, y, s = 1, col = '#ffd166') => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 0 L0 18 L8 18 L4 34 L18 12 L10 12 Z" fill="${col}" stroke="${EDGE}" stroke-width="1.5"/>`;
const line = (x1, y, x2, col = '#f5f5ff') => `<path d="M${x1} ${y} H${x2}" stroke="${col}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`;

export const TYPE_ART = {
  // enorme bovenbenen, vlam achter het wiel en flitsen
  sprinter: () => svg(`${line(6, 70, 36)}${line(10, 84, 40)}${line(4, 98, 30)}
    <path d="M40 106 q-18 -10 -26 4 q14 -2 26 10z" fill="#ff7b1c"/><path d="M40 108 q-10 -4 -16 4 q8 0 16 4z" fill="#ffd166"/>
    ${rider({ thigh: 17, extra: bolt(150, 8, 1.1) + bolt(168, 24, 0.8) })}`, '#2a0f45'),
  // staand op de pedalen, stofwolk en een klap; het peloton is al ver weg
  aanvaller: () => svg(`<g fill="#a9a3c9" opacity=".6"><circle cx="14" cy="34" r="4"/><circle cx="26" cy="34" r="4"/><circle cx="38" cy="34" r="4"/></g>
    <text x="8" y="22" font-size="11" fill="#a9a3c9" font-family="system-ui">peloton</text>
    <path d="M16 118 q-10 -8 0 -16 q-4 -12 10 -12 q8 -10 18 -2 q12 -4 12 8 q10 6 -4 14z" fill="#f5f5ff" opacity=".85"/>
    ${rider({ stand: true, thigh: 10, color: '#7df9ff', extra: `<path transform="translate(158 20)" d="M0 -16 L5 -5 L17 -8 L9 2 L18 12 L5 9 L0 20 L-5 9 L-18 12 L-9 2 L-17 -8 L-5 -5Z" fill="#ffd166" stroke="${EDGE}" stroke-width="2"/>` })}`, '#1d1b4a'),
  // berg met sneeuw, geitenhoorntjes op de helm en zweetdruppels
  klimmer: () => svg(`<path d="M70 126 L132 22 L194 126Z" fill="#3b3470"/><path d="M132 22 L151 54 L139 48 L132 58 L124 46 L113 54Z" fill="#f5f5ff"/>
    ${rider({ color: '#39ffb0', helm: `<path d="M80 38 a10 9 0 0 1 20 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/><path d="M82 28 q-8 -10 -2 -16 M98 28 q8 -10 2 -16" fill="none" stroke="#ffd166" stroke-width="4" stroke-linecap="round"/>`, extra: `<g fill="#7df9ff"><path d="M70 34 q4 7 0 10 q-4 -3 0 -10z"/><path d="M62 46 q4 7 0 10 q-4 -3 0 -10z"/></g>` })}`, '#1d1b4a'),
  // aerohelm met lange staart, schijfwiel en een stopwatch
  tijdrijder: () => svg(`<circle cx="166" cy="30" r="17" fill="#f5f5ff" stroke="${EDGE}" stroke-width="3"/><path d="M166 30 V19 M166 30 L174 34" stroke="#ff3fa4" stroke-width="3" stroke-linecap="round"/><rect x="162" y="9" width="8" height="5" fill="#f5f5ff"/>
    ${line(6, 76, 40)}${line(12, 92, 44)}
    ${rider({ aero: true, disc: true, color: '#ffd166', helm: `<path d="M104 62 q8 -14 26 -4 q-4 8 -26 4z M104 62 L72 70 L104 68z" transform="translate(-2 -2)" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/>` })}`, '#16254a'),
  // een rugzak vol van alles: bidon, sleutel en kruis
  allrounder: () => svg(`<g transform="translate(150 16) rotate(8)"><rect width="26" height="34" rx="6" fill="#ff7b1c" stroke="${EDGE}" stroke-width="2"/>
    <rect x="4" y="-8" width="6" height="14" rx="3" fill="#7df9ff" stroke="${EDGE}" stroke-width="1.5"/><path d="M18 -4 l6 -6 l4 4 l-6 6z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="1.5"/>
    <path d="M13 12 v14 M6 19 h14" stroke="#f5f5ff" stroke-width="4" stroke-linecap="round"/></g>
    ${rider({ color: '#b28dff', thigh: 9 })}`, '#2a0f45'),
};
