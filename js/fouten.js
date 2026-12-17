// Foutvanger: onthoudt de laatste fouten (ook bij het laden van de modules) in localStorage.
// Met ?debug=1 in het adres staan ze ook in beeld, zodat een tester op een telefoon een schermafbeelding kan sturen.
// Gewoon script (geen module) in de <head> van index.html, vóór de game.
(function (g) {
  var KEY = 'wb-fouten', MAX = 6;
  // Korte regel voor een fout: melding en plek (bestand:regel), zonder het volledige adres.
  function line(msg, file, row, col) {
    var f = String(file || '').split('/').pop().split('?')[0];
    return String(msg || 'onbekende fout').slice(0, 200) + (f ? ' @' + f + ':' + (row || 0) + ':' + (col || 0) : '');
  }
  function add(list, l) { return (list || []).concat(l).slice(-MAX); }
  function read(ls) { try { return JSON.parse(ls.getItem(KEY) || '[]') || []; } catch (e) { return []; } }
  g.WBFout = { KEY: KEY, MAX: MAX, line: line, add: add, read: read };
  if (g.WBFOUT_NORUN || typeof location === 'undefined') return;
  var ls = null;
  try { ls = g.localStorage; } catch (e) { /* opslag geblokkeerd */ }
  var show = /[?&#]debug=1\b/.test(location.search + location.hash), box = null;
  function render(list) {
    if (!show || !document.body) return;
    if (!box) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:6px;right:6px;top:6px;z-index:99999;background:#b00020;color:#fff;font:12px/1.35 monospace;padding:8px;border-radius:8px;white-space:pre-wrap;word-break:break-all;pointer-events:none';
      document.body.appendChild(box);
    }
    box.textContent = list.join('\n');
  }
  function keep(l) {
    var list = add(ls ? read(ls) : [], new Date().toTimeString().slice(0, 8) + ' ' + l);
    try { if (ls) ls.setItem(KEY, JSON.stringify(list)); } catch (e) { /* vol of geblokkeerd */ }
    render(list);
  }
  g.addEventListener('error', function (e) {
    // Een bestand dat niet laadt (script, plaatje) heeft geen melding; de bron staat dan op het element.
    if (e && e.target && e.target !== g && !e.message) return keep('laadt niet: ' + (e.target.src || e.target.href || e.target.tagName));
    var st = e && e.error && e.error.stack ? '\n  ' + String(e.error.stack).split('\n').slice(0, 3).join('\n  ') : '';
    keep(line(e && e.message, e && e.filename, e && e.lineno, e && e.colno) + st);
  }, true);
  g.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    keep('belofte: ' + String((r && (r.stack || r.message)) || r).split('\n').slice(0, 3).join('\n  '));
  });
  if (show) {
    var start = function () { render(ls ? read(ls) : ['(geen opslag)']); if (box && !box.textContent) box.textContent = 'debug aan · nog geen fouten'; };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
