# Watt Blitz – backlog

Wensen, bugs en ideeën op één plek. Elk punt heeft een nummer (WB-…), zodat je er in een chat naar kunt verwijzen.

**Grootte:** S = een avondje, M = een paar avonden, L = groot project of eerst iets regelen.
**Bron:** wie het vroeg. Namen alleen met voornaam of initiaal.

## Jij aan zet

Dingen die alleen jij kunt doen (mail sturen, account aanmaken, sleutel invullen). Staan op het dashboard in de kolom "Jij: regelen".

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-100 | **In de Waaier mailen** (conceptmail staat klaar): vermelding in de podcast, link in de shownotes (wattblitz.nl/welkom/?via=indewaaier), eventueel de Kerstcross. Adres nog vinden: hun site is van hieruit niet bereikbaar; kijk in de shownotes of op Instagram. adverteren@dagennacht.nl is alleen voor advertenties. | zelf | S |
| WB-101 | **LSRF mailen** (info@lsrf.cc, conceptmail staat klaar): samenwerking verkennen met de proefeditie wattblitz.nl/lsrf (zie Gedaan, WB-116). | zelf | M |
| WB-103 | Meta-campagne (Instagram en Facebook), ongeveer €150: €10/dag van 26 december tot 9 januari, Nederland en Vlaanderen, 25–60, interesse in binnen fietsen en wielrennen. Links met ?via=meta. Facebook-pagina en Instagram @wattblitz nodig. | zelf | S |
| WB-20 | Naam checken bij BOIP en EUIPO; domein en e-mailadres vastleggen. | zelf | S |
| WB-120 | **Aanmeldingen in de Sheet zetten** (hoort bij WB-119): maak een privé Google Sheet "Aanvragen", kies Extensies > Apps Script, plak tools/aanvragen.gs en voer `instellen()` uit (toestemming voor Gmail en Sheets geven). Zet het oude script dat meteen de code mailt uit. Implementeer het script als web-app (uitvoeren als: ik, toegang: iedereen) en zet het adres als WB_AANVRAGEN_URL bij de ochtendtaak; laat in de omgeving script.google.com en script.googleusercontent.com toe. Dan schrijft tools/dashboard-data.mjs aanvragen.json (alleen aantallen) en kan het aantal wachtende aanvragen als tegel op het dashboard. Testen: meld je zelf aan op wattblitz.nl/welkom en vink Toegang aan. | zelf | S |

## Wacht op een test op de fiets

Gebouwd, maar nog niet met echte hardware getest. Eerst terugkoppeling, dan bijstellen.

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-01 | Strava toont geen hoogtemeters. Drie testvarianten (TCX met GPS, FIT virtueel met en zonder GPS) uploaden en kijken welke werkt. Wacht op het .tcx-bestand. | zelf | S |
| WB-02 | Click v2 blijft verbonden (elke 50 s opnieuw verbinden). Controleren of Y de hele rit blijft werken; anders het diagnosescherm sturen. | zelf | S |
| WB-03 | Virtueel schakelen op een Zwift Ride. Werkt het, reageert het snel genoeg, en voelt 0,5% per versnelling goed? | maat met Zwift Ride | S |
| WB-05 | Multiplayer met 5–6 spelers en via mobiel internet. Werkt het vinden van elkaar en blijft het soepel? | zelf | S |
| WB-71 | Pakket 1 op de KICKR: zie je "weerstand aan", voel je hellingen en ERG, gaat de weerstand eraf bij pauze? Met de Wahoo-app open op je telefoon: verschijnt "weerstand geweigerd"? Trainergevoel op 0%: blijft hij vlak in de berm? Spindown: zie je in de pauze (solo) de knop Kalibreren, en lukt de spindown via de game? | zelf | S |

## Betrouwbaarheid en technical debt (uit de audit, eigen volgorde)

Per pakket: eerst een test die het probleem laat zien, dan de fix met een kleine refactor van precies die onderdelen.

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-64 | **Pakket 4, vervolg.** Verder opdelen van main.js (nu nog ~1400 regels): apparaten, lobby, wedstrijdscherm, workout tijdens de rit, nabespreking, HUD; daarna onNet en items/treffers/statistieken uit game.js. De eerste stap staat er (dom.js, workoutpick.js, records.js). | audit | M |
| WB-65 | Kleine bugs uit de audit: afstand in statistieken/export houdt geen rekening met alle modifiers (lekke band); stats.km. | audit | S |

## Volgende

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-77d | **Koerstraining, wat nog open is** (zelf; de rest van WB-77, 77b en 77c is gebouwd): (1) lengtes 15–20′, 90′ en 120′ (nu 30/45/60); (2) schakelaar 🗺️ Parcours / 📊 Intervallen op de kaartjes en een kaartje van de route met genummerde momenten in de briefing; (3) wind (zij-/tegenwind) als lijnstijl op het profiel; (4) nieuwe koersen: criterium, tijdrit, ploegentijdrit, en de explosieve sprintkoersen Uit de Bocht (5 s op ~180%, ~4 min rust) en Sprintersslag (30 s, 1 min, laatste sprint); (5) beloning per blok: medailles, en blitzjes of boxen voor tijd in de zone, de juiste cadans (cadansslot) en in duurblokken de hartslagzone (was WB-50); (6) ploegleider hoorbaar: radiokraak of voorgelezen berichten. Eigen .zwo is WB-91, met vrienden is WB-92 | zelf | M |
| WB-91 | Koerstraining met een eigen workout (.zwo) (zelf): blokken automatisch herkennen als koersmoment (lang en net onder FTP = klim, korte herhalingen = waaier, laatste fel blok = sprint …) en daar een baan bij bouwen. Nu kan het niet: Koerstraining kent alleen ingebouwde koersen; een eigen .zwo rijd je in Workout (Game). | zelf | M |
| WB-92 | Koerstraining met vrienden in een kamer (zelf): elke speler een taak (aantrekker, controleur), kopman volgt wie aan de beurt is, sprint telt het werk van de hele ploeg, berichten per rol | zelf | M |
| WB-90 | Kaartje en hoogteprofiel ook op de keuzeschermen van Race en Vrije rit (zelf): per baan een kleine kaart met de route en een hoogteprofiel met ondergrond (asfalt, kasseien, wind), afstand en hoogtemeters; in Race ook de rondes. Sluit aan op WB-77c en WB-89 | zelf | S |
| WB-89 | Nieuwe indeling ritten (zelf), ingedeeld naar wie de inspanning bepaalt, in deze volgorde: 🏁 Race (Wegrace, Tijdrit, Ploegen; zoals nu), ⚡ Koerstraining (WB-77), 📈 Workout (alleen Zen of Baan als decor, ERG, ramptest; Game valt weg, Ride heet Baan), ☕ Vrije rit (was Training: banen en rondes kiezen, bots en spook naar keuze, warming-up als optie; variant Koffieritje met bots op ~60% FTP die bij elkaar blijven). Tour de Blitz (WB-72) wordt geen categorie maar iets voor nieuwe spelers op het beginscherm. Samen met of na WB-77, zodat de Game-workout met vrienden niet tijdelijk verdwijnt. Stand: Vrije rit is er al; Game kan pas weg als koerstraining met vrienden werkt (WB-92) | zelf | M |
| WB-78 | Spoken delen (zelf): je beste rit als code of link versturen; een vriend rijdt tegen jouw spook, zonder server | zelf | M |
| WB-79 | Nabespreking als grafiek: vermogen, hartslag en cadans over de hele rit, met sprints en klimmen gemarkeerd | idee | S |
| WB-80 | Vermogenscurve (1 s tot 60 min, nu tegen 90 dagen terug) en tijd per zone op het profiel; curve en eFTP krijgen het label "binnen" omdat buitenritten ontbreken | idee | S |
| WB-75 | Level en XP (zelf): meer met level doen zonder snelheidsvoordeel: uiterlijk ontgrendelen (met WB-44), level-up moment op de uitslag, XP uit sterren en bazen in Tour de Blitz, wekelijkse uitdaging; demo en trainer apart tellen (nu telt demo ook voor level en de eerlijke ploegenindeling). Titels staan er al (Nieuweling tot Legende, met Knecht en Superknecht). | zelf | M |
| WB-76 | Profiel uitbreiden (zelf): beste uur (vraagt een andere FTP-schatting), truien en titels die je won, speelstijl (sprints winnen, in het wiel rijden, power-ups) bij het renner-type. Nieuw renner-type klassiekerrenner (kasseien, waaiers, herhaalde versnellingen rond FTP), ook als kopman in Koerstraining. | zelf | M |
| WB-59 | Moddermolen (veldrit): af en toe nog een hapering op de iPhone (demo-modus). Uitzoeken met een profiel op het toestel; mogelijke oorzaken: geheugen opruimen door tijdelijke objecten per beeld (lijsten, punten), of de vloer op de grafische chip laten tekenen. | zelf | S |
| WB-60 | Veldrit vervolg: vallen bij een klap tegen een balk; extreme modder waar je beter rent (fietsen = grote kans op vallen naast een dun spoor); springen ook op de wegbanen (drempels, lijm, short cut; over punaises kan al). | zelf | M |
| WB-58 | Bochten met decor: kruispunt met 90-gradenbocht (zijweg, afgesloten weg rechtdoor met dranghekken), rotonde (eiland, zijwegen met hekken), haarspeld met parallelle weg en tegenliggers; horizon die meedraait met de bocht, decor aan de buitenkant snel en binnenkant langzaam; snelheid omlaag in scherpe bochten. Eerst proefanimatie van het kruispunt. | zelf | M |
| WB-57 | Veldritbaan (testbaan Moddermolen staat er; nog te doen): korte rondes op tijd met bel voor de laatste ronde, lint als baanrand, gras/modder (met snel spoor)/zand, balken springen op het goede moment, trap met afstappen en lopen, vliegbrug, materiaalpost met modder op je fiets, Zandkoning-trui; later Modderspat en een kermis-hardstyle Clubsound. In stappen bouwen. | zelf | L |
| WB-10 | Lichte weergave voor oude tablets: minder decor en minder ver vooruit tekenen. | zelf (zorg over oude tablet) | S |
| WB-11 | Bluetooth-presentatieklikker als power-up-knop (PageUp/PageDown en pijltjes koppelen). | idee | S |
| WB-12 | Apparaten onthouden, zodat ze na verversen vanzelf terugkomen zonder keuzelijst (eerst nakijken of Chrome dat toestaat). | idee | M |
| WB-13 | Eigen verbindingsdienst plus hulpserver (TURN) voor multiplayer, zodat het niet afhangt van de gratis PeerJS-dienst en ook op strenge netwerken werkt. | idee | M |
| WB-19 | Chat in de lobby (en misschien snelle emoji's tijdens de race). | Sebas | M |
| WB-54 | Schakelknoppen (− en +) op het scherm bij virtueel schakelen, voor tablet of telefoon zonder toetsenbord, Zwift-knoppen of remote stuur (nu kun je dan niet schakelen). Alleen tonen als er niets anders is om mee te schakelen. | zelf | S |
| WB-51 | Radio: titel en artiest van het nummer dat speelt in beeld (KEXP en FIP hebben openbare gegevens; nakijken of die vanuit de browser bereikbaar zijn). | zelf | S |
| WB-52 | Spotify in de game: afspelen in de game zelf (Web Playback SDK) of de Spotify-app bedienen (Web API), met playlist kiezen, volgende nummer en nu speelt. Kan zonder server (inloggen met PKCE). Beperking: een Spotify-app in ontwikkelmodus mag sinds feb 2026 maar 5 gebruikers hebben (zelf per e-mail toevoegen in het Spotify-dashboard, maker moet Premium hebben); meer kan alleen met goedkeuring van Spotify. Op Android Chrome eerst testen of het afspelen werkt (DRM). Dus alleen voor de eigen groep, niet voor een publieke beta. | zelf | M |
| WB-48 | Workouts: medailles en bogen op de weg voor het volgende blok, en een spook van je vorige poging. | zelf | S |
| WB-46 | Sterren van een kasseienstrook laten meetellen (nu alleen een label). Voorstel: 3★ / 4★ / 5★ = 10% / 15% / 20% trager op de stenen, lage / normale / hoge kans op lek, licht / normaal / stevig hobbelen op de trainer, breed / normaal / smal gootje. Eerst WB-06 afwachten. | zelf | S |

## Lancering en marketing (december–januari)

Uit de gesprekken van 13 december: schaarste tot 31 december, In de Waaier, een kleine betaalde campagne en een verdienmodel. "voorstel" = idee van Claude, nog niet gekozen.

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-96 | **Founding Riders**: wie vóór 1 januari binnenkomt, krijgt een blijvende badge in het spel (gouden naam of eigen trui) en de hele winter gratis de volledige versie, plus levenslang de helft van de prijs. Nog kiezen: winter gratis + korting, of voor altijd gratis. | zelf | M |
| WB-97 | Aftelklok "invite only tot 31 december" op de landingspagina en in het menu. | voorstel | S |
| WB-98 | 3 uitnodigingen per speler zichtbaar in het spel (niet afgedwongen, wel schaars gevoel); later per actie extra. Zie ook WB-23. | voorstel | S |
| WB-99 | Kerstcross met In de Waaier (27–31 december): snelste tijd op Cross in het Bos wint iets kleins (merch of een vermelding); spelers sturen hun screenshot in. | voorstel | S |
| WB-102 | Advertentiefilmpjes: 3 varianten van 15 s (chaos, tegen vrienden, de banen), in 9:16 en 1:1 (16:9 voor YouTube), met tekst in beeld; muziek uit de bibliotheek van Meta/YouTube. | zelf | M |
| WB-104 | Meta Pixel met cookiebanner, zodat Meta kan sturen op aanvragen; privacytekst op de landingspagina aanpassen (daar staat nu "zonder cookies"). | zelf | S |
| WB-105 | YouTube-advertenties (Shorts en bij wielervideo's) als Meta goed werkt. | voorstel | S |
| WB-106 | Codes per kanaal met einddatum (bijv. WAAIER, INSTA, een Story-code die 24 uur geldt) en tellen welke code gebruikt is. | voorstel | S |
| WB-107 | Uitslagkaart voor Stories (9:16) met naam, tijd, plaats, badge en wattblitz.nl: elke gedeelde uitslag is reclame. | voorstel | M |
| WB-108 | Verdienmodel: gratis spelen (2 banen, solo en vriendenrace) plus een Winterpas (ongeveer €19, oktober–maart) met alle banen, workouts, koerstraining, ramptest, records en Strava-export. | voorstel | M |
| WB-109 | De organisator betaalt, vrienden rijden gratis mee op alle banen. | voorstel | S |
| WB-110 | Betalen met een Mollie-betaallink (iDEAL); het Apps Script mailt na betaling een Pro-code. | voorstel | M |
| WB-111 | Edities voor clubs, fietsenwinkels en evenementen (eigen logo, borden en link; ongeveer €99–249 per seizoen). Fietsenwinkels geven een Winterpas mee bij een trainer. | voorstel | L |
| WB-112 | Social (eigen posts, arbeidsintensief, voor later): de bots als personages ("Het peloton van Watt Blitz"), korte clips van grappige momenten, bouwen in het openbaar, inhaken op het crossseizoen; @wattblitz claimen op Instagram, TikTok, Strava en Bluesky. | voorstel | M |
| WB-113 | Vóór er betaald wordt: inschrijving KvK (kleineondernemersregeling voor de btw bekijken), voorwaarden en privacyverklaring. Zie ook WB-27. | voorstel | M |

## Publieke beta

Uit het plan van 18 november. Volgorde is de voorgestelde volgorde.

| # | Wat | Grootte |
|---|---|---|
| WB-21 | Landingspagina met promofilmpje en wachtlijst (aanmelden met bevestigingsmail). | M |
| WB-22 | Accounts: naam, nickname, e-mail en wachtwoord; account- en profielpagina. | M |
| WB-23 | Invites: 5 per account. | S |
| WB-24 | Beta-label en changelog in het spel. | S |
| WB-25 | Klassement en PR's naar de server, met controle op onmogelijke waarden en een meldknop. | M |
| WB-26 | Feature request-formulier en publieke backlog met upvotes. | M |
| WB-27 | Privacyverklaring, voorwaarden (met gezondheidsdisclaimer en minimumleeftijd 16), account verwijderen en gegevens opvragen. | M |
| WB-28 | Spel ververst zichzelf bij een nieuwe versie, zodat iedereen in een kamer dezelfde versie heeft. | S |
| WB-29 | Foutmeldingen opvangen (bijv. Sentry) en een "meld een bug"-knop. | S |
| WB-30 | Rit rechtstreeks naar Strava als Virtuele rit (Strava-app en goedkeuring aanvragen; vraagt de server). | L |
| WB-31 | Donatieknop en founding-member-actie om uit de kosten te komen. | M |

## Ideeën voor later

| # | Wat | Bron | Grootte |
|---|---|---|---|
| WB-72 | Tour de Blitz (onboarding-quest, solo): kaart met gebieden (Polder, Vulkaan, Kosmodroom, Veldrit I en II, Pain Cave) en korte etappes van 1-2 min met 3 sterren; per gebied een baas; beloningen alleen voor jezelf (truienkast, titels), banen blijven vrij voor races. Garage met zijpaden (trainer, telefoon als stuur, Zwift Click, hartslag, demo op telefoon; telt niet mee voor unlocks). Pain Cave begint in zen, met een uitstapje op de Neon Polder met power-ups, en eindigt met de ramptest tegen je schaduw. In één keer door te rijden (uitslag fietsend, dan de vraag of je doorrijdt, met km en hm van de volgende etappe; teleportboog tussen banen). Etappetabel: docs/tour-de-blitz.md | zelf | L |
| WB-66 | Toegankelijke racemodus: automatische lijnvoering (stuurhulp) in races en multiplayer voor wie alleen een trainer heeft, eventueel als aparte klasse; handmatig sturen blijft een vaardigheid. Keuze nog maken. | audit | M |
| WB-67 | Kort beschermd na een zware treffer (Muur, Vuurpijl), zodat aanvallen niet vlak na elkaar landen; eventueel de klap iets milder. | audit | S |
| WB-68 | Veldrit: aanwijzing "scherpe bocht over 30 m" (in plaats van alleen het hoogteprofiel onderin). | audit | S |
| WB-69 | Nieuwe spelideeën: cadansslot (nu onderdeel van WB-77d), aangekondigde demarragepoort (beloning voor stijging t.o.v. je eigen vermogen), herstelschild (schild verdienen door terug te zakken naar je herstelzone), ploegcombo (samen het wiel houden = gezamenlijke boost), estafette met herstelvak. Pas na WB-61 en WB-62. | audit | M–L |
| WB-70 | FTP zichtbaar en vastgelegd tijdens een wedstrijd (een te lage FTP geeft voordeel in de eerlijke modus). Bots hebben een eigen inhaalcorrectie, ook zonder rubber banding: dat duidelijk maken. | audit | S |
| WB-40 | Eigen iPhone-app (bijv. met Capacitor, via TestFlight), alleen als Bluefy tegenvalt (zie WB-07). Vraagt een Apple-ontwikkelaarsaccount. | idee | L |
| WB-41 | Promofilmpje in staand formaat voor telefoons, met echte namen. | zelf | S |
| WB-42 | Nieuwe banen. | idee | M |
| WB-43 | Trainingsschema's (blokken op vermogen, ERG-modus). | idee | M |
| WB-44 | Uiterlijk aanpassen: outfits, fietsen, kleuren (zonder snelheidsvoordeel). | idee | M |
| WB-45 | Echte alternatieve routes met eigen bochten (de weg splitst en komt weer samen). Het spel kan nu maar één weg tekenen, dus dit is een flinke verbouwing. | Sebas | L |
| WB-81 | Buitenritten importeren (.fit van Garmin of Wahoo erin slepen) om eFTP en vermogenscurve aan te vullen | idee | M |
| WB-82 | Fitheid, vermoeidheid en vorm (CTL/ATL/TSB) en een dagvoorstel. Alleen zinvol als buitenritten meetellen (WB-81 of koppeling met intervals.icu/Strava) | idee | M |
| WB-83 | Workoutbouwer in de game: blokken slepen, opslaan als .zwo | idee | M |
| WB-84 | Coach die je hoort: korte gesproken of muzikale aanwijzingen tijdens workouts ("nog 30 seconden", cadans omhoog) | idee | S |
| WB-85 | Eigen route uit een GPX-bestand (bijv. een Strava-segment) met het echte hoogteprofiel | idee | L |
| WB-86 | Gangmaker-bot op een vaste W/kg om bij te blijven bij solo duurritten | idee | S |
| WB-87 | Reeks en kalender: ritten per week en een reeksteller op het profiel | idee | S |
| WB-88 | Slimme ventilator (bijv. Wahoo Headwind) die meewaait met je snelheid en minder in het wiel | idee | M |

## Bekend, maar laten we zo

- Rijden twee spelers op precies hetzelfde moment over dezelfde box, dan krijgen ze hem allebei.
- Tijdens het opnieuw verbinden van de Click v2 reageert de knop ongeveer een seconde niet.

## Gedaan (recent)
- **WB-119 Demo zonder code en bètatesters zelf kiezen** (zelf): wattblitz.nl is zonder code meteen de demo (Neon Polder en Moddermolen open, de andere banen grijs met slotje; koerstraining, workouts en records op slot; elk slot leidt naar de aanmelding). Landingspagina met knop "Speel de demo", formulier "Word bètatester" met de vraag "Waarom moet jij bètatester worden?" en een verplicht vinkje. Geen code meer direct: tools/aanvragen.gs zet aanmeldingen in de privé Sheet "Aanvragen", stuurt een bevestiging en bij het vinkje Toegang de welkomstmail met code en link. Uitnodigingen van vrienden geven alleen de demo (ook oude links met code); bestaande spelers houden toegang. Na de code één keer "Je bent binnen!". De demo telt apart (/demo/…). Advertentiebeeld: "Speel nu gratis de demo op". Vervangt WB-114 en WB-115. Installeren: WB-120
- **WB-119, bijgesteld** (zelf): het woord "demo" niet meer naar spelers (dat is al spelen zonder trainer); knoppen heten "Speel nu". Zonder code eerst naar de landingspagina, ook via een uitnodiging (de kamercode gaat mee); na "Speel nu" gaat die browser voortaan meteen naar het spel
- **Advertentiebeeld voor WB-103** (zelf): twee beelden van 800 × 800 (met en zonder tekst), hook "Saai op de fietstrainer? Niet meer." en advertentietekst in docs/marketing/README.md
- **WB-77, 77b en 77c Koerstraining** (zelf): koers die de structuur van een workout volgt, 14 koersen (7 types als knecht en als kopman) in 30, 45 en 60 min, helling in plaats van ERG, ploegen Blitz tegen Lava, rollen met eigen gedrag, ploegleider met briefing en berichten, uitslag met "je kopman won dankzij jou", keuzescherm met filters en kaartjes (hoogteprofiel, km, hoogtemeters, TSS). Wat nog open is staat in WB-77d
- **WB-117 GoatCounter-sleutel ingesteld** (zelf, afgevinkt op het dashboard 13 december): tellingen uit GoatCounter staan op het dashboard
- **WB-07 iPhone met Bluefy getest** (zelf, afgevinkt op het dashboard 13 december): verbinden met KICKR, Sterzo, Click en hartslag, scherm en muziek
- **WB-49 Workouts uit JOIN en Fondo getest** (zelf, afgevinkt op het dashboard 13 december): .zwo uit JOIN en Fondo komt goed binnen
- **WB-04 Afstellen op gevoel getest** (zelf, afgevinkt op het dashboard 13 december): short cut, kwak, bochten en berm voelen goed
- **WB-06 Kasseien op de fiets getest** (zelf, afgevinkt op het dashboard 13 december): hobbelen, gootje en lek rijden op de kasseien
- **WB-118 Dashboard met kanbanbord** (zelf): eigen dashboard in Claude met het bord uit BACKLOG.md en GitHub (Jij: testen, Jij: regelen, Te doen, Bezig, Klaar), wat er de laatste weken is opgeleverd en de tellingen uit GoatCounter (aanvragen per bron, gedeeld, ritten). Gegevens via tools/dashboard-data.mjs. Kaarten bij "Jij" vink je af met ✓ Klaar of ✗ Hapert nog (met notitie); de ochtendtaak (5:47) verwerkt dat in deze backlog
- **WB-116 Special edition LSRF / Team Bomba Join** (zelf, proefversie): wattblitz.nl/lsrf met Neon Polder en Maanhoven, alle renners in het roze Team Bomba Join-tenue (helm in eigen kleur), borden van LSRF en Bomba/JOIN met sponsoren ertussen. Editiecode algemener gemaakt: meerdere borden per editie, tekstborden, tenue per editie, terug-link op de landingspagina per editie.
- **WB-95 Delen met vrienden en een rustiger menu** (zelf): menu met twee hoofdkeuzes (Solo rijden, Race tegen vrienden → Race organiseren of Meedoen) en tegels voor de rest; 'kamer' heet nu vriendenrace en racecode. Knop Delen in het menu, Vrienden uitnodigen in de lobby en Daag een vriend uit in de uitslag na een overwinning of record, met de naam van de renner in het bericht. Een race-uitnodiging bevat de toegangscode: de vriend zit er meteen in, ziet één keer welke code dat was en maakt eerst zijn renner aan. Telling /deel/<plek>.
- **WB-94 Landingspagina met toegangscode** (zelf): wattblitz.nl/welkom/ met screenshots, uitleg en een formulier om een toegangscode aan te vragen. Zonder code stuurt wattblitz.nl je daarheen (niet waterdicht, code in js/gate.js); de code wordt onthouden. Bestaande spelers houden toegang. De In de Waaier-editie verwijst naar dezelfde pagina; aanvragen en ingevulde codes worden geteld per bron (/code/aangevraagd/home, /code/aangevraagd/indewaaier, ?via=… voor andere links).
- **WB-93 Special edition In de Waaier** (zelf, testversie): wattblitz.nl/indewaaier met alleen Neon Polder en Cross in het Bos, Koerstraining en Workout op slot, In de Waaier-reclameborden, logo bij het startscherm en een formulier om toegang tot de volledige versie te vragen. Zelfde opslag als de volledige versie, dus overstappen houdt alles. Tellingen onder /indewaaier/.
- 📊 Telling solo of multiplayer (zelf): bij elke rit /spel/solo of /spel/multiplayer/<n>-spelers, plus /kamer/gemaakt en /kamer/meedoen
- 📊 Telling per parcours (zelf): bij elke rit /parcours/<baan> (training: elke baan één keer; koerstraining: de koersbaan met lengte)
- 💬 Feedback en anonieme telling (zelf): knop 💬 Feedback in het menu en tik op het bèta-label opent een formulier (idee, werkt niet, compliment; apparaat, browser en scherm gaan mee), via Formspree naar de mail. Na een rit af en toe (vanaf de 3e rit, hooguit eens per week) 👍/👎, bij 👎 een tekstvak. GoatCounter telt anoniem schermen, ritten per soort (start, klaar, gestopt; trainer of demo), duimen, remote en samenvoegen; niet lokaal, in de artifact of in tests. Privacyzin in Uitleg
- 📱 iPhone op volledig scherm (zelf): het menu blijft onder de klok en batterij en loopt door tot de onderrand (geen donkere strook meer)
- 🏷️ Bèta-label op het logo (zelf): een kleine roze sticker op de Z, schuin tegen de bliksem; op het welkomstscherm en in het menu
- 🔗 Apparaten samenvoegen (zelf): in Profiel › Je apparaten een code of QR-code om tablet, laptop en telefoon te koppelen, alleen bij dezelfde rennersnaam (een nieuw apparaat mag de naam overnemen). Ritten samen zonder dubbele (met apparaat erbij), records en spoken de snelste, beste vermogens het hoogst, eFTP over alle ritten, FTP-verloop samen, kleur/FTP/gewicht volgen de laatste wijziging. Totalen en level: per apparaat alleen ritten met trainer, opgeteld, nooit dubbel, ook via een derde apparaat. Daarna vanzelf bijgewerkt als je eigen telefoon als remote stuur verbindt (na de finish, niet midden in een rit)

- 👤 Renner en Profiel samengevoegd (zelf): in het menu een duidelijke kaart met je renner en een knop "✏️ Profiel ›"; bovenaan het profiel pas je naam, kleur, FTP en gewicht aan (met je renner uit het spel), daaronder type, records en ritten. Losse Profiel-knop weg
- 🕹️ Welkomstscherm (zelf): de twee buitenste renners rijden nu vlak achter de voorste, in de slipstream
- 🕹️ Startscherm bijgeschaafd (zelf): drie renners uit het spel in V-formatie op het welkomstscherm (jij voorop), je eigen renner bij Renner die meekleurt met shirt en helm, en "Sturen en knoppen" met de logische keuze bovenaan (telefoon: sturen met deze telefoon; tablet/laptop: telefoon als afstandsbediening), de rest onder "Overige stuur- en knopopties"
- 🕹️ Nieuw startscherm (zelf): arcade-welkom bij het openen (overal tikken), de eerste keer in stappen (renner → apparaten → menu), daarna meteen het menu met je renner en de apparaten als statuslampjes. Koppelscherm met drie kaarten (trainer, sturen met de telefoon voorop, hartslag), live watt/hartslag/stuurbolletje en tips voor de telefoon als stuur (vastzetten met houder of elastiekjes, iets glads onder je voorwiel). Eerder gekoppelde apparaten worden bij het openen vanzelf weer opgepakt (waar de browser dat kan) en de app herlaadt zelf na een update, alleen in het menu en zonder je verbinding kwijt te raken
- ⚡ Koerstraining zonder ERG (zelf): altijd de helling, zelf doseren; geen −5%/+5% en geen blok overslaan (ook niet in het pauzemenu). Op een telefoon een compacte stand onder de klok: koploper, wie voor je rijdt, en jij
- ⚡ Koerstraining: vaste opdrachtregel per blok (zelf), bv. "🎯 Vooraan bij Kees: houd je doel vast", die blijft staan na het radiobericht; achter de groep: hoeveel seconden en terugkomen. Op een telefoon geen stand en ploegenblok rechts meer (liep over de knoppen)
- ⛰️ Krachtkoersen als knecht (Muren van de Vulkaan): de muren hebben nu ook een cadansdoel van 60 rpm, net als de kopmanversie
- 📈 Workout in twee stappen (zelf): eerst kiezen, dan een detailscherm met groot profiel, uitleg, baan en instellingen (en START); de intervallen uit de koerstraining heten nu naar hun opbouw (bv. Tempo 2×10, VO2max 30/30 ×8 + 4 min) in plaats van naar een baan, zonder "uit Koerstraining"
- 📈 Workouts zoals de koerstraining (zelf): filters op lengte (alle/30/45/60) en type, met een nieuw type 🎯 FTP (ramptest en nieuwe FTP-test van 20 min) en 📂 Eigen voor geïmporteerde workouts. De intervallen van alle 14 koerstrainingen staan erbij als gewone workout. Ingebouwde workouts ingedeeld (Kennismaking mix, Duurrit duur, Sweet Spot tempo, Drempel en Over-unders threshold, VO2max 5×3 vo2); eigen workouts worden ingedeeld naar het zwaarste blok. Kaartjes in dezelfde stijl als de koerstraining
- 🐞 Workout starten gaf sinds de rollen in de koers een fout ("k is not defined"): hersteld, met een test
- ⚡ Koerstraining: schermen opgeruimd (zelf): geen knop Knecht/Kopman meer, alle koersen van het gekozen type staan onder elkaar met je rol op het kaartje; de uitklapper "Meer instellingen" verdwijnt als er maar één instelling in staat (bij de koers: niveau bots); meer ruimte tussen de blokken in keuze en briefing
- ⚡ Koerstraining: solo 6 bots kiezbaar (zelf: de controleur reed nooit mee, want het maximum was 5). Jij met 3 ploeggenoten tegen 3 van Lava; andere modi blijven maximaal 5
- ⚡ Koerstraining: zelf kopman (zelf). Schakelaar Knecht/Kopman; per type een eigen kopmankoers in 30, 45 en 60 min met nieuw intervalverloop naar voorbeeld van Fondo (Lange Polderdag: duur met bonificatiesprints; Ronde van het Veen: tempoblokken en zelf een gat dichtrijden; Kraterklim: blokken van 5–6 min bergop, topfinish; Zeedijkwaaiers: 30/30 en een lange jacht; Massasprint: tussensprints op 170%; Lavaheuvels: muren op 85% met cadans 60; Ronde van de Polder: mix met eigen jacht). Je ploeg rijdt vóór je in waaier en kasseien, de aantrekker zet je af, en jouw sprint telt je werk mee. Bots pakken weer power-ups: met perfect werk kun je ook verliezen, en dan zegt de ploegleider wie sneller was
- ⚡ Koerstraining: één koers per type, elk in 30, 45 en 60 min (zelf): Dijkenronde (duur), Tempo op de Dijk (tempo), Vulkaanpas (threshold), Kustwaaiers (VO2max), Sprintersrit (tussensprints), Muren van de Vulkaan (kracht, finish bergop), Polderklassieker (mix). Elke koers een eigen kopman en ploegen; filter op type in het keuzescherm. Bots pakken in de koers geen power-ups meer (een bot-turbo besliste de sprint), en in de aanloop schuif je in je band naar voren en zet je je kopman vooraan af. Getest: bij goed werk wint je kopman in alle 21 ritten
- ⚡ Koerstraining staat uit in een kamer (zelf): bots en berichten rekenen met één speler. Multiplayer later: taak per speler, sprint op werk van de hele ploeg, berichten per rol (WB-92)
- ⚡ Koerstraining: rollen met eigen gedrag (zelf). Bidonhaler zakt terug als je gelost bent, geeft je een wiel en een bidon (turbo) en brengt je sneller terug; controleur rijdt op kop in de jacht; klimmer van Lava valt aan op elke klim en is boven terug; aanvallers zitten in de vlucht; de kopman van Lava zit vooraan in de aanloop. Rollen staan als data per koers, het gedrag hangt aan koersmomenten, dus een nieuwe koers krijgt het vanzelf. Berichten noemen een rol alleen als die rol meerijdt (controleur pas bij 6 bots), geen kritiek als je bij de start van een moment al achter hing, en geen "dankzij jou" als de kopman zonder jouw hulp wint. Rollen zichtbaar in de briefing
- ⚡ Koerstraining als echte koers (zelf, na test: renners vielen uit elkaar, de kopman reed 30 s achter, de berichten klopten niet): virtueel peloton dat precies het doel rijdt; bots hangen er met een elastiek omheen (ploeggenoten bij jou, kopman in je wiel op waaier, kasseien en aanloop). Jij rijdt mee zolang je in je doelband blijft (niveau = breedte van de band); eronder los, in rustige stukken kom je terug. Vlucht van twee Lava-renners vóór de jacht, die je op doel terughaalt; Lava trekt door in de waaier. Finale: jouw werk (tijd in de band, bij de groep op de sleutelmomenten, aantrekken) bepaalt de sprint van je kopman; met een harde sprint en blitzjes kun je zelf winnen. Uitslag: jij wint / kopman wint dankzij jou / ploeg wint, en je doelband in %. Ploegleider reageert (gelost, aangesloten, waaier, kasseien, klim, jacht, uitslag), met radiogeluid en een ander bericht als je achter hangt; zonder bericht zie je of je in de groep zit. Kleine set power-ups (turbo, magneet), geen jury, geen lek, kasseien zonder gootjesvoordeel, geen rubber banding (het peloton vervangt het). Profiel met intervallen vaag erachter op kaart en briefing, genummerde momenten. Knoppen: Race, Vrije rit (was Training), Koerstraining, Workout
- ⚡ Koerstraining, eerste versie (zelf): nieuwe knop naast Race. Kiezen: lengte 30/45/60 min, filter 🎲 Mix (nieuwe categorie, combitraining naar voorbeeld van Fondo), koers Polderklassieker met hoogteprofiel, km, hoogtemeters en TSS. Briefing: ploegleider met openingszin, rol (sprintaantrekker voor Sprint Sanne), profiel, intervalschema en genummerde momenten, Helling of ERG. De koers krijgt een eigen baan waarop klim, waaier, kasseien en sprint precies vallen waar je dat blok rijdt; ploegleider-berichten tijdens de rit; finish na de sprint, bots rijden de workout mee. Ploegen (na test): jouw ploeg Blitz (geel, met kopman en knechten) tegen ploeg Lava, in de briefing en in de rit (truien, rugnummers, ploegenklassement); met 5 bots 3 tegen 3
- 👤 Profielpagina (zelf): naam, titel (Nieuweling tot Legende, met Knecht en Superknecht), level en XP; FTP, W/kg, eFTP; renner-type met eigen tekening en icoon (sprinter, aanvaller, klimmer, tijdrijder, allrounder); je beste noteringen in het klassement, beste rondes en feiten uit je ritten; FTP-verloop met geschatte FTP, ramptests en je opgegeven FTP's als trapjes; beste vermogens, totalen en recente ritten. Ritlijst, uren, hoogtemeters en FTP-wijzigingen worden bewaard vanaf livegang
- 📲 Remote stuur op de telefoon (zelf): dezelfde pictogrammen als de tablet; grote springknop links, even groot als de power-upknop; II, ⛶ (nieuw), 🎵 ⏭, elleboogje, −/+, 🎯 en 🧭 ertussen
- 🐇 Springen op wegparcours (zelf): de springknop zit overal (tablet, telefoon, Zwift B, J); op de weg een korte sprong zonder afstappen die alleen over punaises iets doet. B is nu overal springen
- 🟣 Sprintkleur Kosmodroom (zelf): sprints roze, de berm blijft groen; de kleur staat per baan in het thema
- 📸 Ritfoto's (zelf): eerst een voorbeeld van drie foto's (start, halverwege, finish), per foto een eigen downloadknop
- 🪢 Rubber banding (zelf): een record telt per ronde, segment en race wel als de rubber band je in dat stuk niet hielp (bijv. omdat je vooraan reed), ook voor het spook en de klassementen
- 👕 Truien (zelf): heb je groen én bolletjes, dan draagt je renner de laatst gewonnen trui (groen ging altijd voor, waardoor groen nooit weg leek en bolletjes niet aanging)
- 🎛️ Zwift-knoppen (zelf): bij het koppelen zie je welke kant werkt (links/rechts) en wat de laatst ingedrukte knop doet, bijv. "B = springen". Een Click v2 heeft één verbinding voor beide knopjes; "tik voor nog één" verdwijnt dan
- 🔧 Kalibreren (spindown) vanuit de pauze (zelf): alleen solo en alleen als de trainer het via de game kan (FTMS); optrappen tot de doelsnelheid, stoppen met trappen, gelukt of mislukt met de reden; inrijden alleen als tip. Moet nog op de KICKR getest worden (WB-71)
- 🛣️ Stuurhulp (zelf): met stuurhulp blijf je echt op de weg, ook als je blijft sturen (een vangrail langs de rand). Bij de ramptest staat het vinkje standaard aan, gewoon aan te passen. "Meer instellingen" verdwijnt als er niets te kiezen is (bij workouts in zen of Ride en bij de ramptest)
- 📈 eFTP en FTP-ramptest (zelf): na elke echte rit en workout bewaart de game je beste minuut, 3, 5, 8, 12 en 20 minuten; eFTP = hoogste van 95% beste 20 min, het CP-model (3-20 min) en een ramptest, over 90 dagen. Bij je profiel staat je eFTP (zonder knop), en na een rit een melding met een knop om hem over te nemen als je FTP gestegen lijkt. Ramptest als workout (elke minuut 8% FTP zwaarder), in zen of op de baan met een schaduw op je huidige FTP, je eFTP, +3%, +5% of een eigen doel; de schaduw haakt af op FTP/0,75. Opgeven wordt herkend; uitslag met beste minuut, nieuwe FTP (75%) en een knop om op te slaan. Stuurhulp staat bij de ramptest altijd aan
- 🌬️ Waaier in de Kosmodroom (zelf): Ruimtewind, 450 m in de laatste kilometer, wind van links (op de Neon Polder van rechts)
- 🌬️ Waaiers op de wegbaan (zelf): een waaierstrook werkt als ondergrond (eerst op de Neon Polder: Polderwind, 450 m). De zijwind duwt je naar de luwe kant; de beste slipstream zit schuin achter een ander aan de kant uit de wind (recht erachter levert maar 30% op) en zonder dekking is het 8% zwaarder. Windstrepen dwars over het beeld, een windvlaag bij de start en bogen. Bots waaieren schuin uit: de kop aan de windkant
- 🎭 Bostheater in Cross in het Bos (zelf): een korte, brede stenen trap (2,25 m, eigen klassement) met publiek op de treden; bovenaan rijd je door een hoge toneelboog (6,8 m) met rode gordijnen het podium op, met één tribune per kant op dezelfde hoogte en publiek ervoor; daarna rustig weer naar beneden. De toeristen voor de trap zijn weg
- 🖥️ Interface na akkoord (zelf): HUD in de race: je eigen cijfers (tijd, snelheid, vermogen, hartslag, cadans, helling) midden boven; linksboven de pauze-, volledig-scherm- en muziekknop met daaronder plek, ronde en bliksemteller; rechts alleen de standen. Bij workout en zen staan de knoppen ook linksboven. Vinkjes in de instellingen staan links naast de tekst. Hazenheuvel een echte klim (45 m). Bij gelijke tijd "= PR" in plaats van "+0.0s"
- 🐞 Haperingen tijdens de race (zelf): bij elk einde van een klassement en elke rondegrens werd de hele opslag (alle spoken, honderden kB) weggeschreven; op een telefoon zo'n 50 ms. Tijdens het rijden wordt nu niets meer weggeschreven, pas bij de uitslag, pauze, het verlaten van de race of als de app naar de achtergrond gaat
- 🐞 Haperingen op de veldrit (zelf): na een hapering rekent de game de gemiste tijd in; omdat je dan niet stuurt, ging je in een bocht rechtdoor de berm in. Tijdens dat inhalen stuurt de game nu voor je (en geeft een balk, rail of het gat dan geen klap). Plaatjes worden bij de start al één keer getekend, zodat een telefoon niet midden in de eerste ronde hapert
- ⛴️ Pont in Cross in het Bos opnieuw (zelf): naar het voorbeeld van de GVB-pont (blauw dak, witte opbouw die vanaf de stuurhut schuin afloopt, trapeziumramen, blauwe band met GVB), dichterbij en met één kant tegen de wal
- ⛴️ Boten in Cross in het Bos (zelf): de pont kleiner en symmetrisch met schuine uiteinden en een hoog middenstuk, links in het water na de laatste pontonbocht; de rondvaartboot lang en plat met een laag glazen dak, rechts in het water op weg naar de pontons
- 🌉 Sprong over 't Ij (zelf): de brug in Cross in het Bos heet zo en heeft midden boven het water een gat van 5 m met een oranje schansje ervoor. Vanaf de schans ben je twee keer zo lang in de lucht: met ~20 km/u en goede timing haal je het. Niet springen, te langzaam of te kort = knal zoals tegen een muur (stilstand) en rennend verder. Boog met de naam aan de voet van de brug. Bots springen of knallen
- 👀 Cross in het Bos: pont, rondvaartboot, waterfietsen, Wallen en Dam stonden buiten beeld; nu groter en op plekken waar je op kijkt (de Dam en de Wallen recht vooruit aan het eind van de finishstraat; de boten langs het pontonpad en onder de brug)
- 🚋 Tramrails scherp getekend (zelf): niet meer in de pixelige grondkaart maar als scherpe lijnen in beeld, met een zwarte groef en een glimmende stalen kop; de steenstrook blijft in de grond
- 🚋 Tramspoor in Cross in het Bos (zelf): twee rails die over 55 m bijna evenwijdig (9°) over het pad lopen; de tram (lijn 2) staat als echt blok op het verlengde ervan, naast het pad. Kruis je de rails onder minder dan 15° (rechtdoor, of er zachtjes langs), dan schiet je wiel in de groef: klap en rennen. Stevig sturen of springen gaat goed
- 🎨 Cross in het Bos aangevuld (zelf): schuine oever langs het Bloesempark, Struisvogel Bier (molen, struisvogels, eieren), een grachtenpand met rood raam (alleen silhouet), de pont naar Noord, een rondvaartboot en waterfietsen op de Bosbaan, het monument op de Dam en toeristen (met selfiestick en rolkoffer) als obstakel
- 🌳 Nieuwe veldritbaan Cross in het Bos (zelf, naar het plan van In de Waaier voor het Amsterdamse Bos): Bosbaanboulevard met grachtenpanden, finishtoren en patatkraam; de Miljoenenbrug over de Bosbaan; Pontonpad (nieuwe ondergrond: drijvende pontons die deinen) over het water en onder de brug door, met roeiers en reigers; Bostheater, Hazenheuvel, strandje van de Grote Vijver, geitjes en kinderen bij de Ridammerhoeve, Grachtenklinkers tussen de Amsterdammertjes, Bloesempark; Zuidas aan de horizon. Brugpilaren staan nooit meer op een pad eronder (ook Moddermolen)
- ⚖️ Jury (zelf): uit te zetten onder "Meer instellingen" (kwakken mag, kost niets; uitslag direct). Solo tegen bots: "Uitslag nu" laat de bots in één klap echt uitrijden, zodat race- en juryuitslag meteen kloppen
- ⚖️ Jurystraffen veldrit (zelf): vuile kwak 2 s (kans 1 op 8) i.p.v. 5 s, gewone kwak 0,5 s; wegraces ongewijzigd
- 🛵 Scooter (zelf): geen scooter meer in de veldrit (ook tijdrit en ploegen); slipstream-vlag ook recht achter de scooter op de weg; slipstream-beeld als zachte windlijnen om de renner in plaats van vallende streepjes
- 🎥 Veldritcamera rustiger (zelf): op rechte stukken en in flauwe bochten draait de camera nog maar een kwart mee met zijwaarts bewegen en volgt hij rustiger (een klein stuurtje gaf ~13° zwiep, nu ~2°). In scherpe bochten blijft hij volledig en snel meedraaien; de overgang begint al vlak voor de bocht
- 👀 Zicht in Maanhoven (zelf): de Kuil werd over de grond ervóór getekend, waardoor de haarspeldbochten rond 530, 650 en 770 m laat of niet zichtbaar waren. Wat in de kuil ligt (bodem, wanden, trap, renners) is van buitenaf nu alleen door de opening aan het maaiveld te zien. Bogen worden doorzichtig als je er vlak voor zit
- 🖥️ Interface na akkoord: HUD met snelheid boven het wattage en rpm/helling klein eronder; klein label "geen vermogen" pas na 10 s zonder vermogen (trainer verbonden, race bezig), geen melding meer; lobby met een rij per speler (trainer of demo, klaar of niet) en een "Ik ben klaar"-knop voor gasten (de host kan altijd starten); spoken, rubber banding en niveau bots achter "Meer instellingen"
- 🧱 WB-64 Pakket 4, eerste stap – main.js opgedeeld zonder zichtbare wijziging: gedeelde hulpjes ($, esc, clock) in dom.js, de workoutkeuze en het importeren in workoutpick.js, het klassement en de records in records.js (via een kleine toestandsbrug naar race, room, wk en training). Gecontroleerd met alle schermen, een race, een workout en een kamer met twee vensters
- 🛡️ WB-63 Pakket 3 – multiplayer opruimen: de host laat alleen berichten door waarvan de afzender klopt (geen finish of stand namens een ander), met eindige getallen binnen grenzen en een maximum per seconde (netmsg.js); dubbele aanmelding vanaf dezelfde verbinding geweigerd; pagehide-luisteraar van het lokale kanaal opgeruimd en een mislukte kamer gesloten; spelers van wie 2,5 s niets komt worden vaag getoond; de host wijst een box die twee spelers bijna tegelijk pakken toe aan de eerste
- ⏱️ WB-62 Pakket 2 – wedstrijdklok en finish: in een kamer wordt een hapering ingehaald in kleine stappen (geen tijd meer weggooien; solo is een gat van >2 s een pauze); gedeelde klok met de host (klokmeting met de kortste rondreis), aftellen gelijkgezet zodat iedereen tegelijk start; finishtijden en sprintmomenten in de tijd van de host. Test: een haperende browser verandert de winnaar niet. Klokregels in clock.js
- 🔧 WB-61 Pakket 1 – trainer en invoer betrouwbaar: FTMS-bediening als toestand (aan / geweigerd / reageert niet) met antwoorden van de trainer, time-outs en opnieuw proberen; helling/ERG pas "toegepast" na bevestiging; pauze en stoppen geven de weerstand vrij; trainergevoel schaalt álle extra weerstand (0% = vlak) binnen -8…+18%; versheid per meetwaarde, melding bij geen data; te korte pakketjes geen crash; na traineruitval 0 W in een echte rit (invoerbron in power.js); test die code achter een //-commentaar opspoort
- 🪨 Maanhoven: kasseienstrook de Maankeien (★★★, Gouden Kassei, glad gootje langs de rand); kasseienstroken nu ook mogelijk op veldritbanen
- ❄️ Nieuwe veldrit Maanhoven (1 km): nachtcross in de sneeuw met vallende sneeuw, maan, dennen en sneeuwpoppen; Witte Duinen, de Kuil (4,5 m diep, trap eruit = klimklassement), schuine kant langs het bos (je glijdt naar de lage kant, harder in de sneeuwbrij, niet als je rent; bots houden de hoge kant aan). Baanbouwer: decor, dwarshelling en kuilen per baan instelbaar
- 🦘 Veldrit: springen/afstappen/opstappen met één knop (B op de Zwift-knop, J, 🦘): snel genoeg = springen over de balken, langzamer of bij de trap = afstappen en rennen, nog eens = opstappen; vergeten = klap zoals de Muur. Bots doen mee. Elleboogje op de veldrit via 💪 of ↓ links
- 🔊 Geluid ~20 dB harder (Clubsound van −41 naar −15 dB, Arcade van −45 naar −19 dB), met compressor en begrenzer; radio op de schuif tot vol volume
- 🔋 Proef: Zwift-knop wakker houden (instelling). Meet de eerste keer na hoeveel tijd zonder knopdruk hij in slaap valt en stuurt daarna ~10 s eerder een seintje; valt hij toch in slaap, dan stopt de proef vanzelf. Uitkomst nog te testen met de Click v2.
- 🔧 Truien, namen boven renners en hellen in bochten weer zichtbaar (stonden per ongeluk achter een commentaar); jurystraffen pas in de uitslag; renners die nog op de vorige baan rijden niet tonen; bord, hekken en pion bij wegwerkzaamheden staan in het afgezette stuk (rijbaan smaller); camera bij de brug-afdaling niet hoger dan nodig
- ⏱️ Tijdrit ook in de training: de etappes als tijdrit (spoken, geen slipstream), warming-up en cooling-down samen
- 🧭 Rit kiezen: eerst Wegrace of Tijdrit, dan Ploegen (geen of 2/3 ploegen); de titel zegt wat het wordt (Race, Ploegenrace, Individuele tijdrit, Ploegentijdrit). Weg met twee rijstroken (één middenstreep)
- 🌀 Testveldrit Moddermolen op een draaiende vloer (Mode 7): plattegrond met linten, haarspelden en zigzaggen, zand/modder/gras/kasseien/asfalt, plassen, balken, strobalen, boomstam, bandenchicane, trap op een talud en een brug over het parcours (dek boven de vloer, camera gaat mee omhoog) (WB-57, eerste stap)
- 🚧 Obstakels op de weg: verkeerseiland, paaltjes, wegwerkzaamheden (chicane) en drempels op alle drie de banen; erop rijden = berm, drempel = tik op de trainer, bots sturen eromheen; de zon schuift mee in bochten
- ⏱️ Individuele tijdrit: iedereen tegelijk naast elkaar, alle anderen als spoken (geen botsing, kwak of slipstream), eigen boxen en blitzjes per renner, power-ups uit of aan (turbo, scooter, plakbidon zonder jury), geen sprints of truien, eigen PR en PR-spook
- 💨 Slipstream op afstand (vol tot 1 m achter het wiel), extra verder in de rij, klein voordeel voor de kop; scooter rijdt vóór de kop van je rij; plakbidon zonder jury in de tijdrit
- ⏱️ WB-56 Ploegentijdrit: andere ploegen als spoken (geen botsing, kwak of slipstream), elke ploeg in een eigen startstrook en met eigen boxen en blitzjes, ploegtijd = laatste renner, power-ups uit of aan met minder soorten (turbo, magneet naar ploeggenoot, scooter, plakbidon), bots rijden als ploeg (wachten op de laatste, in het wiel), plek van je ploeg in beeld, uitslag en records
- 💪 Bel vervangen door het elleboogje (overnemen!): alleen het gebaar (geen teksten), een bot-ploeggenoot in je wiel neemt de kop over, bots die lang op kop rijden doen het zelf ook; B, ↓/B op de Zwift-knoppen en 💪 op het remote stuur
- 👥 WB-55 Ploegen: 2×2, 2×3 of 3×2 bij een race, zelf kiezen of eerlijk verdelen, bots vullen aan; trui in de ploegkleur met rugnummers (geel voor de leidende ploeg), groene trui en bolletjestrui met mouwen en rand in de ploegkleur; geen kwak en geen last van power-ups van ploeggenoten, extra slipstream achter een ploeggenoot; live ploegenklassement (verschil met de leidende ploeg), ploegenklassement in de uitslag (alle renners opgeteld, uitvaller = laatste + 30 s) en ploegtijden in het klassement
- 📲 WB-53 Remote stuur: je telefoon als stuur voor je tablet of laptop: verbinden met code of QR-code (los van een race-kamer, dus ook in multiplayer), sturen met de gyroscoop, grote power-upknop die laat zien welke power-up je hebt, plus bel, rechtzetten, schakelen of −5%/+5%, volgend nummer en pauze; verbindt vanzelf opnieuw
- 📱 Sturen met je telefoon: telefoon vast op je stuur, de gyroscoop werkt als een Sterzo (zonder kompas, met verloopcorrectie); aan te zetten bij Apparaten, gevoeligheid bij Instellingen, rechtzetten met C of via pauze
- 📱 Telefoonindeling: compacte HUD liggend, TRAP linksonder, sturen en power-up rechtsonder, rekening met de notch, klassement alleen met koploper en je directe concurrenten, draai-hint als je de telefoon rechtop houdt (Zen-workout werkt ook rechtop). Op iPhone/iPad een melding om Bluefy te gebruiken (met link kopiëren); demo-modus werkt in elke browser. Pictogram voor het beginscherm
- 📻 Radio als derde soort muziek: tien zenders met elk een eigen sound, voorkeurszender per baan (Polder FIP Groove, Vulkaanpas FIP Rock, Kosmodroom Intergalactic FM, Zen Nightride Darksynth; de SomaFM-zenders vervangen door Nightride omdat SomaFM de streams weigerde), zappen met de 🎵-knop, automatisch door bij een zender die niet bereikbaar is
- Clubsound: vier nummers (space disco, krautrock, electro à la Justice/Soulwax, techno) met gebakken klanken, licht genoeg voor oude tablets; opbouw met break, aanloop en drop; volgt race en workout; 🎵-knop/T voor het volgende nummer; keuze tussen Clubsound en Arcade 8-bit in de instellingen
- Muziek: eigen sfeer per baan (polder, vulkaan, kosmo) en voor Zen; meer drums en melodie in sprints en klimmen, geratel op de kasseien, sneller in de laatste ronde; in workouts rustig bij herstel en opzwepend in intervallen, met een opbouw bij de 3-2-1; wisselende akkoordenreeksen en melodieën
- Stuurhulp weg uit de instellingen: alleen nog als optie bij workout Ride en solo training; in races, multiplayer en workout Game stuurt iedereen zelf (met een melding als er geen stuur gekoppeld is)
- WB-47 Workout als drieweg-keuze Zen / Ride / Game; Game ook met je maten in een kamer: ieder op zijn eigen FTP, trainer altijd in ERG, race-events raken alleen je snelheid, snelheid volgt je doel, finish na het laatste zware blok, daarna uitrijden en de uitslag
- Workouts: knoppen −5%, +5% en overslaan op het scherm (altijd linksboven), R voor ERG, en een zen-modus: alleen het dashboard op een donkere achtergrond die meekleurt met de zone
- Workouts (solo): ingebouwde workouts en eigen .zwo/.erg/.mrc importeren, ERG op de trainer, scherm met klok en wattages in het midden, 3-2-1 bij elke blokwissel, doel ±5% met de schakelknoppen, blok overslaan, spelmodus met bots en power-ups, nabespreking met medailles per blok en NP/IF/TSS
- Uitslag in stappen: voorlopige uitslag, jurybeslissing (met waarvoor en tegen wie) en definitieve uitslag met stijgers en dalers, segmentwinnaars en eindtruien; het eindscherm blijft staan als de host naar de kamer gaat of vertrekt
- Gouden Kassei voor de snelste kasseientijd: 30 s een antilekband (geen lek, lopend lek meteen weg, berm half zo erg), te zien aan een gekleurde band en een gouden keitje bij de naam
- Kasseien als kleine stenen in perspectief, met neonvoegen in de polder en lava tussen basalt op de vulkaan; de hint "zoek het gootje" is weg
- Kasseienstroken: De Hel van de Polder en de Basaltmuur (smallere weg, gootje, hobbelende trainer, meer lek)
- Korte klap op de trainer bij het raken van de berm
- WB-18 Rubber banding, aan te vinken bij de start (tijden tellen dan niet voor records)
- WB-32/34 Nieuwe power-ups: scooter, plakbidon (met jury), muur en punaises; lekrijden met sealant en wielwissel; jury met tijdstraffen (ook voor kwakken)
- WB-17 Bolletjestrui voor de snelste klimtijd in de race, 5% sneller voor 30 seconden
- WB-14 Berm kost meteen 40%; short cut telt alleen via de oprit
- WB-15 Waarschuwing voor vuurpijl, lijm en tegenwind (met tijd om je schild te pakken)
- WB-16 Groene sprinttrui: 5% sneller voor 30 seconden
- Ritfoto om bij je Strava-rit te zetten
- Gepakte boxen en blitzjes verdwijnen ook bij andere spelers
- Geen automatische terugkwak meer na een kwak
- Zwift-knoppen blijven verbonden, met diagnosescherm
- Virtueel schakelen (Zwift Cog en Ride)
- Klassement, berm voelbaar op de trainer, botsingsstraf, kilometers en hoogtemeters in beeld
- Ronde- en segmentspoken, ronderecords in training
- Trainingsmodus met warming-up, etappes, teleportboog en cooling-down
