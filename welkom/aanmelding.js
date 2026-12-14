// De velden van een aanmelding als bètatester, zoals ze naar Formspree gaan (los te testen).
// tools/aanvragen.gs leest de mail van Formspree terug: houd de veldnamen en het onderwerp daarmee gelijk.
export const ONDERWERP = 'Watt Blitz: aanmelding';
const NAMES = { home: 'de homepage', indewaaier: 'In de Waaier', lsrf: 'LSRF', spel: 'het spel', meta: 'Meta-advertentie', chatgpt: 'ChatGPT-advertentie', 'chatgpt-antwoord': 'een ChatGPT-antwoord' };
const kort = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function aanmelding({ name, mail, bike = '', why = '', bron = 'home', van = '', apparaat = '' }) {
  const naam = kort(name, 40);
  return {
    soort: 'aanmelding bètatester', naam, email: kort(mail, 80), trainer: bike || '-', waarom: kort(why, 400) || '-',
    vragen: 'ja', bron, van: van || '-', apparaat,
    // De naam in het onderwerp: zo is de aanmelding in de mail meteen te herkennen.
    _subject: `${ONDERWERP} van ${naam} (via ${NAMES[bron] || bron})`,
  };
}
