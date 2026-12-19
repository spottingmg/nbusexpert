// N-Bus Auskunft – Worker
// POST /fahrplan  (Roblox, mit Token)  -> Fahrplan speichern
// POST /echtzeit  (Roblox, mit Token)  -> Echtzeit eines Spielservers übernehmen
// GET  /fahrplan  (Website)            -> gespeicherter Fahrplan
// GET  /echtzeit  (Website)            -> Echtzeit aller Spielserver zusammen
// Das Token steht als Secret "TOKEN" in den Einstellungen des Workers.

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

const GUELTIG_MS = 90 * 1000;          // laufende Fahrt ohne neue Meldung gilt danach als beendet
const AUFHEBEN_MS = 6 * 60 * 60 * 1000; // beendete Fahrten (mit ihren Ist-Zeiten) so lange aufheben

export class Speicher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.echtzeit = {}; // [Umlauf] = { ...Daten, server, empfangen }
    this.letzteMeldung = null;
    // Cloudflare legt den Speicher nach kurzer Ruhe schlafen: Stand aus dem Speicher zurückholen
    ctx.blockConcurrencyWhile(async () => {
      const d = await ctx.storage.get(["echtzeit", "letzteMeldung"]);
      this.echtzeit = d.get("echtzeit") || {};
      this.letzteMeldung = d.get("letzteMeldung") || null;
    });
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
    if (pfad === "/echtzeit") {
      const jetzt = Date.now();
      if (req.method === "POST") {
        const d = await req.json();
        const server = String(d.server || "unbekannt");
        // Fahrten dieses Servers, die nicht mehr gemeldet werden, sind beendet: Ist-Zeiten bleiben gespeichert
        for (const [u, e] of Object.entries(this.echtzeit)) if (e.server === server && !(u in (d.fahrten || {}))) e.beendet = true;
        for (const [u, e] of Object.entries(d.fahrten || {})) this.echtzeit[u] = { ...e, server, empfangen: jetzt, beendet: !!e.Fertig };
        this.letzteMeldung = jetzt;
        await this.ctx.storage.put({ echtzeit: this.echtzeit, letzteMeldung: jetzt });
        return json({ ok: true, fahrten: Object.keys(d.fahrten || {}).length });
      }
      const fahrten = {};
      for (const [u, e] of Object.entries(this.echtzeit)) {
        if (jetzt - e.empfangen > AUFHEBEN_MS) { delete this.echtzeit[u]; continue; }
        if (!e.beendet && jetzt - e.empfangen > GUELTIG_MS) e.beendet = true;
        const { server, empfangen, ...rest } = e;
        fahrten[u] = { ...rest, Alter: Math.round((jetzt - empfangen) / 1000) };
      }
      return json({ stand: Math.floor(jetzt / 1000), letzteMeldung: this.letzteMeldung ? Math.floor(this.letzteMeldung / 1000) : null, fahrten });
    }
    return json({ fehler: "unbekannt" }, 404);
  }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const pfad = new URL(req.url).pathname;
    if (pfad === "/") return json({ dienst: "N-Bus Auskunft", wege: ["/fahrplan", "/echtzeit"] });
    if (pfad !== "/fahrplan" && pfad !== "/echtzeit") return json({ fehler: "unbekannt" }, 404);
    if (req.method === "POST") {
      if (!env.TOKEN) return json({ fehler: "Secret TOKEN fehlt im Worker" }, 500);
      if (req.headers.get("Authorization") !== "Bearer " + env.TOKEN) return json({ fehler: "falsches Token" }, 401);
    } else if (req.method !== "GET") {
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
