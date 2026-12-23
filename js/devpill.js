// Statusknop van de apparaten bovenin het keuzescherm (één knop; tik = koppelscherm als venster).
// Zonder trainer: geel 'Demo-modus' met 'Koppelen ›'; met trainer: groen, met wat er verbonden is.
// st = { trainer, seeking (trainer wordt gezocht), steer (naam van het stuur of ''), hr }.
export function devPill(st) {
  const on = (t) => `<span class="on">${t}</span>`;
  const extra = [st.steer ? on('🎮 ' + st.steer) : '', st.hr ? on('❤️') : ''].filter(Boolean).join('');
  if (st.trainer) return { cls: 'ok', html: on('🚴 Trainer') + extra + '<span class="go">›</span>' };
  const lead = st.seeking ? '<i></i><span>Zoeken…</span>' : '<i></i><span>Demo-modus</span>';
  return { cls: 'demo', html: lead + extra + '<span class="go">Koppelen ›</span>' };
}
