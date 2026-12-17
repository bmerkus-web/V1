// Eén SVG-vlak per aaneengesloten kleur. De x-as telt baanstukjes.
// Ook de renners op de kaart gebruiken deze hoogteschaal.
export function hoogteprofiel(track, hoogte) {
  let laag = Infinity, hoog = -Infinity;
  for (const s of track.segs) {
    laag = Math.min(laag, s.y1);
    hoog = Math.max(hoog, s.y1);
  }
  const verschil = Math.max(12, hoog - laag);
  const y = (h) => hoogte - 5 - ((h - laag) / verschil) * (hoogte - 14);
  const paden = [];
  let pad, vorigeY;
  for (const [i, s] of track.segs.entries()) {
    const kleur = s.zone === 'sprint' ? track.theme?.sprint || '#39ffb0'
      : s.zone === 'climb' ? (s.cobble ? '#c9631a' : '#ff7b1c') : s.cobble ? '#b8b0c8' : '#7a5cff';
    const py = Math.round(y(s.y1) * 10) / 10;
    if (kleur !== pad?.kleur) {
      if (pad) pad.d += `H${i}V${hoogte}Z`;
      pad = { kleur, d: `M${i},${hoogte}V${py}` };
      paden.push(pad);
    } else if (py !== vorigeY) {
      pad.d += `H${i}V${py}`;
    }
    vorigeY = py;
  }
  if (pad) pad.d += `H${track.segs.length}V${hoogte}Z`;
  return { y, paden };
}
