# Het Atelier van Verwondering – WebXR-prototype

Afzonderlijke proef voor Meta Quest 3, desktop en smartphone. Live gepubliceerd na akkoord; verdere publicatiewijzigingen alleen na akkoord. Alleen bestanden in deze map; bestaande HTML, backend, onthullingen, workflows en inzendingen blijven ongemoeid.

## Bediening
- Quest: open de HTTPS-pagina in Meta Quest Browser, Start VR op Quest. Richt een controller op een gouden cirkel of schilderij en gebruik de trekker. Wijs naar Vorige/Volgende zaal om te bladeren. Gebruik de headsetgrens en begin zittend of met vrije ruimte.
- Desktop: sleep om rond te kijken. Klik op een gouden cirkel, schilderij of overzicht. Met de knoppen in de collectie spring je naar een doek.
- Mobiel: sleep over de ruimte om rond te kijken, tik op cirkels en knoppen. De gewone galerij werkt ook zonder 3D.

## Collectie en privacy
De pagina leest uitsluitend de bestaande publieke collectie/status. Hetzelfde publicatievenster wordt gecontroleerd: gepubliceerde afbeelding, uniek nummer 1–75, publicatietijd tussen geplande onthulling en servertijd. Vernieuwen gebeurt elke minuut en bij terugkeer/online. Bij een fout worden de doeken voor de zekerheid verborgen. Er worden geen inzendingen opgehaald of gewijzigd. 
De bestaande publieke afbeeldingsroute heeft geen CORS-header. De afzonderlijke Worker `verwondering-vr-beelden` is daarom actief als alleen-lezen beeldrelay, met servicebinding `COLLECTION` naar `verwondering-atelier` (production). De bestaande Worker blijft ongewijzigd. De relay vraagt uitsluitend `/collectie/status` en het door die status goedgekeurde `/collectie/beeld/N` op, controleert de publicatietijden, accepteert alleen GET en doeknummers 1–75, geeft alleen de officiële website-origin CORS-toegang en slaat geen beelden op. De oorspronkelijke openbare proefkopie van Doek 01 blijft in GitHub staan, maar is niet meer in gebruik.

Alle gepubliceerde doeken verschijnen automatisch in de webgalerij én in de 3D-zalen, maximaal vijf per zaal. Een nieuwe publicatie wordt elke minuut gecontroleerd. De relay draait op de bestaande gratis Cloudflare-laag; de gebruikslimieten blijven van toepassing.

## Testen
Open via een lokale webserver met testfixture voor publieke status (de echte status accepteert alleen de productie-origin), of na akkoord via HTTPS op 75jaarverwondering.nl/atelier/. De echte Quest-test kan alleen op een headset. A-Frame 1.7.1 wordt geladen via de officiële versiegebonden CDN.
Muziek is niet toegevoegd; de proef is bewust stil.

## Verificatie
`node atelier/test.mjs` test de publicatievoorwaarden, 75 doeken, originbeperking en uitsluiting van niet-openbare paden. De gebruiker bevestigde op 27 december 2026 de werking van de eerdere prototypeversie op Quest 3. De nieuwe relay gaf op 27 december 2026 Doek 01 byte-identiek terug (HTTP 200), Doek 02 en nummer 76 werden geweigerd (404), en een andere origin werd geweigerd (403). Een echte headsettest met de nieuwe relay en een tweede daadwerkelijk gepubliceerd doek blijft nodig.
