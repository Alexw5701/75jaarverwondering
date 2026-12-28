# Tweede CPU-optimalisatie – zware JPEG's (28 december 2026)

**Kandidaat, niet uitgerold.** De hoofdbranch, actieve Worker 0.38, beheer, inzendingen en onthullingen worden niet gewijzigd. De VR-versie valt buiten deze optimalisatie.

## Aanpassingen
- Base64 converteert via de native Uint8Array.fromBase64/toBase64 indien beschikbaar; bestaande byte-lus/atob en btoa blijven als fallback. De oorspronkelijke Base64-vormcontrole, groottebeperking en JPEG-validatie blijven gehandhaafd.
- De server-JPEG-parser zoekt de volgende marker via indexOf; de marker-, metadata-, grootte- en dimensiechecks blijven hetzelfde. De in HTML ingebedde clientcode is niet aangepast.
- De bytevergelijking vergelijkt uitgelijnde blokken van vier bytes en alle resterende bytes; gebruikt een gewone byte-lus bij onuitgelijnde views. Geen steekproef of hash als vervanging voor bytegelijkheid.
- Een goedgekeurd concept wordt bij het lezen één keer volledig gevalideerd en gedecodeerd. Alleen de private a30Finish geeft het onmiddellijk gevalideerde resultaat inclusief bytes door aan a30Publish. De vorm, goedkeuring, tijdsgrens, etag, afbeelding teruglezen en volledige bytevergelijking, catalogus en opschoning blijven gecontroleerd. De gelezen conceptvorm voor andere aanroepers blijft ongewijzigd. Geen schema- of opslagmigratie.
- De kandidaat bouwt voort op de eerdere cronpatch. Alle vervangingen vereisen een unieke, exacte bronmatch; het aantal aanroepen van a30Publish is eveneens bewaakt. Bij verschil stopt de patch vóór het wegschrijven van een kandidaat.

## Reproductie (alleen lokale synthetische test)
```sh
cd atelier-backend/cron-optimalisatie
python make-heavy-fixture.py /tmp/fixture-heavy.jpg  # Pillow vereist, geen externe bronnen
node test-heavy-038.mjs ../worker-proef-v33.mjs /tmp/fixture-heavy.jpg
node --js-base-64 test-heavy-038.mjs ../worker-proef-v33.mjs /tmp/fixture-heavy.jpg
```
De tweede Node-opdracht is specifiek voor de aanwezige V8-versie met experimentele native Base64; op een Node-versie met de API standaard actief is de vlag niet nodig. De test schakelt native conversie ook tijdelijk uit om de fallback te verifiëren. De gegenereerde fictieve JPEG wordt niet in Git opgeslagen.

De test gebruikt dezelfde hybride v33/waargenomen 0.38-fixture als de eerdere test, niet de volledige actieve 0.38 bron. Op een echt gegenereerde 1600 × 1600 JPEG van 1.999.130 bytes (Pillow 13, kwaliteit 86, seed 38) zijn beide testvarianten geslaagd. Testen omvatten ongeldige Base64/gewijzigde JPEG, uitgelijnde en onuitgelijnde bytes, exact identiek beeld, 19 fictieve inzendingen in de aflopende ronde en 19 in de volgende ronde, onthullingstijd, goedkeuring, catalogusfout, retry, herhaling, afwijkend reeds opgeslagen eindbeeld, afwijzing van corrupt concept en onafhankelijke geplande taken. Instrumentatie bevestigt één decode-aanroep bij normale goedgekeurde publicatie (voorheen drie).

## Lokale metingen
Node 24.24.0, V8 13.6; circa 2 MB; mediaan van 10 gemeten volledige geplande uitvoeringen per variant (na twee warm-ups), met in-memory opslag en inclusief JSON/verificatie/mock-overhead; process.cpuUsage, geen Cloudflare-meting.

| Runtime | Eerdere kandidaat CPU | Nieuwe kandidaat CPU | Verbetering |
|---|---:|---:|---:|
| Fallback zonder native Base64 | 48,16 ms | 27,59 ms | 42,7% |
| Native Base64 (V8-vlag) | 55,48 ms | 21,62 ms | 61,0% |

Afzonderlijke decode (mediaan vijf): fallback 4,04 → 4,00 ms; native 4,20 → 0,17 ms. De varianten zijn apart gemeten; proces-CPU varieert per run en omvat onder meer garbage collection. Niet rechtstreeks vergelijkbaar met Workers.

## Nog benodigd
De lokale ketentest blijft boven 10 ms. Geen garantie dat de complete taak in de gratis Cloudflare-limiet past. Controleer in aparte ongebonden Worker met synthetische opslag de daadwerkelijke CPU-tijd van de volledige verwerking, met native featuredetectie, een cold/warm start, meerdere bestanden en catalogusherstel; meet ook cleanup/lege cron afzonderlijk. Verifieer exacte 0.38 bron en terugvalversie. Als de echte CPU-limiet nog wordt geraakt, ontwerp een aparte gefaseerde publicatie met hervatbare status en expliciete integriteitstesten; niet zomaar een controle weglaten of de planning wijzigen. Expliciete toestemming voor daadwerkelijke productie-uitrol blijft vereist.
