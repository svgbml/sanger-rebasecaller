# Sanger Rebasecaller

Bepaalt de basen in `.ab1`-bestanden opnieuw als de sequencer er niet uitkwam. Soms geeft de basecaller van het apparaat alleen `NNNNN`, terwijl de pieken in de trace goed leesbaar zijn. Dit programma leest die pieken alsnog uit.

Het rekent met gewone signaalverwerking, zonder AI. Je bestanden blijven op je eigen computer.

*English: re-calls the bases in Sanger `.ab1` files from the trace. Runs offline in your browser; use the English button at the bottom left.*

<!-- screenshots:start -->
<img src="docs/screenshots/overview.png" alt="Sanger Rebasecaller met het verzonnen voorbeeld: links de plaat met samples, rechts de trace met de opnieuw bepaalde basen" width="1200">
<!-- screenshots:end -->

## Gebruiken

1. Download `Sanger-Rebasecaller.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser en werkt ook zonder internet (Windows, Mac en Linux).
3. Sleep je `.ab1`-bestanden of een hele map in het venster.

Installeren is niet nodig. Heb je nog geen eigen bestanden? Open dan het voorbeeld op het startscherm.

## Wat het kan

- Een hele run tegelijk openen, met een overzicht per well, en alles opslaan als zip
- De trace bekijken, met de oude en nieuwe basen onder elkaar
- Van onzekere base naar onzekere base springen om ze na te kijken
- Mengpieken herkennen, en ze als IUPAC-code (zoals R of Y) in de sequentie zetten
- Basen zelf verbeteren in de trace, met ongedaan maken
- Een forward en een reverse read onder elkaar bekijken en er een consensus van maken
- Een sample vergelijken met een referentie en de verschillen opzoeken in de trace
- Een primer of ander stukje zoeken, op beide strengen
- Per sample een nieuw `.ab1`-bestand, een FASTA en een afbeelding van de trace opslaan; het origineel blijft ongewijzigd
- Een overzicht van alle samples opslaan als CSV voor Excel

## Updates

Het programma vraagt hoogstens één keer per dag het nieuwste versienummer op bij GitHub. Is er een nieuwe versie, dan verschijnt er een downloadknop. Er gaat niets over je samples mee. Uitzetten kan bij *Uitleg*. Zonder internet werkt alles gewoon door.

Versie 1.0.0 heeft deze controle nog niet. Download de nieuwe versie dan één keer zelf.

## Waar je op moet letten

- De kwaliteitswaarden zijn schattingen, geen echte Phred-scores.
- Kleine letters in de FASTA zijn onzeker (geschatte kwaliteit onder 20). Kijk die na in de trace.
- De eerste 30 basen zijn het minst betrouwbaar door resten kleurstof (dye blobs). Aan het einde van een read kan een base te veel of te weinig staan.
- Een tweede piek telt als mengpiek vanaf 40% van de hoofdpiek. Zwakkere mengpieken meldt het programma niet.
- Veel mengpieken in één stuk wijzen op twee sequenties door elkaar.
- In de lijst met verschillen betekent `123A=/G` dat op positie 123 zowel A als G te zien is. Posities tellen vanaf de eerste base van je referentie.
- De afbeelding bevat geen bestandsnaam. Het CSV-overzicht en de FASTA-bestanden wel, dus let op als daar namen in staan.
- Een mislukte sequentiereactie is niet te redden. Zulke samples worden afgewezen.
- De methode is afgesteld en getest op acht runs van één SeqStudio. Controleer bij een ander apparaat de eerste resultaten extra goed.

## Hoe het werkt

1. Een krommingsfilter houdt smalle pieken over en onderdrukt brede dye blobs.
2. Dynamisch programmeren kiest de beste reeks pieken met een regelmatige afstand.
3. Elke base krijgt een geschatte kwaliteit op basis van de piekbreedte, de afstand en het signaal van de andere kleuren.
4. Onbetrouwbare uiteinden worden weggeknipt (Mott-trimming).

## Voor ontwikkelaars

Er zijn geen dependencies. `basecall.js` bevat het rekenwerk, `app.js` de interface, `text.js` de teksten en `example.js` het verzonnen voorbeeld.

```
node --test       # tests, met een zelfgemaakte trace
node build.js     # maakt dist/Sanger-Rebasecaller.html
```

Nieuwe versie uitbrengen: verhoog `VERSION` in `app.js`, bouw opnieuw en maak een release met dezelfde tag (bijvoorbeeld `v1.1.0`) en het bestand uit `dist`.
