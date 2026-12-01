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

// o: color (kleur of patroon van de trui), thigh (dikte bovenbeen), torso (dikte romp), arm (dikte arm), headR (hoofd),
// size (schaal van de renner zelf, de fiets blijft gelijk), stand (staand), aero (plat), disc, helm (eigen helm), extra, face ('grit' | 'calm')
function rider(o = {}) {
  const c = o.color || '#ff3fa4', tw = o.torso || 13, aw = o.arm || 6, hr = o.headR || 9.5, k = o.size || 1, BB = [96, 106], hub1 = [52, 106], hub2 = [150, 106], seat = [82, 62], head = [132, 62];
  const hip = o.stand ? [90, 46] : [84, 60];
  const sh = o.aero ? [122, 48] : o.stand ? [116, 26] : [114, 38], hand = o.aero ? [148, 58] : [138, 59];
  const th = o.thigh || 10, ang = o.crank ?? 0.9;
  const foot = (a) => [BB[0] + 17 * Math.cos(a), BB[1] + 17 * Math.sin(a)];
  const leg = (a, col, w, sw) => { const f = foot(a), kn = knee(hip[0], hip[1], f[0], f[1], 30, 31); return `<path d="M${P([hip, kn])}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/><path d="M${P([kn, f])}" fill="none" stroke="${sw}" stroke-width="${Math.max(3.5, w * 0.45)}" stroke-linecap="round"/><ellipse cx="${f[0] + 3}" cy="${f[1] + 1}" rx="6" ry="3" fill="#f5f5ff" stroke="${EDGE}" stroke-width="1.5"/>`; };
  const elbow = knee(sh[0], sh[1], hand[0], hand[1], 17, 17);
  const hd = [sh[0] + (o.aero ? 12 : 9), sh[1] - (o.aero ? 5 : 11)];
  const face = o.face === 'calm'
    ? `<circle cx="${hd[0] + 4}" cy="${hd[1]}" r="1.6" fill="${EDGE}"/><path d="M${hd[0] + 3} ${hd[1] + 5} q3 2 6 0" stroke="${EDGE}" stroke-width="1.6" fill="none"/>`
    : `<circle cx="${hd[0] + 4}" cy="${hd[1]}" r="1.8" fill="${EDGE}"/><path d="M${hd[0] + 1} ${hd[1] - 4} l7 2" stroke="${EDGE}" stroke-width="1.8"/><path d="M${hd[0] + 2} ${hd[1] + 5} h6" stroke="${EDGE}" stroke-width="2"/>`;
  const body = `<g transform="translate(${hip[0]} ${hip[1]}) scale(${k}) translate(${-hip[0]} ${-hip[1]})">`;
  return `${wheelSvg(hub1[0], hub1[1], o.disc)}${wheelSvg(hub2[0], hub2[1], false)}
    ${body}${leg(ang + Math.PI, '#17103a', th - 2, '#e0b080')}</g>
    <path d="M${P([hub1, BB, seat, head, hub2])} M${P([BB, head])} M${P([hub1, [82, 66]])} M${P([[132, 62], [140, 58]])}" fill="none" stroke="${FRAME}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M${seat[0] - 8} ${seat[1] - 2} h14" stroke="#f5f5ff" stroke-width="4" stroke-linecap="round"/>
    ${body}${leg(ang, o.shorts || SHORT, th, SKIN)}
    <path d="M${P([hip, sh])}" fill="none" stroke="${c}" stroke-width="${tw}" stroke-linecap="round"/>
    <path d="M${P([sh, elbow, hand])}" fill="none" stroke="${c}" stroke-width="${aw}" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${hand[0]}" cy="${hand[1]}" r="${Math.max(3, aw * 0.6)}" fill="${SKIN}"/>
    <circle cx="${hd[0]}" cy="${hd[1]}" r="${hr}" fill="${SKIN}" stroke="${EDGE}" stroke-width="2"/>${face}
    ${o.helm ? o.helm(hd) : `<path d="M${hd[0] - hr - 0.5} ${hd[1] - 1} a${hr + 1} ${hr} 0 0 1 ${2 * hr + 2} 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/>`}${typeof o.extra === 'function' ? o.extra(hd) : o.extra || ''}</g>`;
}
// Truien: groen met lichte strepen (sprint), wit met rode stippen (bollen)
const DEFS = `<defs><pattern id="tg" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="9" height="9" fill="#17b97a"/><rect width="4" height="9" fill="#7dffd0"/></pattern>
  <pattern id="tp" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#fbfbff"/><circle cx="4.5" cy="4.5" r="2.6" fill="#e5242d"/></pattern></defs>`;
const JERSEY = { green: 'url(#tg)', polka: 'url(#tp)', yellow: '#ffd23f', skin: '#38b6ff' };
const svg = (inner, bg) => `<svg viewBox="0 0 200 140" role="img" aria-hidden="true">${DEFS}<rect width="200" height="140" rx="16" fill="${bg}"/>${inner}</svg>`;
const bolt = (x, y, s = 1, col = '#ffd166') => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 0 L0 18 L8 18 L4 34 L18 12 L10 12 Z" fill="${col}" stroke="${EDGE}" stroke-width="1.5"/>`;
const line = (x1, y, x2) => `<path d="M${x1} ${y} H${x2}" stroke="#f5f5ff" stroke-width="3" stroke-linecap="round" opacity=".65"/>`;
const star = (cx, cy, r, col, w = 2) => `<path transform="translate(${cx} ${cy}) scale(${r / 18})" d="M0 -16 L5 -5 L17 -8 L9 2 L18 12 L5 9 L0 20 L-5 9 L-18 12 L-9 2 L-17 -8 L-5 -5Z" fill="${col}" stroke="${EDGE}" stroke-width="${w}"/>`;
const mountain = (x, y, s, snow = true) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 40 L24 0 L48 40Z" fill="#4a3f8a"/>${snow ? '<path d="M24 0 L33 15 L27 12 L24 18 L20 11 L15 15Z" fill="#f5f5ff"/>' : ''}</g>`;
const watch = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2.5"/><rect x="${cx - 3}" y="${cy - r - 5}" width="6" height="4" fill="#f5f5ff"/><path d="M${cx} ${cy} V${cy - r * 0.6} M${cx} ${cy} L${cx + r * 0.5} ${cy + r * 0.25}" stroke="#ff3fa4" stroke-width="2.5" stroke-linecap="round"/>`;

export const TYPE_ART = {
  // forse renner in de groene trui: brede romp, dikke dijen, vlam achter het wiel en flitsen
  sprinter: () => svg(`${line(4, 60, 30)}${line(8, 74, 36)}${line(2, 88, 26)}
    <path d="M30 100 q-16 -12 -26 2 q12 0 24 10z" fill="#ff7b1c"/><path d="M30 102 q-9 -6 -15 2 q7 1 15 6z" fill="#ffd166"/>
    ${rider({ color: JERSEY.green, torso: 21, arm: 10, thigh: 20, headR: 10.5, size: 1.06, crank: 0.4, face: 'grit', extra: bolt(150, 8, 1.1) + bolt(168, 26, 0.8) })}`, '#2a0f45'),
  // staand op de pedalen met een klap als hij weggaat; het peloton blijft achter
  aanvaller: () => svg(`<g fill="#a9a3c9" opacity=".55"><circle cx="14" cy="26" r="4"/><circle cx="26" cy="26" r="4"/><circle cx="38" cy="26" r="4"/><circle cx="20" cy="38" r="4"/><circle cx="32" cy="38" r="4"/></g>
    <path d="M10 126 q-8 -10 2 -16 q-2 -11 10 -10 q6 -9 16 -2 q11 -3 11 8 q10 6 -3 14z" fill="#f5f5ff" opacity=".8"/>
    ${rider({ stand: true, thigh: 11, crank: 1.7, color: '#ff7b1c', face: 'grit', extra: star(166, 24, 15, '#ffd166') + `<path d="M162 20 v8" stroke="${EDGE}" stroke-width="3" stroke-linecap="round"/><circle cx="166" cy="32" r="1.8" fill="${EDGE}"/>` })}`, '#1d1b4a'),
  // klein en dun in de bollentrui, fiets op de helling, geitenhoorntjes op de helm en zweetdruppels
  klimmer: () => svg(`${mountain(112, 70, 1.8)}${mountain(150, 90, 1)}
    <g transform="translate(2 0) rotate(-8 100 112)">${rider({ color: JERSEY.polka, torso: 9, arm: 4.5, thigh: 7, headR: 8.5, size: 0.88, crank: 2.2, face: 'grit',
      helm: (h) => `<path d="M${h[0] - 9} ${h[1] - 1} a9.5 9 0 0 1 19 0 z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2"/><path d="M${h[0] - 6} ${h[1] - 8} q-6 -6 -1 -11 M${h[0] + 8} ${h[1] - 8} q6 -6 1 -11" fill="none" stroke="#ffd166" stroke-width="3.5" stroke-linecap="round"/>`,
      extra: (h) => `<g fill="#7df9ff"><path d="M${h[0] - 14} ${h[1] - 6} q4 7 0 10 q-4 -3 0 -10z"/><path d="M${h[0] - 19} ${h[1] + 8} q4 7 0 10 q-4 -3 0 -10z"/></g>` })}</g>`, '#1d1b4a'),
  // plat op de fiets in een strak pak, met een enorme aerohelm, schijfwiel en een stopwatch
  tijdrijder: () => svg(`${watch(168, 28, 16)}${line(4, 62, 32)}${line(8, 76, 36)}
    ${rider({ aero: true, disc: true, thigh: 11, crank: 0.7, color: JERSEY.skin, shorts: JERSEY.skin, face: 'calm',
      helm: (h) => `<path d="M${h[0] - 6} ${h[1] + 6} L${h[0] - 46} ${h[1] + 18} L${h[0] - 4} ${h[1] + 13}z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2" stroke-linejoin="round"/><path d="M${h[0] - 15} ${h[1] + 5} q-1 -21 16 -20 q17 1 16 20z" fill="#f5f5ff" stroke="${EDGE}" stroke-width="2.5" stroke-linejoin="round"/><path d="M${h[0] + 3} ${h[1] - 3} h13 q1 5 -2 7 h-11z" fill="#0b1d3a" opacity=".85"/>` })}`, '#16254a'),
  // normaal postuur in de gele trui; boven hem de drie dingen die hij een beetje kan
  allrounder: () => svg(`<g transform="translate(6 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#ff3fa4" stroke="${EDGE}" stroke-width="2"/>${bolt(7, 4, 0.8)}</g>
    <g transform="translate(40 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#39ffb0" stroke="${EDGE}" stroke-width="2"/><g transform="translate(5 8) scale(.46)"><path d="M0 40 L24 0 L48 40Z" fill="${EDGE}"/></g></g>
    <g transform="translate(74 14) scale(.86)"><circle cx="16" cy="16" r="15" fill="#ffd166" stroke="${EDGE}" stroke-width="2"/>${watch(16, 17, 8)}</g>
    ${rider({ color: JERSEY.yellow, thigh: 10, crank: 1.0, face: 'calm' })}`, '#2a0f45'),
};

// Icoon per type (alleen een rond embleem), voor naast je naam en in de lobby.
const disc = (bg, inner) => `<svg viewBox="0 0 48 48" role="img" aria-hidden="true">${DEFS}<circle cx="24" cy="24" r="22" fill="${bg}" stroke="#f5f5ff" stroke-width="2.5"/>${inner}</svg>`;
export const TYPE_ICON = {
  sprinter: () => disc('url(#tg)', bolt(14, 7, 1.15, '#fff3b0')),
  aanvaller: () => disc('#ff7b1c', star(24, 25, 16, '#fff3b0', 2)),
  klimmer: () => disc('url(#tp)', `<path d="M8 36 L21 13 L28 24 L32 18 L40 36Z" fill="${EDGE}"/><path d="M21 13 L25 20 L21 18 L18 21Z" fill="#f5f5ff"/>`),
  tijdrijder: () => disc('#38b6ff', watch(24, 27, 12)),
  allrounder: () => disc('#ffd23f', `${star(24, 22, 11, '#f5f5ff', 1.8)}<circle cx="14" cy="37" r="3.6" fill="#ff3fa4"/><circle cx="24" cy="39" r="3.6" fill="#39ffb0"/><circle cx="34" cy="37" r="3.6" fill="#38b6ff"/>`),
};
