// Plaatjes bij je renner-type: een stripfiguur op een fiets met een eigen grap per type, en een klein icoon per type.
// De houding klopt: de knieën volgen uit de plek van het zadel, het trapperpunt en de lengte van boven- en onderbeen.
const SKIN = '#ffcfa0', EDGE = '#12032e', SHORT = '#241a52', FRAME = '#7df9ff';

// Knie van een been met twee delen tussen heup en voet; de knie wijst naar voren (+x).
function knee(hx, hy, fx, fy, l1, l2) {
  const dx = fx - hx, dy = fy - hy, d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.5), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy), px = -uy, py = ux, s = px > 0 ? 1 : -1;
  return [hx + a * ux + s * h * px, hy + a * uy + s * h * py];
}
const P = (pts) => pts.map((p) => p.map((v) => +v.toFixed(1)).join(' ')).join(' L');
const wheelSvg = (x, y, disc) => (disc
  ? `<circle cx="${x}" cy="${y}" r="22" fill="#2b2f4a" stroke="${FRAME}" stroke-width="3"/>`
  : `<circle cx="${x}" cy="${y}" r="22" fill="none" stroke="#f5f5ff" stroke-width="4"/><circle cx="${x}" cy="${y}" r="2.5" fill="#f5f5ff"/>`);

// o: kleur, thigh (dikte bovenbeen), stand (staand), aero (plat), disc, helm (eigen helm), extra, face ('grit' | 'calm')
function rider(o = {}) {
  const c = o.color || '#ff3fa4', BB = [96, 106], hub1 = [52, 106], hub2 = [150, 106], seat = [82, 62], head = [132, 62];
  const hip = o.stand ? [90, 46] : [84, 60];
  const sh = o.aero ? [122, 48] : o.stand ? [116, 26] : [114, 38], hand = o.aero ? [148, 58] : [138, 59];
  const th = o.thigh || 10, ang = o.crank ?? 0.9;
  const foot = (a) => [BB[0] + 17 * Math.cos(a), BB[1] + 17 * Math.sin(a)];
  const leg = (a, col, w, sw) => { const f = foot(a), k = knee(hip[0], hip[1], f[0], f[1], 30, 31); return `<path d="M${P([hip, k])}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/><path d="M${P([k, f])}" fill="none" stroke="${sw}" stroke-width="5" stroke-linecap="round"/><ellipse cx="${f[0] + 3}" cy="${f[1] + 1}" rx="6" ry="3" fill="#f5f5ff" stroke="${EDGE}" stroke-width="1.5"/>`; };
  const elbow = knee(sh[0], sh[1], hand[0], hand[1], 17, 17);
  const hd = [sh[0] + (o.aero ? 12 : 9), sh[1] - (o.aero ? 5 : 11)];
  const face = o.face === 'calm'
    ? `<circle cx="${hd[0] + 4}" cy="${hd[1]}" r="1.6" fill="${EDGE}"/><path d="M${hd[0] + 3} ${hd[1] + 5} q3 2 6 0" stroke="${EDGE}" stroke-width="1.6" fill="none"/>`
    : `<circle cx="${hd[0] + 4}" cy="${hd[1]}" r="1.8" fill="${EDGE}"/><path d="M${hd[0] + 1} ${hd[1] - 4} l7 2" stroke="${EDGE}" stroke-width="1.8"/><path d="M${hd[0] + 2} ${hd[1] + 5} h6" stroke="${EDGE}" stroke-width="2"/>`;
  return `${wheelSvg(hub1[0], hub1[1], o.disc)}${wheelSvg(hub2[0], hub2[1], false)}
    ${leg(ang + Math.PI, '#17103a', th - 2, '#e0b080')}
    <path d="M${P([hub1, BB, seat, head, hub2])} M${P([BB, head])} M${P([hub1, [82, 66]])} M${P([[132, 62], [140, 58]])}" fill="none" stroke="${FRAME}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M${seat[0] - 8} ${seat[1] - 2} h14" stroke="#f5f5ff" stroke-width="4" stroke-linecap="round"/>
    ${leg(ang, SHORT, th, SKIN)}
    <path d="M${P([hip, sh])}" fill="none" stroke="${c}" stroke-width="13" stroke-linecap="round"/>
    <path d="M${P([sh, elbow, hand])}" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${hand[0]}" cy="${hand[1]}" r="3.5" fill="${SKIN}"/>
    <circle cx="${hd[0]}" cy="${hd[1]}" r="9.5" fill="${SKIN}" stroke="${EDGE}" stroke-width="2"/>${face}
    ${o.helm ? o.helm(hd) : `<path d="M${hd[0] - 10} ${hd[1] - 1} a10.5 10 0 0 1 21 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/>`}${typeof o.extra === 'function' ? o.extra(hd) : o.extra || ''}`;
}
const svg = (inner, bg) => `<svg viewBox="0 0 200 140" role="img" aria-hidden="true"><rect width="200" height="140" rx="16" fill="${bg}"/>${inner}</svg>`;
const bolt = (x, y, s = 1, col = '#ffd166') => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 0 L0 18 L8 18 L4 34 L18 12 L10 12 Z" fill="${col}" stroke="${EDGE}" stroke-width="1.5"/>`;
const line = (x1, y, x2) => `<path d="M${x1} ${y} H${x2}" stroke="#f5f5ff" stroke-width="3" stroke-linecap="round" opacity=".65"/>`;
const star = (cx, cy, r, col, w = 2) => `<path transform="translate(${cx} ${cy}) scale(${r / 18})" d="M0 -16 L5 -5 L17 -8 L9 2 L18 12 L5 9 L0 20 L-5 9 L-18 12 L-9 2 L-17 -8 L-5 -5Z" fill="${col}" stroke="${EDGE}" stroke-width="${w}"/>`;
const mountain = (x, y, s, snow = true) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 40 L24 0 L48 40Z" fill="#4a3f8a"/>${snow ? '<path d="M24 0 L33 15 L27 12 L24 18 L20 11 L15 15Z" fill="#f5f5ff"/>' : ''}</g>`;
const watch = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2.5"/><rect x="${cx - 3}" y="${cy - r - 5}" width="6" height="4" fill="#f5f5ff"/><path d="M${cx} ${cy} V${cy - r * 0.6} M${cx} ${cy} L${cx + r * 0.5} ${cy + r * 0.25}" stroke="#ff3fa4" stroke-width="2.5" stroke-linecap="round"/>`;

export const TYPE_ART = {
  // laag op de fiets, enorme bovenbenen, vlam achter het wiel en flitsen
  sprinter: () => svg(`${line(4, 60, 30)}${line(8, 74, 36)}${line(2, 88, 26)}
    <path d="M30 100 q-16 -12 -26 2 q12 0 24 10z" fill="#ff7b1c"/><path d="M30 102 q-9 -6 -15 2 q7 1 15 6z" fill="#ffd166"/>
    ${rider({ thigh: 17, crank: 0.4, color: '#ff3fa4', face: 'grit', extra: bolt(150, 8, 1.1) + bolt(168, 26, 0.8) })}`, '#2a0f45'),
  // staand op de pedalen met een klap als hij weggaat; het peloton blijft achter
  aanvaller: () => svg(`<g fill="#a9a3c9" opacity=".55"><circle cx="14" cy="26" r="4"/><circle cx="26" cy="26" r="4"/><circle cx="38" cy="26" r="4"/><circle cx="20" cy="38" r="4"/><circle cx="32" cy="38" r="4"/></g>
    <path d="M10 126 q-8 -10 2 -16 q-2 -11 10 -10 q6 -9 16 -2 q11 -3 11 8 q10 6 -3 14z" fill="#f5f5ff" opacity=".8"/>
    ${rider({ stand: true, thigh: 11, crank: 1.7, color: '#7df9ff', face: 'grit', extra: star(166, 24, 15, '#ffd166') + `<path d="M162 20 v8" stroke="${EDGE}" stroke-width="3" stroke-linecap="round"/><circle cx="166" cy="32" r="1.8" fill="${EDGE}"/>` })}`, '#1d1b4a'),
  // fiets op de helling, geitenhoorntjes op de helm en zweetdruppels
  klimmer: () => svg(`${mountain(112, 70, 1.8)}${mountain(150, 90, 1)}
    <g transform="translate(2 0) rotate(-8 100 112)">${rider({ color: '#39ffb0', thigh: 9, crank: 2.2, face: 'grit',
      helm: (h) => `<path d="M${h[0] - 10} ${h[1] - 1} a10.5 10 0 0 1 21 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/><path d="M${h[0] - 7} ${h[1] - 9} q-6 -6 -1 -11 M${h[0] + 9} ${h[1] - 9} q6 -6 1 -11" fill="none" stroke="#ffd166" stroke-width="4" stroke-linecap="round"/>`,
      extra: (h) => `<g fill="#7df9ff"><path d="M${h[0] - 15} ${h[1] - 6} q4 7 0 10 q-4 -3 0 -10z"/><path d="M${h[0] - 20} ${h[1] + 8} q4 7 0 10 q-4 -3 0 -10z"/></g>` })}</g>`, '#1d1b4a'),
  // plat op de fiets met aerohelm, schijfwiel en een stopwatch
  tijdrijder: () => svg(`${watch(168, 28, 16)}${line(4, 62, 32)}${line(8, 76, 36)}
    ${rider({ aero: true, disc: true, thigh: 11, crank: 0.7, color: '#ffd166', face: 'calm',
      helm: (h) => `<path d="M${h[0] - 10} ${h[1] + 1} q0 -11 11 -11 q10 1 10 11z M${h[0] - 10} ${h[1] + 1} L${h[0] - 32} ${h[1] + 11} L${h[0] - 6} ${h[1] + 5}z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2" stroke-linejoin="round"/>` })}`, '#16254a'),
  // kan een beetje alles: sprint, berg en tijdrit als drie badges boven de renner
  allrounder: () => svg(`<g transform="translate(6 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#ff3fa4" stroke="${EDGE}" stroke-width="2"/>${bolt(7, 4, 0.8)}</g>
    <g transform="translate(40 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#39ffb0" stroke="${EDGE}" stroke-width="2"/><g transform="translate(5 8) scale(.46)"><path d="M0 40 L24 0 L48 40Z" fill="${EDGE}"/></g></g>
    <g transform="translate(74 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#ffd166" stroke="${EDGE}" stroke-width="2"/>${watch(16, 17, 8)}</g>
    ${rider({ color: '#b28dff', thigh: 10, crank: 1.0, face: 'calm' })}`, '#2a0f45'),
};

// Icoon per type (alleen een rond embleem), voor naast je naam en in de lobby.
const disc = (bg, inner) => `<svg viewBox="0 0 48 48" role="img" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="${bg}" stroke="#f5f5ff" stroke-width="2.5"/>${inner}</svg>`;
export const TYPE_ICON = {
  sprinter: () => disc('#ff3fa4', bolt(14, 7, 1.15, '#fff3b0')),
  aanvaller: () => disc('#ff7b1c', star(24, 25, 16, '#fff3b0', 2) ),
  klimmer: () => disc('#39ffb0', `<path d="M8 34 L21 12 L28 23 L32 17 L40 34Z" fill="${EDGE}"/><path d="M21 12 L25 19 L21 17 L18 20Z" fill="#f5f5ff"/>`),
  tijdrijder: () => disc('#ffd166', watch(24, 27, 12)),
  allrounder: () => disc('#b28dff', `<path d="M24 24 L24 4 A20 20 0 0 1 41.3 34Z" fill="#ff3fa4"/><path d="M24 24 L41.3 34 A20 20 0 0 1 6.7 34Z" fill="#39ffb0"/><path d="M24 24 L6.7 34 A20 20 0 0 1 24 4Z" fill="#ffd166"/>${star(24, 25, 9, '#f5f5ff', 1.5)}`),
};
