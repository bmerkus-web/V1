// Leest het tegoed van het tussenstation (Metered) en schrijft turn.json. Draait dagelijks op GitHub
// (.github/workflows/turn-tegoed.yml); daar staan METERED_APP en METERED_SECRET als geheim.
// Gebruik: node tools/turn-tegoed.mjs <uitvoerbestand>. Zonder gegevens: doet niets.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GRENS = 70;   // procent van het tegoed waarbij er gewaarschuwd wordt

export function summarize(r, now = new Date()) {
  if (!Number.isFinite(r?.quotaInGB) || !Number.isFinite(r?.usageInGB)) throw new Error('onverwacht antwoord van Metered');
  const procent = r.quotaInGB > 0 ? Math.round((r.usageInGB / r.quotaInGB) * 100) : 100;
  return { tegoed_gb: r.quotaInGB, verbruikt_gb: r.usageInGB, te_veel_gb: r.overageInGB || 0, procent, gemeten: now.toISOString() };
}

// Meting bij Metered. Bij een weigering: wat er mis kan zijn, zonder de sleutel te tonen.
export async function meet(app, key, get = fetch) {
  // Spaties en regeleinden van het plakken horen er niet bij; het hele adres van de app mag ook.
  const naam = String(app).trim().replace(/^https?:\/\//i, '').replace(/\.metered\.live\/?$/i, '');
  const sleutel = String(key).trim();
  // Alleen de naam van de app, niet een ander adres: de sleutel mag nergens anders heen.
  if (!/^[a-z0-9-]+$/i.test(naam)) throw new Error('METERED_APP is alleen de naam vóór .metered.live');
  const res = await get(`https://${naam}.metered.live/api/v1/turn/current_usage?secretKey=${encodeURIComponent(sleutel)}`);
  if (!res.ok) {
    const uitleg = (await res.text().catch(() => '')).split(sleutel).join('***').slice(0, 200);
    throw new Error(`Metered antwoordt ${res.status} ${uitleg}\nDe sleutel is ${sleutel.length} tekens. METERED_SECRET moet de Secret Key uit Developers in het dashboard zijn, van dezelfde app als METERED_APP.`);
  }
  return summarize(await res.json());
}

async function main(out) {
  const { METERED_APP: app, METERED_SECRET: key } = process.env;
  if (!app || !key) { console.log('Metered nog niet ingesteld; niets gemeten.'); return; }
  const s = await meet(app, key);
  fs.writeFileSync(out, JSON.stringify(s));
  console.log(`Tussenstation: ${s.verbruikt_gb} van ${s.tegoed_gb} GB (${s.procent}%)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main(process.argv[2] || 'turn.json');
