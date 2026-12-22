# Lizenzen

Pleje steht unter der **GNU Affero General Public License 3.0 oder später**
(`AGPL-3.0-or-later`, Text in [LICENSE](../LICENSE)). Wer Pleje verändert und
anderen über das Netz anbietet, muss ihnen den Quelltext seiner Fassung geben.

| Was | Lizenz |
|---|---|
| Symbole in der App (`app/src/lib/symbole.ts`) | [Framework7 Icons](https://github.com/framework7io/framework7-icons) v5, © Vladimir Kharlampidi, MIT. Der Hinweis steht im Kopf der erzeugten Datei und muss dort bleiben. Einige Geräte-Symbole sind selbst gezeichnet |
| App-Symbol und Startbilder (`app/static/`) | für Pleje gezeichnet, AGPL |
| Teile der Oberfläche und der Anmeldung | aus [Styr](https://github.com/sty-re/styr) übernommen, AGPL-3.0-or-later |
| Pakete aus npm | MIT, ISC, BSD, Apache-2.0, Unlicense und MPL-2.0 (`web-push`), alle mit der AGPL verträglich. Ihre Lizenztexte liegen im Abbild unter `/app/node_modules/` |

Eine Schrift liefert Pleje nicht aus, es benutzt die des Geräts.

Prüfen, wenn eine Abhängigkeit dazukommt:

```sh
cd app
node -e "const l=require('./package-lock.json');const z={};for(const[k,p]of Object.entries(l.packages))if(k){const a=(p.dev?'dev ':'prod ')+(p.license||'UNBEKANNT');z[a]=(z[a]||0)+1}console.log(z)"
```
