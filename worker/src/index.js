// N-Bus Auskunft – Worker
// POST /fahrplan  (Roblox, mit Token)  -> Fahrplan speichern
// POST /echtzeit  (Roblox, mit Token)  -> Echtzeit eines Spielservers übernehmen
// GET  /fahrplan  (Website)            -> gespeicherter Fahrplan
// GET  /echtzeit  (Website)            -> Echtzeit aller Spielserver zusammen
// GET  /prognose  (Website)            -> gelernte Fahr- und Haltezeiten je Linie/Route/Halt (aus vergangenen Fahrten) + Wetterfaktoren
// POST /manuell   (angemeldet)         -> manuelle Prognosen der Leitstelle { neu } | { loeschen: id } (aktive kommen mit /echtzeit)
// GET/POST /dienstplan (angemeldet)   -> Shiftplan: Dienste mit Fahrer und Bus, Busdatenbank, Fahrerliste
// GET  /  bzw. /datenzentrale          -> Infoseite: woher die automatischen Prognosen kommen (abgeschlossene Fahrten, Wetter)
// POST /strassen  (Roblox, mit Token)  -> Straßennetz aus dem Spiel (einmal pro Serverstart)
// GET  /strassen  (Website)            -> Straßennetz für die Livekarte
// GET  /meldungen (alle)               -> live eingetragene Störungen, Baustellen, Steigänderungen
// POST /meldungen (angemeldet)         -> { neu: {...} }, { aendern: id, meldung: {...} } oder { loeschen: id }
// GET  /wegpunkte (alle)               -> { wegpunkte: { Linie: { "VON>NACH": [[x, z], …] } } } Wegpunkte der Linienwege auf der Karte
// POST /wegpunkte (angemeldet)         -> { linie, wege: { "VON>NACH": [[x, z], …] } } ersetzt alle Wegpunkte dieser Linie
// POST /login/discord { token }      -> { token, name, rolle }  token = Admin-Anmeldung vom Bewerbungs-Worker (Discord, mode=intern),
//      wird über die Service-Bindung BEWERBUNG geprüft. Wer dort Admin ist (Discord-Rollen in ADMIN_ROLLEN), darf hier rein.
// POST /login     (alt, abgeschaltet)  -> Anmeldung mit Passwort gibt es nicht mehr
// POST /logout    (angemeldet)         -> Sitzung beenden
// GET  /nutzer    (Admin)              -> erlaubte Nutzernamen;  POST /nutzer { neu: name } oder { loeschen: name }
// POST /ping      (angemeldet)         -> Online-Status
// GET  /leitstelle (angemeldet)        -> alle Fahrzeuge mit Fahrer/Kurs/Stillstand, Sprechwünsche, wer online ist
// POST /sprechwunsch (Roblox, Token)   -> { liste: [...] } neue Sprechwünsche vom IVU-Knopf "Leitstelle"
//      (Art: "sprechwunsch" | "notruf" | "notruf_ende" = Fahrer hat den Notruf-Knopf wieder ausgeschaltet)
// GET  /sprechwunsch (Roblox, Token)   -> angenommene Sprechwünsche (für den Hinweis im IVU), danach als zugestellt markiert
// POST /sprechwunsch/annehmen|beenden (angemeldet) { id }
// POST /server/melden (Roblox, Token)  -> Spielserver meldet Spieler und Teams, Antwort: Betriebsart und wer fahren darf
// GET  /server    (angemeldet)         -> laufende Spielserver mit Spielern und Einstellungen, Dienstplan-Fahrer von heute
// POST /server    (angemeldet)         -> { id, plan } (Dienstplan zuweisen, schaltet auf Shift) | { id, modus } | { id, freigabe } | { id, spieler, darf: true|false|null } | { id, runter: true }
//                                         | { standard: modus, standardPlan } (für neue Server) | { fahrerTeam } (nur nötig, wenn es nicht erkannt wird)
// POST /sprechwunsch/rufen (angemeldet) { fahrzeug } -> Leitstelle funkt den Fahrer an (Art "ruf"); laufende Gespräche stehen
//      in der Antwort von /server/melden, die IVU zeigt dann den Lautsprecher
// Secrets in den Einstellungen des Workers: TOKEN (Roblox) und ADMIN (Hauptpasswort; fehlt es, gilt TOKEN)
// GET/POST /discord (Admin)           -> Verknüpfungen Fahrer (Roblox) / Disponent (Website-Name) -> Discord-ID
// POST /nachrichten (angemeldet)  { an: "alle" | "linie:31" | Wagen, text } -> Meldung in die Mailbox der IVU | { erledigt: id }
//      Ins Spiel über /server/melden: Antwort post = [{ id, fahrzeug, text, von, zeit }] bis zur Bestätigung;
//      das Spiel schickt post = true, postStand = [{ id, stand: "zugestellt" | "gelesen" }], postNeu = [{ id, fahrzeug, text }] (Meldung des Fahrers)
// GET  /busse      (offen, ohne Fahrernamen; angemeldet mit) -> Busdatenbank: füllt sich von selbst aus /echtzeit (Fahrten, Tage, km, Linien, Fahrer)
// POST /busse      { nr, typ, kennz, notiz, weg } | { loeschen: nr }
// GET  /shifts     (Fahrer und Admin)    -> freigegebene Dienstpläne; ?plan=id = ein Plan mit allen Fahrten
// POST /shifts     { plan, an }          -> für eine Shift an- oder abmelden
// POST /login/fahrer (Admin)            -> Sitzung mit Fahrer-Rechten für eine Stunde („Als Fahrer ansehen“)
// POST /shifts     { plan, dienste: [{ id, fahrer }] } (nur Admin) -> Fahrer einteilen, fahrer "" = Dienst wieder frei
// GET  /personal   (angemeldet)          -> Discord-Mitglieder mit Rollen und Roblox-Accounts (?neu=1 = frisch von Discord)
// Discord (optional, Secrets/Variablen): DISCORD_TOKEN (Token deines Bots), DISCORD_GUILD (Server-ID),
//   DISCORD_KANAL (ID des Sprachkanals "Leitstelle"), DISCORD_INFO (optional: ID eines Textkanals für Hinweise).
//   Beim Annehmen verschiebt der Worker den Fahrer (und den Disponenten) mit dem Bot-Token in den Leitstellen-Kanal,
//   beim Beenden zurück in seinen vorherigen Kanal. Der Bot braucht dafür das Recht "Mitglieder verschieben".
// GET  /inhalte (alle)                 -> { texte, bilder, news }: geänderte Texte, Fotos je Platz, Neuigkeiten
// POST /inhalte (angemeldet)           -> { texte: {schlüssel: text|null} } | { bilder: {platz: bildId|null} }
//                                         | { news: { neu: {...} } | { aendern: id, eintrag: {...} } | { loeschen: id } }
// POST /bild    (angemeldet, Rohdaten) -> Foto speichern (JPEG/PNG/WebP, max. 3 MB) -> { id }
// GET  /bild/<id> (alle)               -> Foto
// GET  /archiv  (angemeldet)           -> { tage: ["2026-12-21", …] } Betriebstage mit gespeicherter Echtzeit (neueste zuerst)
// GET  /archiv?tag=JJJJ-MM-TT (angem.) -> { tag, fahrten: { Umlauf: { Linie, Route, Fahrzeug, Fahrer, Ist, IstAn, Verspaetung, … } } }
// GET  /verlauf (alle)                 -> { tage } bzw. ?tag=JJJJ-MM-TT -> { tag, fahrten } wie /archiv, aber ohne Fahrerdaten
//      Betriebstag = Berliner Datum, Fahrten zwischen 0 und 3 Uhr zählen zum Vortag. Aufbewahrung ARCHIV_TAGE (0 = unbegrenzt).
// Schutz: nur freigegebene Nutzernamen, nach 5 Fehlversuchen 15 Minuten Sperre je Adresse, Anmeldung 30 Tage gültig

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const json = (daten, status = 200) =>
  new Response(typeof daten === "string" ? daten : JSON.stringify(daten), {
    status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

// ---------- Inhalte (Texte, Fotos, Neuigkeiten)
const BILD_MAX = 3 * 1024 * 1024, BILD_TEIL = 96 * 1024, BILD_TYPEN = ["image/jpeg", "image/png", "image/webp"];
const TEXT_MAX = 4000, NEWS_MAX = 60;
const textOk = (t, max) => typeof t === "string" ? t.replace(/\r\n?/g, "\n").slice(0, max) : "";

// ---------- Anmeldung
const SITZUNG_MS = 30 * 24 * 60 * 60 * 1000; // Anmeldung bleibt 30 Tage gültig
const SPERRE_MS = 15 * 60 * 1000, MAX_FEHLER = 5;
const gleich = (a, b) => { if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };
const nameOk = n => typeof n === "string" && /^[A-Za-z0-9ÄÖÜäöüß _.-]{2,30}$/.test(n.trim());

const GUELTIG_MS = 90 * 1000;          // laufende Fahrt ohne neue Meldung gilt danach als beendet
const AUFHEBEN_MS = 6 * 60 * 60 * 1000; // beendete Fahrten (mit ihren Ist-Zeiten) so lange aufheben
const ARCHIV_TAGE = 0;                     // Echtzeit vergangener Tage so viele Tage aufheben (0 = nie löschen)
const ARCHIV_SPEICHERN_MS = 60 * 1000;     // laufende Fahrten höchstens so oft ins Archiv schreiben (beendete sofort)
const tagFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
const LEITSTELLEN_BOT = "1580261433214636084"; // dieser Bot verschiebt in den Leitstellen-Kanal
const LEITSTELLEN_KANAL = "1579634805476430095"; // Sprachkanal „Leitstelle“ (gilt statt der Variable DISCORD_KANAL)
const betriebstag = t => tagFmt.format(new Date(t - 3 * 60 * 60 * 1000)); // 0–3 Uhr gehört zum Vortag

const busNr = x => { const n = String(x ?? "").trim().slice(0, 20); return n && n !== "nil" && n !== "undefined" ? n : ""; };
const lockKey = rollen => rollen.map(r => r.id).sort().join(",");
export class Speicher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.echtzeit = {}; // [Umlauf] = { ...Daten, server, empfangen }
    this.prognose = {}; // ["Linie|Route|Halt(|Band)"] = { r: Fahrzeit, rn, d: Haltezeit, dn } in Minuten
    this.fahrzeuge = {}; // [Fahrzeug] = { Linie, Route, Ziel, Front, Position, ..., server, empfangen, bewegtUm, bewegtPos }
    this.online = {};    // [Nutzername] = zuletzt gesehen (ms)
    this.wetter = null;  // { zustand, seit } aus dem Spiel (Attribut "Wetter")
    this.statistik = { fahrten: 0, abschnitte: 0, halte: 0, seit: null, zuletzt: null }; // gelernte Werte
    this.manuell = [];   // manuelle Prognosen der Leitstelle
    this.letzteMeldung = null;
    // Cloudflare legt den Speicher nach kurzer Ruhe schlafen: Stand aus dem Speicher zurückholen
    ctx.blockConcurrencyWhile(async () => {
      const d = await ctx.storage.get(["echtzeit", "letzteMeldung", "fahrzeuge", "prognose", "wetter", "statistik", "manuell"]);
      this.prognose = d.get("prognose") || {};
      this.wetter = d.get("wetter") || null;
      this.statistik = d.get("statistik") || this.statistik;
      this.manuell = d.get("manuell") || [];
      this.echtzeit = d.get("echtzeit") || {};
      this.fahrzeuge = d.get("fahrzeuge") || {};
      this.letzteMeldung = d.get("letzteMeldung") || null;
    });
  }

  // gültige Sitzung aus "Authorization: Bearer <token>"
  async sitzung(req) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token || token.length < 20) return null;
    const s = await this.ctx.storage.get("sitzung:" + token);
    if (!s || s.bis < Date.now()) return null;
    if (s.rolle !== "admin") return null; // Fahrer (nur lesen) kommen allein über fahrerSitzung() rein
    if (!s.discord) return null; // alte Passwort-Sitzungen gelten nicht mehr
    this.online[s.name] = Date.now();
    return { ...s, token };
  }
  // ===== Prognose: aus den Ist-Zeiten gefahrener Halte Fahrzeit (Abfahrt Halt i-1 -> Ankunft Halt i) und
  // Haltezeit (Ankunft -> Abfahrt am Halt i) je Linie/Route/Halt lernen, getrennt nach Tageszeit (3-Stunden-Band).
  // Werte in Minuten (mit Sekunden als Nachkommastellen). Halt-Index k wie auf der Website (0 = Starthaltestelle).
  // ===== Archiv: Echtzeit je Betriebstag und Fahrt ("archiv:<tag>:<umlauf>"), Liste der Tage unter "archivtage"
  archivMerken(u, e, fz, jetzt) {
    if (!e.archivTag) e.archivTag = betriebstag(jetzt);
    const k = "archiv:" + e.archivTag + ":" + u;
    const alt = (this.archivOffen ||= {})[k] || this.archivZuletzt?.[k] || {};
    const r = {
      Linie: e.Linie ?? alt.Linie, Route: e.Route ?? alt.Route, Fahrzeug: e.Fahrzeug ?? alt.Fahrzeug,
      Fahrer: fz?.Fahrer ?? alt.Fahrer, FahrerNr: fz?.FahrerNr ?? alt.FahrerNr, Dienst: fz?.Dienst ?? alt.Dienst, Kurs: fz?.Kurs ?? alt.Kurs,
      Ist: e.Ist ?? alt.Ist, IstAn: e.IstAn ?? alt.IstAn, Verspaetung: e.Verspaetung ?? alt.Verspaetung, VerspaetungSek: e.VerspaetungSek ?? alt.VerspaetungSek,
      Station: e.Station ?? alt.Station, beendet: !!e.beendet, Fertig: !!e.Fertig || !!alt.Fertig,
      Ersetzt: e.Ersetzt ?? alt.Ersetzt, erstes: alt.erstes || jetzt, letztes: jetzt,
    };
    for (const x of Object.keys(r)) if (r[x] === undefined) delete r[x];
    this.archivOffen[k] = r;
    if (r.beendet) this.archivSofort = true;
  }
  async archivSpeichern(jetzt, erzwingen) {
    const offen = this.archivOffen || {};
    if (!Object.keys(offen).length) return;
    if (!erzwingen && !this.archivSofort && jetzt - (this.archivZeit || 0) < ARCHIV_SPEICHERN_MS) return;
    this.archivOffen = {}; this.archivSofort = false; this.archivZeit = jetzt;
    this.archivZuletzt = { ...(this.archivZuletzt || {}), ...offen };
    const tage = new Set((await this.ctx.storage.get("archivtage")) || []);
    const neu = [...new Set(Object.keys(offen).map(k => k.split(":")[1]))].filter(t => !tage.has(t));
    await this.ctx.storage.put(offen);
    if (neu.length) {
      for (const t of neu) tage.add(t);
      const liste = [...tage].sort();
      const weg = ARCHIV_TAGE > 0 ? liste.splice(0, Math.max(0, liste.length - ARCHIV_TAGE)) : [];
      await this.ctx.storage.put("archivtage", liste);
      for (const t of weg) { const m = await this.ctx.storage.list({ prefix: "archiv:" + t + ":" }); if (m.size) await this.ctx.storage.delete([...m.keys()]); }
      // Zwischenspeicher auf heute begrenzen
      for (const k of Object.keys(this.archivZuletzt)) if (!liste.slice(-2).includes(k.split(":")[1])) delete this.archivZuletzt[k];
    }
  }
  async archiv(req, oeffentlich = false) {
    if (!oeffentlich && !(await this.sitzung(req))) return json({ fehler: "nicht angemeldet" }, 401);
    const tag = new URL(req.url).searchParams.get("tag");
    if (!tag) {
      const tage = new Set((await this.ctx.storage.get("archivtage")) || []);
      for (const k of Object.keys(this.archivOffen || {})) tage.add(k.split(":")[1]);
      return json({ tage: [...tage].sort().reverse(), aufbewahrung: ARCHIV_TAGE });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return json({ fehler: "tag im Format JJJJ-MM-TT" }, 400);
    const m = await this.ctx.storage.list({ prefix: "archiv:" + tag + ":" });
    const fahrten = {};
    for (const [k, v] of m) fahrten[k.split(":")[2]] = v;
    for (const [k, v] of Object.entries(this.archivOffen || {})) if (k.split(":")[1] === tag) fahrten[k.split(":")[2]] = v;
    if (oeffentlich) { // für Fahrgäste: nur, was /echtzeit am Tag selbst auch gezeigt hat, nie Fahrer oder Dienst
      const felder = ["Linie", "Route", "Fahrzeug", "Ist", "IstAn", "Verspaetung", "VerspaetungSek", "Station", "beendet", "Fertig"];
      const nur = o => Object.fromEntries(felder.filter(x => o[x] !== undefined).map(x => [x, o[x]]));
      for (const [u, v] of Object.entries(fahrten)) fahrten[u] = { ...nur(v), ...(v.Ersetzt && typeof v.Ersetzt === "object" ? { Ersetzt: { ...nur(v.Ersetzt), EntfallAb: v.Ersetzt.EntfallAb } } : {}) };
    }
    return json({ tag, fahrten });
  }

  lernen(e) {
    if (!e.Linie || !e.Route) return false;
    const ist = (l, i) => { if (l == null) return null; const v = Array.isArray(l) ? l[i - 1] : l[String(i)]; return typeof v === "number" ? v : null; };
    const d = (a, b) => { let x = a - b; if (x < -720) x += 1440; else if (x > 720) x -= 1440; return x; };
    let neu = false;
    const wetter = this.wetter && this.wetter.zustand ? String(this.wetter.zustand).toLowerCase() : null;
    const merk = (k, feld, wert, zeit) => {
      // Wetter: wie viel länger/kürzer als sonst (Verhältnis zur gelernten Fahrzeit dieses Abschnitts)
      const basis = this.prognose[`${e.Linie}|${e.Route}|${k}`];
      if (feld === "r" && wetter && basis && basis.rn >= 3 && basis.r > 0.2) {
        const w = this.prognose["wetter|" + wetter] || (this.prognose["wetter|" + wetter] = { f: 1, n: 0 });
        const q = Math.max(0.5, Math.min(2.5, wert / basis.r));
        w.f = w.n === 0 ? q : w.f + (q - w.f) * (w.n < 20 ? 1 / (w.n + 1) : 0.05);
        w.f = Math.round(w.f * 1000) / 1000; w.n = Math.min(w.n + 1, 9999);
      }
      this.statistik[feld === "r" ? "abschnitte" : "halte"]++;
      this.statistik.zuletzt = Date.now(); this.statistik.seit ??= Date.now();
      for (const sch of [`${e.Linie}|${e.Route}|${k}`, `${e.Linie}|${e.Route}|${k}|${Math.floor((((zeit % 1440) + 1440) % 1440) / 180)}`]) {
        const s = this.prognose[sch] || (this.prognose[sch] = {});
        const n = s[feld + "n"] || 0;
        // erst Mittelwert, ab 8 Fahrten gleitend (neuere Fahrten zählen mehr)
        s[feld] = n === 0 ? wert : s[feld] + (wert - s[feld]) * (n < 8 ? 1 / (n + 1) : 0.15);
        s[feld] = Math.round(s[feld] * 6000) / 6000;
        s[feld + "n"] = Math.min(n + 1, 999);
      }
      neu = true;
    };
    if (e.Fertig && !e.gelernt.fertig) { e.gelernt.fertig = 1; this.statistik.fahrten++; neu = true; }
    const bis = Math.max(+e.Station || 0, e.Fertig ? 999 : 0);
    for (let i = 1; i <= Math.min(bis + 1, 200); i++) {
      const an = ist(e.IstAn, i), ab = ist(e.Ist, i), abVor = ist(e.Ist, i - 1);
      if (an != null && abVor != null && !e.gelernt["r" + i]) {
        const lauf = d(an, abVor);
        if (lauf >= 0 && lauf <= 60) merk(i - 1, "r", lauf, an);
        e.gelernt["r" + i] = 1;
      }
      if (an != null && ab != null && !e.gelernt["d" + i]) {
        const halt = d(ab, an);
        if (halt >= 0 && halt <= 10) merk(i - 1, "d", halt, an); // längere Standzeiten (Pause) nicht lernen
        e.gelernt["d" + i] = 1;
      }
    }
    return neu;
  }
  // ===== manuelle Prognosen (Leitstelle): Linie, Fahrten (leer = alle), Abschnitt ab/bis Halt, +Minuten oder Verspätung mindestens
  manuellAktiv() {
    const jetzt = Date.now();
    return this.manuell.filter(m => m.ende > jetzt);
  }
  // Wegpunkte der Linienwege: legt fest, über welche Straßen eine Linie zwischen zwei Halten gezeichnet wird
  async wegpunkte(req) {
    const alle = (await this.ctx.storage.get("wegpunkte")) || {};
    if (req.method !== "POST") return json({ wegpunkte: alle });
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const d = await req.json().catch(() => ({})), linie = String(d?.linie ?? "");
    if (!/^[\w .\/-]{1,20}$/.test(linie) || linie === "__proto__" || !d.wege || typeof d.wege !== "object") return json({ fehler: "Linie oder Wege fehlen" }, 400);
    const neu = {};
    for (const [k, pkt] of Object.entries(d.wege).slice(0, 300)) {
      if (!/^\w{1,20}>\w{1,20}$/.test(k) || !Array.isArray(pkt)) continue;
      const ok = pkt.slice(0, 20).filter(q => Array.isArray(q) && q.length === 2 && q.every(v => Number.isFinite(v) && Math.abs(v) < 1e6)).map(q => q.map(Math.round));
      if (ok.length) neu[k] = ok;
    }
    if (Object.keys(neu).length) alle[linie] = neu; else delete alle[linie];
    if (Object.keys(alle).length > 200 || JSON.stringify(alle).length > 100000) return json({ fehler: "zu viele Wegpunkte" }, 400);
    await this.ctx.storage.put("wegpunkte", alle);
    return json({ ok: true, wegpunkte: alle });
  }
  async manuellPost(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    if (req.method !== "POST") return json({ manuell: this.manuellAktiv() });
    const d = await req.json().catch(() => ({}));
    const jetzt = Date.now();
    this.manuell = this.manuell.filter(m => m.ende > jetzt - 3600 * 1000);
    if (d.loeschen) this.manuell = this.manuell.filter(m => m.id !== String(d.loeschen));
    else if (d.neu) {
      const n = d.neu, min = Math.round(+n.min * 10) / 10;
      if (!n.linie) return json({ fehler: "Linie fehlt" }, 400);
      if (!(min >= -30 && min <= 240) || !min) return json({ fehler: "Minuten zwischen -30 und 240" }, 400);
      const ende = +n.ende || jetzt + 2 * 3600 * 1000;
      if (ende <= jetzt || ende > jetzt + 48 * 3600 * 1000) return json({ fehler: "Gültig bis: höchstens 48 Stunden" }, 400);
      this.manuell.push({
        id: crypto.randomUUID().slice(0, 8), linie: String(n.linie), fahrten: (Array.isArray(n.fahrten) ? n.fahrten : []).map(String).slice(0, 200),
        ab: String(n.ab || ""), bis: String(n.bis || ""), art: n.art === "fest" ? "fest" : "plus", min,
        grund: String(n.grund || "").slice(0, 120), ende, autor: s.name, zeit: jetzt,
      });
    } else return json({ fehler: "neu oder loeschen fehlt" }, 400);
    await this.ctx.storage.put("manuell", this.manuell);
    return json({ ok: true, manuell: this.manuellAktiv() });
  }
  // ===== Dienstpläne: beliebig viele mit Namen (Speicher "plan:<id>"), Busdatenbank, zusätzliche Fahrer ("dienstplan")
  // ===== Busdatenbank: jeder Wagen, der sich meldet, legt sich selbst an ("bus:<Wagennummer>")
  async busseLesen() {
    if (this.busse) return this.busse;
    return this.busLaden ||= (async () => {
      const m = new Map([...(await this.ctx.storage.list({ prefix: "bus:" })).values()].map(b => [b.nr, b]));
      if (!(await this.ctx.storage.get("busseFertig"))) await this.busseAnlegen(m);
      const komma = (await this.ctx.storage.get("kmKomma")) || 0;
      if (komma < 2) { // einmalig: Stände von vor dem 28.12.2026 abends; das Spiel zählt Meter (21172 = 21,17 km)
        const alt = [...m.values()].filter(b => b.stand > 0);
        for (const b of alt) b.stand = Math.round(b.stand / (komma ? 10 : 1000) * 100) / 100;
        await this.busseSpeichern(alt); await this.ctx.storage.put("kmKomma", 2);
      }
      return this.busse = m;
    })().finally(() => { this.busLaden = null; });
  }
  busNeu(nr) { return { nr, typ: "", kennz: "", notiz: "", weg: false, erst: null, letzt: null, tag: "", tage: 0, fahrten: 0, km: 0, min: 0, linien: {}, fahrer: {}, letzte: [] }; }
  busFahrt(b, u, tag, e, fahrer, kurs, zeit) {
    b.fahrten++;
    if (e.Linie != null) b.linien[e.Linie] = (b.linien[e.Linie] || 0) + 1;
    if (fahrer) b.fahrer[fahrer] = (b.fahrer[fahrer] || 0) + 1;
    b.letzte.unshift({ u, tag, linie: e.Linie ?? null, kurs: kurs ?? null, fahrer: fahrer ?? null, zeit });
    b.letzte.length = Math.min(b.letzte.length, 12);
  }
  // einmalig: Handliste der Dienstplanung und alle archivierten Tage übernehmen
  async busseAnlegen(m) {
    m.clear();
    const hol = nr => m.get(nr) || m.set(nr, this.busNeu(nr)).get(nr);
    for (const x of (await this.dienstStamm()).busse || []) hol(x.nr).typ = x.typ || "";
    for (const tag of ((await this.ctx.storage.get("archivtage")) || []).sort()) {
      const alle = [...(await this.ctx.storage.list({ prefix: "archiv:" + tag + ":" }))].sort((a, b) => (a[1].erstes || 0) - (b[1].erstes || 0));
      for (const [k, v] of alle) for (const e of [v.Ersetzt && typeof v.Ersetzt === "object" ? { Linie: v.Linie, ...v.Ersetzt, Station: 1 } : null, v]) {
        const nr = busNr(e?.Fahrzeug); if (!nr) continue;
        const b = hol(nr), von = v.erstes || Date.parse(tag), bis = v.letztes || von;
        b.erst = Math.min(b.erst || von, von); b.letzt = Math.max(b.letzt || 0, bis);
        if (b.tag !== tag) { b.tag = tag; b.tage++; }
        if (!(e.Station >= 1)) continue;
        this.busFahrt(b, k.split(":")[2], tag, e, e.Fahrer, e.Kurs, von);
        if (e === v) b.min += Math.min(180, Math.max(0, (bis - von) / 60000));
      }
    }
    for (const e of Object.values(this.echtzeit)) if (e.Station >= 1) e.gezaehlt = true; // läuft gerade und steht schon im Archiv
    await this.busseSpeichern([...m.values()]);
    await this.ctx.storage.put("busseFertig", Date.now());
  }
  async busseSpeichern(liste) {
    for (let i = 0; i < liste.length; i += 100) await this.ctx.storage.put(Object.fromEntries(liste.slice(i, i + 100).map(b => ["bus:" + b.nr, b])));
  }
  // bei jeder Meldung aus dem Spiel; vorher = Stand der Wagen vor dieser Meldung
  async busseMerken(d, vorher, neueFahrten, jetzt) {
    const m = await this.busseLesen(), offen = new Set(), tag = betriebstag(jetzt);
    for (const [n, f] of Object.entries(d.fahrzeuge || {})) {
      const nr = busNr(n); if (!nr || !f) continue;
      let b = m.get(nr);
      if (!b) { if (m.size >= 1000) continue; m.set(nr, b = this.busNeu(nr)); offen.add(b); }
      if (!b.erst) b.erst = jetzt;
      if (b.tag !== tag) { b.tag = tag; b.tage++; offen.add(b); }
      const typ = f.Typ ?? f.Modell; if (!b.typ && typeof typ === "string") b.typ = typ.slice(0, 40);
      const dt = jetzt - (vorher[n]?.empfangen || 0), v = Number(f.Geschwindigkeit);
      if (dt > 0 && dt < 40000) { b.min += dt / 60000; if (v > 0 && v < 150) b.km += v * dt / 3600000; }
      b.letzt = jetzt;
      if (jetzt - (this.busZeit ||= {})[nr] < 60000) continue;
      this.busZeit[nr] = jetzt; offen.add(b);
    }
    for (const [u, e] of neueFahrten) {
      const b = m.get(busNr(e.Fahrzeug)); if (!b) continue;
      const f = (d.fahrzeuge || {})[e.Fahrzeug] || {};
      this.busFahrt(b, u, e.archivTag || tag, e, f.Fahrer, f.Kurs, jetzt); offen.add(b);
    }
    if (offen.size) await this.busseSpeichern([...offen]);
  }
  // Kilometerstand aus dem Spiel: km = { [Wagennummer]: Kilometer }, kommt alle 5 Sekunden über /server/melden
  // Bustyp aus den Attributen des Busses: typen = { [Wagennummer]: Typ }. Von Hand eingetragene Typen bleiben stehen
  async busseTypen(typen) {
    if (!typen || typeof typen !== "object" || Array.isArray(typen)) return;
    const m = await this.busseLesen(), offen = [];
    for (const [n, t] of Object.entries(typen).slice(0, 200)) {
      const nr = busNr(n), typ = typeof t === "string" ? t.trim().slice(0, 40) : ""; if (!nr || !typ) continue;
      let b = m.get(nr);
      if (!b) { if (m.size >= 1000) continue; m.set(nr, b = this.busNeu(nr)); }
      if (b.typ && (b.typ !== b.typSpiel || b.typ === typ)) { if (b.typSpiel === undefined && b.typ === typ) { b.typSpiel = typ; offen.push(b); } continue; }
      b.typ = b.typSpiel = typ; offen.push(b);
    }
    if (offen.length) await this.busseSpeichern(offen);
  }
  async busseKm(km, server, jetzt, teiler) {
    if (!km || typeof km !== "object" || Array.isArray(km)) return;
    const m = await this.busseLesen(), offen = []; this.kmVon ||= {};
    for (const [n, v0] of Object.entries(km).slice(0, 200)) {
      const nr = busNr(n), v = Math.round(Number(v0) / teiler * 100) / 100; if (!nr || typeof v0 !== "number" || !(v >= 0 && v < 1e8)) continue;
      let b = m.get(nr);
      if (!b) { if (m.size >= 1000) continue; m.set(nr, b = this.busNeu(nr)); }
      if (v === 0 && b.stand > 0) continue; // Stand im Spiel noch nicht geladen
      const alt = this.kmVon[nr]; // derselbe Wagen auf zwei Servern: der höhere Stand gilt
      if (alt && alt.server !== server && jetzt - alt.zeit < 60000 && v < b.stand) continue;
      const k = this.kmVon[nr] = { server, zeit: jetzt, sicher: alt?.sicher ?? 0, wert: alt ? alt.wert : b.stand };
      if (b.stand !== v) { b.stand = v; b.standUm = jetzt; }
      if (k.wert !== v && jetzt - k.sicher >= 30000) { k.sicher = jetzt; k.wert = v; offen.push(b); }
    }
    if (offen.length) await this.busseSpeichern(offen);
  }
  async bussePost(req) {
    // Lesen darf jeder (API-Link im Browser), nur ohne Fahrernamen – wie bei /echtzeit. Ändern nur angemeldet
    const offen = req.method === "GET" && !req.headers.get("Authorization");
    if (!offen && !(await this.sitzung(req))) return json({ fehler: "nicht angemeldet" }, 401);
    const m = await this.busseLesen(), jetzt = Date.now();
    if (req.method === "POST") {
      const d = await req.json().catch(() => ({}));
      if (d.loeschen != null) {
        const nr = busNr(d.loeschen); m.delete(nr); await this.ctx.storage.delete("bus:" + nr);
      } else {
        const nr = busNr(d.nr); if (!nr) return json({ fehler: "Wagennummer fehlt" }, 400);
        if (d.neu && m.has(nr)) return json({ fehler: `Wagen ${nr} gibt es schon` }, 409);
        const b = m.get(nr) || this.busNeu(nr), t = (x, n) => String(x).trim().slice(0, n);
        if (d.typ != null) b.typ = t(d.typ, 40);
        if (d.kennz != null) b.kennz = t(d.kennz, 16);
        if (d.notiz != null) b.notiz = t(d.notiz, 300);
        if (d.weg != null) b.weg = d.weg === true;
        m.set(nr, b); await this.busseSpeichern([b]);
      }
    }
    const antwort = { busse: [...m.values()].map(b => {
      const f = Object.hasOwn(this.fahrzeuge, b.nr) ? this.fahrzeuge[b.nr] : null;
      return { ...b, km: Math.round(b.km), min: Math.round(b.min), jetzt: f && jetzt - f.empfangen < GUELTIG_MS ? { linie: f.Linie ?? null, kurs: f.Kurs ?? null, fahrer: f.Fahrer ?? null } : null };
    }).sort((a, b) => a.nr.localeCompare(b.nr, "de", { numeric: true })) };
    if (!offen) return json(antwort);
    antwort.busse = antwort.busse.map(({ fahrer, typSpiel, ...b }) => ({ ...b, letzte: b.letzte.map(({ fahrer, ...x }) => x), jetzt: b.jetzt && { linie: b.jetzt.linie, kurs: b.jetzt.kurs } }));
    return new Response(JSON.stringify(antwort, null, 2), { headers: json({}).headers });
  }
  async dienstStamm() {
    const d0 = (await this.ctx.storage.get("dienstplan")) || { busse: [], fahrer: [] };
    if (d0.plaene) { // früher: ein Plan je Datum, alle in einem Eintrag
      for (const [datum, p] of Object.entries(d0.plaene)) await this.ctx.storage.put("plan:" + datum, { ...p, id: datum, datum, name: p.name || "" });
      delete d0.plaene; await this.ctx.storage.put("dienstplan", d0);
    }
    return d0;
  }
  // Kurzfassungen aller Pläne im Arbeitsspeicher, weil jeder Spielserver alle 5 Sekunden fragt
  async plaeneAlle() {
    if (!this.planListe) { await this.dienstStamm(); this.planListe = new Map([...(await this.ctx.storage.list({ prefix: "plan:" })).values()].map(p => [p.id, this.planKurz(p)])); }
    return [...this.planListe.values()];
  }
  planKurz(p) {
    return { id: p.id, name: p.name || "", datum: p.datum, shift: !!p.opt?.shift, ab: p.opt?.von ?? null, bis: p.opt?.bis ?? null, von: p.von, gespeichert: p.gespeichert, oeff: p.oeffentlich === true,
      dienste: (p.dienste || []).map(d => ({ id: d.id, fahrer: String(d.fahrer || "").trim(), ab: d.ab || "", bis: d.bis || "", kurse: d.kurse || "" })) };
  }
  async dienstplan(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const d0 = await this.dienstStamm(), OK = /^[\w-]{4,40}$/;
    let id = new URL(req.url).searchParams.get("plan");
    if (req.method === "POST") {
      const d = await req.json().catch(() => ({})), cfg = await this.serverDaten();
      const benutzt = x => cfg.standardPlan === x || Object.entries(cfg.server).some(([k, v]) => v.modus === "shift" && v.plan === x && (this.server || {})[k]);
      if (d.plan) {
        const p = d.plan, datum = String(p.datum || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return json({ fehler: "Datum fehlt" }, 400);
        if (JSON.stringify(p).length > 400000) return json({ fehler: "Plan zu groß" }, 413);
        const alt = OK.test(p.id || "") ? await this.ctx.storage.get("plan:" + p.id) : null;
        id = alt ? p.id : crypto.randomUUID().slice(0, 8);
        await this.plaeneAlle();
        const neu = { ...p, id, datum, name: String(p.name || "").trim().slice(0, 60), gespeichert: Date.now(), von: s.name, oeffentlich: alt?.oeffentlich === true };
        await this.ctx.storage.put("plan:" + id, neu); this.planListe.set(id, this.planKurz(neu));
        // die 60 zuletzt gespeicherten Pläne aufheben, zugewiesene immer
        for (const x of (await this.plaeneAlle()).sort((a, b) => b.gespeichert - a.gespeichert).slice(60)) if (!benutzt(x.id)) { await this.ctx.storage.delete("plan:" + x.id); await this.ctx.storage.delete("meld:" + x.id); this.planListe.delete(x.id); }
      }
      if (d.loeschen) {
        const x = String(d.loeschen);
        if (benutzt(x)) return json({ fehler: "Der Plan ist gerade einem Server zugewiesen. Weise dort zuerst einen anderen zu." }, 409);
        await this.plaeneAlle(); await this.ctx.storage.delete("plan:" + x); await this.ctx.storage.delete("meld:" + x); this.planListe.delete(x);
      }
      if (d.freigabe != null) { // für Fahrer sichtbar machen oder verstecken
        id = String(d.freigabe); const p = OK.test(id) ? await this.ctx.storage.get("plan:" + id) : null;
        if (!p) return json({ fehler: "Diesen Plan gibt es nicht mehr" }, 404);
        p.oeffentlich = d.wert === true; await this.plaeneAlle();
        await this.ctx.storage.put("plan:" + id, p); this.planListe.set(id, this.planKurz(p));
      }
      if (Array.isArray(d.fahrer)) d0.fahrer = d.fahrer.slice(0, 300).map(x => String(x).slice(0, 40)).filter(Boolean);
      if (d.fahrer) await this.ctx.storage.put("dienstplan", d0);
    }
    const discord = await this.discordListe(), plan = id && OK.test(id) ? await this.ctx.storage.get("plan:" + id) : null;
    const liste = (await this.plaeneAlle()).sort((a, b) => b.datum.localeCompare(a.datum) || (b.ab ?? 0) - (a.ab ?? 0) || b.gespeichert - a.gespeichert);
    const busse = [...(await this.busseLesen()).values()].filter(b => !b.weg).map(b => ({ nr: b.nr, typ: b.typ })).sort((a, b) => a.nr.localeCompare(b.nr, "de", { numeric: true }));
    return json({ busse, fahrer: d0.fahrer || [], liste, plan: plan || null, meldungen: plan ? Object.values((await this.ctx.storage.get("meld:" + id)) || {}).sort((a, b) => a.zeit - b.zeit) : null, discordFahrer: Object.keys(discord.fahrer || {}) });
  }
  // ===== Infoseite: woher die Prognosen kommen
  infoSeite() {
    const jetzt = Date.now(), st = this.statistik;
    const e = (t) => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const zeit = ms => ms ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "medium" }).format(new Date(ms)) : "–";
    const vor = ms => { if (!ms) return "–"; const s = Math.round((jetzt - ms) / 1000); return s < 60 ? `vor ${s} s` : s < 3600 ? `vor ${Math.round(s / 60)} min` : `vor ${Math.round(s / 3600)} h`; };
    const laufend = Object.values(this.echtzeit).filter(x => !x.beendet && jetzt - x.empfangen < GUELTIG_MS);
    const server = new Set(laufend.map(x => x.server)).size;
    const abschn = Object.keys(this.prognose).filter(k => !k.startsWith("wetter|") && k.split("|").length === 3);
    const linien = new Set(abschn.map(k => k.split("|")[0]));
    const wetter = Object.entries(this.prognose).filter(([k]) => k.startsWith("wetter|")).map(([k, v]) => [k.slice(7), v]).sort((a, b) => b[1].n - a[1].n);
    const man = this.manuellAktiv();
    const pz = f => { const p = Math.round((f - 1) * 100); return p === 0 ? "wie sonst" : (p > 0 ? `+${p} %` : `${p} %`) + " Fahrzeit"; };
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>N-Bus Datenzentrale</title><style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#07090d);--ink:light-dark(#0b0e14,#eef1f6);--mut:light-dark(#5b6472,#8c96a6);--line:light-dark(#e4e7ec,#1b2029);--panel:light-dark(#f5f6f8,#0e1218);--acc:#ff1950;--gruen:light-dark(#0a8a3a,#3ddc84)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:920px;margin:0 auto;padding:32px max(4vw,16px) 64px}h1{font-size:clamp(30px,6vw,48px);margin:0 0 6px;line-height:1.05}h2{font-size:20px;margin:36px 0 12px}
.sub{color:var(--mut);margin:0 0 24px}.mark{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:8px;background:var(--acc);color:#fff;font-weight:700;margin-right:10px;vertical-align:4px;font-size:15px}
.kacheln{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}.k{border:1px solid var(--line);border-radius:14px;padding:14px 16px;background:var(--panel)}
.k b{display:block;font-size:28px;line-height:1.1}.k span{color:var(--mut);font-size:14px}
.quelle{border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin-bottom:12px}.quelle h3{margin:0 0 4px;font-size:17px}.quelle p{margin:0;color:var(--mut)}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:500;font-size:13px}
.punkt{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--gruen);margin-right:6px}.aus{background:var(--mut)}
code{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:1px 6px;font-size:14px}a{color:inherit}
</style></head><body><main>
<h1><span class="mark">N</span>N-Bus Datenzentrale</h1>
<p class="sub">Schnittstelle der <a href="https://spottingmg.github.io/nbusexpert/">N-Bus Auskunft</a>: Echtzeit aus dem Spiel und woher die automatischen Prognosen kommen. Stand ${e(zeit(jetzt))}.</p>
<div class="kacheln">
<div class="k"><b><span class="punkt${laufend.length ? "" : " aus"}"></span>${laufend.length}</b><span>Fahrten gerade live${server ? ` · ${server} Spielserver` : ""}</span></div>
<div class="k"><b>${st.fahrten}</b><span>abgeschlossene Fahrten ausgewertet</span></div>
<div class="k"><b>${st.abschnitte}</b><span>gemessene Fahrzeiten (Halt → Halt)</span></div>
<div class="k"><b>${st.halte}</b><span>gemessene Haltezeiten</span></div>
<div class="k"><b>${abschn.length}</b><span>gelernte Abschnitte auf ${linien.size} Linie(n)</span></div>
<div class="k"><b>${e(this.wetter ? this.wetter.zustand : "–")}</b><span>Wetter im Spiel${this.wetter ? " seit " + e(vor(this.wetter.seit).replace("vor ", "")) : " (nicht gemeldet)"}</span></div>
</div>
<h2>Woher die automatischen Prognosen kommen</h2>
<div class="quelle"><h3>1. Abgeschlossene und laufende Fahrten</h3><p>Jeder Bus meldet beim Öffnen der Türen die Ankunft und beim Verlassen des Halts die Abfahrt, sekundengenau. Daraus lernt die Datenzentrale je Linie, Route und Halt die echte Fahrzeit zum nächsten Halt und die Haltezeit, getrennt nach Tageszeit (3-Stunden-Fenster). Erst zählt der Mittelwert, ab 8 Fahrten gleitend, sodass neuere Fahrten mehr zählen. Standzeiten über 10 Minuten (Pausen) werden nicht gelernt. Die automatische Prognose weicht höchstens 3 Minuten von der gemessenen Fahrplanlage des Busses ab. Größere Abweichungen kann nur die Leitstelle vorgeben. Zuletzt gelernt: ${e(zeit(st.zuletzt))}.</p></div>
<div class="quelle"><h3>2. Wetterlage</h3><p>Meldet das Spiel ein Wetter (Attribut <code>Wetter</code>), merkt sich die Datenzentrale, wie viel länger oder kürzer die Fahrten bei diesem Wetter dauern als sonst. Bei gleichem Wetter rechnet die Prognose die Fahrzeiten mit diesem Faktor.</p>
${wetter.length ? `<table><tr><th>Wetter</th><th>Wirkung</th><th>Messungen</th></tr>${wetter.map(([w, v]) => `<tr><td>${this.wetter && this.wetter.zustand.toLowerCase() === w ? '<span class="punkt"></span>' : ""}${e(w)}</td><td>${pz(v.f)}</td><td>${v.n}</td></tr>`).join("")}</table>` : `<p style="margin-top:8px">Noch keine Messungen mit Wetter.</p>`}</div>
<div class="quelle"><h3>3. Fahrplanlage des Fahrzeugs</h3><p>Für den nächsten Halt fließt die sekundengenaue Fahrplanlage aus dem IVU des Busses ein (gefahrene Strecke gegen Fahrplan). Abfahrten werden nie früher als geplant prognostiziert.</p></div>
<div class="quelle"><h3>4. Manuelle Prognosen der Leitstelle</h3><p>Disponenten können für einzelne Fahrten und Abschnitte eigene Prognosen eintragen, zum Beispiel bei Stau oder Sperrungen. Sie gehen den automatischen Werten vor.</p>
${man.length ? `<table><tr><th>Linie</th><th>Prognose</th><th>Grund</th><th>bis</th></tr>${man.map(m => `<tr><td>${e(m.linie)}${m.fahrten.length ? ` (${m.fahrten.length} Fahrt${m.fahrten.length > 1 ? "en" : ""})` : ""}</td><td>${m.art === "fest" ? `Verspätung mind. ${m.min} Min` : `${m.min > 0 ? "+" : ""}${m.min} Min`}</td><td>${e(m.grund || "–")}</td><td>${e(zeit(m.ende))}</td></tr>`).join("")}</table>` : `<p style="margin-top:8px">Gerade keine aktiv.</p>`}</div>
<h2>Schnittstelle</h2>
<table><tr><th>Weg</th><th>Inhalt</th></tr>
<tr><td><code>/fahrplan</code></td><td>Linien, Fahrten, Haltestellen und Meldungen aus dem Spiel</td></tr>
<tr><td><code>/echtzeit</code></td><td>laufende Fahrten mit Ist-Zeiten, Fahrzeuge, manuelle Prognosen</td></tr>
<tr><td><code>/prognose</code></td><td>gelernte Fahr- und Haltezeiten, Wetterfaktoren</td></tr>
<tr><td><code>/meldungen</code></td><td>Störungen, Baustellen und Steigänderungen von der Website</td></tr>
</table>
<p class="sub" style="margin-top:20px">Letzte Meldung aus dem Spiel: ${e(vor(this.letzteMeldung))}.</p>
</main></body></html>`;
    return new Response(html, { headers: { ...CORS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  // ===== Spielserver: Liste, Betriebsart (normal/training/shift), Fahrfreigabe, Herunterfahren
  // Einstellungen liegen im Speicher ("server"), die Liste der laufenden Server kommt alle 5 Sekunden neu aus dem Spiel
  async serverDaten() {
    return this.serverCfg ||= { standard: "normal", fahrerTeam: "", server: {}, ...((await this.ctx.storage.get("server")) || {}) };
  }
  // Im Spiel gibt es nur das Team der Fahrer, alle anderen sind ohne Team. Es wird selbst erkannt (Name mit "Fahrer", sonst das einzige Team)
  fahrerTeam(cfg, teams) {
    if (cfg.fahrerTeam && teams.includes(cfg.fahrerTeam)) return cfg.fahrerTeam;
    return teams.find(t => t.toLowerCase() === "fahrer") || teams.find(t => /fahrer/i.test(t)) || (teams.length === 1 ? teams[0] : "");
  }
  // Wer fährt laut Dienstplan? Der dem Server zugewiesene Plan, ohne Zuweisung alle Pläne des laufenden Betriebstags
  async schichtFahrer(planId) {
    const datum = betriebstag(Date.now()), alle = await this.plaeneAlle(), zug = (planId && alle.find(p => p.id === planId)) || null;
    const plaene = zug ? [zug] : alle.filter(p => p.datum === datum), dienste = plaene.flatMap(p => p.dienste);
    return { datum, zugewiesen: !!zug, plan: plaene.length > 0, id: zug?.id || "", name: plaene.map(p => p.name).filter(Boolean).join(", "), planDatum: zug?.datum || datum, dienste, fahrer: [...new Set(dienste.map(d => d.fahrer).filter(Boolean))] };
  }
  // Roblox-Namen (klein) und UserIds, die laut Plan fahren. Verknüpfte Accounts derselben Discord-Person zählen mit
  async schichtNamen(fahrer) {
    const L = (await this.discordListe()).fahrer || {}, je = new Map(), aus = new Set();
    for (const [k, v] of Object.entries(L)) (je.get(v) || je.set(v, []).get(v)).push(k.toLowerCase());
    for (const f of fahrer) { const k = f.toLowerCase(); aus.add(k); for (const x of je.get(L[k] ?? L[f]) || []) aus.add(x); }
    return aus;
  }
  async serverMelden(req) {
    if (!this.env.TOKEN || req.headers.get("Authorization") !== "Bearer " + this.env.TOKEN) return json({ fehler: "falsches Token" }, 401);
    if (req.method !== "POST") return json({ fehler: "Methode nicht erlaubt" }, 405);
    const d = await req.json().catch(() => ({})), id = String(d.server || ""), jetzt = Date.now();
    if (!/^[\w-]{8,80}$/.test(id)) return json({ fehler: "server fehlt" }, 400);
    const cfg = await this.serverDaten(), live = (this.server ||= {});
    if (d.ende) {
      delete live[id];
      if (cfg.server[id]) { delete cfg.server[id]; await this.ctx.storage.put("server", cfg); }
      return json({ ok: true });
    }
    try { await this.busseTypen(d.typen); await this.busseKm(d.km, id, jetzt, ({ km: 10, kilometer: 1 })[d.kmEinheit] || 1000); // Script vom 28.12.2026 mittags: Meter / 100 als "km", davor Meter
      } catch (e) { console.log("Busdaten:", e.message); }
    const text = (x, n) => String(x ?? "").slice(0, n);
    live[id] = {
      start: +d.start || 0, max: +d.max || 0, version: +d.version || 0, studio: d.studio === true, funk: d.funk === true, post: d.post === true, lock: d.lock === true, empfangen: jetzt,
      teams: (Array.isArray(d.teams) ? d.teams : []).slice(0, 60).map(t => text(t, 60)),
      spieler: (Array.isArray(d.spieler) ? d.spieler : []).slice(0, 200).map(p => ({ id: text(p.id, 20), name: text(p.name, 40), anzeige: text(p.anzeige, 40), team: text(p.team, 60), darf: typeof p.darf === "boolean" ? p.darf : null })),
    };
    if (!cfg.server[id]) {
      cfg.server[id] = { modus: cfg.standard, plan: cfg.standard === "shift" ? cfg.standardPlan || "" : "", freigabe: false, einzeln: {}, rollen: cfg.standardRollen || [], zeit: jetzt };
      // abgestürzte Server ohne Abmeldung aufräumen
      for (const [k, v] of Object.entries(cfg.server)) if (!(live[k] && jetzt - live[k].empfangen < GUELTIG_MS) && jetzt - v.zeit > 48 * 3600 * 1000) delete cfg.server[k];
      await this.ctx.storage.put("server", cfg);
    }
    const c = cfg.server[id], a = { modus: c.modus, freigabe: c.freigabe, einzeln: c.einzeln, fahrerTeam: this.fahrerTeam(cfg, live[id].teams), warteTeam: "", runter: !!c.runter };
    if (c.modus === "shift") {
      const wer = await this.schichtNamen((await this.schichtFahrer(c.plan)).fahrer);
      for (const p of live[id].spieler) if (wer.has(p.id)) wer.add(p.name.toLowerCase()); // im Plan oder in Discord steht die UserId
      a.namen = Object.fromEntries([...wer].map(n => [n, true]));
    }
    if (c.rollen?.length) {
      const ids = await this.lockListe(c.rollen);
      a.lock = { rollen: c.rollen.map(r => r.name).join(", "), ...(ids ? { ids: Object.fromEntries(ids.map(i => [i, true])) } : {}) }; // ohne ids behält das Spiel seine letzte Liste
    }
    a.funk = ((await this.ctx.storage.get("sprechwuensche")) || []).filter(w => w.status === "angenommen" && jetzt - w.zeit < 3 * 3600 * 1000 && this.gleicherServer(w.server, id))
      .map(w => ({ id: w.id, fahrzeug: w.Fahrzeug, art: w.Art || "sprechwunsch", disponent: w.disponent }));
    Object.assign(a, await this.postSpiel(id, d));
    return json(a);
  }
  // ===== Mailbox der IVU: Meldungen der Leitstelle an Fahrer und Meldungen der Fahrer an die Leitstelle
  async postLesen() { return this.postListe ||= (await this.ctx.storage.get("post")) || []; }
  async postSichern() {
    const jetzt = Date.now();
    this.postListe = this.postListe.filter(m => jetzt - m.zeit < 12 * 3600 * 1000).slice(-300);
    await this.ctx.storage.put("post", this.postListe);
  }
  async postSpiel(id, d) {
    if (d.post !== true) return {};
    const liste = await this.postLesen(), jetzt = Date.now(), ok = []; let neu = false;
    for (const x of (Array.isArray(d.postStand) ? d.postStand : []).slice(0, 100)) {
      const m = liste.find(y => y.id === String(x?.id) && y.ri === "an" && this.gleicherServer(y.server, id));
      if (!m || m.stand === "gelesen" || m.stand === x.stand || !["zugestellt", "gelesen"].includes(x.stand)) continue;
      m.stand = x.stand; if (x.stand === "gelesen") m.gelesenUm = jetzt; neu = true;
    }
    for (const x of (Array.isArray(d.postNeu) ? d.postNeu : []).slice(0, 20)) {
      const mid = String(x?.id || "").slice(0, 60), text = String(x?.text || "").trim().slice(0, 200), fz = String(x?.fahrzeug || "").slice(0, 20);
      if (!mid) continue;
      ok.push(mid);
      if (!text || !fz || liste.some(m => m.id === mid)) continue; // kam schon an, nur die Bestätigung ging verloren
      const f = Object.hasOwn(this.fahrzeuge, fz) ? this.fahrzeuge[fz] : {}, m = { id: mid, ri: "von", Fahrzeug: fz, server: id, text, zeit: jetzt, stand: "offen" };
      for (const k of ["Linie", "Kurs", "Fahrer", "FahrerNr"]) if (f[k] != null) m[k] = f[k];
      liste.push(m); neu = true;
    }
    if (neu) await this.postSichern();
    return { postOk: ok, post: this.postListe.filter(m => m.ri === "an" && m.stand === "gesendet" && this.gleicherServer(m.server, id)).map(m => ({ id: m.id, fahrzeug: m.Fahrzeug, text: m.text, von: m.von, zeit: Math.floor(m.zeit / 1000) })) };
  }
  async nachrichten(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    if (req.method !== "POST") return json({ fehler: "Methode nicht erlaubt" }, 405);
    const d = await req.json().catch(() => ({})), liste = await this.postLesen(), jetzt = Date.now();
    if (d.erledigt) {
      const m = liste.find(x => x.id === String(d.erledigt) && x.ri === "von");
      if (!m) return json({ fehler: "Meldung nicht gefunden" }, 404);
      Object.assign(m, { stand: "erledigt", erledigtVon: s.name });
      await this.postSichern();
      return json({ ok: true });
    }
    const text = String(d.text || "").trim().slice(0, 200), an = String(d.an || "");
    if (!text) return json({ fehler: "Bitte einen Text eingeben" }, 400);
    const ziele = Object.entries(this.fahrzeuge).filter(([n, f]) => jetzt - f.empfangen < GUELTIG_MS && (an === "alle" || (an.startsWith("linie:") ? String(f.Linie) === an.slice(6) : n === an)));
    if (!ziele.length) return json({ fehler: an === "alle" || an.startsWith("linie:") ? "Gerade ist kein passender Wagen angemeldet" : "Dieser Wagen meldet sich gerade nicht" }, 404);
    const gruppe = crypto.randomUUID().slice(0, 8), bereit = f => Object.entries(this.server || {}).some(([k, v]) => v.post && jetzt - v.empfangen < 40 * 1000 && this.gleicherServer(k, f.server));
    let ohne = 0;
    ziele.forEach(([n, f], i) => { if (!bereit(f)) ohne++; liste.push({ id: gruppe + "-" + i, gruppe, an, ri: "an", Fahrzeug: n, server: f.server, text, zeit: jetzt, von: s.name, stand: "gesendet" }); });
    await this.postSichern();
    return json({ ok: true, wagen: ziele.length, ohne });
  }
  async serverAdmin(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const cfg = await this.serverDaten(), live = (this.server ||= {}), MODI = ["normal", "training", "shift"];
    if (req.method === "POST") {
      const d = await req.json().catch(() => ({}));
      if (d.id != null) {
        const id = String(d.id), c = Object.hasOwn(cfg.server, id) ? cfg.server[id] : null;
        if (!c) return json({ fehler: "Diesen Server gibt es nicht mehr" }, 404);
        if (d.rollen != null) {
          let w; try { w = await this.lockPruefen(d.rollen); } catch (e) { return json({ fehler: e.message }, 409); }
          if (d.probe) return json({ erlaubt: w.ids?.length ?? null, raus: w.ids && live[id] ? live[id].spieler.filter(p => !w.ids.includes(p.id)).map(p => p.name) : [] });
          c.rollen = w.rollen;
        } else if (d.plan != null) {
          const p = String(d.plan);
          if (p && !(await this.ctx.storage.get("plan:" + p))) return json({ fehler: "Diesen Dienstplan gibt es nicht mehr" }, 404);
          if (c.modus !== "shift" || (c.plan || "") !== p) Object.assign(c, { modus: "shift", plan: p, freigabe: false, einzeln: {} });
        } else if (d.modus != null) {
          if (!MODI.includes(d.modus)) return json({ fehler: "Betriebsart unbekannt" }, 400);
          if (d.modus !== c.modus) Object.assign(c, { modus: d.modus, freigabe: false, einzeln: {} });
        } else if (d.freigabe != null) {
          if (c.modus !== "training") return json({ fehler: "Freigeben geht nur im Training" }, 400);
          c.freigabe = d.freigabe === true; c.einzeln = Object.fromEntries(Object.entries(c.einzeln).filter(([, v]) => v)); // Sperren fallen weg, einzeln Erlaubte (Ausbilder) behalten
        } else if (d.spieler != null) {
          const sp = String(d.spieler);
          if (!/^-?\d{1,20}$/.test(sp)) return json({ fehler: "Spieler unbekannt" }, 400);
          if (c.modus === "normal") return json({ fehler: "Geht nur bei Training und Shift" }, 400);
          if (d.darf === null) delete c.einzeln[sp]; else c.einzeln[sp] = d.darf === true;
        } else if (d.runter === true) c.runter = true;
        else return json({ fehler: "nichts zu tun" }, 400);
        c.von = s.name; c.zeit = Date.now();
      } else if (d.standardRollen != null) {
        try { cfg.standardRollen = (await this.lockPruefen(d.standardRollen)).rollen; } catch (e) { return json({ fehler: e.message }, 409); }
      } else if (d.standard != null) {
        if (!MODI.includes(d.standard)) return json({ fehler: "Betriebsart unbekannt" }, 400);
        const p = String(d.standardPlan || "");
        if (p && !(await this.ctx.storage.get("plan:" + p))) return json({ fehler: "Diesen Dienstplan gibt es nicht mehr" }, 404);
        cfg.standard = d.standard; cfg.standardPlan = d.standard === "shift" ? p : "";
      } else if (d.fahrerTeam != null) {
        cfg.fahrerTeam = String(d.fahrerTeam).slice(0, 60);
      } else return json({ fehler: "nichts zu tun" }, 400);
      await this.ctx.storage.put("server", cfg);
      if (d.rollen != null || d.standardRollen != null) { // Listen, die kein Server mehr braucht, weg
        const L = await this.lockSpeicher(), an = new Set([cfg.standardRollen || [], ...Object.values(cfg.server).map(x => x.rollen || [])].map(lockKey));
        for (const k of Object.keys(L)) if (!an.has(k)) delete L[k];
        await this.ctx.storage.put("lock", L);
      }
    }
    const jetzt = Date.now();
    for (const [k, v] of Object.entries(live)) if (jetzt - v.empfangen > 40 * 1000) delete live[k];
    const lockAlle = await this.lockSpeicher();
    const server = Object.entries(live).map(([id, v]) => { const { empfangen, ...rest } = v, c = cfg.server[id] || {}; return { id, ...rest, fahrerTeam: this.fahrerTeam(cfg, v.teams), alter: Math.round((jetzt - empfangen) / 1000), modus: c.modus || "normal", freigabe: !!c.freigabe, einzeln: c.einzeln || {}, runter: !!c.runter, von: c.von || null, plan: c.plan || "", rollen: c.rollen || [], lockZahl: lockAlle[lockKey(c.rollen || [])]?.ids.length ?? null }; }).sort((a, b) => a.start - b.start);
    for (const x of server) if (x.modus === "shift") { x.schicht = await this.schichtFahrer(x.plan); x.schicht.namen = [...await this.schichtNamen(x.schicht.fahrer)]; }
    const plaene = (await this.plaeneAlle()).map(p => { const { dienste, ...k } = p; return { ...k, fahrer: dienste.filter(d => d.fahrer).length, zahl: dienste.length }; }).sort((a, b) => b.datum.localeCompare(a.datum) || (b.ab ?? 0) - (a.ab ?? 0));
    return json({ server, standard: cfg.standard, standardPlan: cfg.standardPlan || "", standardRollen: cfg.standardRollen || [], standardZahl: lockAlle[lockKey(cfg.standardRollen || [])]?.ids.length ?? null, plaene, schicht: await this.schichtFahrer() });
  }
  onlineListe() {
    const jetzt = Date.now();
    return Object.entries(this.online).filter(([, t]) => jetzt - t < 70 * 1000).map(([name, t]) => ({ name, vor: Math.round((jetzt - t) / 1000) }));
  }
  async leitstelle(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const jetzt = Date.now(), fahrzeuge = {};
    for (const [n, f] of Object.entries(this.fahrzeuge)) {
      if (jetzt - f.empfangen > GUELTIG_MS) continue;
      const { server, empfangen, bewegtPos, bewegtUm, ...rest } = f;
      fahrzeuge[n] = { ...rest, stehtSek: Math.round((jetzt - (bewegtUm || jetzt)) / 1000), alter: Math.round((jetzt - empfangen) / 1000) };
    }
    const wuensche = ((await this.ctx.storage.get("sprechwuensche")) || []).filter(w => jetzt - w.zeit < 3 * 3600 * 1000);
    return json({ fahrzeuge, sprechwuensche: wuensche, post: (await this.postLesen()).filter(m => jetzt - m.zeit < 12 * 3600 * 1000).map(({ server, ...m }) => m), online: this.onlineListe(), ich: s.name });
  }
  async sprechwunsch(req, pfad) {
    let liste = (await this.ctx.storage.get("sprechwuensche")) || [];
    const jetzt = Date.now();
    liste = liste.filter(w => jetzt - w.zeit < 6 * 3600 * 1000);
    const robloxOk = req.headers.get("Authorization") === "Bearer " + this.env.TOKEN;
    if (pfad === "/sprechwunsch" && req.method === "POST") {
      if (!robloxOk) return json({ fehler: "falsches Token" }, 401);
      const d = await req.json().catch(() => ({}));
      for (const w of d.liste || []) {
        w.Art = w.Art === "notruf" || w.Art === "notruf_ende" ? w.Art : "sprechwunsch";
        // Fahrer schaltet den Notruf am IVU wieder aus
        if (w.Art === "notruf_ende") {
          for (const x of liste) {
            if (x.Art !== "notruf" || x.Fahrzeug !== w.Fahrzeug || x.status === "erledigt") continue;
            const warAngenommen = x.status === "angenommen";
            Object.assign(x, { status: "erledigt", erledigtVon: "Fahrer", erledigtUm: jetzt, zugestellt: true });
            if (warAngenommen) await this.discordZurueck(x, liste);
          }
          continue;
        }
        // derselbe Wagen drückt mehrmals: offenen Wunsch nur auffrischen
        const offen = liste.find(x => x.status === "offen" && x.Fahrzeug === w.Fahrzeug && (x.Art || "sprechwunsch") === w.Art);
        if (offen) { offen.zeit = jetzt; offen.anzahl = (offen.anzahl || 1) + 1; continue; }
        liste.push({ ...w, id: crypto.randomUUID().slice(0, 8), zeit: jetzt, status: "offen" });
      }
      await this.ctx.storage.put("sprechwuensche", liste);
      return json({ ok: true });
    }
    if (pfad === "/sprechwunsch" && req.method === "GET") {
      if (!robloxOk) return json({ fehler: "falsches Token" }, 401);
      const antworten = liste.filter(w => w.status !== "offen" && !w.zugestellt && w.Art !== "ruf");
      antworten.forEach(w => { w.zugestellt = true; });
      if (antworten.length) await this.ctx.storage.put("sprechwuensche", liste);
      return json({ antworten: antworten.map(w => ({ id: w.id, Fahrzeug: w.Fahrzeug, status: w.status, disponent: w.disponent, Art: w.Art || "sprechwunsch" })) });
    }
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const d = await req.json().catch(() => ({}));
    if (pfad === "/sprechwunsch/rufen") {
      const fz = String(d.fahrzeug || ""), f = Object.hasOwn(this.fahrzeuge, fz) ? this.fahrzeuge[fz] : null;
      if (!f || jetzt - f.empfangen > GUELTIG_MS) return json({ fehler: "Dieser Wagen meldet sich gerade nicht" }, 404);
      const da = liste.find(x => x.Fahrzeug === fz && x.status === "angenommen");
      if (da) return json({ fehler: `Mit diesem Wagen spricht schon ${da.disponent}` }, 409);
      // wartet der Fahrer selbst schon, wird sein Sprechwunsch oder Notruf angenommen
      let w = liste.find(x => x.Fahrzeug === fz && x.status === "offen" && x.Art === "notruf") || liste.find(x => x.Fahrzeug === fz && x.status === "offen");
      if (!w) {
        w = { id: crypto.randomUUID().slice(0, 8), zeit: jetzt, Art: "ruf", Fahrzeug: fz };
        for (const k of ["Linie", "Kurs", "Umlauf", "Fahrer", "FahrerId", "FahrerNr"]) if (f[k] != null) w[k] = f[k];
        liste.push(w);
      }
      Object.assign(w, { status: "angenommen", disponent: s.name, angenommenUm: jetzt, zugestellt: false, server: f.server, ivu: this.funkBereit(f.server) });
      // erst speichern, dann Discord: die IVU soll nicht auf Discord warten
      await this.ctx.storage.put("sprechwuensche", liste);
      const discord = await this.discordHolen(w, s.name);
      const neu = (await this.ctx.storage.get("sprechwuensche")) || [], x = neu.find(y => y.id === w.id);
      if (x) { x.discord = discord; await this.ctx.storage.put("sprechwuensche", neu); }
      return json({ ok: true, sprechwunsch: { ...w, discord } });
    }
    const w = liste.find(x => x.id === String(d.id || ""));
    if (!w) return json({ fehler: "Sprechwunsch nicht gefunden" }, 404);
    if (pfad === "/sprechwunsch/annehmen") {
      if (w.status !== "offen") return json({ fehler: `schon angenommen von ${w.disponent}` }, 409);
      Object.assign(w, { status: "angenommen", disponent: s.name, angenommenUm: jetzt, zugestellt: false, server: this.fahrzeuge[w.Fahrzeug]?.server });
      w.discord = await this.discordHolen(w, s.name);
    } else if (pfad === "/sprechwunsch/beenden") {
      const warAngenommen = w.status === "angenommen";
      Object.assign(w, { status: "erledigt", erledigtVon: s.name, erledigtUm: jetzt, zugestellt: false }); // IVU zeigt "Gespräch beendet"
      if (warAngenommen) await this.discordZurueck(w, liste);
    } else return json({ fehler: "unbekannt" }, 404);
    await this.ctx.storage.put("sprechwuensche", liste);
    return json({ ok: true, sprechwunsch: w });
  }
  // Studio: jedes Script hat dort seine eigene Kennung
  gleicherServer(a, b) { a = String(a || ""); b = String(b || ""); return a === b || (a.startsWith("studio-") && b.startsWith("studio-")); }
  funkBereit(server) { return Object.entries(this.server || {}).some(([id, v]) => v.funk && Date.now() - v.empfangen < 40 * 1000 && this.gleicherServer(id, server)); }
  // ===== Discord: der Worker spricht mit dem Bot-Token direkt mit Discord (kein Webhook, keine Änderung am Bot) =====
  dc(name) { if (name === "DISCORD_KANAL") return LEITSTELLEN_KANAL; return String(this.env[name] || "").trim(); } // beim Einfügen in Cloudflare rutscht leicht ein Leerzeichen mit hinein
  // Womit ist die Leitstelle gerade verbunden? Bot, Server und Kanal für den Kasten „Discord“ (1 Minute gemerkt)
  async discordStand() {
    if (!this.discordBereit()) return null;
    if (this.dcStand && Date.now() - this.dcStand.zeit < 60000) return this.dcStand;
    const x = { zeit: Date.now(), punkte: [] }, p = (ok, text) => x.punkte.push({ ok, text });
    try {
      const [b, g, k] = await Promise.all([this.discordApi("GET", "/users/@me"), this.discordApi("GET", `/guilds/${this.dc("DISCORD_GUILD")}`), this.discordApi("GET", `/channels/${this.dc("DISCORD_KANAL")}`)]);
      if (!b.ok) p(false, b.status === 401 ? "Token ungültig: DISCORD_TOKEN in Cloudflare neu eintragen" : `Bot antwortet nicht (Discord-Fehler ${b.status})`);
      else {
        p(b.d.id === LEITSTELLEN_BOT, b.d.id === LEITSTELLEN_BOT ? `Bot: ${b.d.username}` : `Falscher Bot: ${b.d.username} (${b.d.id}). In Cloudflare muss bei DISCORD_TOKEN der Token von ${LEITSTELLEN_BOT} stehen`);
        p(g.ok, g.ok ? `Server: ${g.d.name}` : "Der Bot ist nicht auf dem Server aus DISCORD_GUILD");
        p(k.ok && k.d.guild_id === this.dc("DISCORD_GUILD"), !k.ok ? (k.status === 404 ? "Den Kanal „Leitstelle“ gibt es nicht mehr" : k.status === 403 ? "Der Bot darf den Kanal „Leitstelle“ nicht sehen: im Kanal unter Berechtigungen die Bot-Rolle hinzufügen und „Kanal ansehen“, „Verbinden“, „Mitglieder verschieben“ erlauben" : `Kanal nicht abrufbar (Discord-Fehler ${k.status})`) : k.d.guild_id !== this.dc("DISCORD_GUILD") ? `Kanal „${k.d.name}“ gehört zu einem anderen Server` : `Kanal: ${k.d.name}`);
      }
    } catch (e) { p(false, "Discord nicht erreichbar"); }
    return this.dcStand = x;
  }
  discordBereit() { return !!(this.dc("DISCORD_TOKEN") && this.dc("DISCORD_GUILD") && this.dc("DISCORD_KANAL")); }
  async discordApi(methode, pfad, body) {
    const r = await fetch((this.env.DISCORD_API || "https://discord.com/api/v10") + pfad, {
      method: methode, headers: { Authorization: "Bot " + this.dc("DISCORD_TOKEN"), "Content-Type": "application/json", "User-Agent": "DiscordBot (https://spottingmg.github.io/nbusexpert/, 1)" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let d = null; try { d = text ? JSON.parse(text) : null; } catch (e) {}
    return { ok: r.ok, status: r.status, d };
  }
  async discordListe() { return (await this.ctx.storage.get("discord")) || { fahrer: {}, nutzer: {} }; }
  // Discord-ID des Fahrers: über Roblox-Name oder Roblox-UserId
  async discordFahrer(w) {
    const L = await this.discordListe();
    const anzeige = String(w.Fahrer || "").replace(/\s*\(@.+\)$/, ""); // Anzeigename vor " (@name)"
    for (const k of [w.FahrerName, w.FahrerId, String(w.Fahrer || "").replace(/^.*\(@(.+)\)$/, "$1"), w.Fahrer, anzeige]) {
      if (k != null && L.fahrer[String(k).toLowerCase()]) return L.fahrer[String(k).toLowerCase()];
    }
    return null;
  }
  // in den Leitstellen-Kanal holen; nur möglich, wenn die Person gerade in irgendeinem Sprachkanal ist
  async discordVerschieben(id, kanal) {
    const g = this.dc("DISCORD_GUILD");
    const vs = await this.discordApi("GET", `/guilds/${g}/voice-states/${id}`);
    // 404: Discord sieht die Person in keinem Sprachkanal (oder Server/ID stimmen nicht), das Verschieben entscheidet
    // 403: Der Bot darf den jetzigen Kanal der Person nicht betreten und ihn deshalb nicht sehen. Verschieben kann trotzdem klappen
    if (!vs.ok && vs.status !== 403 && vs.status !== 404) return { ok: false, grund: `Discord-Fehler ${vs.status}` };
    const vorher = (vs.ok && vs.d?.channel_id) || null;
    // Kanal, aus dem der Bot jemanden geholt hat, bleibt gemerkt, bis er zurück ist (z. B. zwei Gespräche hintereinander)
    const merk = (await this.ctx.storage.get("dcVorher")) || {};
    if (vorher === kanal) return { ok: true, vorher: merk[id] && Date.now() - merk[id].zeit < 6 * 3600 * 1000 ? merk[id].kanal : null };
    const m = await this.discordApi("PATCH", `/guilds/${g}/members/${id}`, { channel_id: kanal });
    if (m.ok) {
      if (vorher) merk[id] = { kanal: vorher, zeit: Date.now() }; else delete merk[id];
      await this.ctx.storage.put("dcVorher", merk);
      return { ok: true, vorher };
    }
    if (m.d?.code === 40032 || m.status === 404) return { ok: false, grund: await this.discordWo(id) };
    return { ok: false, grund: m.status === 403 ? await this.discordRechte(kanal) : `Discord-Fehler ${m.status}${m.d?.code ? ` (${m.d.code})` : ""}` };
  }
  // Nicht im Sprachkanal: zeigen, wo und bei wem nachgeschaut wurde, damit eine falsche ID auffällt
  async discordWo(id) {
    const g = this.dc("DISCORD_GUILD"), [gr, mr] = await Promise.all([this.discordApi("GET", `/guilds/${g}`), this.discordApi("GET", `/guilds/${g}/members/${id}`)]);
    if (!gr.ok) return `nicht gefunden: Der Bot ist nicht auf dem Server aus DISCORD_GUILD (…${String(g).slice(-4)})`;
    const server = `Server „${gr.d.name}“`;
    if (!mr.ok) return mr.d?.code === 10013 ? `hat eine falsche Discord-ID (…${String(id).slice(-4)})` : `ist nicht auf dem ${server} (Discord-ID …${String(id).slice(-4)})`;
    return `nicht im Sprachkanal (gesucht: @${mr.d.user?.username} auf ${server})`;
  }
  // Discord sagt bei 403 nicht, was fehlt: Rechte des Bots im Leitstellen-Kanal selbst nachrechnen
  async discordRechte(kanal) {
    const g = this.dc("DISCORD_GUILD"), ich = await this.discordApi("GET", "/users/@me");
    if (!ich.ok) return `Discord-Fehler ${ich.status}: Bot-Token prüfen`;
    const [rr, mm, kk] = await Promise.all([this.discordApi("GET", `/guilds/${g}/roles`), this.discordApi("GET", `/guilds/${g}/members/${ich.d.id}`), this.discordApi("GET", `/channels/${kanal}`)]);
    const bot = `Bot „${ich.d.username}“`;
    if (!rr.ok || !mm.ok) return `${bot} ist nicht auf dem Server aus DISCORD_GUILD`;
    const meine = mm.d.roles || [], basis = rr.d.filter(x => x.id === g || meine.includes(x.id)).reduce((x, y) => x | BigInt(y.permissions), 0n), ow = kk.d?.permission_overwrites || [];
    const kanalText = kk.ok ? `Kanal „${kk.d.name}“` : "Leitstellen-Kanal", alles = !!(basis & 8n);
    if (!kk.ok) return kk.status === 404 ? "Den Kanal „Leitstelle“ gibt es nicht mehr" : `${bot} darf den ${kanalText} nicht sehen (Recht „Kanal ansehen“)`;
    let x = basis;
    for (const l of [ow.filter(o => o.id === g), ow.filter(o => o.type === 0 && o.id !== g && meine.includes(o.id)), ow.filter(o => o.type === 1 && o.id === ich.d.id)]) {
      let d = 0n, a = 0n; for (const o of l) { d |= BigInt(o.deny); a |= BigInt(o.allow); } x = (x & ~d) | a;
    }
    const fehlt = alles ? [] : [[10n, "Kanal ansehen"], [20n, "Verbinden"], [24n, "Mitglieder verschieben"]].filter(([bit]) => !(x & (1n << bit))).map(y => `„${y[1]}“`);
    return fehlt.length ? `${bot} fehlt im ${kanalText} das Recht ${fehlt.join(" und ")}` : `${bot} fehlt im jetzigen Sprachkanal der Person „Kanal ansehen“, „Verbinden“ oder „Mitglieder verschieben“`;
  }
  async discordHolen(w, disponent) {
    if (!this.discordBereit()) return { text: "Discord nicht eingerichtet" };
    const fahrerId = await this.discordFahrer(w);
    const dispoId = (await this.discordListe()).nutzer[String(disponent).toLowerCase()] || null;
    const erg = { fahrerId, dispoId };
    try {
      if (dispoId) { const r = await this.discordVerschieben(dispoId, this.dc("DISCORD_KANAL")); erg.dispo = r.ok ? "im Kanal" : r.grund; erg.dispoVorher = r.vorher || null; }
      if (!fahrerId) erg.text = "Fahrer nicht mit Discord verknüpft";
      else {
        const r = await this.discordVerschieben(fahrerId, this.dc("DISCORD_KANAL"));
        erg.ok = r.ok; erg.vorher = r.vorher || null;
        erg.text = r.ok ? "Fahrer in den Leitstellen-Kanal verschoben" : "Fahrer " + r.grund;
      }
      if (this.dc("DISCORD_INFO")) {
        const an = fahrerId ? `<@${fahrerId}> ` : "";
        const zeile = w.Art === "ruf" ? `${an}📢 Die Leitstelle (**${disponent}**) ruft Wagen ${w.Fahrzeug}${w.Linie ? " · Linie " + w.Linie : ""}${w.Kurs ? " / Kurs " + w.Kurs : ""}.` + (erg.ok ? ` Du bist jetzt in <#${this.dc("DISCORD_KANAL")}>.` : fahrerId ? ` Bitte in <#${this.dc("DISCORD_KANAL")}> kommen.` : "") : `${an}${w.Art === "notruf" ? "🚨 **NOTRUF**" : "📞 Sprechwunsch"} Wagen ${w.Fahrzeug}${w.Linie ? " · Linie " + w.Linie : ""}${w.Kurs ? " / Kurs " + w.Kurs : ""} angenommen von **${disponent}**.` +
          (erg.ok ? ` Du bist jetzt in <#${this.dc("DISCORD_KANAL")}>.` : fahrerId ? ` Bitte in <#${this.dc("DISCORD_KANAL")}> kommen.` : "");
        await this.discordApi("POST", `/channels/${this.dc("DISCORD_INFO")}/messages`, { content: zeile, allowed_mentions: { users: fahrerId ? [fahrerId] : [] } });
      }
    } catch (e) { erg.text = "Discord nicht erreichbar"; }
    return erg;
  }
  // Gespräch beendet: beide zurück in den Kanal von vorher, nur wer noch im Leitstellen-Kanal ist
  async discordZurueck(w, liste = []) {
    const d = w.discord, kanal = this.dc("DISCORD_KANAL"), g = this.dc("DISCORD_GUILD");
    if (!this.discordBereit() || !d) return;
    const merk = (await this.ctx.storage.get("dcVorher")) || {}, text = [];
    try {
      for (const [wer, id, vorher] of [["Fahrer", d.fahrerId, d.vorher], ["Disponent", d.dispoId, d.dispoVorher]]) {
        if (!id || !vorher || (wer === "Disponent" && id === d.fahrerId)) continue;
        // spricht gerade noch mit einem anderen Wagen: erst nach dem letzten Gespräch zurück
        if (liste.some(x => x !== w && x.status === "angenommen" && [x.discord?.fahrerId, x.discord?.dispoId].includes(id))) continue;
        const vs = await this.discordApi("GET", `/guilds/${g}/voice-states/${id}`);
        if (vs.status === 404 || (vs.ok && vs.d?.channel_id !== kanal)) { delete merk[id]; continue; } // schon selbst gegangen
        const m = await this.discordApi("PATCH", `/guilds/${g}/members/${id}`, { channel_id: vorher });
        if (m.ok) { delete merk[id]; text.push(`${wer} zurückverschoben`); }
        else text.push(`${wer} nicht zurückverschoben (Discord-Fehler ${m.status}${m.d?.code ? `, ${m.d.code}` : ""})`);
      }
    } catch (e) { text.push("Discord nicht erreichbar"); }
    await this.ctx.storage.put("dcVorher", merk);
    if (text.length) d.text = [d.text, ...text].filter(Boolean).join(" · ");
  }
  // ===== Personal: Mitglieder des Discord-Servers nach Rollen, dazu ihre Roblox-Accounts
  async personal(req) {
    if (!(await this.sitzung(req))) return json({ fehler: "nicht angemeldet" }, 401);
    if (req.method === "POST") { // Rollen mit Fahrer-Zugang; null = automatisch
      const d = await req.json().catch(() => ({}));
      if (Array.isArray(d.zugang)) await this.ctx.storage.put("fahrerRollen", [...new Set(d.zugang.map(String))].filter(x => /^\d{1,21}$/.test(x)).slice(0, 100));
      else if (d.zugang === null) await this.ctx.storage.delete("fahrerRollen");
      else return json({ fehler: "nichts zu tun" }, 400);
    }
    if (!this.dc("DISCORD_TOKEN") || !this.dc("DISCORD_GUILD")) return json({ fehler: "Discord ist nicht eingerichtet" }, 503);
    const g = this.dc("DISCORD_GUILD"); let P;
    try { P = await this.dcMitglieder(new URL(req.url).searchParams.get("neu") === "1" ? 5000 : 5 * 60 * 1000); } catch (e) { return json({ fehler: e.message }, 502); }
    const { konten, linksFehler } = await this.persKonten();
    const rollen = P.rollen.filter(r => r.id !== g && !r.managed), ok = new Set(rollen.map(r => r.id));
    // ohne Mitgliederliste wenigstens alle, die schon verknüpft sind (einzeln abgefragt)
    if (P.gesperrt && !P.mitglieder.length) {
      const wer = [...konten.keys()].slice(0, 35);
      P.mitglieder = (await Promise.all(wer.map(id => this.discordApi("GET", `/guilds/${g}/members/${id}`)))).filter(m => m.ok).map(m => m.d);
    }
    const personen = P.mitglieder.filter(m => m.user && !m.user.bot).map(m => ({ id: m.user.id, name: m.nick || m.user.global_name || m.user.username, nutzer: m.user.username, rollen: m.roles.filter(r => ok.has(r)), konten: konten.get(m.user.id) || [] }));
    return json({ zugang: await this.fahrerRollen(), zeit: P.zeit, gesperrt: P.gesperrt, linksFehler, personen: personen.sort((a, b) => a.name.localeCompare(b.name, "de")),
      rollen: rollen.sort((a, b) => b.position - a.position).map(r => ({ id: r.id, name: r.name, farbe: r.color ? "#" + r.color.toString(16).padStart(6, "0") : "", zahl: personen.filter(p => p.rollen.includes(r.id)).length })).filter(r => r.zahl) });
  }
  // Rollen und Mitglieder des Discord-Servers, höchstens "alter" ms alt; wirft bei Fehlern
  async dcMitglieder(alter) {
    if (this.dcPers && Date.now() - this.dcPers.zeit <= alter) return this.dcPers;
    return this.dcLaeuft ||= this.dcHolen().finally(() => { this.dcLaeuft = null; });
  }
  async dcHolen() {
    const g = this.dc("DISCORD_GUILD"), rr = await this.discordApi("GET", `/guilds/${g}/roles`);
    if (!rr.ok) throw new Error(rr.status === 401 ? "Bot-Token ungültig: DISCORD_TOKEN in Cloudflare prüfen" : `Rollen nicht abrufbar (Discord-Fehler ${rr.status})`);
    const mitglieder = []; let nach = "0", gesperrt = false;
    for (let i = 0; i < 10; i++) {
      const m = await this.discordApi("GET", `/guilds/${g}/members?limit=1000&after=${nach}`);
      if (m.status === 403) { gesperrt = true; break; }
      if (!m.ok) throw new Error(`Mitglieder nicht abrufbar (Discord-Fehler ${m.status})`);
      mitglieder.push(...m.d);
      if (m.d.length < 1000) break;
      nach = m.d.at(-1).user.id;
    }
    return this.dcPers = { zeit: Date.now(), rollen: rr.d, mitglieder, gesperrt };
  }
  // Discord-ID -> Roblox-Accounts [{ id, name, sicher }]
  async persKonten() {
    const konten = new Map(), L = await this.discordListe();
    const dazu = (d, k) => { const a = konten.get(d) || konten.set(d, []).get(d); if (!a.some(x => (x.id && x.id === k.id) || (x.name && x.name.toLowerCase() === String(k.name || "").toLowerCase()))) a.push(k); };
    let linksFehler = false;
    try { for (const x of await this.env.PERSONAL.links()) dazu(x.discord, { id: x.id, name: x.name, sicher: true }); } catch (e) { linksFehler = true; }
    // von Hand verknüpft (Kasten „Discord“ in der Leitstelle): Roblox-Name oder UserId, das Fehlende sagt Roblox
    const hand = Object.entries(L.fahrer || {}), rbx = await this.robloxNachschlagen(hand.map(([n]) => n));
    // ein bestätigter Account geht vor: Handeinträge sind manchmal Anzeigenamen und könnten zu jemand anderem gehören
    const sicher = new Set(konten.keys());
    for (const [n, d] of hand) { if (sicher.has(String(d))) continue; const r = rbx[n]; dazu(String(d), r ? { id: r.id, name: r.name, sicher: false } : { id: /^\d+$/.test(n) ? n : "", name: /^\d+$/.test(n) ? "" : n, sicher: false }); }
    return { konten, linksFehler };
  }
  // ===== Serverlock: Roblox-IDs aller, die eine der Rollen haben. Die letzte gute Liste bleibt gespeichert und gilt weiter, wenn Discord ausfällt
  async lockSpeicher() { return this.lock ||= (await this.ctx.storage.get("lock")) || {}; }
  async lockListe(rollen) { // rollen: [{ id, name }] -> [Roblox-ID] oder null (noch nie abrufbar)
    const key = lockKey(rollen), alt = (await this.lockSpeicher())[key], jetzt = Date.now();
    if (!alt) return this.lockNeu(key, 60 * 1000).catch(() => null);
    if (jetzt - Math.max(alt.zeit, alt.versuch || 0) > 60 * 1000) { alt.versuch = jetzt; this.lockNeu(key, 45 * 1000).catch(() => {}); } // im Hintergrund, das Spiel wartet nicht auf Discord
    return alt.ids;
  }
  async lockNeu(key, alter) {
    const P = await this.dcMitglieder(alter), { konten, linksFehler } = await this.persKonten(), R = new Set(key.split(","));
    if (P.gesperrt) throw new Error("Discord gibt dem Bot die Mitgliederliste nicht. Bitte den „Server Members Intent“ einschalten, siehe Seite Personal.");
    if (linksFehler) throw new Error("Die Roblox-Accounts aus den Bewerbungen sind gerade nicht abrufbar");
    const ids = [...new Set(P.mitglieder.filter(m => m.user && !m.user.bot && m.roles.some(r => R.has(r))).flatMap(m => (konten.get(m.user.id) || []).map(k => k.id)).filter(Boolean))].sort();
    if (!ids.length) throw new Error("Mit dieser Auswahl käme niemand auf den Server: Keine dieser Personen hat eine Roblox-ID.");
    const L = await this.lockSpeicher(), gleich = L[key] && L[key].ids.join() === ids.join();
    L[key] = { ids, zeit: Date.now() };
    if (!gleich) await this.ctx.storage.put("lock", L);
    return ids;
  }
  // Auswahl von der Website prüfen: [Rollen-ID] -> { rollen, ids }
  async lockPruefen(liste) {
    const wahl = [...new Set((Array.isArray(liste) ? liste : []).map(String))].slice(0, 50);
    if (!wahl.length) return { rollen: [], ids: null };
    if (!this.dc("DISCORD_TOKEN") || !this.dc("DISCORD_GUILD")) throw new Error("Discord ist nicht eingerichtet");
    const P = await this.dcMitglieder(10 * 1000), rollen = P.rollen.filter(r => wahl.includes(r.id) && r.id !== this.dc("DISCORD_GUILD")).map(r => ({ id: r.id, name: r.name }));
    if (rollen.length !== wahl.length) throw new Error("Eine dieser Rollen gibt es auf Discord nicht mehr");
    return { rollen, ids: await this.lockNeu(lockKey(rollen), 10 * 1000) };
  }
  // Roblox-Namen (klein) oder UserIds -> { id, name }; Ergebnisse bleiben gespeichert
  async robloxNachschlagen(liste) {
    const merk = (await this.ctx.storage.get("roblox")) || {}, offen = [...new Set(liste)].filter(n => !merk[n]).slice(0, 200);
    const namen = offen.filter(n => !/^\d+$/.test(n)), ids = offen.filter(n => /^\d+$/.test(n));
    const frag = async (pfad, body) => { try { const r = await fetch("https://users.roblox.com/v1/" + pfad, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.ok ? (await r.json()).data || [] : []; } catch (e) { return []; } };
    const [a, b] = await Promise.all([namen.length ? frag("usernames/users", { usernames: namen, excludeBannedUsers: false }) : [], ids.length ? frag("users", { userIds: ids.map(Number), excludeBannedUsers: false }) : []]);
    for (const x of a) merk[String(x.requestedUsername || x.name).toLowerCase()] = { id: String(x.id), name: x.name };
    for (const x of b) merk[String(x.id)] = { id: String(x.id), name: x.name };
    if (a.length || b.length) await this.ctx.storage.put("roblox", merk);
    return merk;
  }
  async discord(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const L = await this.discordListe();
    let w = null;
    if (req.method === "POST") {
      // jeder angemeldete Disponent darf verknüpfen; die Liste gilt für alle Accounts
      const d = await req.json().catch(() => ({}));
      const art = d.art === "nutzer" ? "nutzer" : "fahrer";
      const name = String(d.name || "").trim().toLowerCase().replace(/^@/, "");
      if (!name) return json({ fehler: "Name fehlt" }, 400);
      if (d.loeschen) delete L[art][name];
      else {
        const id = String(d.discordId || "").replace(/[<@!>]/g, "").trim();
        if (!/^\d{15,21}$/.test(id)) return json({ fehler: "Discord-ID muss eine Zahl sein (Rechtsklick auf Nutzer → ID kopieren)" }, 400);
        L[art][name] = id;
      }
      await this.ctx.storage.put("discord", L);
      // direkt aus einem Sprechwunsch verknüpft: Fahrer gleich holen
      if (d.sprechwunsch) {
        const liste = (await this.ctx.storage.get("sprechwuensche")) || [];
        w = liste.find(x => x.id === String(d.sprechwunsch));
        if (w && w.status === "angenommen") { w.discord = await this.discordHolen(w, w.disponent); await this.ctx.storage.put("sprechwuensche", liste); }
      }
    }
    return json({ bereit: this.discordBereit(), info: !!this.dc("DISCORD_INFO"), stand: (await this.discordStand())?.punkte || [], ...L, sprechwunsch: w });
  }
  // erlaubte Nutzernamen (Rollen); "Admin" gibt es immer
  async rollen() {
    const r = (await this.ctx.storage.get("rollen")) || ["Admin", "Leitstelle"];
    return r.some(x => x.toLowerCase() === "admin") ? r : ["Admin", ...r];
  }
  // ===== Zugang für Fahrer: lesen und für Shifts anmelden, sonst nichts
  // Rollen mit Zugang: auf der Seite „Personal“ gewählt, sonst „Fahrer (Probezeit)“ und alles, was auf Discord darüber steht
  async fahrerRollen() {
    const fest = await this.ctx.storage.get("fahrerRollen");
    if (fest) return { rollen: fest, auto: false };
    const P = await this.dcMitglieder(5 * 60 * 1000), g = this.dc("DISCORD_GUILD"), ab = P.rollen.filter(r => /probezeit/i.test(r.name)).sort((a, b) => a.position - b.position)[0];
    return { rollen: ab ? P.rollen.filter(r => r.id !== g && !r.managed && r.position >= ab.position).map(r => r.id) : [], auto: true };
  }
  async fahrerDarf(id, neu) { // wirft, wenn Discord nicht antwortet
    const M = (this.fMerk ||= new Map()); let m = M.get(id);
    if (neu || !m || Date.now() - m.zeit > 3 * 60 * 1000) {
      const r = await this.discordApi("GET", `/guilds/${this.dc("DISCORD_GUILD")}/members/${id}`);
      if (!r.ok && r.status !== 404) throw new Error(`Rollen nicht abrufbar (Discord-Fehler ${r.status})`);
      M.set(id, m = { zeit: Date.now(), rollen: r.ok ? r.d.roles : [] });
    }
    const Z = (await this.fahrerRollen()).rollen;
    return m.rollen.some(r => Z.includes(r));
  }
  async fahrerSitzung(req) {
    const a = await this.sitzung(req); if (a) return a;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const s = token.length >= 20 ? await this.ctx.storage.get("sitzung:" + token) : null;
    if (!s || s.rolle !== "fahrer" || !s.discord || s.bis < Date.now()) return null;
    if (s.test) return { ...s, token }; // Admin sieht sich die Seite als Fahrer an
    try { if (!(await this.fahrerDarf(s.discord))) return null; } catch (e) {} // Discord gestört: wer angemeldet ist, bleibt es
    return { ...s, token };
  }
  async alsFahrer(req) {
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    if (req.method !== "POST") return json({ fehler: "Methode nicht erlaubt" }, 405);
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    await this.ctx.storage.put("sitzung:" + token, { name: s.name, rolle: "fahrer", test: true, discord: s.discord, bis: Date.now() + 3600 * 1000 });
    return json({ token, name: s.name, rolle: "fahrer" });
  }
  async shifts(req) {
    const s = await this.fahrerSitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const heute = betriebstag(Date.now()), offen = (await this.plaeneAlle()).filter(p => p.oeff && p.datum >= heute), konto = (await this.persKonten()).konten.get(String(s.discord)) || [];
    if (req.method === "POST") {
      const d = await req.json().catch(() => ({})), p = offen.find(x => x.id === String(d.plan));
      if (!p) return json({ fehler: "Diese Shift gibt es nicht mehr" }, 404);
      if (d.dienste != null) return this.shiftEinteilen(s, p.id, d.dienste).then(f => f || this.shiftListe(s, konto));
      if (!p.shift) return json({ fehler: "Anmelden geht nur bei Shifts" }, 400);
      const k = konto.find(x => x.name), key = "meld:" + p.id, M = (await this.ctx.storage.get(key)) || {}, ich = String(s.discord);
      if (d.an === true) {
        if (!k) return json({ fehler: "kein Roblox-Account verknüpft" }, 409);
        M[ich] = { name: s.name, roblox: k.name, zeit: M[ich]?.zeit || Date.now() };
      } else {
        const D = p.dienste.find(x => x.fahrer && konto.some(k => [k.name.toLowerCase(), k.id].includes(x.fahrer.toLowerCase())));
        if (D) return json({ fehler: `Du bist schon für ${D.id} eingeteilt. Sag bitte der Leitung Bescheid, wenn du nicht kannst.` }, 409);
        delete M[ich];
      }
      await this.ctx.storage.put(key, M);
    }
    const id = new URL(req.url).searchParams.get("plan");
    if (id) {
      const p = offen.some(x => x.id === id) && await this.ctx.storage.get("plan:" + id);
      if (!p) return json({ fehler: "Diesen Plan gibt es nicht mehr" }, 404);
      return json({ plan: { id: p.id, name: p.name, datum: p.datum, opt: p.opt, dienste: p.dienste, umlaeufe: p.umlaeufe } });
    }
    return this.shiftListe(s, konto);
  }
  // Fahrer auf Dienste setzen; gibt nur im Fehlerfall eine Antwort zurück
  async shiftEinteilen(s, id, liste) {
    if (s.rolle !== "admin") return json({ fehler: "Einteilen dürfen nur Admins" }, 403);
    const p = await this.ctx.storage.get("plan:" + id);
    if (!p || !Array.isArray(liste)) return json({ fehler: "Diese Shift gibt es nicht mehr" }, 404);
    for (const x of liste.slice(0, 300)) {
      const D = p.dienste.find(y => y.id === String(x?.id)), f = String(x?.fahrer || "").trim().slice(0, 60);
      if (!D) return json({ fehler: "Diesen Dienst gibt es nicht mehr. Bitte die Seite neu laden." }, 409);
      if (f && p.opt?.shift) for (const y of p.dienste) if (String(y.fahrer || "").trim().toLowerCase() === f.toLowerCase()) y.fahrer = ""; // je Shift nur ein Dienst: wechselt
      D.fahrer = f;
    }
    p.gespeichert = Date.now(); p.von = s.name;
    await this.plaeneAlle(); await this.ctx.storage.put("plan:" + id, p); this.planListe.set(id, this.planKurz(p));
    return null;
  }
  async shiftListe(s, konto) {
    const heute = betriebstag(Date.now()), offen = (await this.plaeneAlle()).filter(p => p.oeff && p.datum >= heute), plaene = [];
    for (const p of offen.sort((a, b) => a.datum.localeCompare(b.datum) || (a.ab ?? 0) - (b.ab ?? 0))) {
      const M = (await this.ctx.storage.get("meld:" + p.id)) || {}, { von, oeff, ...k } = p;
      plaene.push({ ...k, dabei: Object.hasOwn(M, String(s.discord)), meldungen: Object.values(M).sort((a, b) => a.zeit - b.zeit).map(m => m.roblox) });
    }
    const fahrer = s.rolle === "admin" ? { fahrer: [...Object.keys((await this.discordListe()).fahrer || {}), ...((await this.dienstStamm()).fahrer || [])] } : {}; // Auswahl zum Einteilen
    return json({ konto: konto.map(k => ({ name: k.name, id: k.id })), plaene, ...fahrer });
  }
  async loginDiscord(req) {
    if (req.method !== "POST") return json({ fehler: "Methode nicht erlaubt" }, 405);
    if (!this.env.BEWERBUNG) return json({ fehler: "Service-Bindung BEWERBUNG fehlt" }, 500);
    const d = await req.json().catch(() => ({}));
    const t = String(d.token || "");
    if (!/^[A-Za-z0-9_-]{30,100}$/.test(t)) return json({ fehler: "ungültig" }, 400);
    const H = { Authorization: "Bearer " + t };
    const r = await this.env.BEWERBUNG.fetch("https://nbus-bewerbung/api/admin/me", { headers: H }).catch(() => null);
    if (r && r.status === 401) { // kein Admin: vielleicht ein Fahrer
      let f; try { f = await this.env.PERSONAL.anmeldung(t); } catch (e) { return json({ fehler: "Prüfung fehlgeschlagen" }, 502); }
      if (!f) return json({ fehler: "keinadmin" }, 401);
      let darf; try { darf = await this.fahrerDarf(f.id, true); } catch (e) { return json({ fehler: e.message }, 502); }
      if (!darf) return json({ fehler: "keinadmin" }, 401);
      const name = String(f.name || "Fahrer").replace(/\s*\(@[^)]*\)$/, "").replace(/^@/, "").slice(0, 40) || "Fahrer", token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      await this.ctx.storage.put("sitzung:" + token, { name, rolle: "fahrer", discord: f.id, bis: Date.now() + SITZUNG_MS });
      return json({ token, name, rolle: "fahrer" });
    }
    if (!r || !r.ok) return json({ fehler: "Prüfung fehlgeschlagen" }, 401);
    const me = await r.json().catch(() => ({}));
    if (!me.id) return json({ fehler: "Prüfung fehlgeschlagen" }, 401);
    // die einmalige Anmeldung vom Bewerbungs-Worker gleich wieder beenden
    this.env.BEWERBUNG.fetch("https://nbus-bewerbung/api/admin/logout", { method: "POST", headers: H }).catch(() => {});
    const name = String(me.name || "Admin").replace(/\s*\(@[^)]*\)$/, "").replace(/^@/, "").slice(0, 40) || "Admin";
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    await this.ctx.storage.put("sitzung:" + token, { name, rolle: "admin", discord: String(me.id), bis: Date.now() + SITZUNG_MS });
    // Discord-ID gleich als Disponent verknüpfen (für das Verschieben in den Leitstellen-Kanal)
    const L = (await this.ctx.storage.get("discord")) || {};
    L.fahrer = L.fahrer || {}; L.nutzer = { ...(L.nutzer || {}), [name]: String(me.id) };
    await this.ctx.storage.put("discord", L);
    return json({ token, name, rolle: "admin" });
  }
  async login(req) {
    return json({ fehler: "Anmeldung nur noch mit Discord" }, 410);
    const d = await req.json().catch(() => ({}));
    const name = String(d.name || "").trim(), pw = String(d.passwort || "");
    const ip = req.headers.get("CF-Connecting-IP") || "?";
    const sperrKey = "sperre:ip:" + ip;
    const x = await this.ctx.storage.get(sperrKey);
    if (x && x.n >= MAX_FEHLER && x.bis > Date.now()) return json({ fehler: "gesperrt", sekunden: Math.ceil((x.bis - Date.now()) / 1000) }, 429);
    const geheim = this.env.ADMIN || this.env.TOKEN;
    const rolle = (await this.rollen()).find(r => r.toLowerCase() === name.toLowerCase());
    if (!rolle || !geheim || !gleich(pw, geheim)) {
      await this.ctx.storage.put(sperrKey, x && x.bis > Date.now() ? { n: x.n + 1, bis: x.bis } : { n: 1, bis: Date.now() + SPERRE_MS });
      return json({ fehler: rolle ? "falsches Passwort" : "unbekannter Nutzername" }, 401);
    }
    await this.ctx.storage.delete(sperrKey);
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    const r = rolle.toLowerCase() === "admin" ? "admin" : "redaktion";
    await this.ctx.storage.put("sitzung:" + token, { name: rolle, rolle: r, bis: Date.now() + SITZUNG_MS });
    return json({ token, name: rolle, rolle: r });
  }
  // Nutzernamen verwalten (nur Admin)
  async nutzer(req) {
    const sitz = await this.sitzung(req);
    if (!sitz || sitz.rolle !== "admin") return json({ fehler: "nur für Admin" }, 403);
    let rollen = await this.rollen();
    if (req.method === "GET") return json({ nutzer: rollen });
    const d = await req.json().catch(() => ({}));
    if (d.neu) {
      const name = String(d.neu).trim();
      if (!nameOk(name)) return json({ fehler: "Name: 2–30 Zeichen (Buchstaben, Zahlen, Leerzeichen, . _ -)" }, 400);
      if (rollen.some(r => r.toLowerCase() === name.toLowerCase())) return json({ fehler: "Diesen Nutzernamen gibt es schon" }, 400);
      rollen.push(name);
    } else if (d.loeschen) {
      if (String(d.loeschen).toLowerCase() === "admin") return json({ fehler: "Admin kann nicht entfernt werden" }, 400);
      rollen = rollen.filter(r => r.toLowerCase() !== String(d.loeschen).toLowerCase());
    } else return json({ fehler: "neu oder loeschen fehlt" }, 400);
    await this.ctx.storage.put("rollen", rollen);
    return json({ ok: true, nutzer: rollen });
  }

  // ---------- Inhalte
  async inhalteLesen() { return (await this.ctx.storage.get("inhalte")) || { texte: {}, bilder: {}, news: [] }; }
  // Fotos löschen, die nirgends mehr benutzt werden
  async bilderAufraeumen(I) {
    const benutzt = new Set([...Object.values(I.bilder || {}), ...(I.news || []).map(n => n.bild).filter(Boolean)]);
    const alle = (await this.ctx.storage.get("bilderListe")) || [];
    const weg = alle.filter(id => !benutzt.has(id) && Date.now() - (+id.split("-")[0] || 0) > 24 * 3600 * 1000); // neue Fotos einen Tag schonen
    for (const id of weg) {
      const m = await this.ctx.storage.get("bild:" + id);
      if (m) await this.ctx.storage.delete(["bild:" + id, ...Array.from({ length: m.teile }, (_, i) => `bild:${id}:${i}`)]);
    }
    if (weg.length) await this.ctx.storage.put("bilderListe", alle.filter(id => !weg.includes(id)));
  }
  async inhalte(req, pfad) {
    if (pfad.startsWith("/bild/") && req.method === "GET") {
      const id = pfad.slice(6), m = /^[0-9a-z-]{8,60}$/.test(id) ? await this.ctx.storage.get("bild:" + id) : null;
      if (!m) return new Response("nicht gefunden", { status: 404, headers: CORS });
      const teile = await this.ctx.storage.get(Array.from({ length: m.teile }, (_, i) => `bild:${id}:${i}`));
      const daten = new Uint8Array(m.groesse); let o = 0;
      for (let i = 0; i < m.teile; i++) { const t = new Uint8Array(teile.get(`bild:${id}:${i}`)); daten.set(t, o); o += t.length; }
      return new Response(daten, { headers: { ...CORS, "Content-Type": m.typ, "Cache-Control": "public, max-age=31536000, immutable" } });
    }
    if (pfad === "/inhalte" && req.method === "GET") return json(await this.inhalteLesen());
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    if (pfad === "/bild" && req.method === "POST") {
      const typ = (req.headers.get("Content-Type") || "").split(";")[0].trim();
      if (!BILD_TYPEN.includes(typ)) return json({ fehler: "nur JPEG, PNG oder WebP" }, 400);
      const daten = new Uint8Array(await req.arrayBuffer());
      if (!daten.length || daten.length > BILD_MAX) return json({ fehler: "Foto ist zu groß (max. 3 MB)" }, 400);
      const id = Date.now() + "-" + crypto.randomUUID().slice(0, 8), teile = Math.ceil(daten.length / BILD_TEIL), werte = { ["bild:" + id]: { typ, groesse: daten.length, teile, von: s.name } };
      for (let i = 0; i < teile; i++) werte[`bild:${id}:${i}`] = daten.slice(i * BILD_TEIL, (i + 1) * BILD_TEIL).buffer;
      const liste = (await this.ctx.storage.get("bilderListe")) || [];
      for (const [k, v] of Object.entries(werte)) await this.ctx.storage.put(k, v);
      await this.ctx.storage.put("bilderListe", [...liste, id]);
      return json({ id });
    }
    if (pfad !== "/inhalte" || req.method !== "POST") return json({ fehler: "unbekannt" }, 404);
    let d; try { d = await req.json(); } catch (e) { return json({ fehler: "ungültige Daten" }, 400); }
    const I = await this.inhalteLesen(), bildOk = id => id == null || (typeof id === "string" && /^[0-9a-z-]{8,60}$/.test(id));
    if (d.texte && typeof d.texte === "object") for (const [k, v] of Object.entries(d.texte)) {
      if (!/^[a-z0-9._-]{2,40}$/i.test(k)) continue;
      if (v == null || v === "") delete I.texte[k]; else I.texte[k] = textOk(v, TEXT_MAX);
    }
    if (d.bilder && typeof d.bilder === "object") for (const [k, v] of Object.entries(d.bilder)) {
      if (!/^[a-z0-9._-]{2,40}$/i.test(k) || !bildOk(v)) continue;
      if (v == null) delete I.bilder[k]; else I.bilder[k] = v;
    }
    if (d.news && typeof d.news === "object") {
      const eintrag = e => ({ titel: textOk(e?.titel, 150).trim(), text: textOk(e?.text, 8000), bild: bildOk(e?.bild) ? e?.bild || null : null });
      if (d.news.neu) {
        const e = eintrag(d.news.neu); if (!e.titel) return json({ fehler: "Bitte eine Überschrift eintragen" }, 400);
        I.news = [{ id: crypto.randomUUID().slice(0, 12), ...e, datum: Date.now(), autor: s.name }, ...(I.news || [])].slice(0, NEWS_MAX);
      } else if (d.news.aendern) {
        const n = (I.news || []).find(x => x.id === d.news.aendern); if (!n) return json({ fehler: "Beitrag nicht gefunden" }, 404);
        const e = eintrag(d.news.eintrag); if (!e.titel) return json({ fehler: "Bitte eine Überschrift eintragen" }, 400);
        Object.assign(n, e, { geaendertVon: s.name, geaendert: Date.now() });
      } else if (d.news.loeschen) I.news = (I.news || []).filter(x => x.id !== d.news.loeschen);
    }
    await this.ctx.storage.put("inhalte", I);
    await this.bilderAufraeumen(I);
    return json(I);
  }

  async fetch(req) {
    const pfad = new URL(req.url).pathname;
    if (pfad === "/inhalte" || pfad === "/bild" || pfad.startsWith("/bild/")) return this.inhalte(req, pfad);
    if (pfad === "/fahrplan") {
      if (req.method === "POST") {
        const text = await req.text();
        JSON.parse(text); // nur gültiges JSON speichern
        await this.ctx.storage.put("fahrplan", text);
        await this.ctx.storage.put("fahrplanStand", Date.now());
        return json({ ok: true, bytes: text.length });
      }
      const text = await this.ctx.storage.get("fahrplan");
      return text ? json(text) : json({ fehler: "noch kein Fahrplan gesendet" }, 404);
    }
    if (pfad === "/strassen") {
      if (req.method === "POST") {
        const text = await req.text();
        JSON.parse(text);
        await this.ctx.storage.put("strassen", text);
        return json({ ok: true, bytes: text.length });
      }
      const text = await this.ctx.storage.get("strassen");
      return text ? json(text) : json({ fehler: "noch keine Straßen gesendet" }, 404);
    }
    if (pfad === "/login") return this.login(req);
    if (pfad === "/login/discord") return this.loginDiscord(req);
    if (pfad === "/archiv") return this.archiv(req);
    if (pfad === "/verlauf") return this.archiv(req, true);
    if (pfad === "/login/fahrer") return this.alsFahrer(req);
    if (pfad === "/busse") return this.bussePost(req);
    if (pfad === "/shifts") return this.shifts(req);
    if (pfad === "/logout") { const s = await this.fahrerSitzung(req); if (s) await this.ctx.storage.delete("sitzung:" + s.token); return json({ ok: true }); }
    if (pfad === "/nutzer") return this.nutzer(req);
    if (pfad === "/ping") { const s = await this.sitzung(req); return s ? json({ ok: true, online: this.onlineListe() }) : json({ fehler: "nicht angemeldet" }, 401); }
    if (pfad === "/leitstelle") return this.leitstelle(req);
    if (pfad === "/discord") return this.discord(req);
    if (pfad === "/personal") return this.personal(req);
    if (pfad.startsWith("/sprechwunsch")) return this.sprechwunsch(req, pfad);
    if (pfad === "/meldungen") {
      let liste = (await this.ctx.storage.get("meldungen")) || [];
      if (req.method === "POST") {
        const sitz = await this.sitzung(req);
        if (!sitz) return json({ fehler: "nicht angemeldet" }, 401);
        const d = await req.json();
        d.autor = sitz.name;
        if (d.neu && typeof d.neu === "object") {
          const art = ["Baustellen", "Stoerungen", "Steigaenderungen"].includes(d.neu.Art) ? d.neu.Art : null;
          if (!art) return json({ fehler: "Art fehlt" }, 400);
          const m = { ...d.neu, Art: art, id: crypto.randomUUID().slice(0, 8), erstellt: Date.now(), Autor: String(d.autor || "").slice(0, 40) || undefined };
          liste.push(m);
        } else if (d.aendern && d.meldung && typeof d.meldung === "object") {
          const i = liste.findIndex(m => m.id === String(d.aendern));
          if (i < 0) return json({ fehler: "Meldung nicht gefunden" }, 404);
          const art = ["Baustellen", "Stoerungen", "Steigaenderungen"].includes(d.meldung.Art) ? d.meldung.Art : liste[i].Art;
          liste[i] = { ...d.meldung, Art: art, id: liste[i].id, erstellt: liste[i].erstellt, Autor: liste[i].Autor, geaendert: Date.now(), GeaendertVon: String(d.autor || "").slice(0, 40) || undefined };
        } else if (d.loeschen) {
          liste = liste.filter(m => m.id !== String(d.loeschen));
        } else return json({ fehler: "neu oder loeschen fehlt" }, 400);
        await this.ctx.storage.put("meldungen", liste);
        return json({ ok: true, meldungen: liste });
      }
      return json({ meldungen: liste });
    }
    if (pfad === "/prognose") return json({ prognose: this.prognose, wetter: this.wetter ? this.wetter.zustand : null });
    if (pfad === "/manuell") return this.manuellPost(req);
    if (pfad === "/wegpunkte") return this.wegpunkte(req);
    if (pfad === "/dienstplan") return this.dienstplan(req);
    if (pfad === "/server/melden") return this.serverMelden(req);
    if (pfad === "/server") return this.serverAdmin(req);
    if (pfad === "/nachrichten") return this.nachrichten(req);
    if (pfad === "/" || pfad === "/datenzentrale") return this.infoSeite();
    if (pfad === "/echtzeit") {
      const jetzt = Date.now();
      if (req.method === "POST") {
        const d = await req.json();
        const server = String(d.server || "unbekannt");
        if (d.wetter != null && String(d.wetter) !== (this.wetter && this.wetter.zustand)) this.wetter = { zustand: String(d.wetter).slice(0, 40), seit: jetzt };
        if (d.wetter == null && this.wetter && jetzt - this.wetter.seit > 6 * 3600 * 1000) this.wetter = null;
        // Fahrten dieses Servers, die nicht mehr gemeldet werden, sind beendet: Ist-Zeiten bleiben gespeichert
        for (const [u, e] of Object.entries(this.echtzeit)) if (e.server === server && !(u in (d.fahrten || {})) && !e.beendet) { e.beendet = true; this.archivMerken(u, e, null, jetzt); }
        let gelernt = false; const neueFahrten = [], vorher = { ...this.fahrzeuge };
        await this.busseLesen().catch(() => {});
        for (const [u, e] of Object.entries(d.fahrten || {})) {
          const alt = this.echtzeit[u];
          const neu = { ...e, server, empfangen: jetzt, beendet: !!e.Fertig };
          // was schon gelernt wurde, merken (dieselbe Fahrt, dasselbe Fahrzeug); sonst neu beginnen
          neu.gelernt = alt && alt.Fahrzeug === e.Fahrzeug && alt.Route === e.Route && alt.gelernt ? alt.gelernt : {};
          if (this.lernen(neu)) gelernt = true;
          if (alt?.archivTag && alt.Fahrzeug === e.Fahrzeug) neu.archivTag = alt.archivTag;
          neu.gezaehlt = !!(neu.archivTag && alt.gezaehlt); // für die Busdatenbank zählt eine Fahrt ab der ersten verlassenen Haltestelle
          if (!neu.gezaehlt && e.Station >= 1) { neu.gezaehlt = true; neueFahrten.push([u, neu]); }
          this.echtzeit[u] = neu;
          this.archivMerken(u, neu, (d.fahrzeuge || {})[e.Fahrzeug], jetzt);
        }
        for (const [n, f] of Object.entries(this.fahrzeuge)) if (f.server === server && !(n in (d.fahrzeuge || {}))) delete this.fahrzeuge[n];
        for (const [n, f] of Object.entries(d.fahrzeuge || {})) {
          const alt = this.fahrzeuge[n], p = f.Position;
          const bewegt = !alt || !alt.bewegtPos || !p || Math.hypot(p.x - alt.bewegtPos.x, p.z - alt.bewegtPos.z) > 8;
          this.fahrzeuge[n] = { ...f, server, empfangen: jetzt, bewegtUm: bewegt ? jetzt : alt.bewegtUm, bewegtPos: bewegt ? p : alt.bewegtPos };
        }
        this.letzteMeldung = jetzt;
        try { await this.busseMerken(d, vorher, neueFahrten, jetzt); } catch (e) { console.log("Busdatenbank:", e); } // darf die Echtzeit nie aufhalten
        await this.archivSpeichern(jetzt);
        await this.ctx.storage.put({ echtzeit: this.echtzeit, letzteMeldung: jetzt, fahrzeuge: this.fahrzeuge, wetter: this.wetter, ...(gelernt ? { prognose: this.prognose, statistik: this.statistik } : {}) });
        return json({ ok: true, fahrten: Object.keys(d.fahrten || {}).length });
      }
      const fahrten = {};
      for (const [u, e] of Object.entries(this.echtzeit)) {
        if (jetzt - e.empfangen > AUFHEBEN_MS) { delete this.echtzeit[u]; continue; }
        if (!e.beendet && jetzt - e.empfangen > GUELTIG_MS) e.beendet = true;
        const { server, empfangen, gelernt, archivTag, gezaehlt, ...rest } = e;
        fahrten[u] = { ...rest, Alter: Math.round((jetzt - empfangen) / 1000) };
      }
      const fahrzeuge = {};
      for (const [n, f] of Object.entries(this.fahrzeuge)) {
        if (jetzt - f.empfangen > GUELTIG_MS) { delete this.fahrzeuge[n]; continue; }
        const { server, empfangen, bewegtUm, bewegtPos, Fahrer, FahrerId, FahrerNr, Dienst, ...rest } = f; // Fahrerdaten nur in der Leitstelle
        fahrzeuge[n] = rest;
      }
      return json({ stand: Math.floor(jetzt / 1000), letzteMeldung: this.letzteMeldung ? Math.floor(this.letzteMeldung / 1000) : null, fahrten, fahrzeuge,
        manuell: this.manuellAktiv(), wetter: this.wetter ? this.wetter.zustand : null });
    }
    return json({ fehler: "unbekannt" }, 404);
  }
}

// Zugang zum normalen N-Bus-Bot für den Bewerbungs-Worker (Rolle Fahrschüler, Nachrichten). Nur über die
// Service-Bindung BOT erreichbar, nicht aus dem Internet. So liegt der Bot-Token nur hier (DISCORD_TOKEN).
const BOT_WEGE = [
  ["GET", /^\/users\/@me$/], ["GET", /^\/guilds\/\d+\/roles$/], ["GET", /^\/guilds\/\d+\/members\/\d+$/],
  ["PUT", /^\/guilds\/\d+\/members\/\d+\/roles\/\d+$/], ["GET", /^\/channels\/\d+$/],
  ["POST", /^\/channels\/\d+\/messages$/], ["GET", /^\/channels\/\d+\/webhooks$/], ["POST", /^\/channels\/\d+\/webhooks$/],
];
export class BotZugang extends WorkerEntrypoint {
  async fetch(req) {
    const pfad = new URL(req.url).pathname;
    if (!BOT_WEGE.some(([m, r]) => m === req.method && r.test(pfad))) return json({ message: "nicht erlaubt" }, 405);
    const token = String(this.env.DISCORD_TOKEN || "").trim();
    if (!token) return json({ message: "DISCORD_TOKEN fehlt im Worker ibis-echtzeit" }, 401);
    const h = { Authorization: "Bot " + token, "Content-Type": "application/json", "User-Agent": "DiscordBot (https://spottingmg.github.io/nbusexpert/, 1)" };
    const grund = req.headers.get("X-Audit-Log-Reason");
    if (grund) h["X-Audit-Log-Reason"] = grund;
    return fetch((this.env.DISCORD_API || "https://discord.com/api/v10") + pfad, { method: req.method, headers: h, body: req.method === "POST" ? await req.text() : undefined });
  }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const pfad = new URL(req.url).pathname;
    if (!["/", "/datenzentrale", "/manuell", "/dienstplan", "/server", "/server/melden", "/nachrichten", "/busse", "/shifts", "/personal", "/fahrplan", "/echtzeit", "/strassen", "/meldungen", "/login", "/login/discord", "/login/fahrer", "/archiv", "/verlauf", "/logout", "/nutzer", "/ping", "/leitstelle", "/sprechwunsch", "/sprechwunsch/annehmen", "/sprechwunsch/beenden", "/sprechwunsch/rufen", "/discord", "/prognose", "/wegpunkte", "/inhalte", "/bild"].includes(pfad) && !/^\/bild\/[0-9a-z-]{8,60}$/.test(pfad)) return json({ fehler: "unbekannt" }, 404);
    const roblox = ["/fahrplan", "/echtzeit", "/strassen"].includes(pfad);
    if (req.method === "POST" && roblox) {
      if (!env.TOKEN) return json({ fehler: "Secret TOKEN fehlt im Worker" }, 500);
      if (req.headers.get("Authorization") !== "Bearer " + env.TOKEN) return json({ fehler: "falsches Token" }, 401);
    } else if (req.method !== "GET" && req.method !== "POST") {
      return json({ fehler: "Methode nicht erlaubt" }, 405);
    }
    try {
      const stub = env.SPEICHER.get(env.SPEICHER.idFromName("netz"));
      return await stub.fetch(req);
    } catch (e) {
      return json({ fehler: "Speicher: " + e.message }, 500);
    }
  },
};
