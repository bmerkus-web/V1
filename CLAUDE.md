# Werkafspraken voor Claude (Watt Blitz)

## Communicatie
- Antwoord in het Nederlands, kort en zakelijk. Weinig emoji's in teksten voor anderen (bv. WhatsApp-berichten).
- In het spel zelf zo min mogelijk uitleggende teksten en meldingen; liever beeld en geluid.
- **Doe bij elke opdracht om iets uit te voeren eerst een suggestie voor het model en de effort** (bv. sterker model op *high* voor lastige of risicovolle logica zoals Bluetooth-besturing en timing; lichter model op *medium* voor afgebakend of mechanisch werk), met een korte reden. Noem geen modelnamen in commits, PR's of code.

## Privacy
- Nooit het e-mailadres of andere persoonlijke gegevens van de eigenaar in externe verzoeken, commits of bestanden.
- Vrienden in de repository alleen met voornaam of initiaal; wensen van de eigenaar heten "zelf" in BACKLOG.md.

## Werkwijze
- Werk op de opgegeven ontwikkelbranch. Nooit force-pushen of geschiedenis herschrijven.
- Vóór elke commit: `npm test`. Bij een bug eerst een test die het probleem laat zien, dan de fix.
- Na het afronden: commit, `origin/main` erin mergen, pushen, pull request maken en mergen, de artifact opnieuw bouwen (`tools/build-artifact.mjs`) en publiceren, en de live site controleren.
- Houd BACKLOG.md bij: nieuwe wensen met een WB-nummer, afgeronde punten onder "Gedaan (recent)".
- Wijzigingen in de echte game liever eerst als ontwerp of proef (scratchpad) als de eigenaar dat vraagt ("nog niet bouwen").

## Codestijl
- Commentaar in het Nederlands, op een **eigen regel** of aan het eind van een regel zonder code erachter. Plak nooit code achter een `//`-commentaar: dat is drie keer misgegaan (truien, springen). De test "geen code achter een commentaar" bewaakt dit.
- Geen nieuwe frameworks of bundlers: statische site met ES-modules, zonder buildstap (behalve de artifact).
