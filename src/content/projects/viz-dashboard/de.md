## Das Problem

Daten nützen nur, wenn jemand sie lesen kann. Dieselben Zahlen lassen sich so zeigen, dass sie eine Frage auf einen Blick beantworten, oder so, dass es beeindruckend aussieht und nichts aussagt. Viele Dashboards sind gebaut, um fertig auszusehen, nicht, um verstanden zu werden.

Ich wollte einen Ort für die andere Art. Jeder Datensatz, jede Frage, ein Diagramm, das die Antwort trägt, und lesbar auf dem Desktop wie auf dem Handy.

## Was es macht

Eine wachsende Sammlung von Fallstudien. Jede ist eine eigenständige Seite mit eigenem Diagrammtyp und eigener Frage; eine neue hinzuzufügen rührt die anderen nicht an.

Die aktuelle Auswahl reicht vom Balkendiagramm über Städte bis zum Parallelkoordinaten-Diagramm mit fünf Luftschadstoffen: Liniendiagramme über die Zeit, ein randomisiertes Balkendiagramm, das sich alle drei Sekunden neu zeichnet, eine Drei-Panel-Ansicht der Verkäufe nach Tageszeit und ein Dumbbell-Diagramm, das auf einen Bubble-Scatterplot umschaltet. Eine Fallstudie stellt bewusst ein irreführendes Diagramm neben die korrigierte Fassung: Wer weiß, warum ein Diagramm lügt, weiß auch, wie man eines zeichnet, das nicht lügt.

Jede Seite trägt dieselbe Hülle: Deutsch und Englisch, hell und dunkel; die gewählte Sprache bleibt über i18next im Cookie, und die Layouts sind ab 390 Pixeln responsiv.

<a href="/images/projects/viz-dashboard/case-studies.webp"><img src="/images/projects/viz-dashboard/case-studies.webp" alt="Die Bibliothek der Fallstudien: ein Raster aus Karten, jede mit einer anderen Diagrammvorschau, Beschreibung und Schlagwörtern" /></a>

_Die Bibliothek. Jede Karte ist eine eigenständige Fallstudie; die Sammlung wächst über eine neue Route, nicht über Änderungen an den anderen._

<a href="/images/projects/viz-dashboard/line-chart.webp"><img src="/images/projects/viz-dashboard/line-chart.webp" alt="Ein Liniendiagramm mit zwei Reihen über sechs Jahre, mit Legende, gemeinsamer y-Achse und einem Punkt pro Jahreswert" /></a>

_Eine der Fallstudien: ein Liniendiagramm über sechs Jahre, mit Legende, gemeinsamer y-Achse und einem Punkt pro Jahreswert._

## Wie es gebaut ist

D3 zeichnet, React besitzt die Seite. Die Naht ist ein Hook, `useD3`: Er nimmt eine Renderfunktion, gibt ihr das Containerelement und führt vor dem nächsten Durchlauf die Aufräumfunktion aus. Vor dem Zeichnen wartet er zehn Millisekunden, weil React 19 und Framer Motion das Layout noch bewegen, und wer in einen Container zeichnet, der mitten in der Animation steckt, bekommt Diagramme in der falschen Größe.

Darunter liegen neun Renderer in `src/charts`, jeder eine schlichte Funktion, die Container und Daten nimmt und ihr eigenes SVG besitzt. Ein neuer Diagrammtyp ist ein Renderer plus eine Route. Der Build trennt D3 in einen eigenen Chunk, damit die Startseite den Diagramm-Code nie lädt.

<figure class="diagram"><a href="/images/projects/viz-dashboard/architecture.svg"><img class="adapts" src="/images/projects/viz-dashboard/architecture.svg" alt="Architekturdiagramm: Eine React-Route rendert die Fallstudien-Hülle, ruft den useD3-Hook auf und übergibt Container und Daten an einen von neun D3-Renderern, der das SVG besitzt; gebündelte JSON-Daten versorgen den Renderer." /></a><figcaption>React besitzt die Seite und ihren Lebenszyklus; ein D3-Renderer besitzt jeweils das SVG.</figcaption></figure>

## Entscheidungen und Kompromisse

**Ein eigener Hook statt einer Diagramm-Bibliothek.** Recharts oder visx hätten die Arbeit am Lebenszyklus abgenommen und ihre API zwischen mich und das SVG gelegt — und das SVG ist der Punkt dieser Arbeit. Der Preis ist real: Aufräumen, Größenänderung und die Verzögerung liegen bei mir.

**Mitgelieferte JSON-Dateien statt Backend.** Die Datensätze sind kleine Dateien, die mit dem Build ausgeliefert werden. Das hält die Demo statisch und die Zahlen stabil genug für Screenshots. Es heißt aber auch: Nichts hier belegt, dass ich mit einer Live-Quelle oder einem Fehlerfall umgehen kann.

**Eine Route pro Fallstudie statt einer langen Seite.** Eine einzige Seite wäre schneller gebaut und leichter zu teilen gewesen. Getrennte Routen halten jedes Diagramm für sich, sodass ein schweres die anderen nicht mitzieht.

## Projektumfang

Dieses Dashboard ist eine Demonstration verschiedener Datenvisualisierungs-Ansätze, kein BI-Produkt. Es hat keine Anmeldung, keine Persistenz, keine Live-Daten und keinen Server. Zwei Playwright-Smoke-Tests prüfen, ob das Dashboard lädt und die Übersicht der Fallstudien erreichbar ist; sie fangen ein kaputtes Deployment ab, testen aber nicht die Diagramme selbst.
