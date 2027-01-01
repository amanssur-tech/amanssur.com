## Das Problem

Anfragen kommen dort an, wo es gerade am einfachsten ist. Ein Formular, eine E-Mail, eine Nachricht im Team-Channel, ein Zettel nach einem Telefonat. Selten vollständig, jedes Mal anders formuliert, unterschiedlich dringend.

Danach sitzt jemand da, liest alles, überlegt, worum es geht, entscheidet, wer es übernimmt, und muss später daran denken nachzufragen. Genau dort verlieren kleine Teams Zeit. Eine unvollständige Anfrage liegt in der Warteschlange und sieht aus wie eine fertige. Nachfragen hängt davon ab, ob jemand daran denkt. Und hinterher weiß niemand, warum ein Vorgang dort liegt, wo er liegt.

Ich wollte eine kleine Version, die tatsächlich funktioniert: ein privates Formular, feste Regeln, ein Datensatz pro Anfrage, eine Benachrichtigung, eine tägliche Prüfung für alles, was liegen bleibt.

## Was es macht

Herein kommt man nur über ein privates n8n-Formular, jede Anfrage hat damit dieselbe Form. Beim Absenden vergibt der Workflow eine Vorgangsnummer, wählt Kategorie, Priorität und Zuständigkeit, schreibt eine Zeile in Google Sheets und postet eine Karte in Slack.

Ein zweiter Workflow läuft einmal am Tag, liest alle offenen Vorgänge und erinnert an die, bei denen nichts passiert.

<figure class="diagram"><a href="/images/projects/case-intake-automation/architecture.svg"><img class="adapts" src="/images/projects/case-intake-automation/architecture.svg" alt="Architekturdiagramm: Ein privates Eingabeformular speist einen n8n-Workflow, der Routing-Regeln anwendet und einen Vorgang in Google Sheets sowie eine Karte in Slack anlegt; ein separater täglicher n8n-Workflow liest offene Vorgänge und sendet Erinnerungen oder Eskalationen an Slack." /></a><figcaption>Ein privater Eingabeweg legt den Vorgang und die Slack-Karte an; ein separater täglicher Workflow liest die offenen Vorgänge wieder ein, um nachzufassen.</figcaption></figure>

<a href="/images/projects/case-intake-automation/form.webp"><img src="/images/projects/case-intake-automation/form.webp" alt="Das private Formular: Name, E-Mail, Quelle, Zusammenfassung, Details, Wunschtermin, Kategorie-Hinweis und Anhangs-URL" class="form-shot" /></a>

_Acht Felder, vier Pflicht. Mehr brauchte ich nicht, um eine Anfrage einzuordnen. Fehlt etwas, wird es markiert statt geraten._

## Die Regeln

Kein Modell, sondern Regeln. Wer die Warteschlange bearbeitet, kann eine Entscheidung nachlesen, hinterfragen und ändern.

| Kategorie   | Erkannt, wenn                                                                            | Zuständig              |
| ----------- | ---------------------------------------------------------------------------------------- | ---------------------- |
| Access      | der Hinweis lautet Access oder der Text enthält login, access, permission, account       | Ops Access             |
| Billing     | der Hinweis lautet Billing oder der Text enthält invoice, payment, refund, charge        | Finance Ops            |
| Data        | der Hinweis lautet Data oder der Text enthält report, export, import, dashboard, sync    | Data Ops               |
| Logistics   | der Hinweis lautet Logistics oder der Text enthält delivery, shipment, schedule, address | Operations Coordinator |
| General Ops | nichts davon trifft zu, dann greift die Auffangregel                                     | Ops Triage             |

| Priorität | Wird gesetzt, wenn                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------- |
| High      | der Wunschtermin heute oder morgen liegt oder der Text urgent, blocked, escalation oder asap enthält |
| Medium    | der Wunschtermin innerhalb von drei Tagen liegt oder die Kategorie Access beziehungsweise Data ist   |
| Low       | weder Termindruck noch eine dringliche Formulierung vorliegt                                         |

Priorität und Vollständigkeit sind getrennte Felder. Eine dringende Anfrage ohne Details bleibt High, ihr Status springt auf Waiting for Info — beides steht nebeneinander. Meine erste Version hatte beides in einer Priorität „Needs Info“ zusammengefasst und damit die Dringlichkeit verloren.

Ein ausdrücklicher Hinweis geht außerdem vor einem Stichwort, auch über Kategorien hinweg. Wer Data wählt, gewinnt gegen das Wort invoice.

[![Der Workflow für den Eingang](/images/projects/case-intake-automation/canvas.webp)](/images/projects/case-intake-automation/canvas.webp)

_Formular, Aufbereitung, Einordnung, Speicherung, Slack-Karte. Die Notizen auf dem Canvas sind die Begründung, direkt neben der Logik._

## Was der Test zeigt

Sechs Anfragen durch das laufende Formular, alle auf Englisch. Fünf normale Fälle, eine mit absichtlich widersprüchlichen Signalen.

| Testanfrage                                       | Kategorie   | Priorität | Status           | Zuständig              |
| ------------------------------------------------- | ----------- | --------- | ---------------- | ---------------------- |
| Payroll login blocked before Friday               | Access      | High      | New              | Ops Access             |
| Duplicate charge on October invoice               | Billing     | Low       | Waiting for Info | Finance Ops            |
| Confirm the revised warehouse address             | Logistics   | Low       | New              | Operations Coordinator |
| Weekly report needs a dashboard export            | Data        | Medium    | New              | Data Ops               |
| "Not sure who handles this one"                   | General Ops | Low       | New              | Ops Triage             |
| ASAP: invoice export is wrong, finance is blocked | Data        | High      | Waiting for Info | Data Ops               |

Auf die zweite Zeile kommt es mir an. Eine Rechnungsbeschwerde ohne Details hat weder Frist noch dringliche Formulierung, also Low und Waiting for Info — sie landet bei der Person, die nachfragen muss, statt fertig auszusehen.

An der letzten Zeile ist meine erste Version gescheitert. Sie enthält invoice, also Billing, aber die anfragende Person hat Data gewählt, und der Hinweis sticht. Dazu ASAP ohne Details: High und blockiert gleichzeitig.

Die Tabelle hat noch einen echten Fehler gefunden. Meine erste Version hat „kein Wunschtermin“ als sehr große negative Zahl behandelt, also galten Anfragen ohne Datum als überfällig und kamen als High heraus. Zwei der sechs waren falsch, bis ich das korrigiert habe.

Laufzeit: vom Absenden bis zum Slack-Post 1,5 bis 3,8 Sekunden über dreizehn Durchläufe, Median 2,4. Fast alles davon sind die zwei API-Aufrufe.

[![Die Vorgänge in Google Sheets](/images/projects/case-intake-automation/sheet.webp)](/images/projects/case-intake-automation/sheet.webp)

_Die sechs Vorgänge, wie sie in der Tabelle stehen. Dieselbe Zeile, die der Nachfass-Lauf am nächsten Tag liest, und dieselbe Nummer, die in Slack auftaucht._

<a href="/images/projects/case-intake-automation/slack.webp"><img src="/images/projects/case-intake-automation/slack.webp" alt="Die Slack-Benachrichtigung" class="slack-shot" /></a>

_Zuständigkeit, Priorität, Status, anfragende Person und der Grund für die Zuweisung, wie gepostet._

## Das Nachfassen

Eine Benachrichtigung ist noch kein Nachfassen. Der zweite Workflow läuft jeden Tag um neun, liest die offenen Vorgänge und erinnert, wenn eine Rückmeldung aussteht, ein High-Vorgang länger als einen Tag offen ist oder ein Vorgang insgesamt länger als drei Tage liegt.

[![Der Nachfass-Workflow](/images/projects/case-intake-automation/follow-up.webp)](/images/projects/case-intake-automation/follow-up.webp)

_Die Erinnerung geht zuerst raus, der Eintrag entsteht erst, wenn Slack sie angenommen hat. Beim dritten Mal wird nicht mehr erinnert, sondern eskaliert._

Der Eintrag entsteht nach dem Versand, nicht gleichzeitig. Scheitert Slack, bleibt `last_follow_up_at` unverändert, `follow_up_count` wird nicht erhöht, und der nächste Lauf versucht es erneut. Sonst zählt die Tabelle eine Erinnerung, die nie ankam.

Die Wartezeit kam später: Der Nachfass-Lauf wartet jetzt 24 Stunden zwischen zwei Erinnerungen für einen Vorgang. Die erste Version lief stündlich und schickte für jeden passenden Vorgang eine Erinnerung: 46 Erinnerungen für einen einzigen Vorgang in nicht einmal zwei Tagen. Eine Erinnerung, die ständig kommt, ist so gut wie keine.

## Entscheidungen und Kompromisse

**Google Sheets statt Datenbank.** Die Tabelle ist einsehbar für die Leute, die die Warteschlange bearbeiten, braucht keine Infrastruktur und zeigt jeden Vorgang ohne Oberfläche. Keine Transaktionen, keine Rechte jenseits der Datei, kein Audit-Log. Auf Postgres würde ich wechseln, sobald zwei Personen denselben Vorgang bearbeiten.

**Regeln statt Sprachmodell.** Ein Modell würde mit mehrdeutigen Anfragen flexibler umgehen, bräuchte aber Auswertung und Monitoring, die diese Demo nicht hat, und jede Entscheidung wird schwerer zu verteidigen. „Warum ist das bei Finance gelandet?“ muss in einen Satz passen.

**Privat gebaut, öffentlich beschrieben.** Ein offenes Formular bedeutet Spam, Rate Limits und einen öffentlichen Schreibweg in eine Tabelle. Nichts davon macht den Teil besser, der es wert ist, gezeigt zu werden.

**Eine Obergrenze für Erinnerungen.** Drei Anläufe, und der dritte ist eine Eskalation statt eines Hinweises. Der Vorgang wird auf Escalated gesetzt, damit der Lauf ihn in Ruhe lässt. Wer das letzte Stück automatisiert, bekommt ein System, das nervt, statt die Sache zurückzugeben.

## Was ich für den Echtbetrieb nachrüsten würde

**Sicherheit.** Anmeldung und Rollen, damit niemand, der eine Anfrage stellt, die Warteschlange sieht, und niemand außerhalb seiner Kategorie zuweist. Ein Audit-Log mit Person und Zeitpunkt bei jeder Statusänderung.

**Zustellung.** Wiederholversuche und Idempotenz beim Schreiben in die Tabelle, denn eine doppelte Vorgangsnummer ist schlimmer als ein fehlgeschlagener Schreibvorgang. Dieselbe Lücke beim Erinnern: Nimmt Slack eine Nachricht an und scheitert danach der Schreibvorgang, schickt der nächste Lauf sie noch einmal.

**Betrieb.** Status aus Slack zurückschreiben, damit ein Vorgang dort geschlossen wird, wo das Gespräch läuft. Prüfung der Formulardaten vor der Einordnung. Und eine Überwachung des Workflows, damit ein abgelaufener Zugang am selben Tag auffällt.

## Projektumfang

Dieses Projekt ist eine funktionierende Demonstration mit erfundenen Daten in einer geteilten Google-Tabelle. Sie läuft lokal, ist nicht im Echtbetrieb eingesetzt und kein Produkt zur Vorgangsverwaltung. Ich habe sie gebaut, um den vollständigen Ablauf vom Eingang über die Zuweisung bis zum Nachfassen in einer kleinen, reproduzierbaren Umgebung zu zeigen, in der sich jede Entscheidung erklären lässt.
