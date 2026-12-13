// Delen met vrienden: tekst en link voor het deelmenu van je telefoon (op een laptop: naar het klembord).
export const SITE = 'https://wattblitz.nl/';

// Wat er gedeeld wordt. kind: 'race' (uitnodiging voor een vriendenrace), 'uitslag' (na een goede rit) of 'app' (het menu).
// Een race-uitnodiging bevat de toegangscode, zodat een vriend meteen in de race zit; de rest gaat naar de landingspagina.
export function shareMsg({ kind = 'app', name = '', room = '', code = '', ed = null, track = '', time = '', win = false } = {}) {
  const who = name && name !== 'Renner' ? name : 'Een vriend';
  if (kind === 'race') {
    const url = ed ? `${SITE}${ed.id}/?join=${room}` : `${SITE}?join=${room}&code=${encodeURIComponent(code)}&via=race`;
    return { text: `${who} daagt je uit voor een race op Watt Blitz! Doe mee met racecode ${room}:`, url };
  }
  const brag = kind === 'uitslag' && track
    ? (win ? `${who} won op ${track}${time ? ` in ${time}` : ''}. Kun jij dat beter?` : `${who} reed een record op ${track}${time ? `: ${time}` : ''}. Kun jij dat beter?`)
    : '';
  if (ed) return { text: `${brag || `${who} rijdt Watt Blitz × ${ed.name}.`} Race je mee?`, url: `${SITE}${ed.id}/` };
  return { text: `${brag || `${who} nodigt je uit voor Watt Blitz: arcade-racen op je fietstrainer.`} Vraag hier je toegangscode aan:`, url: `${SITE}welkom/?via=vriend` };
}

// Delen via het deelmenu, anders kopiëren. Geeft 'shared', 'copied', 'cancel' of 'fail' terug.
export async function share({ text, url }, nav = navigator) {
  if (nav.share) {
    try { await nav.share({ title: 'Watt Blitz', text, url }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancel'; }
  }
  try { await nav.clipboard.writeText(`${text} ${url}`); return 'copied'; } catch { return 'fail'; }
}
