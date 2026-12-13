// Landingspagina: toegangscode aanvragen (Formspree) en invullen (zie js/gate.js). Telt anoniem waar aanvragen vandaan komen.
import { canCount, initCount, count, slug, sendFeedback, browserName, sourceOf } from '../js/feedback.js';
import { editionOf } from '../js/edition.js';

const G = window.WBGate;
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
let ls = null;
try { ls = localStorage; } catch { /* opslag geblokkeerd */ }
const get = (k) => { try { return ls?.getItem(k) || ''; } catch { return ''; } };
const set = (k, v) => { try { ls?.setItem(k, v); } catch { /* niet erg */ } };

const bron = sourceOf(location.search, document.referrer);
const van = slug(q.get('van') || '').slice(1, 31);
const next = G.safeNext(q.get('next'));
const NAMES = { home: 'de homepage', indewaaier: 'In de Waaier', lsrf: 'LSRF' };

initCount(canCount(location, navigator), '');
count(slug('welkom', bron), 'Landingspagina');

// Uit een speciale editie: een link terug naar die editie.
const ed = editionOf(bron);
if (ed) { const a = $('back-ed').querySelector('a'); a.href = `../${ed.id}/`; a.textContent = `← Terug naar de ${ed.name}-editie`; $('back-ed').classList.remove('hidden'); }
if (ls && G.hasAccess(ls)) $('c-have').classList.remove('hidden');
if (q.get('code')) $('c-code').value = G.norm(q.get('code'));

for (const a of document.querySelectorAll('[data-go]')) a.addEventListener('click', () => count(slug('welkom', 'knop', a.dataset.go), '', true));

$('f-req').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('r-name').value.trim(), mail = $('r-mail').value.trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { $('r-st').textContent = 'Vul je naam en een geldig e-mailadres in.'; return; }
  $('r-send').disabled = true; $('r-st').textContent = 'Versturen…';
  const ok = await sendFeedback({
    soort: 'toegangscode aangevraagd', naam: name, email: mail, trainer: $('r-bike').value || '-', bron, van: van || '-',
    apparaat: `${browserName(navigator.userAgent)} · ${navigator.platform || ''} · ${screen.width}×${screen.height}`,
    _subject: `Watt Blitz: code aangevraagd (via ${NAMES[bron] || bron})`,
  });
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
  if (ls) G.grant(ls, { code: G.norm(code), bron: b, t: Date.now() });
  count(slug('code', 'ingevuld', b), '', true);
  inp.classList.add('ok'); $('c-go').disabled = true; $('c-st').textContent = '⚡';
  setTimeout(() => { location.href = '../' + next; }, 500);
};
