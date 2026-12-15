// Toegangscode (bewust niet waterdicht): wie op de echte site nog geen code heeft, gaat eerst naar de landingspagina (welkom/).
// Na 'Speel nu' daar speelt deze browser voortaan meteen op de gratis banen (DEMO in edition.js; in de game heet dat niet
// 'demo', want dat is spelen zonder trainer). De code krijg je per e-mail als je als bètatester gekozen bent.
// Gewoon script (geen module) in de <head> van index.html, zodat het vóór de game draait. De landingspagina gebruikt dezelfde functies.
(function (g) {
  var KEY = 'wb-toegang', STORE = 'wattblitz1', ED_SEEN = 'wb-editie', DEMO_SEEN = 'wb-demo', EDS = 'wb-edities';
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

  // Heeft deze browser toegang? Bestaande spelers (een profiel van vóór de code, niet uit een speciale editie of de demo) houden die.
  function hasAccess(ls) {
    if (read(ls, KEY)) return true;
    if (read(ls, ED_SEEN) || read(ls, DEMO_SEEN)) return false;
    try {
      var s = JSON.parse(read(ls, STORE));
      if (s && s.profile && s.profile.onboarded) { grant(ls, { bron: 'bestaand', t: Date.now() }); return true; }
    } catch (e) { /* geen of kapot profiel */ }
    return false;
  }

  // Is deze pagina zonder code een demo? Alleen op de echte site; niet in een speciale editie (die heeft eigen sloten),
  // op je eigen computer of in de artifact. Met ?gate=1 kun je het lokaal proberen.
  function gated(loc, ed) {
    var q = loc.search || '';
    if (ed || /[?&]ed=/.test(q)) return false;
    if (/[?&]gate=1\b/.test(q)) return true;
    return /^(www\.)?wattblitz\.nl$|^bmerkus-web\.github\.io$/.test(loc.hostname || '');
  }

  // Welke edities deze browser bezocht (de banen daarvan blijven open, zie limitsOf in edition.js).
  function editions(ls) {
    var l = String(read(ls, EDS) || '').split(',').concat(read(ls, ED_SEEN) || []);
    return l.filter(function (x, i) { return /^[a-z0-9-]{1,30}$/.test(x) && l.indexOf(x) === i; });
  }
  function visit(ls, ed) {
    var l = editions(ls);
    if (l.indexOf(String(ed)) < 0) write(ls, EDS, l.concat(String(ed)).join(','));
  }

  // Naar de landingspagina, met de bron (via, bijvoorbeeld van een advertentie) en de zoekstring en #-link (kamer, koppelen)
  // om daarna mee verder te gaan.
  function target(loc, via) {
    var next = (loc.search || '') + (loc.hash || ''), q = [];
    if (via) q.push('via=' + via);
    if (next) q.push('next=' + encodeURIComponent(next));
    return 'welkom/' + (q.length ? '?' + q.join('&') : '');
  }
  // 'Speel nu' op de landingspagina: voortaan meteen naar het spel.
  function played(ls) { return write(ls, DEMO_SEEN, '1'); }
  // Waar de landingspagina naartoe moet: alleen een zoekstring of #-link op dezelfde site.
  function safeNext(n) { return /^[?#]/.test(n || '') ? n : ''; }

  // Een uitnodigingslink van een vriend (?join=…&via=race, of een oude met ?code=…) geeft alleen de demo: de code en via gaan
  // uit het adres en geven geen toegang meer. Geeft de nieuwe zoekstring terug, of null als er niets weg hoefde.
  function fromLink(loc) {
    var q = loc.search || '';
    if (!/[?&](code|via)=/.test(q)) return null;
    var rest = q.replace(/^\?/, '').split('&').filter(function (x) { return x && !/^(code|via)=/.test(x); }).join('&');
    return rest ? '?' + rest : '';
  }

  // Geeft true als deze pagina het spel op de gratis banen is (zonder code, na 'Speel nu').
  function run(loc, ls, ed) {
    if (!storageOk(ls)) return false;
    var clean = fromLink(loc), here = loc;
    if (clean !== null) {
      // De code uit de adresbalk halen (zonder herladen); verder rekenen met het schone adres.
      try { g.history.replaceState(null, '', (loc.pathname || '') + clean + (loc.hash || '')); } catch (e) { /* geen history (test) */ }
      here = { hostname: loc.hostname, search: clean, hash: loc.hash };
    }
    var ok = hasAccess(ls);
    // Eerste keer zonder toegang in een editie: onthouden, zodat dat profiel later geen 'bestaande speler' wordt.
    if (ed) visit(ls, ed);
    if (ed && !ok) write(ls, ED_SEEN, String(ed));
    if (ok || !gated(here, ed)) return false;
    if (read(ls, DEMO_SEEN)) return true;
    // Telefoon als stuur (koppellink of wattblitz.nl/stuur): meteen het stuur, niet langs de landingspagina.
    if (/^#remote(-[a-z]{4})?$/i.test(here.hash || '')) return true;
    var v = /[?&]via=([a-z0-9-]{1,30})(?=&|#|$)/i.exec(loc.search || '');
    loc.replace(target(here, v && v[1].toLowerCase()));
    return false;
  }

  g.WBGate = { KEY: KEY, ED_SEEN: ED_SEEN, DEMO_SEEN: DEMO_SEEN, CODES: CODES, norm: norm, checkCode: checkCode, storageOk: storageOk, hasAccess: hasAccess, grant: grant, info: info, gated: gated, target: target, played: played, editions: editions, safeNext: safeNext, run: run };
  if (!g.WBGATE_NORUN && typeof location !== 'undefined') {
    var ls = null;
    try { ls = g.localStorage; } catch (e) { /* opslag geblokkeerd */ }
    g.WB_DEMO = run(location, ls, g.WB_EDITION);
    // Voor de game (edition.js): heeft deze browser een code, en welke edities bezocht hij?
    g.WB_ACCESS = storageOk(ls) && hasAccess(ls);
    g.WB_EDITIONS = storageOk(ls) ? editions(ls) : [];
  }
})(globalThis);
