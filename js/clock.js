// Wedstrijdklok.
// 1. Geen tijd weggooien: na een hapering (trage tablet, tab even weg) rekent de simulatie de gemiste tijd in
//    kleine stappen in. In een kamer moet iedereen dezelfde wedstrijdtijd hebben, anders wint wie het meest
//    hapert. Solo is een lang gat (je was weg) gewoon een pauze.
// 2. Gedeelde klok in een kamer: de host is de klok. Clients meten met een heen-en-terugbericht het verschil
//    (offset) tussen hun wedstrijdtijd en die van de host; de meting met de kortste rondreis is het nauwkeurigst.
export const SOLO_GAP = 2; // s: solo is een langer gat een pauze (niet inhalen)
export const ROOM_CATCHUP = 600; // s: in een kamer hooguit zoveel inhalen
export const SYNC_EVERY = 2; // s tussen twee klokmetingen

// Hoeveel seconden simulatie bij dit beeld hoort (raw = verstreken tijd sinds het vorige beeld).
// held: de race staat stil (bv. de melding "Draai je telefoon"); dan loopt ook het aftellen niet.
export function simBudget(raw, inRoom, held = false) {
  if (held || !(raw > 0)) return 0;
  if (inRoom) return Math.min(raw, ROOM_CATCHUP);
  return raw > SOLO_GAP ? 0 : raw;
}

// Telefoon rechtop: de draaimelding staat over het spel. Solo wacht de race daarop (aftellen en klok);
// Zen kan rechtop, en in een kamer loopt de gedeelde klok voor iedereen door.
export const screenHold = ({ portrait, zen, inRoom }) => !!portrait && !zen && !inRoom;

// Klokmetingen van een client. sample(hostRt, rtt, localRt): hostRt = wedstrijdtijd van de host toen hij
// antwoordde, rtt = rondreis (s), localRt = mijn wedstrijdtijd nu. Geeft de offset (host - ik) of null.
export class ClockSync {
  constructor() { this.offset = 0; this.rtt = Infinity; this.n = 0; }
  sample(hostRt, rtt, localRt) {
    if (!(rtt >= 0) || !Number.isFinite(hostRt) || !Number.isFinite(localRt)) return null;
    this.rtt *= 1.05; // oude metingen tellen langzaam minder, zodat de klok bij kan sturen
    if (this.n >= 3 && rtt > this.rtt) return null;
    this.n++;
    this.rtt = Math.min(this.rtt, rtt);
    this.offset = hostRt + rtt / 2 - localRt;
    return this.offset;
  }
}
