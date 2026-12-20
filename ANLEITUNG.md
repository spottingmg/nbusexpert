# N-Bus Bewerbungen – Einrichtung

Alles läuft über die Weboberflächen, du brauchst keine Befehle.
Dauer: ungefähr 20 Minuten.

**Inhalt des Pakets**

| Datei | Wohin |
|---|---|
| `web/bewerbung.html` | in dein GitHub-Repo `nbusexpert` (Seite für Bewerber) |
| `web/bewerbung-admin.html` | in dein GitHub-Repo `nbusexpert` (Auswertung fürs Team) |
| `worker/bewerbung-worker.js` | als **neuer** Cloudflare Worker `nbus-bewerbung` |
| `worker/schema.sql` | einmal in die neue D1-Datenbank |

Der Bewerbungs-Worker ist absichtlich getrennt von deinem `ibis-echtzeit`-Worker.
So kann ein Fehler hier nichts an der Echtzeit kaputt machen.

---

## 1. Datenbank anlegen (Cloudflare)

1. Gehe zu **dash.cloudflare.com → Storage & Databases → D1 → Create**.
2. Name: `nbus-bewerbung` → **Create**.
3. Öffne die Datenbank, dann **Console**. Kopiere den ganzen Inhalt von `schema.sql` hinein und klicke **Execute**.

## 2. Worker anlegen

1. Gehe zu **Workers & Pages → Create → Create Worker** (Hello World). Name: `nbus-bewerbung` → **Deploy**.
2. Klicke **Edit code**. Lösche alles, füge den Inhalt von `bewerbung-worker.js` ein und klicke **Deploy**.
3. Notiere die Adresse des Workers, z. B. `https://nbus-bewerbung.DEINNAME.workers.dev`.
4. Gehe zu **Settings → Bindings → Add → D1 database**:
   Variable name `DB`, Datenbank `nbus-bewerbung`.

## 3. Discord-App einrichten

1. Gehe zu **discord.com/developers/applications → New Application** (z. B. „N-Bus Bewerbung“).
2. Öffne **OAuth2**. Kopiere die **Client ID** und erstelle ein **Client Secret** (Reset Secret → kopieren).
3. Trage unter **Redirects** ein:
   `https://nbus-bewerbung.DEINNAME.workers.dev/auth/callback` → **Save**.

## 4. Variablen im Worker setzen

Gehe im Worker zu **Settings → Variables and Secrets → Add**.
Die mit 🔒 trägst du als Typ **Secret** ein, die anderen als **Text**.

| Name | Wert |
|---|---|
| `DISCORD_CLIENT_ID` | Client ID aus Schritt 3 |
| 🔒 `DISCORD_CLIENT_SECRET` | Client Secret aus Schritt 3 |
| `DISCORD_GUILD_ID` | `1579566356699807746` (dein N-Bus-Server) |
| `REDIRECT_URI` | `https://nbus-bewerbung.DEINNAME.workers.dev/auth/callback` |
| `FRONTEND_ORIGIN` | `https://spottingmg.github.io` |
| `FRONTEND_URL` | `https://spottingmg.github.io/nbusexpert/bewerbung.html` |
| `ADMIN_URL` | `https://spottingmg.github.io/nbusexpert/bewerbung-admin.html` |
| `ADMIN_DISCORD_IDS` | Discord-IDs der Auswerter, mit Komma getrennt (Discord: Entwicklermodus an → Rechtsklick auf Namen → „ID kopieren“) |
| `ADMIN_ROLE_IDS` | *(optional)* Rollen-IDs, z. B. deiner Leitstellen- oder Admin-Rolle. Wer eine davon hat, darf auswerten. |
| 🔒 `SESSION_SECRET` | eine lange zufällige Zeichenkette (mindestens 40 Zeichen, z. B. aus einem Passwortgenerator) |
| 🔒 `SAPLING_API_KEY` | *(optional)* Schlüssel für die KI-Prüfung, siehe Schritt 6 |
| `MIN_ACCOUNT_DAYS` | *(optional)* z. B. `14`: Discord- und Roblox-Accounts müssen so viele Tage alt sein. Leer = nur ein Hinweis fürs Team. |
| `RETENTION_DAYS` | *(optional)* Nach wie vielen Tagen nach der Entscheidung aufgeräumt wird (Standard `180`) |
| 🔒 `DISCORD_BOT_TOKEN` | *(optional)* für Schritt 7 |
| `DRIVER_ROLE_ID` | *(optional)* für Schritt 7 |

Danach oben rechts auf **Deploy** klicken.

## 5. Tägliches Aufräumen

Gehe im Worker zu **Settings → Trigger Events → Add → Cron Triggers**.
Trage `0 4 * * *` ein (jeden Tag um 4 Uhr UTC).
Dann werden abgelaufene Logins, angefangene und nie fertige Bewerbungen sowie alte Daten gelöscht.

## 6. KI-Prüfung (optional, kostenlos)

1. Registriere dich auf **sapling.ai**, öffne das Dashboard und dann **API Key**.
2. Trage den Schlüssel als Secret `SAPLING_API_KEY` ein (Schritt 4).

Der kostenlose Entwickler-Schlüssel reicht für viele Bewerbungen pro Tag.
Geprüft werden nur Freitext-Antworten mit mindestens 60 Zeichen.
Ohne Schlüssel laufen nur die eingebauten Merkmale (z. B. typische Chatbot-Sätze, „—“, Aufzählungen).

> **Wichtig:** Kein KI-Detektor ist zuverlässig.
> Das gilt besonders für kurze deutsche Texte und für jüngere Schreiber.
> Die Werte sind nur Hinweise. Lehne niemanden allein deswegen ab. Im Zweifel frag auf Discord nach.

## 7. Fahrer-Rolle automatisch vergeben (optional)

1. Öffne in deiner Discord-App den Punkt **Bot → Reset Token** und kopiere den Token. Trage ihn als Secret `DISCORD_BOT_TOKEN` ein.
2. Öffne **OAuth2 → URL Generator**. Hake `bot` und darunter **Manage Roles** an. Öffne den Link und lade den Bot auf den N-Bus-Server ein.
3. Ziehe in den Servereinstellungen die Bot-Rolle **über** die Fahrer-Rolle.
4. Trage die ID der Fahrer-Rolle als `DRIVER_ROLE_ID` ein.

Ab dann bekommt ein Bewerber die Rolle automatisch, wenn du auf „Annehmen“ klickst.

## 8. Seiten auf die Website

1. Öffne `bewerbung.html` und `bewerbung-admin.html`. Ersetze ganz oben bei `const API = "…"` die Adresse durch deine Worker-Adresse aus Schritt 2.
2. Lade beide Dateien in das Repo `nbusexpert` hoch (GitHub → Add file → Upload files → Commit).
3. Verlinke `bewerbung.html` auf deiner Seite, z. B. im Menü als „Fahrer werden“.
   Die Admin-Seite verlinkst du nicht öffentlich. Ohne Berechtigung kommt dort sowieso niemand rein.

## 9. Testen

1. Öffne `…/bewerbung.html` und melde dich mit Discord an.
2. Bestätige Roblox und beantworte ein paar Fragen. Versuche etwas einzufügen: Das muss blockiert werden.
3. Schließe den Tab für 2 Minuten und öffne ihn wieder. Die Restzeit darf in der Zeit nicht weitergelaufen sein.
4. Gib ab, öffne dann `…/bewerbung-admin.html` und melde dich an. Deine Bewerbung steht unter „Zu prüfen“.
5. Klicke unten auf **Löschen**, damit du dich selbst wieder bewerben kannst.

---

## Was wie geschützt ist

| Schutz | Wie |
|---|---|
| Nur Server-Mitglieder | Discord-Login prüft die Mitgliedschaft auf dem N-Bus-Server |
| Keine Doppelbewerbung | Jede Discord-ID und jeder Roblox-Account nur einmal (Datenbank-Sperre). Roblox wird über einen Code im Profil bestätigt. |
| Zweitaccounts | Hinweis bei neuen Accounts, bei Beitritt kurz vor der Bewerbung und bei gleichem Netzwerk |
| Zeit | Die Uhr läuft auf dem Server, nicht im Browser. Sie zählt nur, solange die Seite offen ist. Nach 60 Minuten wird automatisch abgegeben. |
| Einfügen/Kopieren | Wird im Browser gesperrt (Strg+V, Rechtsklick, Ziehen, Handy-Menü, große Texteinfügungen) |
| Wenn jemand die Sperre umgeht | Der Server misst, wie schnell der Text wächst. Text, der schneller kommt, als man tippen kann, wird rot markiert. |
| Abschreiben | Antworten werden mit allen anderen Bewerbungen verglichen |
| Antworten verraten | Fragen und Antwortreihenfolge sind zufällig. Die richtigen Antworten verlassen nie den Server. |
| Angriffe | Anfragen nur von deiner Website, Anmeldeschutz gegen gefälschte Logins, Begrenzung der Anfragen, Prüfung aller Eingaben, getrennte Admin- und Bewerber-Logins, Protokoll aller Admin-Aktionen |
| Datensparsam | Discord-Zugang wird sofort zurückgegeben, IP nur verschlüsselt, automatisches Löschen |

**Ehrlich gesagt:** Wer die Antworten von einer KI holt und Buchstabe für Buchstabe abtippt, ist technisch nicht aufzuhalten.
Das ist auch nicht schlimm, denn dann hat er es wenigstens selbst getippt.
Solche Fälle erkennt ihr am besten im Gespräch auf Discord oder an der KI-Prüfung.

## Fragen ändern

Die Fragen stehen ganz oben im Worker unter `const POOL = [...]`.

- `type: "text"` ist eine Freitextfrage, `min` ist die Mindestanzahl an Zeichen.
- `type: "mc"` ist eine Auswahlfrage. Bei `o` stehen die Antworten. `a: 0` heißt: Die **erste** Antwort ist richtig. Die Reihenfolge wird für jeden Bewerber gemischt.
- `trick: true` markiert eine Fangfrage in der Auswertung.
- Unter `PICK` stellst du ein, wie viele Fragen pro Kategorie gezogen werden.

Nach dem Ändern: Edit code → einfügen → Deploy.
