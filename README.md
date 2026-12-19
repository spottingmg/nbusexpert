# N-Bus Auskunft

Fahrplanauskunft für das Roblox-Busnetz: Verbindungssuche, Abfahrten, Linien, Netzkarte und Echtzeit,
sobald ein Bus im Kurs angemeldet ist.

```
Roblox-Server  ──(alle 5 s)──▶  Cloudflare Worker  ◀──(alle 10 s)──  Website (GitHub Pages)
IBIS Echtzeit Export            /fahrplan, /echtzeit                  index.html
```

## Inhalt

| Datei | Wofür |
|---|---|
| `index.html` | die Website (GitHub Pages) |
| `worker/` | der Cloudflare Worker, der Fahrplan und Echtzeit vom Spiel annimmt |
| `roblox/IBIS_Echtzeit_Export.lua` | Quelltext des Roblox-Scripts (fertig als `IBIS Echtzeit Export.rbxm`) |

## Einrichten (einmalig, alles im Browser)

### 1. Token ausdenken
Ein langes, zufälliges Passwort, z. B. 30 Zeichen aus Buchstaben und Zahlen. Es kommt nur in den Worker
und ins Roblox-Script, **nie** in dieses Repository.

### 2. GitHub-Repository
1. Auf github.com ein neues Repository anlegen, z. B. `ibis-auskunft` (öffentlich).
2. **Add file → Upload files**: alle Dateien aus diesem Ordner hineinziehen (mit dem Ordner `worker`) → **Commit**.

### 3. Cloudflare Worker
1. Auf dash.cloudflare.com kostenlos anmelden.
2. **Workers & Pages → Create → Import a repository** → GitHub verbinden → Repository `ibis-auskunft` wählen.
3. Bei **Root directory** `worker` eintragen → **Deploy**.
4. Im Worker: **Settings → Variables and Secrets → Add** → Typ **Secret**, Name `TOKEN`, Wert = dein Token → speichern.
5. Oben steht die Adresse, z. B. `https://ibis-echtzeit.deinname.workers.dev`. Merken.
   Test: diese Adresse im Browser öffnen → `{"dienst":"N-Bus Auskunft",...}`.

Jede Änderung im Ordner `worker` auf GitHub baut den Worker automatisch neu.

### 4. Website mit dem Worker verbinden
1. Auf GitHub `index.html` öffnen → Stift (Bearbeiten).
2. Die Zeile `const QUELLE = "https://ibis-echtzeit.DEINNAME.workers.dev";` auf deine Worker-Adresse ändern → **Commit**.

### 5. GitHub Pages einschalten
**Settings → Pages → Source: Deploy from a branch → Branch `main`, Ordner `/ (root)` → Save.**
Nach einer Minute ist die Seite unter `https://DEINNAME.github.io/ibis-auskunft/` erreichbar.

### 6. Roblox
1. `IBIS Echtzeit Export.rbxm` per Rechtsklick auf **ServerScriptService → Insert from File** einfügen.
2. Im Script oben `URL` (Worker-Adresse) und `TOKEN` eintragen.
3. **Game Settings → Security → Allow HTTP Requests** einschalten → Spiel veröffentlichen.

In der Ausgabe erscheint `[IBIS Export] Fahrplan gesendet`. Unten auf der Website steht dann
„Datenstand: Spielserver“ und, sobald ein Bus im Kurs angemeldet ist, „Echtzeit: live · 1 Fahrzeug …“.

## Wie die Daten fließen
- **Fahrplan:** beim Serverstart und alle 10 Minuten direkt aus `ServerStorage.IBIS` (Linien, Stationen, Ziele, Betreiber).
  Neue Linien oder Fahrten im Spiel erscheinen also ohne Änderung an der Website.
  Ist der Worker nicht erreichbar, nutzt die Website ihren eingebauten Fahrplan.
- **Echtzeit:** alle 5 Sekunden alle Fahrten aus `IBIS.Echtzeit` (Station, Verspätung, Fahrzeug, Position).
  Mehrere Spielserver werden zusammengeführt. Meldet ein Server 90 Sekunden nichts, verschwinden seine Fahrten.
- **Anzeige:** Planzeit, darunter die Echtzeit – grün bei Verfrühung und +0 bis +4, rot ab +5.

## Kosten
Alles im kostenlosen Rahmen: Cloudflare Workers Free (100.000 Anfragen pro Tag, Durable Objects mit SQLite)
und GitHub Pages. Ein Spielserver braucht etwa 3.000–17.000 Anfragen am Tag, jede offene Website etwa 360 pro Stunde.
