## Warum es das gibt

Ein Verzeichnisbaum in einem Dokument ist meist ein Codeblock. Im Editor sieht er richtig aus und bricht auf dem Weg nach draußen: Ein PDF-Export setzt die Rahmenzeichen in einer anderen Schrift oder lässt sie weg, Tabs und Leerzeichen sind sich über die Tiefe uneinig, und wer den Baum in ein Ticket kopiert, verliert still eine Ebene.

Ein Codeblock trägt keine Struktur. Er ist Text, der zufällig wie ein Baum aussieht.

Ich wollte einen Parser, der den Baum einmal liest und jeder Ausgabe dieselbe Struktur gibt, damit Vorschau, HTML und PDF derselbe Baum sind.

## Was es macht

Vorne geht ein `tree`-Block hinein, hinten kommt ein AST heraus: Jeder Knoten hat einen Namen, einen Typ und Kinder. Alles danach ist ein Renderer.

Der HTML-Renderer macht aus Ordnern native `<details>`- und `<summary>`-Elemente. Damit klappt der Baum in jedem Browser und in jeder Vorschau, die HTML erlaubt, ohne JavaScript. Mermaid und reiner Text decken die Stellen ab, die kein HTML annehmen.

Das CLI bedient Pandoc: `tmd notes.md --to pdf -o notes.pdf` bereitet die Datei auf, legt zwei Stylesheets an und übergibt das Ergebnis an Pandoc und WeasyPrint.

<figure class="diagram"><a href="/images/projects/tree-markdown/architecture.svg"><img class="adapts" src="/images/projects/tree-markdown/architecture.svg" alt="Architekturdiagramm: Ein umzäunter tree-Block geht in den Parser und ergibt einen AST; getrennte Renderer machen daraus natives einklappbares HTML, Mermaid, Klartext und eine PDF-Pipeline mit Pandoc/WeasyPrint." /></a><figcaption>Einmal parsen: Ein AST versorgt jeden Renderer, von einklappbarem HTML bis PDF.</figcaption></figure>

<a href="/images/projects/tree-markdown/render.webp"><img src="/images/projects/tree-markdown/render.webp" alt="Ein gerenderter Baum: Ordner in Blau mit Aufklapp-Pfeilen, Dateien darunter, gestrichelte Einrückungslinien" /></a>

_Der Parser stellt seinen eigenen Quellbaum dar. Ordner sind `<details>`-Elemente: Sie öffnen und schließen sich ohne JavaScript._

<a href="/images/projects/tree-markdown/pdf.webp"><img src="/images/projects/tree-markdown/pdf.webp" alt="Derselbe Baum nach dem PDF-Export: Titel, gerenderter Baum und Dokumenttypografie" /></a>

_Derselbe Block nach `tmd --to pdf`. Die Pfeile sind hier Dekoration, weil sich in einem PDF nichts aufklappen lässt._

## Schnittstellen

- Kommandozeile: `tmd` (preprocess, preview, export)
- Bibliothek: `parseTreeBlock`, `renderHTML`, `renderMermaid`, `renderText`
- Plugins: remark und markdown-it
- VS-Code-Erweiterung: `vscode-tree-markdown`

## Entscheidungen und Kompromisse

**Ein AST statt einer String-Ersetzung.** Ein Regex, der Rahmenzeichen gegen `<ul>` und `<li>` tauscht, funktioniert, bis ein Baum eine ungerade Einrückung hat, ein Ordner leer ist oder ein Name mit einem Bindestrich beginnt. Wer erst parst, lässt die Renderer nicht raten.

**Zwei Modi, streng und nachsichtig.** Echte Bäume werden unterwegs beschädigt, deshalb repariert der nachsichtige Modus, was sich erschließen lässt. Der strenge Modus behandelt eine übersprungene Ebene oder eine leere Beschriftung als Fehler, denn in einer Doku-Pipeline ist ein still reparierter Baum schlimmer als ein fehlgeschlagener Build. Nachsichtig ist der Standard, streng ist für CI.

**Native `<details>` statt eines Skripts.** Ein Baum in JavaScript könnte offene Ordner merken, suchen, animieren — und würde im PDF, im statischen Export und in der Hälfte der Vorschauen nicht mehr funktionieren. Das native Element klappt von selbst und übersteht jeden Export. Dafür bleibt der offene Zustand nicht erhalten, und der Marker lässt sich kaum gestalten.

**Der Parser doppelt in der VS-Code-Erweiterung.** Die Erweiterung läuft in einem WebView ohne Modulsystem und ohne Zugriff auf das installierte Paket, also trägt sie ihre eigene Kopie in einem Browser-Skript mit. Zwei Implementierungen, die synchron bleiben müssen — ein echter Preis, einmal gezahlt.

## Projektumfang

Dies ist ein Parser- und Renderer-Toolkit, keine Datei-Explorer-Komponente. Es arbeitet nur mit dem Baumtext, der in einem Dokument steht: Es liest kein Dateisystem, weiß nicht, was eine Datei ist, und vergibt keine Icons oder Farben nach Dateityp. Die Tests decken den Parser ab — sieben Fälle rund um Verbindungszeichen, Einrückung und die Datei-oder-Ordner-Heuristik —; die visuelle Ausgabe der Renderer wird nicht getestet.

## Links

<ul>
  <li><a href="https://github.com/amanssur-tech/tree-markdown-parser" target="_blank" rel="noopener">GitHub</a></li>
  <li><a href="https://github.com/amanssur-tech/tree-markdown-parser/tree/main/vscode" target="_blank" rel="noopener">Quellcode der VS-Code-Erweiterung</a></li>
  <li><a href="https://www.npmjs.com/package/tree-markdown-parser" target="_blank" rel="noopener">npm-Paket</a></li>
  <li><a href="https://marketplace.visualstudio.com/items?itemName=amanssur.vscode-tree-markdown" target="_blank" rel="noopener">Marketplace</a></li>
</ul>
