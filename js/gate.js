// Toegangscode (bewust niet waterdicht): wie op de echte site nog geen code heeft ingevuld, gaat naar de landingspagina (welkom/).
// Gewoon script (geen module) in de <head> van index.html, zodat het vóór de game draait. De landingspagina gebruikt dezelfde functies.
(function (g) {
  var KEY = 'wb-toegang', STORE = 'wattblitz1', ED_SEEN = 'wb-editie';
  // Geldige codes, in hoofdletters zonder spaties of streepjes.
  var CODES = ['BLITZ26'];

  function norm(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function checkCode(c) { return CODES.indexOf(norm(c)) >= 0; }
  function read(ls, k) { try { return ls.getItem(k); } catch (e) { return null; } }
  function write(ls, k, v) { try { ls.setItem(k, v); return true; } catch (e) { return false; } }
  // Werkt de opslag? Zonder opslag kan de code niet onthouden worden en sturen we niemand weg.
  function storageOk(ls) {
    if (!ls || !write(ls, 'wb-t', '1')) return false;
    try { ls.removeItem('wb-t'); } catch (e) { /* niet erg */ }
    return true;
  }
  function grant(ls, info) { return write(ls, KEY, JSON.stringify(info)); }
  function info(ls) { try { return JSON.parse(read(ls, KEY)); } catch (e) { return null; } }

  // Heeft deze browser toegang? Bestaande spelers (een profiel van vóór de code, niet alleen uit een speciale editie) houden die.
  function hasAccess(ls) {
    if (read(ls, KEY)) return true;
    if (read(ls, ED_SEEN)) return false;
    try {
      var s = JSON.parse(read(ls, STORE));
      if (s && s.profile && s.profile.onboarded) { grant(ls, { bron: 'bestaand', t: Date.now() }); return true; }
    } catch (e) { /* geen of kapot profiel */ }
    return false;
  }

  // Moet deze pagina achter de code? Alleen op de echte site; niet in een speciale editie, op je eigen computer of in de artifact.
  // Met ?gate=1 kun je het lokaal proberen.
  function gated(loc, ed) {
    var q = loc.search || '';
    if (ed || /[?&]ed=/.test(q)) return false;
    if (/[?&]gate=1\b/.test(q)) return true;
    return /^(www\.)?wattblitz\.nl$|^bmerkus-web\.github\.io$/.test(loc.hostname || '');
  }

  // Waar de landingspagina na de code naartoe moet: dezelfde zoekstring en #-link (kamer, koppelen), anders niets.
  function target(loc) {
    var next = (loc.search || '') + (loc.hash || '');
    return 'welkom/' + (next ? '?next=' + encodeURIComponent(next) : '');
  }
  function safeNext(n) { return /^[?#]/.test(n || '') ? n : ''; }

  // Een uitnodigingslink met ?code=… (bijvoorbeeld voor een vriendenrace) geeft meteen toegang. De game laat daarna één keer
  // zien welke code dat was (link: true). Geeft de nieuwe zoekstring zonder code en via terug, of null.
  function fromLink(loc, ls) {
    var q = loc.search || '', m = /[?&]code=([^&#]*)/.exec(q);
    if (!m) return null;
    var code = m[1], v = /[?&]via=([a-z0-9-]{1,30})/.exec(q);
    try { code = decodeURIComponent(code); } catch (e) { /* kapotte link */ }
    if (checkCode(code) && !read(ls, KEY)) grant(ls, { code: norm(code), bron: v ? v[1] : 'link', t: Date.now(), link: true });
    var rest = q.replace(/^\?/, '').split('&').filter(function (x) { return x && !/^(code|via)=/.test(x); }).join('&');
    return rest ? '?' + rest : '';
  }

  function run(loc, ls, ed) {
    if (!storageOk(ls)) return false;
    var clean = fromLink(loc, ls), here = loc;
    if (clean !== null) {
      // De code uit de adresbalk halen (zonder herladen); verder rekenen met het schone adres.
      try { g.history.replaceState(null, '', (loc.pathname || '') + clean + (loc.hash || '')); } catch (e) { /* geen history (test) */ }
      here = { hostname: loc.hostname, search: clean, hash: loc.hash };
    }
    var ok = hasAccess(ls);
    // Eerste keer in een speciale editie zonder toegang: onthouden, zodat dat profiel geen 'bestaande speler' wordt.
    if (ed && !ok) write(ls, ED_SEEN, String(ed));
    if (!ok && gated(here, ed)) { loc.replace(target(here)); return true; }
    return false;
  }

  g.WBGate = { KEY: KEY, ED_SEEN: ED_SEEN, CODES: CODES, norm: norm, checkCode: checkCode, storageOk: storageOk, hasAccess: hasAccess, grant: grant, info: info, gated: gated, target: target, safeNext: safeNext, run: run };
  if (!g.WBGATE_NORUN && typeof location !== 'undefined') {
    var ls = null;
    try { ls = g.localStorage; } catch (e) { /* opslag geblokkeerd */ }
    run(location, ls, g.WB_EDITION);
  }
})(globalThis);
