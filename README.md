# Non-Orientable Minimal Surfaces

Interaktive Visualisierung minimaler Flaechen aus der Weierstrass-Darstellung.

Die App berechnet die Flaechen numerisch aus

```text
Re int ( f(1 - g^2) / 2, i f(1 + g^2) / 2, f g ) dz
```

und rendert sie mit Three.js als frei drehbares WebGL-Modell.

## Start

Die App verwendet ES-Module und sollte ueber einen lokalen HTTP-Server geoeffnet werden, nicht direkt per `file://`. Zum Beispiel mit der VS-Code-Erweiterung Live Server:

```text
http://127.0.0.1:5500/index.html
```

## Fire TV / Fire TV Stick

Unter `android/` liegt ein nativer, vollständig offline nutzbarer Fire-TV-Wrapper. Er startet die vorhandene Three.js-Anwendung als APK und ergänzt eine Bedienung über die Fire-TV-Fernbedienung. Build und Sideloading sind in [FIRE_TV.md](FIRE_TV.md) beschrieben.

## Smartphone-Fernbedienung

Über das Smartphone-Symbol in der 3D-Ansicht kann eine kurzlebige Fernbedienungs-Sitzung geöffnet werden. Der angezeigte QR-Code führt zu `remote.html`; Dreh-, Zoom- und Auswahlbefehle laufen über einen kleinen WebSocket-Relay. Die Knöpfe `Präsentation`, `Drehen` und `Drohnenflug` entsprechen den drei Play-Knöpfen der 3D-Ansicht; `Drehen` und `Drohnenflug` werden als `rotation`-Befehl mit `mode: "spin"` bzw. `mode: "drone"` gesendet, damit der bestehende Relay ihn ohne neues Deployment weiterleitet.

Der Relay liegt als Cloudflare Worker mit Durable Object unter `remote-worker/`:

```text
cd remote-worker
npm install
npx wrangler login
npm run deploy
```

Anschließend die ausgegebene HTTPS-Adresse in `remote-config.js` als `REMOTE_RELAY_URL` eintragen und GitHub Pages erneut veröffentlichen. Sitzungs-ID und 128-Bit-Geheimnis werden zufällig im Browser erzeugt. Der Relay speichert keine Sitzungsdaten dauerhaft und akzeptiert nur die definierten Steuerbefehle.

## Bedienung

- Flaeche drehen: mit der Maus oder dem Trackpad ziehen
- Zoom: Mausrad oder Trackpad-Scroll
- Ansicht zuruecksetzen: Button `Ansicht zuruecksetzen`
- Parameterbereich aendern: Slider `r min`, `r max`, `w max`. Der r-Slider spannt pro Fläche nur einen sinnvollen Bereich (`uBounds` in `math.js`) auf; bei den S41-artigen Scharen reicht er bis zu dem Radius, an dem das Ende vom Grad d (Koordinaten ~ r^d) etwa 20-mal so groß ist wie der Kernbereich, und passt sich so an `m`, `N` und `k` an
- Flächenparameter ändern: bei S41 steuern die Slider `m` und `n` die Exponenten, bei Cobra steuern `m` den Exponenten und `t` die Deformation, bei Kusner steuert `p` die Familie und bei Katenoid–Helikoid der Winkel den Übergang
- Objekt verschieben: Slider `x`, `y`, `z`
- Objekt verschieben: am Desktop `Ctrl` gedrueckt halten und ziehen, auf Touchscreens mit zwei Fingern ziehen
- Darstellung umschalten: mit den Pfeilen links und rechts neben dem Modus-Badge (Kupfer, Gold, Marmor, Granit; Farbverlauf und Emaille sind in `materials.js` auskommentiert). Marmor und Granit erzeugen ihr Muster im Shader aus der Raumposition, da die Flächen keine UV-Koordinaten haben. Sie werden als polierter Stein nie gedengelt; der Regler `Dengelfaktor` ist bei ihnen ausgeblendet
- Seitenpanel skalieren: Griff zwischen Viewer und Seitenbereich ziehen

Die Sliderwerte für Bereich, Flächenparameter und Objektposition werden pro Fläche separat gemerkt. Der Button `Bereich zurücksetzen` setzt nur den Bereich der aktuell ausgewählten Fläche zurück. Kreisring-Flächen starten mit einem kleinen Winkel-Overlap über `2pi`, damit an der Naht keine Lücke sichtbar bleibt.

Der Play-Knopf startet eine Präsentationsschleife: Jede Fläche der Loop dreht sich zweimal, danach folgt die nächste. Beim Sprung von der letzten zurück zur ersten Fläche wechseln Hintergrund und Material jeweils einen Schritt. Der globale Regler `Drehgeschwindigkeit` verändert das Tempo, ohne die zwei Umdrehungen pro Fläche zu verändern. Der Knopf darunter (`Drehen`, kreisförmiger Pfeil) dreht dagegen nur die aktuelle Fläche endlos, ohne Fläche, Material oder Hintergrund zu wechseln. Der dritte Knopf (`Drohnenflug`, Drohnensymbol) lässt die Kamera wie eine Drohne ruhig um die Fläche fliegen: Sie kreist stetig, steigt und sinkt, nähert sich und entfernt sich, während die Fläche langsam um eine wandernde Achse taumelt und so von allen Seiten zu sehen ist. Die Bewegung setzt sich aus langsamen Sinusschwingungen mit inkommensurablen Frequenzen zusammen (`droneFlightPose` in `presentation.js`), wirkt dadurch zufällig, bleibt aber glatt; jeder Start fliegt eine andere Route, und `Drehgeschwindigkeit` skaliert das Tempo. Ein Klick auf den laufenden Modus stoppt ihn, ein Klick auf den anderen wechselt direkt dorthin. Bedienung der Fläche pausiert den laufenden Modus kurz; Zoomen (Mausrad, Pinch-Zoom und andere Zwei-Finger-Gesten, Zoom der Smartphone- und Fire-TV-Fernbedienung), `Bild speichern`, `Videoauflösung` und `Video aufnehmen` lassen ihn dagegen weiterlaufen, damit das Video von Anfang an die Bewegung zeigt.

## Ansichten speichern und teilen

**Meine Ansichten** unten links im Viewer öffnet die Galerie. Sie zeigt die aktuelle Fläche mit einem Namensvorschlag passend zu Hintergrund und Material. Mit **Speichern** übernimmst du beides. Über den Würfel bekommst du einen anderen Vorschlag, oder du gibst einen eigenen Namen ein. Ein Klick auf eine gespeicherte Karte stellt die Fläche samt Parametern, Ausschnitt, Blickwinkel, Objektposition und -drehung, Material, Dengelfaktor und Hintergrund wieder her. Die Sammlung bleibt in diesem Browser erhalten.

**Link kopieren** teilt den ausgewählten Eintrag. Der Link enthält die Ansicht selbst und funktioniert auch in einem anderen Browser. Dort lässt sie sich unter dem vorgeschlagenen Namen in die eigene Sammlung übernehmen. Beim Teilen aus der lokalen Vorschau auf localhost oder aus der Fire-TV-App verweist der Link auf die GitHub-Pages-Version.

## Enthaltene Flaechen

- Meeks' minimales Moebiusband (nicht in der Präsentationsschleife) sowie weitere S41-Presets mit einstellbaren ungeraden Parametern `m` und `n`, wobei `n < m` gilt
- S41-Morph (nicht in der Präsentationsschleife), eine Schar minimaler Moebiusbaender, die S41(`m`, `n`) bei `α = 90°` stetig mit S41(`m`, `j`) bei `α = 0°` verbindet; `j < n < m` sind ungerade. In den Formeln stehen `c = cos α` und `s = sin α · e^(iβ)`; die Phase `β` verdreht die Schlaufen gegeneinander. Mit den Standardwerten `m = 5`, `n = 3`, `j = 1` verformt sich das Trefoil in das UFO
- S41-Mix (nicht in der Präsentationsschleife), eine Schar minimaler Moebiusbaender, die S41(`m`, 1), S41(`m`, 3) und S41(`m`, 5) gleichzeitig mischt. Die Gewichte `w1`, `w3`, `w5` werden intern auf `|c1|² + |c3|² + |c5|² = 1` normiert, die Phasen `β3` und `β5` verdrehen die Anteile gegeneinander; steht nur ein Gewicht auf 1, erscheint die jeweilige S41-Flaeche
- S41-Symmetrisch, eine Schar minimaler Moebiusbaender mit `N`-zaehliger Drehsymmetrie fuer jede Parameterwahl: die Weierstrass-Daten haengen nur ueber `z^N` von `z` ab. `τ = 0` ergibt S41(`k + 2N`, `N`), `τ` verformt die Flaeche bei erhaltener Symmetrie, und fuer `β = 0°` oder `180°` kommen `N` Spiegelebenen hinzu. `N` und `k` sind ungerade, `N` teilt `k` nicht. Bei `β = 180°`, `τ ≈ 0.88` hat die Flaeche einen Verzweigungspunkt
- S41-Windrad, ein Preset derselben Schar mit `N = 7`, `k = 5`, `τ = 1.27`, `β = 38°` und dem schmalen Ausschnitt `1.083 <= |z| <= 1.15`: sieben gleiche Blaetter mit Drall, ohne Spiegelebenen
- S41-Stern, ein weiteres Preset derselben Schar mit `N = 7`, `k = 5`, `τ = 0.6`, `β = 0°` auf dem sehr schmalen Ring `1.117 <= |z| <= 1.138`: sieben Blaetter mit sieben Spiegelebenen
- Cobra (nicht in der Präsentationsschleife) mit ungeradem Exponenten `m` und stetigem Deformationsparameter `t`; `t = 1` entspricht der klassischen Form
- Grad-7-Familie mit dem freien komplexen Parameter `c = Re c + i Im c`
- S42, eine nichtorientierbare Minimalflaeche vom Typ einer zweifach punktierten projektiven Ebene
- Kusner-Familie mit einstellbarem ungeraden Parameter `p`; hoehere `p`-Werte werden mit dichterem Mesh und passendem Radiusbereich zwischen den Polradien gerendert
- Lopez Klein Bottle, die einmal punktierte minimale Kleinsche Flasche mit einem Ende; gerendert wird ein stetiger Zweig der orientierbaren Doppelflaeche
- Richmond-Familie mit `f = 1/z²`, `g = z^n` und ganzzahligem `n`; Standard ist `n = 2` auf `0.24 <= |z| <= 1.29`, für `n = 5` gilt `0.42 <= |z| <= 1.14`; beim Wechsel von `n` springt der Bereich auf den Standard des neuen `n`
- Henneberg-Familie mit ganzzahligem Parameter `m`; `m = 1` ist die klassische Henneberg-Flaeche. Die Flaechen besitzen Verzweigungspunkte und sind dort keine regulaeren Immersionen
- Costa-Flaeche als orientierbare Vergleichsflaeche in der Flaechen-Loop auf dem dreifach punktierten quadratischen Torus; die elliptischen Weierstrass-Funktionen werden lokal ueber schnell konvergierende Theta-Reihen ausgewertet. Das periodisch geschlossene Mesh schneidet die drei Enden kreisfoermig aus; ihre Laenge laesst sich mit `Endenausschnitt ε` einstellen
- Katenoid-Helikoid-Familie mit einem Assoziationswinkel von `0°` bis `90°`

Die Formeln fuer `f` und `g` stehen in `math.js` direkt bei den Presets.

## Technische Struktur

- `index.html` enthaelt das Layout und die Import Map.
- `math.js` enthaelt die komplexen Formeln, Flaechen-Presets und die Berechnung der Weierstrass-Punktgitter.
- `renderer.js` kapselt die Three.js-Szene, Materialien, Geometrien, Kamera und Animation.
- `ui.js` kapselt DOM-Elemente, Slider, Buttons, Panel und UI-Synchronisation.
- `main.js` verbindet State, Mathematik, Renderer und UI.
- `styles.css` enthaelt das responsive Layout und das resizable Panel.
- `complex.js` ist ein lokaler ESM-Adapter und exportiert `C$`.
- `vendor/complex/` enthaelt die vendorte ESM-Fassung von `cops.js`, `tokenizer.js` und `complex.js` aus dem [algorithms-js-Repository](https://github.com/eb58/algorithms-js), Stand `54fd1be3de405c42f9edb05ce79c243b8f0e4a8c`; die App benoetigt dafuer keinen Laufzeit-Netzwerkzugriff.
- `vendor/three/` enthaelt Three.js und OrbitControls lokal, damit die App ohne CDN laeuft.

## Tests

Die Logikmodule (`math.js`, `materials.js`, `backgrounds.js`, `complex.js`) haben eine Testsuite auf Basis des eingebauten Node-Test-Runners, keine zusaetzliche Abhaengigkeit noetig.

```text
npm test
```

Ein Pre-Commit-Hook (`.githooks/pre-commit`, aktiviert ueber `git config core.hooksPath .githooks`) fuehrt die Suite vor jedem Commit aus und bricht bei Fehlern ab.

## Neue Flaechen hinzufuegen

Ein neues Preset wird in `math.js` im Array `surfaces` angelegt. Beispiel:

```js
{
  name: "Meine Flaeche",
  ...annulus(1, 1.2, 58, 221),
  f: C$("z => ..."),
  g: C$("z => ..."),
  fText: "z => ...",
  gText: "z => ..."
}
```

Fuer Kreisringe wird `annulus(r1, r2, uSegments, vSegments)` verwendet. `C$` wertet komplexe Ausdruecke wie `z^3`, `i`, `sqrt(z)`, `sin(z)`, `cos(z)` und `exp(z)` aus.
