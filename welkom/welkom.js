// Landingspagina: meteen spelen (twee banen), aanmelden als bètatester (Formspree) en de code uit de welkomstmail invullen (zie js/gate.js).
// Een aanmelding komt als mail binnen; tools/aanvragen.gs zet hem in de Google Sheet "Aanvragen" en stuurt de bevestiging.
// Telt anoniem waar aanmeldingen vandaan komen.
import { canCount, ownDevice, initCount, count, slug, sendFeedback, browserName, sourceOf } from '../js/feedback.js';
import { editionOf, limitsOf, FREE } from '../js/edition.js';
import { ALL_TRACKS } from '../js/track.js';
import { aanmelding } from './aanmelding.js';

const G = window.WBGate;
const $ = (id) => document.getElementById(id);
// Bij minder beweging of databesparing blijft de poster staan tot de bezoeker zelf start.
const promo = $('promo');
const minderBeweging = matchMedia('(prefers-reduced-motion: reduce)');
if (promo && !minderBeweging.matches && !navigator.connection?.saveData) {
  promo.muted = true;
  promo.play().catch(() => { /* De afspeelknop blijft beschikbaar als de browser automatisch starten blokkeert. */ });
  minderBeweging.addEventListener?.('change', (e) => {
    if (e.matches) promo.pause();
  });
}
// Het filmpje speelt één keer; daarna staat het weer op de poster (het startscherm) en wacht het op een tik.
promo?.addEventListener('ended', () => promo.load());
// De horizon net onder de grote knop: de knop staat op de roze lucht, de links eronder op de donkere grond.
const hero = document.querySelector('.hero'), knop = document.querySelector('.cta');
const horizon = () => { if (hero && knop) hero.style.setProperty('--hz', `${knop.getBoundingClientRect().bottom - hero.getBoundingClientRect().top + 14}px`); };
horizon();
addEventListener('resize', horizon); addEventListener('load', horizon);
document.fonts?.ready.then(horizon);

const q = new URLSearchParams(location.search);
let ls = null;
try { ls = localStorage; } catch { /* opslag geblokkeerd */ }
const get = (k) => { try { return ls?.getItem(k) || ''; } catch { return ''; } };
const set = (k, v) => { try { ls?.setItem(k, v); } catch { /* niet erg */ } };

const bron = sourceOf(location.search, document.referrer);
const van = slug(q.get('van') || '').slice(1, 31);
const next = G.safeNext(q.get('next'));

const eigen = ownDevice(location.search, ls);
initCount(canCount(location, navigator, false, eigen.uit), '');
// Bevestiging na ?tel=uit of ?tel=aan
if (eigen.gewijzigd) {
  const el = document.createElement('div');
  el.textContent = eigen.uit ? '📊 ✕ Dit apparaat telt niet mee' : '📊 ✓ Dit apparaat telt weer mee';
  el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99;padding:10px 16px;border-radius:12px;background:#180c3a;color:#f5f5ff;border:1px solid #7df9ff;white-space:nowrap';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}
count(slug('welkom', bron), 'Landingspagina');

// Uit een speciale editie: een link terug naar die editie.
const ed = editionOf(bron);
if (ed) { const a = $('back-ed').querySelector('a'); a.href = `../${ed.id}/`; a.textContent = `← Terug naar de ${ed.name}-editie`; $('back-ed').classList.remove('hidden'); }
const toegang = !!ls && G.hasAccess(ls);
// Welke banen je zonder code rijdt: de gratis banen plus die van de edities waar je was (die blijven open).
if (!toegang) {
  const seen = ls ? G.editions(ls) : [];
  const open = limitsOf({ ed, demo: true, seen }).tracks;
  const name = (id) => ALL_TRACKS.find((d) => d.id === id)?.name || id;
  const list = (ids) => ids.map(name).join(', ').replace(/, ([^,]*)$/, ' en $1');
  const extra = open.filter((id) => !FREE.tracks.includes(id));
  if (extra.length) $('free').textContent = list(open);
  // Uit een editie: haar logo en welke banen voor jou open blijven.
  const from = ed || editionOf(seen[seen.length - 1]);
  const mine = from ? from.tracks.filter((id) => !FREE.tracks.includes(id)) : [];
  if (from && mine.length) {
    const el = $('ed-line'), img = el.querySelector('img');
    img.src = '../' + from.logo; img.alt = from.name;
    el.querySelector('span').textContent = `${list(mine)} uit de ${from.name}-editie ${mine.length > 1 ? 'blijven' : 'blijft'} voor je open`;
    el.classList.remove('hidden');
  }
}
if (toegang) $('c-have').classList.remove('hidden');
// Speel nu: naar het spel (met de kamer of koppeling waar je voor kwam). Daarna gaat deze browser voortaan meteen naar het spel.
for (const a of document.querySelectorAll('a.play')) { a.href = '../' + next; if (toegang) a.textContent = '▶ Speel verder'; }
if (q.get('code')) $('c-code').value = G.norm(q.get('code'));

for (const a of document.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => {
  count(slug('welkom', 'knop', a.dataset.go), '', true);
  // Naar de game: heel even wachten, zodat de telling nog weg kan.
  if (a.getAttribute('href').startsWith('#')) return;
  e.preventDefault();
  if (ls && !toegang) G.played(ls);
  setTimeout(() => { location.href = a.href; }, 150);
});

$('f-req').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('r-name').value.trim(), mail = $('r-mail').value.trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { $('r-st').textContent = 'Vul je naam en een geldig e-mailadres in.'; return; }
  if (!$('r-ok').checked) { $('r-st').textContent = 'Vink het vakje aan.'; return; }
  $('r-send').disabled = true; $('r-st').textContent = 'Versturen…';
  const ok = await sendFeedback(aanmelding({ name, mail, bike: $('r-bike').value, why: $('r-why').value, bron, van,
    apparaat: `${browserName(navigator.userAgent)} · ${navigator.platform || ''} · ${screen.width}×${screen.height}` }));
  if (!ok) { $('r-send').disabled = false; $('r-st').textContent = '⚠️ Versturen lukte niet. Heb je internet? Probeer het nog eens.'; return; }
  set('wb-bron', bron);
  count(slug('code', 'aangevraagd', bron), '', true);
  $('f-req').classList.add('hidden');
  $('r-done').classList.remove('hidden');
};

$('f-code').onsubmit = (e) => {
  e.preventDefault();
  const inp = $('c-code'), code = inp.value;
  // Telling: waar de aanvraag vandaan kwam (bewaard bij het aanvragen), anders waar deze bezoeker nu vandaan komt.
  const b = get('wb-bron') || bron;
  if (!G.checkCode(code)) {
    $('c-st').textContent = G.norm(code) ? 'Die code klopt niet.' : 'Vul je code in.';
    inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake');
    if (G.norm(code)) count(slug('code', 'fout', b), '', true);
    return;
  }
  // nieuw: de game laat één keer zien dat alles open staat.
  if (ls) G.grant(ls, { code: G.norm(code), bron: b, t: Date.now(), nieuw: true });
  count(slug('code', 'ingevuld', b), '', true);
  inp.classList.add('ok'); $('c-go').disabled = true; $('c-st').textContent = '⚡';
  setTimeout(() => { location.href = '../' + next; }, 500);
};
