// Na een wijziging in de synthese: node tools/clubklanken.cjs
// Alleen voor het maken van de bestanden. Vereist Playwright met Chromium en ffmpeg.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'data/club');

async function build() {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'js/clubsound.js'), 'utf8').replace(/^export /gm, '') });
    for (const name of await page.evaluate(() => CLUB_ORDER)) {
      const parts = [];
      const sr = 48000;
      const slots = await page.evaluate(async ({ name, sr }) => {
        let seed = 42;
        Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
        window.kit = await renderClubKit(name, sr);
        return sounds(name).map(({ name, len }) => ({ name, len }));
      }, { name, sr });
      let t = 0;
      for (const slot of slots) {
        const frames = Math.round((t + slot.len + 0.05) * sr) - Math.round(t * sr);
        const pcm = await page.evaluate(({ frames, key }) => {
          const buf = window.kit[key], data = new Float32Array(frames * 2);
          for (let c = 0; c < 2; c++) buf.getChannelData(c).forEach((v, i) => { data[2 * i + c] = v; });
          const bytes = new Uint8Array(data.buffer);
          let raw = '';
          for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
          return btoa(raw);
        }, { frames, key: slot.name });
        parts.push(Buffer.from(pcm, 'base64'));
        t += slot.len + 0.05;
      }
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'f32le', '-ar', String(sr), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '192k', path.join(dir, name + '.mp3')], { input: Buffer.concat(parts) });
      console.log(name, slots.length, t.toFixed(2));
    }
  } finally { await browser.close(); }
}
build().catch(e => { console.error(e); process.exitCode = 1; });
