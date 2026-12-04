# 75 jaar verwondering — versie 1

Onafhankelijk kunstproject, niet verbonden aan de Efteling. Hoofddomein: `75jaarverwondering.nl`. De domeinen `efteling75.nl` en `efteling75jaar.nl` zijn optionele doorverwijzingen; niet automatisch configureren. Geen officiële logo's, huisstijl of claim van samenwerking.

## GitHub
De repository `Alexw5701/75jaarverwondering` is aangemaakt en de websitebestanden zijn geplaatst. De statische proefsite staat in `index.html` in de root. Open lokaal of koppel de repository aan een statische preview. Gebruik een afgeschermde preview zolang gewenst; `noindex` is geen beveiliging. Cloudflare Workers met static assets is de beoogde uiteindelijke omgeving; domein/DNS en hosting zijn nog niet geconfigureerd.

## Beheer
`rounds.json` is de bron voor alle 75 schilderrondes. Wijzig daar het thema, status, publieke afbeelding en algemene beschrijving. Voer vervolgens `python build.py` uit en commit zowel rounds.json als index.html. `index.template.html` bevat de sitecode. Publiceer nooit originele inzendingen in GitHub. De proefsite toont alleen gecontroleerde gepubliceerde werken wanneer hun onthullingstijd is bereikt. Een geplande publicatietijd is geen toegangsbeveiliging voor bestanden in een openbare repository.

## Rondeplanning
22 december 2026 t/m 31 december 2027. Per ronde vijf kalenderdagen; start 00.00 uur op de eerste dag, geplande sluiting 12.00 uur op de vijfde dag, onthulling 19.52 uur. Volgende ronde start om 00.00 uur op de volgende kalenderdag. Tijdstippen in JSON bevatten de juiste Nederlandse zomer-/wintertijd-offsets. Dit is een voorstel voor de logistiek, geen werkende upload- of verwijderautomatisering.

## Nog te bouwen en te testen
- Afgeschermde inzend- en beheeromgeving, gescheiden private en openbare opslag, spambeveiliging, veilige hercodering van foto's, verwijdercodes en gecontroleerde automatische verwijdering per ronde.
- AVG-grondslag, contact verantwoordelijke, privacyverklaring en inzendvoorwaarden, toets leveranciersretentie en rechten. Geen garantie op volledige vernietiging binnen vijf dagen totdat die aantoonbaar is.
- Eerste originele schilderijen, redactionele teksten en definitieve huisstijl. Geen verzonnen inzendingen.
- DNS, TLS, hosting, domeinbeschikbaarheid en afzonderlijke juridische risicoafweging van de twee optionele merkdomeinen.

Versie 1 is statisch, heeft geen tracking, verzamelt geen inzendingen en doet geen externe API-aanvragen. De technische architectuur en het redactionele proces moeten nog worden gerealiseerd.
