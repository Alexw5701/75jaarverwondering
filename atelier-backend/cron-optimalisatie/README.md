# CPU-optimalisatie – kandidaat voor actieve Worker 0.38
Datum: 27 december 2026. **Niet uitgerold; productie en bestaande test-Worker ongewijzigd.**

## Aanleiding
Cloudflare Metrics bij Worker verwondering-atelier (versie-ID 2932928b): 586 exceededCpu in 24 uur, allemaal cron, 40,5% van de cron-uitvoeringen. De openbare collectie en VR-beeldroute antwoordden 200. De daadwerkelijke Cloudflare-bron 0.38 (gezien in de editor, read-only) roept 11 cron-routines aan: 3 live + 8 oudere proefroutines. De proefroutines lezen/valideren soms reeds afgehandelde JPEG's opnieuw. Dat is een concrete risicofactor, niet een geïsoleerd gemeten oorzaak per routine.

## Kandidaat
- Productie: behoud cleanLiveRounds, cleanIntake en a30Cron iedere minuut. Alle drie worden onafhankelijk gestart; fouten worden niet gemaskeerd.
- Acht historische proefroutines alleen op expliciete testopt-in ATELIER_LEGACY_CRON=test-only en als publicatie niet geactiveerd is. Geen oude routes of bestanden verwijderd. Voor eventuele uitrol eerst vaststellen dat geen onafgeronde legacyproef meer op de productie-Worker afhankelijk is van deze routines.
- Zelfde JPEG-validatie, zelfde bytevergelijking, maar decode en vergelijking zonder callback per byte. Geen wijziging in kalender, goedkeuring, publicatievolgorde of verwijdervoorwaarden. Geen verandering aan de VR-Worker.
- De patch verlangt de precieze 0.38-scheduler en drie precieze oorspronkelijke functies. Bij afwijking stopt de patch; geen gedeeltelijke output. Geen volledige kopie van niet-geversioneerde productiecode in deze branch.

## Lokale test
`node atelier-backend/cron-optimalisatie/test-cron-038.mjs`

Optioneel een lokaal, uitsluitend synthetisch gecodeerd JPEG-bestand als derde argument (tweede argument = pad naar worker-proef-v33.mjs). De tests combineren de bestaande v33-publicatiefuncties met exact de uit 0.38 gelezen schoonmaakfuncties en scheduler. Het geheel is nadrukkelijk geen kopie van de volledige 0.38-productiebron. Alle opslag is fictief, in geheugen; geen verbinding met Cloudflare R2, geen netwerkverzoeken, geen echte inzendingen. De standaard JPEG-fixture is synthetisch structureel, geen te bekijken kunstwerk.

Tests geslaagd: vóór onthulling niets publiceren, goedgekeurde publicatie op tijd, niet-goedgekeurd concept niet publiceren, toekomstige inzendingen behouden, bronopschoning na onthulling, herstel na fictieve catalogusfout, geen dubbele publicatie, precieze bytes, legacyopt-in en foutisolatie. Met daadwerkelijk gegenereerde fictieve JPEG van 1.410.569 bytes: mediane decodering lokaal 109,15 ms -> 1,87 ms (5 metingen, Node). Dit is alleen decodering, geen meting van totale Worker-CPU.

## Vervolg vóór eventuele productie-uitrol
1. Exacte actieve 0.38-code als lokale bron veilig bewaren en vergelijken met kandidaat. Gebruik `node prepare-cron-038.mjs origineel.mjs kandidaat.mjs` op een kopie, niet op het live bestand. Geen directe auto-deploy.
2. Controleren dat legacyproeven zijn beëindigd, zonder persoonlijke inzendingen te lezen.
3. Isolatieproef in Cloudflare met volledig fictieve opslag; meet CPU per taak en controleer ook zware publicaties, vertraging, fouten en opschoning. Gratis Workers CPU-limiet 10 ms; lokaal resultaat garandeert deze niet.
4. Afzonderlijke expliciete toestemming voordat productie wijzigt. Bewaar versie 2932928b als terugvalmogelijkheid, controleer bindings en cron. Na uitrol 24 uur monitoren.

## Tweede optimalisatie
Zie [HEAVY-TEST.md](HEAVY-TEST.md) en `prepare-heavy-038.mjs` voor de kandidaat van 28 december 2026. De oorspronkelijke test en patch blijven reproduceerbaar en ongewijzigd in werking.
