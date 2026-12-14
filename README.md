# Watt Blitz ⚡

Arcade-racen op je fietstrainer. Je trappers zijn het gaspedaal, je Sterzo is het stuur, en onderweg pak je power-ups om je vrienden (of bots) dwars te zitten.

Het is een web-app zonder installatie: hij draait in **Chrome op een Android-tablet of op een Mac** en praat via Bluetooth rechtstreeks met je trainer.

## Wat zit erin

- **Trainer als gaspedaal** – Wahoo KICKR Core (en elke andere trainer met FTMS of Cycling Power). De trainer voelt klimmetjes, en wordt even zwaarder als je geraakt wordt.
- **Hartslagmeter** – koppel een Bluetooth-hartslagband en zie je hartslag tijdens de race en in de uitslag.
- **Zwift-knoppen** – Play, Click en Ride/Click v2: sturen en power-ups vanaf je stuur.
- **Naar Strava** – sla je rit na afloop op als `.tcx` (vermogen, hartslag, cadans, afstand, hoogte) en upload hem op strava.com/upload/select.
- **Virtueel schakelen** – voor een Zwift Cog of Zwift Ride: 24 virtuele versnellingen via de schakelknoppen (of Q/E), aan te zetten bij Instellingen.
- **Echt sturen** met de Elite Sterzo Smart. Zonder Sterzo: pijltjestoetsen of knoppen op het scherm.
- **6 power-ups** – Turbo, Schild, Vuurpijl, Lijmklodder, Magneet en Tegenwind. Wie achteraan rijdt krijgt de sterkste.
- **Ideale lijn** – de binnenbocht is korter; bochten duwen je naar buiten, dus goed sturen levert meters op. Blitzjes liggen in slalom en turbostroken zijn smal.
- **Geheime short cut** – elke baan heeft er één: een onzichtbaar smal pad vlak buiten de kerbstones van een binnenbocht. Alleen het gat in de kerbstones bij de op- en afrit verraadt hem.
- **Kwak** – stuur tegen een renner aan die vlak naast je rijdt: hij verliest een blitzje en is even trager.
- **Blitzjes (bliksemschichtjes voor extra snelheid), turbostroken, slipstream en raketstart.**
- **3 banen** – Neon Polder (vlak), Vulkaanpas (lange klim) en Kosmodroom (bochtig, steile muur).
- **Solo** – tot 5 bots op vier niveaus, PR's voor sprints, klimmen, rondes en races, een spook van je beste race, vermogensrecords (5 s / 1 min / 5 min) en levels.
- **Spoken** – je beste race, ronde en segment rijden als spook met je mee, met live tijdsverschil; per soort aan of uit te zetten bij de start.
- **Klassement** – beste ronde- en segmenttijden van jou en van iedereen met wie je in een kamer hebt gezeten (geen server: tijden worden in de kamer uitgewisseld).
- **Training** – stel je eigen parcours samen uit etappes (baan + rondes), met 7 minuten warming-up en cooling-down. Tussen de etappes rijd je door een teleportboog. Solo, met bots of met vrienden.
- **Multiplayer** – tot 6 renners via een kamercode van 4 letters; lege plekken vul je met bots.
- **Eerlijke modus** – vermogen telt t.o.v. ieders FTP, zodat verschillende niveaus samen kunnen racen. Staat die uit, dan telt watt per kilo.
- **Bots aan of uit** – per race te kiezen, solo en in een kamer.

## Spelen

1. Open de app in Chrome (zie *Online zetten* hieronder).
2. Vul je naam en FTP in.
3. Tik op **Trainer** en kies je KICKR. Tik op **Sterzo-stuur** en kies je Sterzo. Zet het stuur recht en druk op **C**.
4. Kies **Solo race**, of **Kamer maken** en deel de code met je vrienden (zij kiezen **Meedoen**).

| Toets | Actie |
|---|---|
| Spatie / Enter / 1 | Power-up gebruiken (of tik op het vakje) |
| ← → of A D | Sturen (zonder Sterzo) |
| B | Bel |
| C | Sterzo recht zetten |
| M | Muziek aan/uit |
| F | Volledig scherm (of de ⛶-knop) |
| Esc / P | Pauze |

Zonder trainer start het spel in **demo-modus**: ↑ = trappen, Shift = sprinten. Demo-tijden worden apart van je echte records bewaard.

Op wattblitz.nl kom je zonder toegangscode eerst op de landingspagina. Met **Speel nu** rijd je gratis op Neon Polder en Moddermolen, solo en tegen vrienden; daarna gaat die browser voortaan meteen naar het spel. Wie een speciale editie (/indewaaier/, /lsrf/) bezocht, houdt de banen van die editie ook daar open. Alle banen, workouts, koerstraining en records krijg je als bètatester (aanmelden op wattblitz.nl/welkom; de code komt per e-mail). Lokaal proberen: `?gate=1`.

## Online zetten

Bluetooth in de browser werkt alleen via **https** (of `localhost`). De makkelijkste manier is GitHub Pages:

1. Zet deze code op de `main`-branch.
2. Ga op GitHub naar **Settings → Pages**, kies *Deploy from a branch*, branch `main`, map `/ (root)`.
3. Na een minuutje staat het spel op `https://<gebruikersnaam>.github.io/<repo>/`. Op de tablet kun je het via het Chrome-menu *Toevoegen aan startscherm* als app installeren.

Lokaal op een Mac proberen kan ook: `npm start` en open `http://localhost:8080`.

## Goed om te weten

- **Niet in Safari of op iPad/iPhone**: Apple ondersteunt Web Bluetooth niet. Gebruik Chrome (of Edge) op Android, Mac, Windows of ChromeOS.
- Sluit andere apps die met je trainer verbonden zijn (Zwift, Wahoo-app); een KICKR Core laat maar een beperkt aantal Bluetooth-verbindingen toe.
- Multiplayer loopt rechtstreeks tussen de spelers (WebRTC). Het vinden van elkaar gaat via de gratis openbare PeerJS-server; op sommige strenge (bedrijfs)netwerken lukt verbinden niet.
- Records staan in de browser van het apparaat waarop je speelt.

## Voor ontwikkelaars

Geen build-stap: gewoon HTML, CSS en ES-modules.

```
index.html, styles.css   schermen en HUD
js/main.js               menu's, lobby, hoofdlus
js/game.js               race-logica, items, bots, PR's, netwerksync
js/render.js, sprites.js pseudo-3D weergave op canvas
js/track.js              de banen
js/physics.js            watt -> snelheid
js/ble.js                KICKR (FTMS/CPS) en Sterzo
js/net.js                kamers via PeerJS
js/gate.js, edition.js    toegangscode, demo en speciale edities
welkom/                  landingspagina met aanmelding
tools/aanvragen.gs       Google Apps Script: aanmeldingen in een privé Sheet, bevestiging en welkomstmail
tests/                   `npm test`
```

Een versie voor Claude-artifacts (één bestand, multiplayer via de `room` van het artifact) bouw je met `node tools/build-artifact.mjs <esbuild> <map>`.

Meerdere spelers testen op één computer: open `http://localhost:8080/?net=local` in een paar tabbladen.

Gebruikt [PeerJS](https://peerjs.com) (MIT) en de Sterzo-codetabel uit [pycycling](https://github.com/zacharyedwardbull/pycycling) (MIT).
