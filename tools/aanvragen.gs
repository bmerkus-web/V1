// Watt Blitz: aanmeldingen als bètatester (Google Apps Script, hoort bij een privé Google Sheet "Aanvragen").
// Namen en e-mailadressen staan alleen in die Sheet, nooit in deze openbare repository.
//
// Zo werkt het:
// 1. De landingspagina (welkom/) stuurt een aanmelding via Formspree; die komt als mail binnen in Gmail.
// 2. verwerk() (elke 5 minuten) zet nieuwe aanmeldingen in de Sheet en stuurt de aanmelder een ontvangstbevestiging.
// 3. Zet je in de Sheet het vinkje Toegang aan, dan stuurt bijBewerken() de welkomstmail met de code.
// 4. doGet() geeft alleen aantallen terug (geen namen), voor het dashboard (tools/dashboard-data.mjs).
//
// Instellen (eenmalig): maak de Sheet "Aanvragen", kies Extensies > Apps Script, plak dit bestand, en voer instellen() uit.
// Daarna Implementeren > Nieuwe implementatie > Web-app (uitvoeren als: ik, toegang: iedereen) voor de teller.
// De code staat in Projectinstellingen > Scripteigenschappen onder CODE (anders BLITZ26).

var TAB = 'Aanvragen';
var KOP = ['Datum', 'Naam', 'E-mail', 'Trainer', 'Waarom', 'Vragen mag', 'Bron', 'Van', 'Toegang', 'Welkomstmail', 'Notitie'];
var K = { naam: 2, email: 3, toegang: 9, gemaild: 10 };
var ONDERWERP = 'Watt Blitz: aanmelding';
var LABEL = 'wb-verwerkt';
var SITE = 'https://wattblitz.nl/';
var VELDEN = ['naam', 'email', 'trainer', 'waarom', 'vragen', 'bron', 'van'];

// ---------- los te testen (zie tests/core.test.mjs) ----------

// Leest de velden uit de tekst van een Formspree-mail. Werkt met "naam: Anna" en met "naam" en "Anna" op twee regels.
function leesAanmelding(tekst, antwoordAan) {
  var regels = String(tekst || '').split(/\r?\n/).map(function (r) { return r.trim(); });
  var uit = {};
  VELDEN.forEach(function (v) {
    // Alleen de veldnaam zelf, gevolgd door een dubbele punt of het einde van de regel (niet 'Vanuit…' bij van).
    var re = new RegExp('^' + v + '\\s*(?::\\s*(.*))?$', 'i');
    for (var i = 0; i < regels.length; i++) {
      var m = re.exec(regels[i]);
      if (!m) continue;
      var w = m[1] || '';
      // Waarde op de volgende niet-lege regel (als dat niet zelf een veldnaam is).
      if (!w) {
        for (var j = i + 1; j < regels.length && !regels[j]; j++) { /* lege regels overslaan */ }
        w = j < regels.length && VELDEN.indexOf(regels[j].replace(/:$/, '').toLowerCase()) < 0 ? regels[j] : '';
      }
      uit[v] = w === '-' ? '' : w;
      break;
    }
  });
  if (!/@/.test(uit.email || '') && /@/.test(antwoordAan || '')) uit.email = String(antwoordAan).replace(/^.*<|>.*$/g, '').trim();
  return uit.naam && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(uit.email || '') ? uit : null;
}

// Aantallen voor het dashboard: wachtend (nog geen vinkje Toegang), met toegang en in totaal. Rijen zonder kopregel.
function teller(rijen) {
  var n = { wachtend: 0, toegang: 0, totaal: 0 };
  (rijen || []).forEach(function (r) {
    if (!r[K.email - 1]) return;
    n.totaal++;
    if (r[K.toegang - 1] === true) n.toegang++; else n.wachtend++;
  });
  return n;
}

function bevestiging(naam) {
  return {
    onderwerp: 'Je aanmelding voor Watt Blitz',
    tekst: 'Hoi ' + naam + ',\n\n' +
      'Bedankt voor je aanmelding als bètatester van Watt Blitz. We kiezen elke week een paar nieuwe testers. ' +
      'Ben jij erbij, dan krijg je een mail met je code.\n\n' +
      'Intussen kun je al spelen op twee banen: ' + SITE + '\n\n' +
      'Groet,\nWatt Blitz',
  };
}

function welkom(naam, code) {
  var link = SITE + 'welkom/?code=' + encodeURIComponent(code) + '#code';
  return {
    onderwerp: 'Je bent bètatester van Watt Blitz',
    tekst: 'Hoi ' + naam + ',\n\n' +
      'Goed nieuws: je bent gekozen als bètatester van Watt Blitz. Je code is ' + code + '.\n\n' +
      'Vul hem in op ' + link + ' (via deze link staat hij er al). Daarna staan alle banen, workouts, koerstraining en records open. ' +
      'Op een ander apparaat vul je dezelfde code in.\n\n' +
      'Af en toe stellen we je een vraag over het spel. Antwoorden op deze mail kan altijd.\n\n' +
      'Veel plezier,\nWatt Blitz',
  };
}

// ---------- Google Apps Script ----------

function blad() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB) || ss.insertSheet(TAB);
  if (sh.getLastRow() === 0) {
    sh.appendRow(KOP);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, KOP.length).setFontWeight('bold');
  }
  return sh;
}

function code() {
  return PropertiesService.getScriptProperties().getProperty('CODE') || 'BLITZ26';
}

function instellen() {
  var sh = blad();
  sh.getRange(2, K.toegang, sh.getMaxRows() - 1, 1).insertCheckboxes();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['verwerk', 'bijBewerken'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('verwerk').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('bijBewerken').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
  verwerk();
}

// Nieuwe aanmeldingen uit Gmail in de Sheet zetten en bevestigen. Elk e-mailadres maar één keer.
function verwerk() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var sh = blad();
    var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
    var al = {};
    if (sh.getLastRow() > 1) sh.getRange(2, K.email, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { al[String(r[0]).toLowerCase()] = true; });
    GmailApp.search('subject:"' + ONDERWERP + '" -label:"' + LABEL + '" newer_than:30d', 0, 50).forEach(function (draad) {
      draad.getMessages().forEach(function (m) {
        var a = leesAanmelding(m.getPlainBody(), m.getReplyTo());
        if (!a || al[a.email.toLowerCase()]) return;
        al[a.email.toLowerCase()] = true;
        sh.appendRow([m.getDate(), a.naam, a.email, a.trainer || '', a.waarom || '', a.vragen || '', a.bron || '', a.van || '', false, '', '']);
        sh.getRange(sh.getLastRow(), K.toegang).insertCheckboxes();
        var b = bevestiging(a.naam);
        GmailApp.sendEmail(a.email, b.onderwerp, b.tekst, { name: 'Watt Blitz' });
      });
      draad.addLabel(label);
    });
  } finally {
    lock.releaseLock();
  }
}

// Vinkje Toegang aangezet: de welkomstmail met de code, één keer.
function bijBewerken(e) {
  var r = e && e.range;
  if (!r || r.getSheet().getName() !== TAB || r.getColumn() > K.toegang || r.getLastColumn() < K.toegang) return;
  var sh = r.getSheet();
  for (var rij = Math.max(2, r.getRow()); rij <= r.getLastRow(); rij++) {
    var w = sh.getRange(rij, 1, 1, KOP.length).getValues()[0];
    if (w[K.toegang - 1] !== true || w[K.gemaild - 1] || !w[K.email - 1]) continue;
    var m = welkom(w[K.naam - 1], code());
    GmailApp.sendEmail(w[K.email - 1], m.onderwerp, m.tekst, { name: 'Watt Blitz' });
    sh.getRange(rij, K.gemaild).setValue(new Date());
  }
}

// Teller voor het dashboard: alleen aantallen.
function doGet() {
  var sh = blad();
  var rijen = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, KOP.length).getValues() : [];
  return ContentService.createTextOutput(JSON.stringify(teller(rijen))).setMimeType(ContentService.MimeType.JSON);
}
