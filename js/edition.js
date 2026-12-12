// Speciale edities van Watt Blitz (zoals voor de podcast In de Waaier): dezelfde game, maar met minder banen,
// zonder workouts en koerstraining, en met eigen reclameborden. De editie staat in window.WB_EDITION
// (gezet door bijvoorbeeld indewaaier/index.html) of in ?ed=… (om te testen).
export const EDITIONS = {
  indewaaier: {
    id: 'indewaaier', name: 'In de Waaier', tag: 'SPECIAL EDITION',
    tracks: ['polder', 'bos'], // Neon Polder en Cross in het Bos
    locked: ['koers', 'workout'],
    logo: 'data/indewaaier.jpg',
  },
};

export function editionOf(id) { return EDITIONS[id] || null; }

function detect() {
  if (typeof location === 'undefined') return null;
  const id = globalThis.WB_EDITION || new URLSearchParams(location.search).get('ed');
  return editionOf(id);
}
export const ED = detect();
