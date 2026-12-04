# Digitaal atelier – technische bouwfase
Status: ontwerp en testcode, niet uitgerold. De openbare GitHub Pages-site blijft statisch. Geen inzendingen of persoonsgegevens in deze repository.
## Architectuur
- Publieke galerij: GitHub Pages, uitsluitend definitieve niet-herleidbare werken en algemene beschrijvingen. Niet vooraf uploaden wanneer het werk echt geheim moet blijven; de browserklok is geen beveiliging.
- Afzonderlijke Cloudflare Worker op atelier-subdomein (nog niet ingericht), private R2-bucket in EU-jurisdictie indien beschikbaar en passend, nooit r2.dev of openbare bucket inschakelen.
- Geen accounts voor inzenders, geen naam of e-mail vereist. Beheer achter afzonderlijke sterke authenticatie (Cloudflare Access met MFA); geen beheercredentials in de browser of GitHub.
- Rondeplanning uit rounds.json, serverklok leidend. Open 00.00 uur dag 1, sluit 12.00 uur dag 5, onthulling 19.52 uur. Geen toegang tot oudere rondes na verwijdermoment. Alleen fictieve gegevens in de eerste testomgeving.
- Beoogde inzending: korte tekst, optioneel maximaal één JPEG/PNG/WebP; hercoderen en EXIF verwijderen vóór upload, server-side bestandstype, grootte, inhoud en beeldafmetingen valideren. Geen herkenbare personen of persoonsgegevens in uiteindelijke kunstwerken. Geen externe AI-aanroep met oorspronkelijke foto's voordat leveranciersafspraken en bewaartermijnen getoetst zijn.
- Verwijderen op dag 5 na verwerking, ook als het kunstwerk niet gereed is. Verwijder ook tijdelijke kopieën, afgeleide bestanden, downloads en AI-werkbestanden; geplande controle op resterende objecten en minimale niet-herleidbare telling. Cron alleen is geen garantie op exacte verwijdering; herhaal controles en configureer aanvullende lifecycle-regels. Test ook vertraagde taken, fouten en gelijktijdige uploads.
## Voor livegang
1. Cloudflare-account en aparte private testbucket aanmaken. Geen wijziging van de bestaande DNS-hosting nodig voor een workers.dev test.
2. Testcode lokaal en op een afzonderlijke Worker met uitsluitend fictieve gegevens uitvoeren.
3. Pas daarna echte uploadfunctionaliteit, spambeveiliging, veilige beheeromgeving en verwijdercodes ontwikkelen; privacyverklaring en deelnamevoorwaarden vaststellen (verwerkingsverantwoordelijke, contact, grondslag, rechten, verwerkers, retentie, toestemming/gebruik van beeldmateriaal).
4. End-to-end test inclusief foutscenario's, opslaglocatie, facturering, logbestanden, back-ups en AI-dienst. Geen persoonsgegevens totdat deze controles positief zijn afgerond.
5. Onthulling: eindwerk na redactionele controle op de geplande datum publiceren; bij vertraging geen fictieve bijdrage of valse voltooiingsclaim.
## Verwijdertest
De aparte worker-test.mjs accepteert geen persoonlijke uploads en schrijft alleen een vast fictief record met een vervaldatum van 2 minuten. Cron controleert iedere 5 minuten. Het endpoint vereist een geheime testtoken. Geen productie-API. Configuratie staat in wrangler.test.toml. Verifieer in Cloudflare dat de bucket private blijft en geen extra kopieën/logs worden gemaakt.
