# Glossar

Fachbegriffe von BISS. Im Code gilt der englische Bezeichner.

| Begriff | Code | Bedeutung |
|---|---|---|
| Lebensmittel | `food` | Ein Produkt oder generisches Lebensmittel mit Nährwerten je 100 g bzw. 100 ml |
| Quelle | `source` | Herkunft eines Lebensmittels: `own` (selbst angelegt), `bls` (Bundeslebensmittelschlüssel), `off` (Open Food Facts) |
| Overlay | `overridden` | Eigene Änderungen an Feldern eines Quell-Lebensmittels. Updates aus der Quelle überschreiben sie nie |
| Portion | `serving` | Benannte Menge in Gramm, z. B. „1 Becher = 200 g“ |
| Herkunft der Portion | `origin` | `package` (Packung), `estimated` (geschätzt), `own` (eigene). Eine geänderte `package`- oder `estimated`-Portion wird zu `own` |
| Standardportion | `is_default` | Die Portion, mit der ein Lebensmittel beginnt, solange es nie einzeln eingetragen wurde |
| Eintrag | `entry` | Gegessene Menge eines Lebensmittels mit Mahlzeit, Zeitpunkt und Makro-Snapshot |
| Mahlzeit | `meal` | `breakfast`, `lunch`, `snack`, `dinner` (Frühstück, Mittag, Snack, Abend). Das Backend setzt sie nach Uhrzeit; die App zeigt sie nicht |
| Tagebuch | `rows` | Einträge und Gerichte eines Tages als eine Liste, neueste zuerst |
| Tag | `day` | Kalendertag in Europe/Berlin. Ein Eintrag bis 04:00 Uhr zählt zum Vortag |
| Tagesbilanz | `day summary` | Summe von kcal, Eiweiß, KH und Fett eines Tages gegen die Ziele |
| Tagesziel | `goal` | Sollwerte eines einzelnen Tages, etwa von der Fitness-App gesetzt; geht dem Standardziel vor |
| Standardziel | `goal.valid_from` | Sollwerte ab einem Tag. Eine Änderung in den Einstellungen gilt ab heute, frühere Tage behalten ihr Ziel |
| Toleranz | `tolerance` | Wie weit ein Wert vom Ziel abweichen darf und noch im Zielbereich liegt, Standard ±10 % |
| Zielbereich | `in range` | Ziel ± Toleranz, je Wert und mit dem Ziel des Tages |
| Statistik | `stats` | Der Reiter mit dem Rückblick auf eine Woche oder einen Monat. Es zählen abgeschlossene Tage mit Einträgen |
| Nachtragen | `backfill` | Eintragen auf einen früheren Tag. Erst „+ Nachtragen“ zeigt dort das Dock |
| Einstellungen | `settings` | Der Reiter mit Tageszielen, Toleranz und bisherigen Zielen |
| Zuletzt-Chip | `recent` | Lebensmittel im Dock, ein Tap trägt die zuletzt eingetragene Menge ein, sonst die Standardportion |
| Wirt | `suggest` | Die Vorhersage der leeren Suche: Wie der Wirt einer Stammkneipe, der morgens den Kaffee und abends das Bier hinstellt, rät er den nächsten Eintrag aus Häufigkeit, Uhrzeit und dem eben Eingetragenen |
| Etikett | `label` | Foto der Nährwerttabelle. Es wird ausgelesen und ist das erste Produktfoto des neuen Lebensmittels |
| Teller | `plate` | Foto eines Gerichts. Eingetragen wird es zu einem Rezept mit einer Portion, den erkannten Zutaten und dem Foto als Produktfoto |
| Diktat | `dictate` | Gesprochene Mahlzeit. Das Handy macht daraus Text, das Backend ein Gericht wie beim Teller, nur ohne Foto |
| Schnellzugriff | `combo` | Gespeicherte Vorlage aus Name und Zutaten mit Gramm. Eintragen legt ein Gericht mit ihrem Namen an, die Vorlage bleibt |
| Rezept | `recipe` | Selbst Gekochtes oder Gebackenes aus rohen Zutaten, mit Portionen, optionalem Fertiggewicht, Zubereitung und Foto. Es hat ein eigenes Lebensmittel mit den Werten je 100 g des fertigen Gerichts und der Portion „1 Portion“ |
| Rezept-Import | `recipe import` | Ein eingefügter Rezepttext oder Link, aus dem das Modell einen Vorschlag für das Rezept-Blatt macht. Gespeichert wird erst nach Bestätigung |
| Fertiggewicht | `cooked_grams` | Gewicht des fertigen Gerichts nach dem Backen oder Braten. Ohne Angabe gilt die Summe der Zutaten |
| Gericht | `group` | Die Einträge eines Schnellzugriffs mit gemeinsamer `group_id` und `group_name`; jeder Eintrag behält seinen eigenen Snapshot |
| Kategorie | `category` | Symbolgruppe eines Lebensmittels, z. B. Obst oder Wurst. Ein Lebensmittel ohne Foto zeigt ihr Symbol |
| Produktfoto | `image` | Separates Foto des Produkts, wird gespeichert und angezeigt |
| GTIN | `gtin` | Barcode, normalisiert auf 14 Stellen mit führenden Nullen |

_Avoid_: „Rezept“ für einen Schnellzugriff (der ist eine Vorlage und kein Lebensmittel), „Kombi“ (es heißt Schnellzugriff), „Serie“ oder „Streak“ (gibt es bewusst nicht, ADR-0015).
