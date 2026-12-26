# Sanger Rebasecaller

Bepaalt de basen in `.ab1`-bestanden opnieuw als de sequencer er niet uitkwam. Soms geeft de basecaller van het apparaat alleen `NNNNN`, terwijl de pieken in de trace goed leesbaar zijn. Dit programma leest die pieken alsnog uit.

Het rekent met gewone signaalverwerking, zonder AI. Alles gebeurt op je eigen computer: er wordt niets geüpload.

*English: re-calls the bases in Sanger `.ab1` files from the trace. Runs offline in your browser; use the button at the top right for English.*

## Gebruiken

1. Download `Sanger-Rebasecaller.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser en werkt ook zonder internet (Windows, Mac en Linux).
3. Sleep je `.ab1`-bestanden in het venster.

Installeren is niet nodig. Heb je nog geen eigen bestanden? Open dan het voorbeeld op het startscherm.

## Wat het kan

- Een hele run tegelijk openen, met een overzicht per well, en alles opslaan als zip
- De trace bekijken, met de oude en nieuwe basen onder elkaar
- Van onzekere base naar onzekere base springen om ze na te kijken
- Per monster een nieuw `.ab1`-bestand en een FASTA opslaan; het origineel blijft ongewijzigd
- Een forward en een reverse read vergelijken en de verschillen in de trace opzoeken

## Waar je op moet letten

- De kwaliteitswaarden zijn schattingen, geen echte Phred-scores.
- Kleine letters in de FASTA zijn onzeker (geschatte kwaliteit onder 20). Kijk die na in de trace.
- De eerste 30 basen zijn het minst betrouwbaar door resten kleurstof (dye blobs). Aan het einde van een read kan een base te veel of te weinig staan.
- Mengpieken, zoals bij een heterozygote positie, krijgen één base.
- Een mislukte sequentiereactie is niet te redden. Zulke monsters worden afgewezen.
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
