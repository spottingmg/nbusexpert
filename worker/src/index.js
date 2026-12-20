// N-Bus Auskunft – Worker
// POST /fahrplan  (Roblox, mit Token)  -> Fahrplan speichern
// POST /echtzeit  (Roblox, mit Token)  -> Echtzeit eines Spielservers übernehmen
// GET  /fahrplan  (Website)            -> gespeicherter Fahrplan
// GET  /echtzeit  (Website)            -> Echtzeit aller Spielserver zusammen
// POST /strassen  (Roblox, mit Token)  -> Straßennetz aus dem Spiel (einmal pro Serverstart)
// GET  /strassen  (Website)            -> Straßennetz für die Livekarte
// GET  /meldungen (alle)               -> live eingetragene Störungen, Baustellen, Steigänderungen
// POST /meldungen (angemeldet)         -> { neu: {...} }, { aendern: id, meldung: {...} } oder { loeschen: id }
// POST /login     { name, passwort }   -> { token, name, rolle }  Name = erlaubter Nutzername (Admin, Leitstelle, …), Passwort = Secret ADMIN
// POST /logout    (angemeldet)         -> Sitzung beenden
// GET  /nutzer    (Admin)              -> erlaubte Nutzernamen;  POST /nutzer { neu: name } oder { loeschen: name }
// POST /ping      (angemeldet)         -> Online-Status
// GET  /leitstelle (angemeldet)        -> alle Fahrzeuge mit Fahrer/Kurs/Stillstand, Sprechwünsche, wer online ist
// POST /sprechwunsch (Roblox, Token)   -> { liste: [...] } neue Sprechwünsche vom IVU-Knopf "Leitstelle"
// GET  /sprechwunsch (Roblox, Token)   -> angenommene Sprechwünsche (für den Hinweis im IVU), danach als zugestellt markiert
// POST /sprechwunsch/annehmen|beenden (angemeldet) { id }
// Secrets in den Einstellungen des Workers: TOKEN (Roblox) und ADMIN (Hauptpasswort; fehlt es, gilt TOKEN)
// optional: DISCORD_WEBHOOK – bei "Annehmen" bekommt diese Adresse { typ:"sprechwunsch", ... } (für den Discord-Bot)
// Schutz: nur freigegebene Nutzernamen, nach 5 Fehlversuchen 15 Minuten Sperre je Adresse, Anmeldung 30 Tage gültig

import { DurableObject } from "cloudflare:workers";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const json = (daten, status = 200) =>
  new Response(typeof daten === "string" ? daten : JSON.stringify(daten), {
    status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

// ---------- Anmeldung
const SITZUNG_MS = 30 * 24 * 60 * 60 * 1000; // Anmeldung bleibt 30 Tage gültig
const SPERRE_MS = 15 * 60 * 1000, MAX_FEHLER = 5;
const gleich = (a, b) => { if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };
const nameOk = n => typeof n === "string" && /^[A-Za-z0-9ÄÖÜäöüß _.-]{2,30}$/.test(n.trim());

const GUELTIG_MS = 90 * 1000;          // laufende Fahrt ohne neue Meldung gilt danach als beendet
const AUFHEBEN_MS = 6 * 60 * 60 * 1000; // beendete Fahrten (mit ihren Ist-Zeiten) so lange aufheben

export class Speicher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.echtzeit = {}; // [Umlauf] = { ...Daten, server, empfangen }
    this.fahrzeuge = {}; // [Fahrzeug] = { Linie, Route, Ziel, Front, Position, ..., server, empfangen, bewegtUm, bewegtPos }
    this.online = {};    // [Nutzername] = zuletzt gesehen (ms)
    this.letzteMeldung = null;
    // Cloudflare legt den Speicher nach kurzer Ruhe schlafen: Stand aus dem Speicher zurückholen
    ctx.blockConcurrencyWhile(async () => {
      const d = await ctx.storage.get(["echtzeit", "letzteMeldung", "fahrzeuge"]);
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
    if (!(await this.rollen()).some(r => r.toLowerCase() === s.name.toLowerCase())) return null; // Name inzwischen entfernt
    this.online[s.name] = Date.now();
    return { ...s, token };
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
    return json({ fahrzeuge, sprechwuensche: wuensche, online: this.onlineListe(), ich: s.name });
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
        // derselbe Wagen drückt mehrmals: offenen Wunsch nur auffrischen
        const offen = liste.find(x => x.status === "offen" && x.Fahrzeug === w.Fahrzeug);
        if (offen) { offen.zeit = jetzt; offen.anzahl = (offen.anzahl || 1) + 1; continue; }
        liste.push({ ...w, id: crypto.randomUUID().slice(0, 8), zeit: jetzt, status: "offen" });
      }
      await this.ctx.storage.put("sprechwuensche", liste);
      return json({ ok: true });
    }
    if (pfad === "/sprechwunsch" && req.method === "GET") {
      if (!robloxOk) return json({ fehler: "falsches Token" }, 401);
      const antworten = liste.filter(w => w.status !== "offen" && !w.zugestellt);
      antworten.forEach(w => { w.zugestellt = true; });
      if (antworten.length) await this.ctx.storage.put("sprechwuensche", liste);
      return json({ antworten: antworten.map(w => ({ id: w.id, Fahrzeug: w.Fahrzeug, status: w.status, disponent: w.disponent })) });
    }
    const s = await this.sitzung(req);
    if (!s) return json({ fehler: "nicht angemeldet" }, 401);
    const d = await req.json().catch(() => ({}));
    const w = liste.find(x => x.id === String(d.id || ""));
    if (!w) return json({ fehler: "Sprechwunsch nicht gefunden" }, 404);
    if (pfad === "/sprechwunsch/annehmen") {
      if (w.status !== "offen") return json({ fehler: `schon angenommen von ${w.disponent}` }, 409);
      Object.assign(w, { status: "angenommen", disponent: s.name, angenommenUm: jetzt, zugestellt: false });
      if (this.env.DISCORD_WEBHOOK) {
        // für den Discord-Bot: Fahrer in den Sprechkanal holen (Bot folgt später)
        this.ctx.waitUntil(fetch(this.env.DISCORD_WEBHOOK, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ typ: "sprechwunsch", id: w.id, fahrer: w.Fahrer, fahrerId: w.FahrerId, fahrerNr: w.FahrerNr, fahrzeug: w.Fahrzeug, linie: w.Linie, kurs: w.Kurs, disponent: s.name }) }).catch(() => {}));
      }
    } else if (pfad === "/sprechwunsch/beenden") {
      Object.assign(w, { status: "erledigt", erledigtVon: s.name, erledigtUm: jetzt, zugestellt: false }); // IVU zeigt "Gespräch beendet"
    } else return json({ fehler: "unbekannt" }, 404);
    await this.ctx.storage.put("sprechwuensche", liste);
    return json({ ok: true, sprechwunsch: w });
  }
  // erlaubte Nutzernamen (Rollen); "Admin" gibt es immer
  async rollen() {
    const r = (await this.ctx.storage.get("rollen")) || ["Admin", "Leitstelle"];
    return r.some(x => x.toLowerCase() === "admin") ? r : ["Admin", ...r];
  }
  async login(req) {
    if (req.method !== "POST") return json({ fehler: "Methode nicht erlaubt" }, 405);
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

  async fetch(req) {
    const pfad = new URL(req.url).pathname;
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
    if (pfad === "/logout") { const s = await this.sitzung(req); if (s) await this.ctx.storage.delete("sitzung:" + s.token); return json({ ok: true }); }
    if (pfad === "/nutzer") return this.nutzer(req);
    if (pfad === "/ping") { const s = await this.sitzung(req); return s ? json({ ok: true, online: this.onlineListe() }) : json({ fehler: "nicht angemeldet" }, 401); }
    if (pfad === "/leitstelle") return this.leitstelle(req);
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
    if (pfad === "/echtzeit") {
      const jetzt = Date.now();
      if (req.method === "POST") {
        const d = await req.json();
        const server = String(d.server || "unbekannt");
        // Fahrten dieses Servers, die nicht mehr gemeldet werden, sind beendet: Ist-Zeiten bleiben gespeichert
        for (const [u, e] of Object.entries(this.echtzeit)) if (e.server === server && !(u in (d.fahrten || {}))) e.beendet = true;
        for (const [u, e] of Object.entries(d.fahrten || {})) this.echtzeit[u] = { ...e, server, empfangen: jetzt, beendet: !!e.Fertig };
        for (const [n, f] of Object.entries(this.fahrzeuge)) if (f.server === server && !(n in (d.fahrzeuge || {}))) delete this.fahrzeuge[n];
        for (const [n, f] of Object.entries(d.fahrzeuge || {})) {
          const alt = this.fahrzeuge[n], p = f.Position;
          const bewegt = !alt || !alt.bewegtPos || !p || Math.hypot(p.x - alt.bewegtPos.x, p.z - alt.bewegtPos.z) > 8;
          this.fahrzeuge[n] = { ...f, server, empfangen: jetzt, bewegtUm: bewegt ? jetzt : alt.bewegtUm, bewegtPos: bewegt ? p : alt.bewegtPos };
        }
        this.letzteMeldung = jetzt;
        await this.ctx.storage.put({ echtzeit: this.echtzeit, letzteMeldung: jetzt, fahrzeuge: this.fahrzeuge });
        return json({ ok: true, fahrten: Object.keys(d.fahrten || {}).length });
      }
      const fahrten = {};
      for (const [u, e] of Object.entries(this.echtzeit)) {
        if (jetzt - e.empfangen > AUFHEBEN_MS) { delete this.echtzeit[u]; continue; }
        if (!e.beendet && jetzt - e.empfangen > GUELTIG_MS) e.beendet = true;
        const { server, empfangen, ...rest } = e;
        fahrten[u] = { ...rest, Alter: Math.round((jetzt - empfangen) / 1000) };
      }
      const fahrzeuge = {};
      for (const [n, f] of Object.entries(this.fahrzeuge)) {
        if (jetzt - f.empfangen > GUELTIG_MS) { delete this.fahrzeuge[n]; continue; }
        const { server, empfangen, bewegtUm, bewegtPos, Fahrer, FahrerId, FahrerNr, Dienst, ...rest } = f; // Fahrerdaten nur in der Leitstelle
        fahrzeuge[n] = rest;
      }
      return json({ stand: Math.floor(jetzt / 1000), letzteMeldung: this.letzteMeldung ? Math.floor(this.letzteMeldung / 1000) : null, fahrten, fahrzeuge });
    }
    return json({ fehler: "unbekannt" }, 404);
  }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const pfad = new URL(req.url).pathname;
    if (pfad === "/") return json({ dienst: "N-Bus Auskunft", wege: ["/fahrplan", "/echtzeit", "/strassen", "/meldungen", "/login"] });
    if (!["/fahrplan", "/echtzeit", "/strassen", "/meldungen", "/login", "/logout", "/nutzer", "/ping", "/leitstelle", "/sprechwunsch", "/sprechwunsch/annehmen", "/sprechwunsch/beenden"].includes(pfad)) return json({ fehler: "unbekannt" }, 404);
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
