# Het Atelier van Verwondering – WebXR-prototype

Afzonderlijke proef voor Meta Quest 3, desktop en smartphone. Niet samenvoegen met main of publiceren zonder akkoord. Alleen bestanden in deze map; bestaande HTML, backend, onthullingen, workflows en inzendingen blijven ongemoeid.

## Bediening
- Quest: open de HTTPS-pagina in Meta Quest Browser, Start VR op Quest. Richt een controller op een gouden cirkel of schilderij en gebruik de trekker. Wijs naar Vorige/Volgende zaal om te bladeren. Gebruik de headsetgrens en begin zittend of met vrije ruimte.
- Desktop: sleep om rond te kijken. Klik op een gouden cirkel, schilderij of overzicht. Met de knoppen in de collectie spring je naar een doek.
- Mobiel: sleep over de ruimte om rond te kijken, tik op cirkels en knoppen. De gewone galerij werkt ook zonder 3D.

## Collectie en privacy
De pagina leest uitsluitend de bestaande publieke collectie/status. Hetzelfde publicatievenster wordt gecontroleerd: gepubliceerde afbeelding, uniek nummer 1–75, publicatietijd tussen geplande onthulling en servertijd. Vernieuwen gebeurt elke minuut en bij terugkeer/online. Bij een fout worden de doeken voor de zekerheid verborgen. Er worden geen inzendingen opgehaald of gewijzigd. 
De bestaande afbeeldingsroute heeft geen CORS-header, waardoor WebGL de afbeelding niet rechtstreeks als textuur mag gebruiken. Daarom is een geoptimaliseerde kopie van het reeds openbare eerste doek als proefbestand opgenomen. Die wordt alleen in de scène geladen als de openbare status publicatie bevestigt. De fysieke kopie in het publieke GitHub-repository blijft wel rechtstreeks benaderbaar.
Toekomstige doeken verschijnen automatisch in de gewone lijst en krijgen een plek in de 3D-zalen, maximaal vijf per zaal. Voor automatische 3D-texturen moet na expliciet akkoord een aparte veilige read-only relay (voorbeeld texture-relay.mjs) worden geconfigureerd of CORS op de bestaande publieke afbeeldingsroute worden ingesteld. De relay wordt niet ingezet door dit prototype. Na deployment TEXTURE_RELAY instellen in atelier.js en testen; dan is de statische kopie overbodig. De relay controleert publicatiestatus, staat alleen de officiële website-origin toe, accepteert alleen doeknummers en gebruikt geen opslag of prive-inzendingen.

## Testen
Open via een lokale webserver met testfixture voor publieke status (de echte status accepteert alleen de productie-origin), of na akkoord via HTTPS op 75jaarverwondering.nl/atelier/. De echte Quest-test kan alleen op een headset. A-Frame 1.7.1 wordt geladen via de officiële versiegebonden CDN.
Muziek is niet toegevoegd; de proef is bewust stil.

## Verificatie
`node atelier/test.mjs` test de publicatievoorwaarden, 75 doeken, originbeperking en uitsluiting van niet-openbare paden. Chromium bleek niet aanwezig in de ontwikkelomgeving en installatie werd geblokkeerd; de visuele browser- en headsettest is nog niet uitgevoerd. Dit is een proef, geen gevalideerde productie-release.
