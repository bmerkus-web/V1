// Automatisch bijwerken: kijken of er een nieuwe versie online staat, en alleen herladen als dat niemand stoort.
// Herladen mag in het menu of welkomstscherm, niet tijdens een rit, in een kamer, met een venster open of tijdens het typen.
// Ben je met Bluetooth verbonden, dan alleen als de browser het apparaat na het herladen zelf weer kan oppakken.
export function shouldReload(s) {
  if (s.race || s.room || s.overlay || s.typing) return false;
  if (s.screen !== 'home' && s.screen !== 'welcome') return false;
  return !s.bleConnected || !!s.canResume;
}

// Welke bestanden zijn veranderd (ETag of Last-Modified)? Onbekend (null) telt niet als verandering.
export function changedFiles(before, now) {
  return Object.keys(now).filter((f) => now[f] != null && before[f] != null && now[f] !== before[f]);
}

// Vingerafdruk van de geladen bestanden van deze site (index, scripts, stijl) via HEAD-verzoeken zonder cache.
export async function fingerprint(files) {
  const out = {};
  await Promise.all(files.map(async (f) => {
    try {
      const r = await fetch(f, { method: 'HEAD', cache: 'no-store' });
      out[f] = r.ok ? r.headers.get('etag') || r.headers.get('last-modified') : null;
    } catch { out[f] = null; }
  }));
  return out;
}
