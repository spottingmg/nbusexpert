// =====================================================================
//  N-Bus Bewerbungen – Cloudflare Worker
//  Discord-Login (nur Mitglieder des N-Bus-Servers), Roblox-Verifizierung,
//  serverseitiger Timer (60 Min., pausiert bei geschlossener Seite),
//  Fragenpool, Anti-Betrug-Auswertung, KI-Prüfung (Sapling), Admin-API.
//  Einrichtung: siehe ANLEITUNG.md
// =====================================================================

import { WorkerEntrypoint } from "cloudflare:workers";

const LIMIT_MS = 60 * 60 * 1000;   // 60 Minuten Bearbeitungszeit
const GRACE_MS = 10 * 1000;        // kleine Nachfrist für die letzte Speicherung
const GAP_MS = 90 * 1000;          // Lücke ohne Lebenszeichen = Seite war geschlossen (Pause)
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_TEXT = 1500;
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;

// ---------------------------------------------------------------------
//  Fragenpool. "a" = Index der richtigen Antwort (geht nie an Bewerber).
//  trick: true = Fangfrage (wird im Admin markiert).
// ---------------------------------------------------------------------
// Die Fragen und Lösungen stehen NICHT im Code (der liegt öffentlich auf GitHub), sondern in der Datenbank:
// Adminseite → Einrichtung → „Fragen-Datei hochladen“ (Datei nbus-fragen.json, nur beim Team).
let POOL = [], POOL_BY_ID = {}, poolGeladen = 0;
async function fragenLaden(env, neu = false) {
  if (!neu && poolGeladen && Date.now() - poolGeladen < 60_000) return;
  const r = await env.DB.prepare("SELECT v FROM einstellungen WHERE k = 'fragen'").first();
  try { POOL = r ? JSON.parse(r.v) : []; } catch { POOL = []; }
  POOL_BY_ID = Object.fromEntries(POOL.map(q => [q.id, q])); poolGeladen = Date.now();
}
// Prüft eine hochgeladene Fragen-Datei
function fragenPruefen(liste) {
  if (!Array.isArray(liste) || liste.length < 10) return "Die Datei enthält keine gültige Fragenliste.";
  const ids = new Set();
  for (const q of liste) {
    if (!q || typeof q.id !== "string" || ids.has(q.id)) return "Jede Frage braucht eine eigene id.";
    ids.add(q.id);
    if (!CAT_ORDER.includes(q.cat) || !["mc", "text"].includes(q.type) || typeof q.q !== "string") return `Frage ${q.id}: cat, type oder q fehlt.`;
    if (q.type === "mc" && (!Array.isArray(q.o) || q.o.length < 2 || !Number.isInteger(q.a) || q.a < 0 || q.a >= q.o.length)) return `Frage ${q.id}: Antworten (o) oder richtige Antwort (a) fehlen.`;
  }
  for (const r of PICK) if (liste.filter(q => q.cat === r.cat && q.type === r.type).length < r.n) return `Zu wenige Fragen für ${r.cat}/${r.type} (mindestens ${r.n}).`;
  return null;
}
const CAT_ORDER = ["person", "technik", "betrieb", "verkehr"];
const PICK = [
  { cat: "person", type: "text", n: 3 }, { cat: "person", type: "mc", n: 1 },
  { cat: "technik", type: "mc", n: 4 }, { cat: "technik", type: "text", n: 1 },
  { cat: "betrieb", type: "mc", n: 4 }, { cat: "betrieb", type: "text", n: 1 },
  { cat: "verkehr", type: "mc", n: 4 }, { cat: "verkehr", type: "text", n: 1 },
];

const CODE_WORDS = ["Bus", "Linie", "Ampel", "Hafen", "Tiger", "Falke", "Biber", "Otter", "Anker", "Kompass",
  "Laterne", "Rakete", "Planet", "Insel", "Apfel", "Birne", "Kiwi", "Sonne", "Wolke", "Regen", "Kreisel", "Tunnel",
  "Bahnhof", "Markt", "Garten", "Spiegel", "Lenkrad", "Depot", "Ticket", "Blinker", "Gitarre", "Pinguin", "Delfin",
  "Zebra", "Kaktus", "Leuchtturm", "Drache", "Fuchs", "Eule", "Wal"];

const AI_PHRASES = ["als ki", "als sprachmodell", "als künstliche intelligenz", "ich hoffe, das hilft", "zusammenfassend",
  "insgesamt lässt sich", "es ist wichtig zu beachten", "es ist wichtig, zu beachten", "darüber hinaus", "abschließend lässt sich",
  "fazit:", "gerne helfe ich", "hier ist eine", "hier sind einige", "selbstverständlich!", "im folgenden", "zunächst einmal ist"];

// =====================================================================
//  Einstieg
// =====================================================================
// Text-Variablen aus dem Dashboard ohne Leerzeichen am Anfang/Ende verwenden
function sauber(env) {
  const o = {};
  for (const k in env) o[k] = typeof env[k] === "string" ? env[k].trim() : env[k];
  return o;
}

// Nur intern (Service-Binding PERSONAL im Worker ibis-echtzeit): bestätigte Verknüpfungen Discord ↔ Roblox für die Seite „Personal“
export class Personaldaten extends WorkerEntrypoint {
  // Einmal-Anmeldung eines Fahrers einlösen: Token -> { id, name } oder null
  async anmeldung(token) {
    await ensureSchema(this.env);
    const s = await this.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ? AND is_admin = 0 RETURNING discord_id, name, expires").bind(await sha256(String(token))).first();
    return s && s.expires > now() ? { id: String(s.discord_id), name: s.name } : null;
  }
  async links() {
    await ensureSchema(this.env);
    const { results: a } = await this.env.DB.prepare("SELECT discord_id, roblox_id, roblox_name FROM links").all();
    const { results: b } = await this.env.DB.prepare("SELECT discord_id, roblox_id, roblox_name FROM applications WHERE status = 'accepted' AND roblox_verified = 1 AND roblox_id IS NOT NULL").all();
    const da = new Set(a.map(x => x.discord_id));
    return [...a, ...b.filter(x => !da.has(x.discord_id))].map(x => ({ discord: String(x.discord_id), id: String(x.roblox_id), name: x.roblox_name || "" }));
  }
}

export default {
  async fetch(req, env, ctx) {
    env = sauber(env);
    try { return await handle(req, env, ctx); }
    catch (e) { console.error(e && e.stack || e); return json(req, env, { error: "Interner Fehler. Bitte versuche es gleich noch einmal." }, 500); }
  },
  async scheduled(event, env, ctx) {
    env = sauber(env); ctx.waitUntil(ensureSchema(env).then(() => fragenLaden(env)).then(() => cleanup(env))); },
};

async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });

  await ensureSchema(env);
  await fragenLaden(env);
  if (["/status", "/auth/callback", "/api/me", "/api/start", "/api/submit", "/api/roblox/oauth", "/api/admin/me"].includes(p)) env.OFFEN = await bewerbungOffen(env);
  if (p === "/status" && req.method === "GET") return json(req, env, { offen: env.OFFEN }); // öffentlich: werden gerade Bewerbungen angenommen?
  if (p === "/auth/discord" && req.method === "GET") return authStart(req, env, url);
  if (p === "/verknuepfen" && req.method === "GET") return Response.redirect(new URL(req.url).origin + "/auth/discord?mode=link", 302);
  if (p === "/auth/roblox" && req.method === "GET") return robloxStart(req, env, url);
  if (p === "/auth/roblox/callback" && req.method === "GET") return robloxCallback(req, env, url, ctx);
  if (p === "/auth/callback" && req.method === "GET") return authCallback(req, env, url, ctx);
  if (!p.startsWith("/api/")) return new Response("N-Bus Bewerbungen", { headers: { "Content-Type": "text/plain; charset=utf-8" } });

  // Nur von der eigenen Website
  const origin = req.headers.get("Origin");
  if (origin && !allowedOrigins(env).includes(origin)) return json(req, env, { error: "Nicht erlaubt." }, 403);

  const ip = await ipHash(req, env);
  if (!(await rateLimit(env, "api:" + ip, 240, 60_000))) return json(req, env, { error: "Zu viele Anfragen. Bitte kurz warten." }, 429);

  let body = {};
  if (req.method === "POST") {
    const raw = await req.text();
    if (raw.length > (p === "/api/admin/fragen" ? 300_000 : 20_000)) return json(req, env, { error: "Anfrage zu groß." }, 413);
    try { body = raw ? JSON.parse(raw) : {}; } catch { return json(req, env, { error: "Ungültige Anfrage." }, 400); }
    if (typeof body !== "object" || body === null || Array.isArray(body)) body = {};
  }

  // ---------- Admin ----------
  if (p.startsWith("/api/admin/")) {
    const s = await session(req, env, true);
    if (!s) return json(req, env, { error: "Bitte als Admin anmelden." }, 401);
    if (p === "/api/admin/list" && req.method === "GET") return adminList(req, env);
    if (p === "/api/admin/app" && req.method === "GET") return adminDetail(req, env, url.searchParams.get("id"));
    if (p === "/api/admin/action" && req.method === "POST") return adminAction(req, env, ctx, s, body);
    if (p === "/api/admin/offen" && req.method === "POST") {
      if (typeof body.offen !== "boolean") return err(req, env, "offen fehlt.");
      await env.DB.prepare("INSERT INTO einstellungen (k, v) VALUES ('offen', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(body.offen ? "1" : "0").run();
      await audit(env, s.discord_id || s.name || "admin", body.offen ? "bewerbung_auf" : "bewerbung_zu", null, "");
      return json(req, env, { ok: true, offen: body.offen });
    }
    if (p === "/api/admin/fragen" && req.method === "POST") {
      const fehler = fragenPruefen(body.fragen);
      if (fehler) return err(req, env, fehler);
      await env.DB.prepare("INSERT INTO einstellungen (k, v) VALUES ('fragen', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(body.fragen)).run();
      await fragenLaden(env, true);
      await audit(env, s.discord_id || s.name || "admin", "fragen", "-", String(POOL.length));
      return json(req, env, { ok: true, fragen: POOL.length });
    }
    if (p === "/api/admin/me" && req.method === "GET") {
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM links").first();
      const { results: neu } = await env.DB.prepare("SELECT discord_name, roblox_name FROM applications WHERE status = 'accepted' AND announced_at IS NULL ORDER BY decided_at").all();
      return json(req, env, { name: s.name, id: s.discord_id, offen: env.OFFEN, announce: { ready: !!(env.BOT && env.NOTIFY_CHANNEL_ID), neu: neu.map(n => ({ discord: n.discord_name, roblox: n.roblox_name })) },
        setup: { robloxLogin: !!env.ROBLOX_CLIENT_ID, bot: !!env.BOT, loginNeu: !!env.DISCORD_LOGIN_SECRET, loginRedirect: env.REDIRECT_URI, links: n?.n || 0,
        fragen: POOL.length, linkUrl: new URL(req.url).origin + "/verknuepfen", robloxRedirect: robloxRedirect(req, env) } });
    }
    if (p === "/api/admin/logout" && req.method === "POST") {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(s.token_hash).run();
      return json(req, env, { ok: true });
    }
    return json(req, env, { error: "Unbekannt." }, 404);
  }

  // ---------- Bewerber ----------
  const s = await session(req, env, false);
  if (!s) return json(req, env, { error: "Bitte melde dich mit Discord an." }, 401);
  if (p === "/api/logout" && req.method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(s.token_hash).run();
    return json(req, env, { ok: true });
  }
  let app = await env.DB.prepare("SELECT * FROM applications WHERE discord_id = ?").bind(s.discord_id).first();
  if (!app) return json(req, env, { error: "Bitte melde dich erneut mit Discord an." }, 401);

  if (p === "/api/me" && req.method === "GET") { app = await tick(env, ctx, app); return json(req, env, publicState(app, env)); }
  if (p === "/api/roblox/oauth" && req.method === "POST") return robloxOauthBegin(req, env, app);
  // Bestätigung nur noch über „Mit Roblox anmelden“ (der alte Profil-Code ist abgeschaltet)
  if (p === "/api/start" && req.method === "POST") return startApp(req, env, app, body, ip);
  if (p === "/api/beat" && req.method === "POST") return beat(req, env, ctx, app, body);
  if (p === "/api/answer" && req.method === "POST") return saveAnswer(req, env, ctx, app, body);
  if (p === "/api/submit" && req.method === "POST") {
    app = await tick(env, ctx, app);
    if (app.status === "in_progress") await finalize(env, ctx, app, false);
    return json(req, env, publicState(app, env));
  }
  return json(req, env, { error: "Unbekannt." }, 404);
}

// =====================================================================
//  Hilfsfunktionen
// =====================================================================
const now = () => Date.now();
// Bewerbungen offen? Schalter auf der Adminseite. Ohne Eintrag (Stand 31.12.2026) geschlossen
async function bewerbungOffen(env) { return (await env.DB.prepare("SELECT v FROM einstellungen WHERE k = 'offen'").first())?.v === "1"; }
const ZU = "Die Bewerbungen sind zurzeit geschlossen.";
const list = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
const allowedOrigins = env => list(env.FRONTEND_ORIGIN);

function cors(req, env) {
  const origin = req.headers.get("Origin");
  const h = { "Vary": "Origin" };
  if (origin && allowedOrigins(env).includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}
function json(req, env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors(req, env) },
  });
}
const err = (req, env, msg, status = 400) => json(req, env, { error: msg }, status);

function b64url(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function randToken(n = 32) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a); }
async function sha256(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return b64url(new Uint8Array(d)); }
async function hmac(key, s) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(s))));
}
function randInt(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const clampInt = (v, lo, hi) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo; };
const snowflakeTime = id => { try { return Number((BigInt(id) >> 22n) + 1420070400000n); } catch { return null; } };

async function ipHash(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "unbekannt";
  return (await hmac(env.SESSION_SECRET || "bitte-setzen", "ip:" + ip)).slice(0, 22);
}

async function rateLimit(env, key, max, windowMs) {
  const t = now();
  const r = await env.DB.prepare(
    `INSERT INTO rate (k, n, reset) VALUES (?1, 1, ?2)
     ON CONFLICT(k) DO UPDATE SET
       n = CASE WHEN reset < ?3 THEN 1 ELSE n + 1 END,
       reset = CASE WHEN reset < ?3 THEN ?2 ELSE reset END
     RETURNING n`).bind(key, t + windowMs, t).first();
  return !r || r.n <= max;
}

async function audit(env, actor, action, appId, detail) {
  await env.DB.prepare("INSERT INTO audit (at, actor, action, app_id, detail) VALUES (?, ?, ?, ?, ?)")
    .bind(now(), actor, action, appId || null, String(detail || "").slice(0, 500)).run();
}

async function session(req, env, needAdmin) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{30,})$/);
  if (!m) return null;
  const s = await env.DB.prepare("SELECT * FROM sessions WHERE token_hash = ?").bind(await sha256(m[1])).first();
  if (!s || s.expires < now()) return null;
  if (needAdmin !== !!s.is_admin) return null;   // Admin- und Bewerber-Sitzungen strikt getrennt
  return s;
}

// =====================================================================
//  Discord-Login
// =====================================================================
// Anmeldung über die App des normalen Bots, sobald deren Client Secret als DISCORD_LOGIN_SECRET eingetragen ist.
// Bis dahin läuft sie über die alte Bewerbungs-App (DISCORD_CLIENT_ID + DISCORD_CLIENT_SECRET).
const loginApp = env => env.DISCORD_LOGIN_SECRET ? { id: env.DISCORD_BOT_ID, secret: env.DISCORD_LOGIN_SECRET } : { id: env.DISCORD_CLIENT_ID, secret: env.DISCORD_CLIENT_SECRET };
async function authStart(req, env, url) {
  const m = url.searchParams.get("mode"), mode = m === "admin" || m === "link" || m === "intern" ? m : "apply";
  if (!(await rateLimit(env, "auth:" + await ipHash(req, env), 20, 600_000)))
    return new Response("Zu viele Anmeldeversuche. Bitte 10 Minuten warten.", { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const state = randToken(24);
  await env.DB.prepare("INSERT INTO oauth_states (state, mode, expires) VALUES (?, ?, ?)").bind(state, mode, now() + 600_000).run();
  const q = new URLSearchParams({
    client_id: loginApp(env).id, response_type: "code", redirect_uri: env.REDIRECT_URI,
    scope: "identify guilds.members.read", state, prompt: "none",
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: "https://discord.com/oauth2/authorize?" + q,
      "Set-Cookie": `nb_state=${state}; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
}

async function authCallback(req, env, url, ctx) {
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  const cookie = (req.headers.get("Cookie") || "").match(/(?:^|;\s*)nb_state=([A-Za-z0-9_-]+)/)?.[1];
  const back = (mode, params) => new Response(null, {
    status: 302,
    headers: {
      Location: (mode === "admin" ? env.ADMIN_URL : mode === "intern" ? env.INTERN_URL : env.FRONTEND_URL) + "#" + new URLSearchParams(params),
      "Set-Cookie": "nb_state=; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    },
  });
  if (!state) return back("apply", { error: "login" });
  const st = await env.DB.prepare("DELETE FROM oauth_states WHERE state = ? RETURNING mode, expires").bind(state).first();
  const mode = st?.mode || "apply";
  if (url.searchParams.get("error")) return back(mode, { error: "abgebrochen" });
  if (!st || st.expires < now() || !code || state !== cookie) return back(mode, { error: "login" });

  const app = loginApp(env), basic = "Basic " + btoa(app.id + ":" + app.secret);
  const tr = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: env.REDIRECT_URI }),
  });
  if (!tr.ok) return back(mode, { error: "login" });
  const tok = await tr.json();
  const H = { Authorization: "Bearer " + tok.access_token };
  const ur = await fetch("https://discord.com/api/v10/users/@me", { headers: H });
  if (!ur.ok) return back(mode, { error: "login" });
  const user = await ur.json();
  const mr = await fetch(`https://discord.com/api/v10/users/@me/guilds/${env.DISCORD_GUILD_ID}/member`, { headers: H });
  const member = mr.ok ? await mr.json() : null;
  // Discord-Zugang sofort wieder zurückgeben – wir brauchen ihn nicht weiter
  ctx.waitUntil(fetch("https://discord.com/api/v10/oauth2/token/revoke", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic },
    body: new URLSearchParams({ token: tok.access_token, token_type_hint: "access_token" }),
  }).catch(() => {}));

  const name = (user.global_name ? `${user.global_name} (@${user.username})` : "@" + user.username).slice(0, 80);
  let isAdmin = 0;
  if (mode === "admin" || mode === "intern") {   // intern = Anmeldung auf der internen Auskunft (gleiche Admin-Liste)
    const roles = list(env.ADMIN_ROLLEN); // nur nach Discord-Rolle, siehe wrangler.toml
    isAdmin = (member?.roles || []).some(r => roles.includes(r)) ? 1 : 0;
    // Interne Auskunft: auch Fahrer dürfen rein (nur lesen). Ob die Rolle reicht, prüft der Worker ibis-echtzeit
    if (!isAdmin && (mode === "admin" || !member)) { await audit(env, user.id, "admin_denied", null, name); return back(mode, { error: "keinadmin" }); }
  } else if (mode === "link") {
    if (!member) return htmlPage("Nicht auf dem Server", `Du musst zuerst dem N-Bus-Discord-Server beitreten.`, false);
    const state = randToken(24), verifier = randToken(48);
    await env.DB.prepare("INSERT INTO roblox_states (state, kind, discord_id, discord_name, verifier, expires) VALUES (?, 'link', ?, ?, ?, ?)")
      .bind(state, user.id, name, verifier, now() + 600_000).run();
    return new Response(null, { status: 302, headers: { Location: new URL(req.url).origin + "/auth/roblox?s=" + state, "Set-Cookie": "nb_state=; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0", "Cache-Control": "no-store" } });
  } else {
    if (!member) return back("apply", { error: "keinmitglied" });
    // geschlossen: nur wer schon eine Bewerbung hat, darf noch rein (Stand ansehen, angefangene zu Ende schreiben)
    if (!env.OFFEN && !(await env.DB.prepare("SELECT id FROM applications WHERE discord_id = ?").bind(user.id).first())) return back("apply", { error: "geschlossen" });
    const ip = await ipHash(req, env);
    await env.DB.prepare(
      `INSERT INTO applications (id, discord_id, discord_name, discord_created, discord_joined, status, ip_hash, ua, created_at)
       VALUES (?, ?, ?, ?, ?, 'verify', ?, ?, ?)
       ON CONFLICT(discord_id) DO UPDATE SET discord_name = excluded.discord_name, discord_joined = excluded.discord_joined`)
      .bind(randToken(9), user.id, name, snowflakeTime(user.id), Date.parse(member.joined_at) || null, ip,
        (req.headers.get("User-Agent") || "").slice(0, 200), now()).run();
    // Schon über den Bot verknüpft? Dann ist Roblox sofort bestätigt.
    const link = await env.DB.prepare("SELECT * FROM links WHERE discord_id = ?").bind(user.id).first();
    if (link) await applyLink(env, user.id, link, "verknüpfung");
  }
  const token = randToken(32);
  await env.DB.prepare("INSERT INTO sessions (token_hash, discord_id, name, is_admin, expires) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(token), user.id, name, isAdmin, now() + (isAdmin ? ADMIN_SESSION_MS : mode === "intern" ? 5 * 60_000 : SESSION_MS)).run();
  if (isAdmin) await audit(env, user.id, "admin_login", null, name);
  return back(mode, { token });
}

// =====================================================================
//  Roblox-Verifizierung (Code im Profil „Über mich“)
// =====================================================================
async function robloxUser(id) {
  const r = await fetch("https://users.roblox.com/v1/users/" + encodeURIComponent(id), { headers: { Accept: "application/json" } });
  return r.ok ? r.json() : null;
}

async function robloxClaim(req, env, app, body, ip) {
  if (app.status !== "verify") return err(req, env, "Dein Roblox-Account ist schon bestätigt.");
  const name = String(body.username || "").trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name))
    return err(req, env, "Bitte gib deinen Roblox-Benutzernamen ein (nicht den Anzeigenamen). 3–20 Zeichen: Buchstaben, Zahlen und _.");
  if (!(await rateLimit(env, "claim:" + app.id, 10, 600_000))) return err(req, env, "Zu viele Versuche. Bitte 10 Minuten warten.", 429);

  const r = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
  });
  if (!r.ok) return err(req, env, "Roblox antwortet gerade nicht. Bitte versuche es in einer Minute noch einmal.", 502);
  const u = (await r.json()).data?.[0];
  if (!u) return err(req, env, `Den Roblox-Benutzernamen „${name}“ gibt es nicht. Achte auf die genaue Schreibweise.`);
  const rid = String(u.id);
  const other = await env.DB.prepare("SELECT id FROM applications WHERE roblox_id = ? AND id <> ?").bind(rid, app.id).first();
  if (other) {
    await audit(env, app.discord_id, "roblox_duplicate", app.id, `Roblox ${rid} gehört zu Bewerbung ${other.id}`);
    return err(req, env, "Dieser Roblox-Account wurde schon für eine andere Bewerbung benutzt. Jede Person darf sich nur einmal bewerben. Wenn das ein Fehler ist, melde dich beim Team auf Discord.", 409);
  }
  const d = await robloxUser(rid);
  const code = Array.from({ length: 4 }, () => CODE_WORDS[randInt(CODE_WORDS.length)]).join(" ");
  try {
    await env.DB.prepare("UPDATE applications SET roblox_id = ?, roblox_name = ?, roblox_created = ?, roblox_code = ?, roblox_verified = 0 WHERE id = ? AND status = 'verify'")
      .bind(rid, u.name, d?.created ? Date.parse(d.created) : null, code, app.id).run();
  } catch (e) {
    return err(req, env, "Dieser Roblox-Account wurde schon für eine andere Bewerbung benutzt.", 409);
  }
  Object.assign(app, { roblox_id: rid, roblox_name: u.name, roblox_code: code, roblox_verified: 0 });
  return json(req, env, publicState(app, env));
}

async function robloxCheck(req, env, app) {
  if (app.status !== "verify" || !app.roblox_id) return err(req, env, "Bitte zuerst deinen Roblox-Namen eingeben.");
  const wait = 8000 - (now() - app.roblox_last_check);
  if (wait > 0) return err(req, env, `Bitte warte noch ${Math.ceil(wait / 1000)} Sekunden und versuche es dann erneut.`, 429);
  await env.DB.prepare("UPDATE applications SET roblox_last_check = ? WHERE id = ?").bind(now(), app.id).run();
  const d = await robloxUser(app.roblox_id);
  if (!d) return err(req, env, "Roblox antwortet gerade nicht. Bitte versuche es gleich noch einmal.", 502);
  const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!norm(d.description).includes(norm(app.roblox_code)))
    return err(req, env, "Der Code steht noch nicht in deinem Roblox-Profil unter „Über mich“. Hast du auf Speichern gedrückt? Manchmal dauert es eine Minute.");
  await env.DB.prepare("UPDATE applications SET roblox_verified = 1, status = 'ready' WHERE id = ? AND status = 'verify'").bind(app.id).run();
  await audit(env, app.discord_id, "roblox_verified", app.id, app.roblox_name);
  Object.assign(app, { roblox_verified: 1, status: "ready" });
  return json(req, env, publicState(app, env));
}

// =====================================================================
//  Bewerbung: Start, Timer, Antworten, Abgabe
// =====================================================================
function pickQuestions() {
  const out = [];
  for (const cat of CAT_ORDER) {
    const part = [];
    for (const rule of PICK.filter(r => r.cat === cat)) {
      part.push(...shuffle(POOL.filter(q => q.cat === cat && q.type === rule.type)).slice(0, rule.n));
    }
    for (const q of shuffle(part)) {
      out.push(q.type === "mc" ? { id: q.id, order: shuffle(q.o.map((_, i) => i)) } : { id: q.id });
    }
  }
  return out;
}

function clientQuestions(app) {
  return JSON.parse(app.questions || "[]").map(x => {
    const P = POOL_BY_ID[x.id];
    if (!P) return null;
    const q = { id: P.id, cat: P.cat, type: P.type, q: P.q };
    if (P.type === "mc") q.o = x.order.map(i => P.o[i]);
    else { q.min = P.min; q.max = MAX_TEXT; }
    return q;
  }).filter(Boolean);
}

function publicState(app, env) {
  const s = {
    status: app.status,
    offen: !!env.OFFEN,
    discord: app.discord_name,
    roblox: app.roblox_verified ? { name: app.roblox_name, id: app.roblox_id, verified: true } : null,
    limitMin: LIMIT_MS / 60000,
    robloxLogin: !!env.ROBLOX_CLIENT_ID,
  };
  if (app.status === "in_progress") {
    s.remainingMs = Math.max(0, LIMIT_MS - app.used_ms);
    s.questions = clientQuestions(app);
    const ans = JSON.parse(app.answers || "{}");
    s.answers = Object.fromEntries(Object.entries(ans).map(([k, v]) => [k, v.v]));
  }
  if (["submitted", "accepted", "rejected", "expired"].includes(app.status)) {
    s.submittedAt = app.submitted_at;
    s.timedOut = !!app.timed_out;
  }
  if (["accepted", "rejected"].includes(app.status) && app.reply) s.reply = app.reply;
  return s;
}

async function startApp(req, env, app, body, ip) {
  if (!env.OFFEN && app.status !== "in_progress") return err(req, env, ZU, 403);
  if (app.status !== "ready") return err(req, env, app.status === "in_progress" ? "Deine Bewerbung läuft bereits." : "Bitte zuerst den Roblox-Account bestätigen.");
  if (!POOL.length) return err(req, env, "Die Bewerbung ist gerade nicht möglich. Bitte versuche es später noch einmal.");
  if (body.accept !== true) return err(req, env, "Bitte bestätige zuerst die Regeln.");
  const minDays = Number(env.MIN_ACCOUNT_DAYS || 0);
  if (minDays > 0) {
    const day = 864e5;
    if (app.discord_created && now() - app.discord_created < minDays * day)
      return err(req, env, `Dein Discord-Account muss mindestens ${minDays} Tage alt sein, damit du dich bewerben kannst.`, 403);
    if (app.roblox_created && now() - app.roblox_created < minDays * day)
      return err(req, env, `Dein Roblox-Account muss mindestens ${minDays} Tage alt sein, damit du dich bewerben kannst.`, 403);
  }
  const t = now();
  const r = await env.DB.prepare(
    `UPDATE applications SET status = 'in_progress', questions = ?, answers = '{}', started_at = ?, last_beat = ?, used_ms = 0,
       pauses = 0, focus_lost = 0, hidden_ms = 0, ip_hash = ?, ua = ? WHERE id = ? AND status = 'ready'`)
    .bind(JSON.stringify(pickQuestions()), t, t, ip, (req.headers.get("User-Agent") || "").slice(0, 200), app.id).run();
  if (!r.meta.changes) return err(req, env, "Das hat nicht geklappt. Bitte lade die Seite neu.");
  await audit(env, app.discord_id, "start", app.id, "");
  const fresh = await env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(app.id).first();
  return json(req, env, publicState(fresh, env));
}

// Zeit nur zählen, solange die Seite offen ist (regelmäßige Lebenszeichen).
async function tick(env, ctx, app) {
  if (app.status !== "in_progress") return app;
  const t = now();
  const r = await env.DB.prepare(
    `UPDATE applications SET
       used_ms = used_ms + CASE WHEN ?1 - last_beat <= ?2 THEN ?1 - last_beat ELSE 0 END,
       pauses  = pauses  + CASE WHEN ?1 - last_beat >  ?2 THEN 1 ELSE 0 END,
       last_beat = ?1
     WHERE id = ?3 AND status = 'in_progress'
     RETURNING used_ms, pauses, last_beat, status`).bind(t, GAP_MS, app.id).first();
  if (r) Object.assign(app, r);
  if (app.status === "in_progress" && app.used_ms >= LIMIT_MS + GRACE_MS) await finalize(env, ctx, app, true);
  return app;
}

async function beat(req, env, ctx, app, body) {
  app = await tick(env, ctx, app);
  if (app.status === "in_progress") {
    await env.DB.prepare("UPDATE applications SET focus_lost = focus_lost + ?, hidden_ms = hidden_ms + ? WHERE id = ?")
      .bind(clampInt(body.focusLost, 0, 30), clampInt(body.hiddenMs, 0, 120_000), app.id).run();
  }
  return json(req, env, { status: app.status, remainingMs: Math.max(0, LIMIT_MS - app.used_ms) });
}

async function saveAnswer(req, env, ctx, app, body) {
  app = await tick(env, ctx, app);
  if (app.status !== "in_progress") return json(req, env, { error: "Die Zeit ist abgelaufen oder die Bewerbung ist schon abgegeben.", state: publicState(app, env) }, 409);
  const qid = String(body.qid || "");
  if (!/^[a-z]{1,2}\d{1,2}$/.test(qid)) return err(req, env, "Ungültige Frage.");
  const sel = JSON.parse(app.questions || "[]").find(x => x.id === qid);
  const P = POOL_BY_ID[qid];
  if (!sel || !P) return err(req, env, "Ungültige Frage.");

  let v;
  if (P.type === "mc") {
    if (body.value === null) v = null;
    else { v = Number(body.value); if (!Number.isInteger(v) || v < 0 || v >= sel.order.length) return err(req, env, "Ungültige Antwort."); }
  } else {
    if (typeof body.value !== "string") return err(req, env, "Ungültige Antwort.");
    v = body.value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "");
    if (v.length > MAX_TEXT) return err(req, env, `Die Antwort ist zu lang (höchstens ${MAX_TEXT} Zeichen).`);
  }

  const ans = JSON.parse(app.answers || "{}");
  const prev = ans[qid];
  const t = now();
  const srv = { maxCps: 0, jumps: 0, saves: 0, len: 0, at: 0, ...(prev?.srv || {}) };
  if (P.type === "text") {
    const len = v.length, grow = len - srv.len;
    if (grow > 0) {
      if (srv.at) {
        const sec = Math.max((t - srv.at) / 1000, 1);
        const cps = grow / sec;
        if (grow >= 20 && cps > srv.maxCps) srv.maxCps = Math.round(cps * 10) / 10;
        if (grow >= 60 && cps > 14) srv.jumps++;
      } else if (len >= 100) srv.jumps++;  // erste Speicherung schon mit sehr viel Text
    }
    srv.len = len; srv.at = t;
  }
  srv.saves++;
  // Der Browser schickt nur, was seit der letzten Speicherung dazukam – hier wird aufaddiert
  const cs = body.stats && typeof body.stats === "object" ? body.stats : {};
  const ps = prev?.st || {};
  const st = {
    keys: (ps.keys || 0) + clampInt(cs.keys, 0, 5000), ev: (ps.ev || 0) + clampInt(cs.ev, 0, 5000),
    del: (ps.del || 0) + clampInt(cs.del, 0, 5000), big: (ps.big || 0) + clampInt(cs.big, 0, 500),
    paste: (ps.paste || 0) + clampInt(cs.paste, 0, 500), activeMs: (ps.activeMs || 0) + clampInt(cs.activeMs, 0, 600_000),
    maxIns: Math.max(ps.maxIns || 0, clampInt(cs.maxIns, 0, 1e5)),
  };
  const entry = { v, srv, st, t };
  await env.DB.prepare("UPDATE applications SET answers = json_set(answers, ?, json(?)) WHERE id = ? AND status = 'in_progress'")
    .bind("$." + qid, JSON.stringify(entry), app.id).run();
  return json(req, env, { ok: true, remainingMs: Math.max(0, LIMIT_MS - app.used_ms) });
}

async function finalize(env, ctx, app, timedOut) {
  const qs = JSON.parse(app.questions || "[]");
  const ansRow = await env.DB.prepare("SELECT answers FROM applications WHERE id = ?").bind(app.id).first();
  const ans = JSON.parse(ansRow?.answers || "{}");
  let score = 0, max = 0;
  for (const q of qs) {
    const P = POOL_BY_ID[q.id];
    if (!P || P.type !== "mc") continue;
    max++;
    const a = ans[q.id];
    if (a && Number.isInteger(a.v) && q.order[a.v] === P.a) score++;
  }
  // Nur wer selbst auf „Abgeben“ drückt, landet bei „Zu prüfen“. Läuft die Zeit ab, wird die Bewerbung nicht abgeschickt.
  const neu = timedOut ? "expired" : "submitted";
  const r = await env.DB.prepare(
    "UPDATE applications SET status = ?, submitted_at = ?, timed_out = ?, mc_score = ?, mc_max = ? WHERE id = ? AND status = 'in_progress'")
    .bind(neu, now(), timedOut ? 1 : 0, score, max, app.id).run();
  app.status = neu; app.timed_out = timedOut ? 1 : 0; app.submitted_at = now();
  if (r.meta.changes) {
    await audit(env, timedOut ? "system" : app.discord_id, timedOut ? "timeout" : "submit", app.id, `${score}/${max}`);
    if (!timedOut) {
      ctx.waitUntil(runAi(env, app.id));
      ctx.waitUntil(teamHinweis(env, app.id).catch(() => {}));
    }
  }
}

// =====================================================================
//  KI-Prüfung: Sapling (wenn Schlüssel gesetzt) + eigene Hinweise
//  Nur ein Hinweis für das Team – nie automatisch ablehnen!
// =====================================================================
function aiHints(text) {
  const l = text.toLowerCase(), h = [];
  for (const p of AI_PHRASES) if (l.includes(p)) h.push(`Formulierung „${p}“`);
  if (/—/.test(text)) h.push("Langer Gedankenstrich (—)");
  if (/\*\*|^#{1,3}\s|^\s*[-•*]\s|^\s*\d+\.\s/m.test(text)) h.push("Aufzählung oder Formatierung wie aus einem Chatbot");
  if (/[“”].*[“”]/.test(text) && !/„/.test(text)) h.push("Englische Anführungszeichen");
  return h;
}

async function runAi(env, id) {
  const app = await env.DB.prepare("SELECT id, questions, answers FROM applications WHERE id = ?").bind(id).first();
  if (!app) return;
  const ans = JSON.parse(app.answers || "{}"), out = {};
  for (const q of JSON.parse(app.questions || "[]")) {
    const P = POOL_BY_ID[q.id];
    if (!P || P.type !== "text") continue;
    const text = String(ans[q.id]?.v || "").trim();
    if (!text) continue;
    const res = { hints: aiHints(text) };
    if (env.SAPLING_API_KEY && text.length >= 60) {
      try {
        const r = await fetch("https://api.sapling.ai/api/v1/aidetect", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: env.SAPLING_API_KEY, text: text.slice(0, 2000), lang: "de", zero_retention: true }),
        });
        if (r.ok) { const j = await r.json(); if (typeof j.score === "number") res.sapling = Math.round(j.score * 100); }
        else res.saplingError = "HTTP " + r.status;
      } catch { res.saplingError = "nicht erreichbar"; }
    } else if (env.SAPLING_API_KEY) res.saplingNote = "zu kurz für die Prüfung";
    out[q.id] = res;
  }
  await env.DB.prepare("UPDATE applications SET ai = ? WHERE id = ?").bind(JSON.stringify(out), id).run();
}

// =====================================================================
//  Auswertung für Admins
// =====================================================================
function trigrams(s) {
  const t = " " + String(s).toLowerCase().replace(/[^a-zäöüß0-9 ]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  const set = new Set();
  for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
  return set;
}
function similarity(a, b) {
  const A = trigrams(a), B = trigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

function computeFlags(app, extra = {}) {
  const f = [], t = now(), day = 864e5;
  const add = (lvl, text) => f.push({ lvl, text });
  if (app.discord_created) {
    const d = (t - app.discord_created) / day;
    if (d < 30) add(d < 7 ? "rot" : "gelb", `Discord-Account erst ${Math.floor(d)} Tage alt`);
  }
  if (app.roblox_created) {
    const d = (t - app.roblox_created) / day;
    if (d < 30) add(d < 7 ? "rot" : "gelb", `Roblox-Account erst ${Math.floor(d)} Tage alt`);
  }
  if (app.discord_joined && app.started_at && app.started_at - app.discord_joined < day) add("gelb", "Erst kurz vor der Bewerbung dem Discord-Server beigetreten");
  if (app.timed_out) add("gelb", "Zeit abgelaufen – nicht selbst abgegeben");
  if (app.pauses >= 3) add("gelb", `${app.pauses}× unterbrochen (Seite war geschlossen)`);
  if (app.focus_lost >= 8) add("gelb", `${app.focus_lost}× Tab oder Fenster verlassen (zusammen ${Math.round(app.hidden_ms / 60000)} Min.)`);
  const ans = JSON.parse(app.answers || "{}"), ai = JSON.parse(app.ai || "{}");
  let paste = 0;
  for (const [qid, a] of Object.entries(ans)) {
    const P = POOL_BY_ID[qid];
    if (!P || P.type !== "text") continue;
    const len = String(a.v || "").length;
    paste += a.st?.paste || 0;
    if (a.srv?.jumps) add("rot", `Frage „${short(P.q)}“: Text erschien schneller, als man tippen kann`);
    if (len >= 40 && (a.st?.ev || 0) * 15 < len) add("rot", `Frage „${short(P.q)}“: kaum Eingaben für so viel Text`);
    if (ai[qid]?.sapling >= 80) add("gelb", `Frage „${short(P.q)}“: KI-Prüfung ${ai[qid].sapling} %`);
    if ((ai[qid]?.hints || []).length >= 2) add("gelb", `Frage „${short(P.q)}“: mehrere typische KI-Merkmale`);
  }
  if (paste) add("gelb", `${paste}× Einfügen versucht (wurde blockiert)`);
  for (const s of extra.similar || []) if (s.score >= 0.6) add("rot", `Antwort sehr ähnlich wie bei ${s.name} (${Math.round(s.score * 100)} %)`);
  if (extra.sameIp?.length) add("gelb", `Gleiches Netzwerk wie: ${extra.sameIp.join(", ")} (z. B. Geschwister – nur ein Hinweis)`);
  return f;
}
const short = s => (s.length > 42 ? s.slice(0, 40) + "…" : s);

async function adminList(req, env) {
  const { results } = await env.DB.prepare(
    `SELECT id, discord_id, discord_name, discord_created, discord_joined, roblox_name, roblox_created, status, created_at, started_at, submitted_at,
            mc_score, mc_max, timed_out, pauses, focus_lost, hidden_ms, answers, ai, decided_at
     FROM applications ORDER BY COALESCE(submitted_at, started_at, created_at) DESC LIMIT 500`).all();
  // Nur angemeldet, Roblox bestätigt oder gestartet ohne eine einzige Antwort: gehört nicht in die Liste
  const beantwortet = a => { try { return Object.values(JSON.parse(a.answers || "{}")).filter(x => x && x.v !== null && x.v !== undefined && String(x.v).trim() !== "").length; } catch (e) { return 0; } };
  const rows = results.filter(a => !["verify", "ready", "in_progress"].includes(a.status) && !(a.status === "expired" && !beantwortet(a))).map(a => {
    const fl = computeFlags(a);
    return {
      id: a.id, uid: a.discord_id, discord: a.discord_name, roblox: a.roblox_name, status: a.status, created: a.created_at,
      submitted: a.submitted_at, mc: a.mc_max ? `${a.mc_score}/${a.mc_max}` : null, answered: beantwortet(a),
      red: fl.filter(x => x.lvl === "rot").length, yellow: fl.filter(x => x.lvl === "gelb").length,
    };
  });
  return json(req, env, { rows });
}

async function adminDetail(req, env, id) {
  if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return err(req, env, "Ungültig.");
  const a = await env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(id).first();
  if (!a) return err(req, env, "Nicht gefunden.", 404);
  const ans = JSON.parse(a.answers || "{}");

  // Ähnliche Antworten bei anderen Bewerbungen (abgeschrieben?)
  const similar = [];
  const { results: others } = await env.DB.prepare(
    "SELECT id, discord_name, answers FROM applications WHERE id <> ? AND status IN ('in_progress','submitted','accepted','rejected','expired') LIMIT 400").bind(id).all();
  const simByQ = {};
  for (const o of others) {
    const oa = JSON.parse(o.answers || "{}");
    for (const [qid, x] of Object.entries(ans)) {
      if (POOL_BY_ID[qid]?.type !== "text") continue;
      const mine = String(x.v || ""), theirs = String(oa[qid]?.v || "");
      if (mine.length < 60 || theirs.length < 60) continue;
      const sc = similarity(mine, theirs);
      if (sc >= 0.45) { similar.push({ qid, id: o.id, name: o.discord_name, score: sc }); (simByQ[qid] ||= []).push({ id: o.id, name: o.discord_name, score: Math.round(sc * 100) }); }
    }
  }
  const sameIp = a.ip_hash ? (await env.DB.prepare("SELECT discord_name FROM applications WHERE ip_hash = ? AND id <> ? LIMIT 10").bind(a.ip_hash, id).all()).results.map(r => r.discord_name) : [];

  const ai = JSON.parse(a.ai || "{}"), ratings = JSON.parse(a.ratings || "{}");
  const questions = JSON.parse(a.questions || "[]").map(x => {
    const P = POOL_BY_ID[x.id];
    if (!P) return null;
    const an = ans[x.id];
    const q = { id: P.id, cat: P.cat, type: P.type, q: P.q, trick: !!P.trick, rating: ratings[P.id] ?? null };
    if (P.type === "mc") {
      q.options = P.o; q.correct = P.a;
      q.chosen = an && Number.isInteger(an.v) ? x.order[an.v] : null;
      q.ok = q.chosen === P.a;
    } else {
      q.text = an?.v || ""; q.min = P.min; q.stats = an?.st || null; q.srv = an?.srv || null; q.ai = ai[P.id] || null; q.similar = simByQ[P.id] || [];
    }
    return q;
  }).filter(Boolean);
  const { results: log } = await env.DB.prepare("SELECT at, actor, action, detail FROM audit WHERE app_id = ? ORDER BY at DESC LIMIT 50").bind(id).all();

  return json(req, env, {
    app: {
      id: a.id, status: a.status, discord: a.discord_name, discordId: a.discord_id, discordCreated: a.discord_created, discordJoined: a.discord_joined,
      roblox: a.roblox_name, robloxId: a.roblox_id, robloxCreated: a.roblox_created, created: a.created_at, started: a.started_at,
      submitted: a.submitted_at, usedMs: a.used_ms, pauses: a.pauses, focusLost: a.focus_lost, hiddenMs: a.hidden_ms, timedOut: !!a.timed_out,
      mc: a.mc_max ? { score: a.mc_score, max: a.mc_max } : null, note: a.note || "", reply: a.reply || "", decidedBy: a.decided_by, decidedAt: a.decided_at,
      limitMs: LIMIT_MS,
    },
    flags: computeFlags(a, { similar, sameIp }),
    questions, log,
    saplingActive: !!env.SAPLING_API_KEY,
  });
}

async function adminAction(req, env, ctx, s, body) {
  const actor = s.discord_id + " " + (s.name || "");
  const act = String(body.action || "");
  if (act === "announce") {
    if (!env.BOT || !env.NOTIFY_CHANNEL_ID) return err(req, env, "Bot-Verbindung oder NOTIFY_CHANNEL_ID fehlt im Worker.");
    let text = String(body.text || "").trim().slice(0, 1500);
    const { results: neu } = body.mentionNew ? await env.DB.prepare("SELECT id, discord_id FROM applications WHERE status = 'accepted' AND announced_at IS NULL ORDER BY decided_at").all() : { results: [] };
    if (neu.length) text += "\n" + neu.map(n => `• <@${n.discord_id}>`).join("\n");
    if (body.everyone) text = "@everyone " + text;
    if (!text.trim()) return err(req, env, "Bitte einen Text eingeben.");
    const r = await bot(env, `/channels/${env.NOTIFY_CHANNEL_ID}/messages`, { method: "POST",
      body: JSON.stringify({ content: text, allowed_mentions: { parse: body.everyone ? ["everyone"] : [], users: neu.map(n => n.discord_id).slice(0, 100) } }) });
    if (!r.ok) return err(req, env, "Nicht gesendet: " + await discordGrund(r));
    if (neu.length) await env.DB.batch(neu.map(n => env.DB.prepare("UPDATE applications SET announced_at = ? WHERE id = ?").bind(now(), n.id)));
    await audit(env, actor, "ankündigung", null, `${neu.length} erwähnt${body.everyone ? ", @everyone" : ""}: ${text.slice(0, 200)}`);
    return json(req, env, { ok: true, erwaehnt: neu.length });
  }
  if (act === "channel_message") { // Sammelnachricht an angenommene Bewerber, Absender = Name und Bild des Admins (Webhook)
    if (!env.BOT || !env.BEWERBUNG_CHANNEL_ID) return err(req, env, "Bot-Verbindung oder BEWERBUNG_CHANNEL_ID fehlt im Worker.");
    const text = String(body.text || "").trim();
    if (!text) return err(req, env, "Bitte einen Text eingeben.");
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))].filter(x => /^[A-Za-z0-9_-]{6,20}$/.test(x));
    if (!ids.length || ids.length > 50) return err(req, env, "Bitte 1 bis 50 angenommene Bewerbungen auswählen.");
    const { results: leute } = await env.DB.prepare(`SELECT id, discord_id FROM applications WHERE status = 'accepted' AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
    if (!leute.length) return err(req, env, "Keine der ausgewählten Bewerbungen ist angenommen.");
    const users = [...new Set(leute.map(l => l.discord_id))];
    const content = text + "\n\n" + users.map(u => `<@${u}>`).join(" ");
    if (content.length > 2000) return err(req, env, `Die Nachricht ist mit den Erwähnungen ${content.length - 2000} Zeichen zu lang.`);
    const grund = await alsAdminSenden(env, s, { content, allowed_mentions: { parse: [], users } });
    if (grund) return err(req, env, "Nicht gesendet: " + grund);
    await env.DB.batch(leute.map(l => env.DB.prepare("UPDATE applications SET announced_at = ? WHERE id = ?").bind(now(), l.id)));
    await audit(env, actor, "sammelnachricht", null, `${users.length} erwähnt: ${text.slice(0, 200)}`);
    return json(req, env, { ok: true, erwaehnt: users.length });
  }
  if (act === "bot_check") return json(req, env, await botPruefen(env));
  const id = String(body.id || "");
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return err(req, env, "Ungültig.");
  const a = await env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(id).first();
  if (!a) return err(req, env, "Nicht gefunden.", 404);

  if (act === "rate") {
    const qid = String(body.qid || "");
    if (!/^[a-z]{1,2}\d{1,2}$/.test(qid) || !POOL_BY_ID[qid]) return err(req, env, "Ungültig.");
    const pts = body.points === null ? null : clampInt(body.points, 0, 3);
    await env.DB.prepare("UPDATE applications SET ratings = json_set(ratings, ?, json(?)) WHERE id = ?").bind("$." + qid, JSON.stringify(pts), id).run();
    return json(req, env, { ok: true });
  }
  if (act === "note") {
    await env.DB.prepare("UPDATE applications SET note = ? WHERE id = ?").bind(String(body.note || "").slice(0, 2000), id).run();
    return json(req, env, { ok: true });
  }
  if (act === "decide") {
    const d = body.decision === "accepted" ? "accepted" : body.decision === "rejected" ? "rejected" : null;
    if (!d) return err(req, env, "Ungültig.");
    if (!["submitted", "accepted", "rejected", "expired"].includes(a.status)) return err(req, env, "Diese Bewerbung ist noch nicht abgegeben.");
    await env.DB.prepare("UPDATE applications SET status = ?, reply = ?, decided_by = ?, decided_at = ? WHERE id = ?")
      .bind(d, String(body.reply || "").slice(0, 600), actor, now(), id).run();
    await audit(env, actor, d === "accepted" ? "angenommen" : "abgelehnt", id, body.reply || "");
    let role = null;
    if (d === "accepted" && env.BOT && env.DRIVER_ROLE_ID) {
      const r = await bot(env, `/guilds/${env.DISCORD_GUILD_ID}/members/${a.discord_id}/roles/${env.DRIVER_ROLE_ID}`, { method: "PUT", headers: { "X-Audit-Log-Reason": "Bewerbung angenommen" } });
      role = r.ok ? "vergeben" : "fehlgeschlagen: " + await discordGrund(r);
      await audit(env, actor, "discord_rolle", id, role);
    }
    return json(req, env, { ok: true, role });
  }
  if (act === "reopen") {
    const min = clampInt(body.minutes, 5, 60);
    if (!["submitted", "in_progress", "expired"].includes(a.status)) return err(req, env, "Nur bei abgegebenen, laufenden oder abgelaufenen Bewerbungen möglich.");
    await env.DB.prepare("UPDATE applications SET status = 'in_progress', used_ms = ?, last_beat = ?, timed_out = 0 WHERE id = ?")
      .bind(Math.max(0, LIMIT_MS - min * 60000), now() - GAP_MS - 1, id).run();
    await audit(env, actor, "wieder_geöffnet", id, `${min} Min.`);
    return json(req, env, { ok: true });
  }
  if (act === "recheck") {
    if (!a.questions) return err(req, env, "Keine Antworten vorhanden.");
    await runAi(env, id);
    return json(req, env, { ok: true });
  }
  if (act === "reset") {
    if (body.confirm !== "LÖSCHEN") return err(req, env, "Bitte zur Bestätigung LÖSCHEN eintippen.");
    await env.DB.prepare("DELETE FROM applications WHERE id = ?").bind(id).run();
    if (body.unlink) await env.DB.prepare("DELETE FROM links WHERE discord_id = ?").bind(a.discord_id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE discord_id = ? AND is_admin = 0").bind(a.discord_id).run();
    await audit(env, actor, "gelöscht", id, `${a.discord_name} / ${a.roblox_name || "-"}`);
    return json(req, env, { ok: true });
  }
  return err(req, env, "Unbekannte Aktion.");
}


// =====================================================================
//  Datenbank-Ergänzungen (legt sich selbst an, kein Console-Schritt nötig)
// =====================================================================
let schemaOk = false;
async function ensureSchema(env) {
  if (schemaOk) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS links (
      discord_id TEXT PRIMARY KEY, discord_name TEXT, roblox_id TEXT NOT NULL UNIQUE, roblox_name TEXT,
      roblox_created INTEGER, method TEXT, linked_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS einstellungen (k TEXT PRIMARY KEY, v TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS roblox_states (
      state TEXT PRIMARY KEY, kind TEXT NOT NULL, discord_id TEXT NOT NULL, discord_name TEXT, verifier TEXT NOT NULL, expires INTEGER NOT NULL)`),
  ]);
  try { await env.DB.prepare("ALTER TABLE applications ADD COLUMN announced_at INTEGER").run(); } catch { /* gibt es schon */ }
  schemaOk = true;
}

// =====================================================================
//  „Mit Roblox anmelden“ (OAuth 2.0 mit PKCE) + dauerhafte Verknüpfung
// =====================================================================
const RBX = "https://apis.roblox.com/oauth/v1";
// Roblox nimmt nicht jede Adresse an: dann ROBLOX_REDIRECT_URI = Bewerbungsseite, die leitet ?code=…&state=… hierher weiter
const robloxRedirect = (req, env) => env.ROBLOX_REDIRECT_URI || new URL(req.url).origin + "/auth/roblox/callback";

async function robloxOauthBegin(req, env, app) {
  if (!env.OFFEN) return err(req, env, ZU, 403);
  if (!env.ROBLOX_CLIENT_ID) return err(req, env, "Roblox-Anmeldung ist noch nicht eingerichtet.");
  if (app.status !== "verify") return err(req, env, "Dein Roblox-Account ist schon bestätigt.");
  if (!(await rateLimit(env, "rbx:" + app.id, 15, 600_000))) return err(req, env, "Zu viele Versuche. Bitte 10 Minuten warten.", 429);
  const state = randToken(24), verifier = randToken(48);
  await env.DB.prepare("INSERT INTO roblox_states (state, kind, discord_id, discord_name, verifier, expires) VALUES (?, 'apply', ?, ?, ?, ?)")
    .bind(state, app.discord_id, app.discord_name, verifier, now() + 600_000).run();
  return json(req, env, { url: new URL(req.url).origin + "/auth/roblox?s=" + state });
}

async function robloxStart(req, env, url) {
  const s = url.searchParams.get("s") || "";
  const st = /^[A-Za-z0-9_-]{20,}$/.test(s) ? await env.DB.prepare("SELECT * FROM roblox_states WHERE state = ?").bind(s).first() : null;
  if (!st || st.expires < now() || !env.ROBLOX_CLIENT_ID) return htmlPage("Link abgelaufen", "Bitte starte die Anmeldung noch einmal.", false);
  const challenge = (await sha256(st.verifier));
  const q = new URLSearchParams({
    client_id: env.ROBLOX_CLIENT_ID, redirect_uri: robloxRedirect(req, env), scope: "openid profile", response_type: "code",
    state: s, code_challenge: challenge, code_challenge_method: "S256",
  });
  return new Response(null, { status: 302, headers: {
    Location: RBX + "/authorize?" + q,
    "Set-Cookie": `nb_rstate=${s}; Path=/auth/roblox; HttpOnly; Secure; SameSite=Lax; Max-Age=600`, "Cache-Control": "no-store" } });
}

async function robloxCallback(req, env, url, ctx) {
  const code = url.searchParams.get("code"), state = url.searchParams.get("state") || "";
  const cookie = (req.headers.get("Cookie") || "").match(/(?:^|;\s*)nb_rstate=([A-Za-z0-9_-]+)/)?.[1];
  const st = /^[A-Za-z0-9_-]{20,}$/.test(state) ? await env.DB.prepare("DELETE FROM roblox_states WHERE state = ? RETURNING *").bind(state).first() : null;
  const fertig = (ok, titel, text, fehlercode, grund) => st?.kind === "apply"
    ? new Response(null, { status: 302, headers: { Location: env.FRONTEND_URL + "#" + (ok ? "roblox=ok" : "error=" + fehlercode + (grund ? "&grund=" + encodeURIComponent(grund) : "")), "Set-Cookie": "nb_rstate=; Path=/auth/roblox; Max-Age=0; Secure; HttpOnly", "Cache-Control": "no-store" } })
    : htmlPage(titel, text, ok);
  if (!st || st.expires < now() || state !== cookie) return fertig(false, "Anmeldung fehlgeschlagen", "Bitte versuche es noch einmal.", "roblox", !st ? "Anmeldung unbekannt oder schon benutzt" : st.expires < now() ? "Anmeldung abgelaufen" : "Cookie fehlt");
  if (url.searchParams.get("error") || !code) return fertig(false, "Abgebrochen", "Du hast die Roblox-Anmeldung abgebrochen.", "robloxabbruch");

  const basic = "Basic " + btoa(env.ROBLOX_CLIENT_ID + ":" + env.ROBLOX_CLIENT_SECRET);
  const tr = await fetch(RBX + "/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: robloxRedirect(req, env), code_verifier: st.verifier }) });
  if (!tr.ok) {
    const t = await tr.text().catch(() => ""); let j = {}; try { j = JSON.parse(t); } catch {}
    const grund = `Roblox-Token HTTP ${tr.status}: ${j.error || ""} ${j.error_description || t.slice(0, 80)}`.trim();
    console.log("Roblox-Token", grund, "secret gesetzt:", !!env.ROBLOX_CLIENT_SECRET);
    return fertig(false, "Anmeldung fehlgeschlagen", "Roblox hat die Anmeldung nicht bestätigt. Bitte versuche es noch einmal.", "roblox", env.ROBLOX_CLIENT_SECRET ? grund : "ROBLOX_CLIENT_SECRET fehlt im Worker");
  }
  const tok = await tr.json();
  const ur = await fetch(RBX + "/userinfo", { headers: { Authorization: "Bearer " + tok.access_token } });
  if (!ur.ok) return fertig(false, "Anmeldung fehlgeschlagen", "Roblox-Profil konnte nicht gelesen werden.", "roblox", "Profil HTTP " + ur.status);
  const u = await ur.json();
  if (tok.refresh_token) ctx.waitUntil(fetch(RBX + "/token/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: tok.refresh_token, client_id: env.ROBLOX_CLIENT_ID, client_secret: env.ROBLOX_CLIENT_SECRET }) }).catch(() => {}));

  const rid = String(u.sub || ""), rname = String(u.preferred_username || u.nickname || rid).slice(0, 40);
  if (!/^\d+$/.test(rid)) return fertig(false, "Anmeldung fehlgeschlagen", "Ungültige Antwort von Roblox.", "roblox");
  const andere = await env.DB.prepare("SELECT discord_name FROM links WHERE roblox_id = ? AND discord_id <> ?").bind(rid, st.discord_id).first();
  if (andere) {
    await audit(env, st.discord_id, "roblox_duplicate", null, `Roblox ${rid} ist schon mit ${andere.discord_name} verknüpft`);
    return fertig(false, "Schon verknüpft", `Der Roblox-Account ${esc(rname)} ist bereits mit einem anderen Discord-Account verknüpft. Wenn das ein Fehler ist, melde dich beim Team.`, "robloxdoppelt");
  }
  const created = u.created_at ? Number(u.created_at) * (Number(u.created_at) < 1e12 ? 1000 : 1) : null;
  const link = { discord_id: st.discord_id, discord_name: st.discord_name, roblox_id: rid, roblox_name: rname, roblox_created: created };
  try {
    await env.DB.prepare(`INSERT INTO links (discord_id, discord_name, roblox_id, roblox_name, roblox_created, method, linked_at) VALUES (?, ?, ?, ?, ?, 'roblox-login', ?)
      ON CONFLICT(discord_id) DO UPDATE SET discord_name = excluded.discord_name, roblox_id = excluded.roblox_id, roblox_name = excluded.roblox_name,
      roblox_created = excluded.roblox_created, method = excluded.method, linked_at = excluded.linked_at`)
      .bind(link.discord_id, link.discord_name, rid, rname, created, now()).run();
  } catch { return fertig(false, "Schon verknüpft", "Dieser Roblox-Account ist bereits mit einem anderen Discord-Account verknüpft.", "robloxdoppelt"); }
  await audit(env, st.discord_id, "verknüpft", null, `${st.discord_name} ↔ ${rname} (${rid})`);
  const r = await applyLink(env, st.discord_id, link, "roblox-login");
  if (r === "doppelt") return fertig(false, "Schon benutzt", "Dieser Roblox-Account wurde schon für eine andere Bewerbung benutzt.", "robloxdoppelt");
  return fertig(true, "Verknüpft!", `Dein Discord-Account ist jetzt mit dem Roblox-Account <b>${esc(rname)}</b> verknüpft. Du kannst dieses Fenster schließen.`);
}

// Verknüpfung in eine offene Bewerbung übernehmen (nur solange Roblox dort noch nicht bestätigt ist)
async function applyLink(env, discordId, link, wie) {
  const app = await env.DB.prepare("SELECT id, status FROM applications WHERE discord_id = ?").bind(discordId).first();
  if (!app || app.status !== "verify") return "nichts";
  // unbestätigte Alt-Einträge (früherer Profil-Code) dürfen niemanden blockieren
  await env.DB.prepare("UPDATE applications SET roblox_id = NULL, roblox_name = NULL, roblox_code = NULL WHERE roblox_id = ? AND roblox_verified = 0 AND id <> ?").bind(link.roblox_id, app.id).run();
  const other = await env.DB.prepare("SELECT id FROM applications WHERE roblox_id = ? AND id <> ?").bind(link.roblox_id, app.id).first();
  if (other) { await audit(env, discordId, "roblox_duplicate", app.id, `Roblox ${link.roblox_id} gehört zu Bewerbung ${other.id}`); return "doppelt"; }
  try {
    await env.DB.prepare("UPDATE applications SET roblox_id = ?, roblox_name = ?, roblox_created = ?, roblox_code = NULL, roblox_verified = 1, status = 'ready' WHERE id = ? AND status = 'verify'")
      .bind(link.roblox_id, link.roblox_name, link.roblox_created, app.id).run();
  } catch { return "doppelt"; }
  await audit(env, discordId, "roblox_verified", app.id, `${link.roblox_name} (über ${wie})`);
  return "ok";
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function htmlPage(titel, text, ok) {
  return new Response(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)} – N-Bus</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;background:light-dark(#fff,#07090d);color:light-dark(#0b0e14,#eef1f6)}
main{max-width:460px;padding:32px 20px;text-align:center}.i{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;margin:0 auto 18px;font-size:32px;color:#fff;background:${ok ? "#0a8a3a" : "#d90f2a"}}
h1{font-size:28px;margin:0 0 10px}p{color:light-dark(#5b6472,#8c96a6)}</style></head><body><main><div class="i">${ok ? "✓" : "!"}</div><h1>${esc(titel)}</h1><p>${text}</p></main></body></html>`,
    { status: ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

// =====================================================================
//  Benachrichtigung per Discord-Bot
// =====================================================================
// Der normale N-Bus-Bot: Anfragen laufen intern über den Worker ibis-echtzeit (BotZugang), dort liegt der Token
async function bot(env, pfad, init = {}) {
  try { return await env.BOT.fetch("https://bot" + pfad, init); }
  catch (e) { console.error("Bot:", e); return new Response(JSON.stringify({ message: "nicht erreichbar" }), { status: 503 }); }
}
// Prüft, ob der Bot alles darf, was die Bewerbungen brauchen. Ändert nichts und sendet nichts.
async function botPruefen(env) {
  const punkte = [], p = (ok, text) => punkte.push({ ok: !!ok, text });
  if (!env.BOT) { p(false, "Bot-Verbindung fehlt im Worker"); return { punkte }; }
  const mr = await bot(env, "/users/@me");
  if (!mr.ok) { p(false, "Bot antwortet nicht: " + await discordGrund(mr)); return { punkte }; }
  const me = await mr.json(), G = env.DISCORD_GUILD_ID;
  p(me.id === env.DISCORD_BOT_ID, me.id === env.DISCORD_BOT_ID ? `Bot verbunden: ${me.username}` : `Falscher Bot verbunden: ${me.username} (${me.id})`);
  const [gr, gm] = await Promise.all([bot(env, `/guilds/${G}/roles`), bot(env, `/guilds/${G}/members/${me.id}`)]);
  if (!gr.ok || !gm.ok) { p(false, "Bot ist nicht auf dem N-Bus-Server"); return { name: me.username, punkte }; }
  const rollen = await gr.json(), meine = (await gm.json()).roles || [];
  const hab = rollen.filter(r => r.id === G || meine.includes(r.id));
  const basis = hab.reduce((x, r) => x | BigInt(r.permissions), 0n), ADMIN = 1n << 3n, alles = !!(basis & ADMIN);
  p(alles || basis & (1n << 28n), "Recht „Rollen verwalten“");
  const ziel = rollen.find(r => r.id === env.DRIVER_ROLE_ID);
  // bei gleicher Position steht die Rolle mit der kleineren ID höher
  const hoeher = (a, b) => a.position > b.position || (a.position === b.position && BigInt(a.id) < BigInt(b.id));
  p(ziel && hab.some(r => r.id !== G && hoeher(r, ziel)), ziel ? `Bot-Rolle steht über „${ziel.name}“` : "Rolle Fahrschüler (DRIVER_ROLE_ID) nicht gefunden");
  const kanal = async (id, titel, rechte) => {
    const c = await bot(env, `/channels/${id}`);
    if (!c.ok) return p(false, `${titel}: ` + await discordGrund(c));
    const k = await c.json(), ow = k.permission_overwrites || [];
    let x = basis;
    const setz = l => { let d = 0n, a = 0n; for (const o of l) { d |= BigInt(o.deny); a |= BigInt(o.allow); } x = (x & ~d) | a; };
    setz(ow.filter(o => o.id === G)); setz(ow.filter(o => o.type === 0 && o.id !== G && meine.includes(o.id))); setz(ow.filter(o => o.type === 1 && o.id === me.id));
    const fehlt = alles ? [] : rechte.filter(([bit]) => !(x & (1n << bit))).map(r => r[1]);
    p(!fehlt.length, `#${k.name}: ` + (fehlt.length ? "es fehlt " + fehlt.map(f => `„${f}“`).join(", ") : "alle Rechte da"));
  };
  const SEHEN = [10n, "Kanal ansehen"], SENDEN = [11n, "Nachrichten senden"];
  if (env.BEWERBUNG_CHANNEL_ID) await kanal(env.BEWERBUNG_CHANNEL_ID, "Kanal Bewerbungen", [SEHEN, [29n, "Webhooks verwalten"]]);
  if (env.NOTIFY_CHANNEL_ID) await kanal(env.NOTIFY_CHANNEL_ID, "Kanal Neuigkeiten", [SEHEN, SENDEN, [17n, "@everyone erwähnen"]]);
  return { name: me.username, punkte };
}
async function botSenden(env, channelId, payload) {
  const r = await bot(env, `/channels/${channelId}/messages`, { method: "POST",
    body: JSON.stringify({ allowed_mentions: { parse: [], users: payload.users || [] }, ...payload, users: undefined }),
  });
  return r.ok ? null : await discordGrund(r);
}
// Discord-Fehler in verständliche Worte
async function discordGrund(r) {
  const j = await r.json().catch(() => ({}));
  const t = {
    401: "Bot-Token ungültig – DISCORD_TOKEN im Worker ibis-echtzeit prüfen",
    50007: "Discord lässt keine Nachricht zu: Direktnachrichten von Servermitgliedern sind aus oder der Bot ist nicht auf demselben Server",
    50001: "Bot hat keinen Zugriff auf den Kanal", 50013: "Bot fehlt die Berechtigung", 10003: "Kanal gibt es nicht", 10013: "Discord-Nutzer unbekannt",
  }[j.code] || (r.status === 401 ? "Bot-Token ungültig – DISCORD_TOKEN im Worker ibis-echtzeit prüfen" : null);
  return `${t || "Discord-Fehler"} (HTTP ${r.status}${j.code ? ", Code " + j.code : ""})`;
}
// Nachricht im Bewerbungs-Kanal mit Servername und Profilbild des angemeldeten Admins. Gibt null oder den Fehlergrund zurück.
async function alsAdminSenden(env, s, payload) {
  const D = "https://discord.com/api/v10";
  const recht = async r => { const g = await discordGrund(r); return r.status === 403 ? "Dem Bot fehlt im Kanal das Recht „Webhooks verwalten“ oder „Kanal ansehen“. " + g : g; };
  try {
    const l = await bot(env, `/channels/${env.BEWERBUNG_CHANNEL_ID}/webhooks`);
    if (!l.ok) return await recht(l);
    let hook = (await l.json()).find(w => w.token && w.application_id === env.DISCORD_BOT_ID);
    if (!hook) {
      const c = await bot(env, `/channels/${env.BEWERBUNG_CHANNEL_ID}/webhooks`, { method: "POST", body: JSON.stringify({ name: "N-Bus Team" }) });
      if (!c.ok) return await recht(c);
      hook = await c.json();
    }
    let name = String(s.name || "").replace(/ \(@.*\)$/, ""), bild;
    const m = await bot(env, `/guilds/${env.DISCORD_GUILD_ID}/members/${s.discord_id}`);
    if (m.ok) {
      const x = await m.json(), u = x.user || {};
      name = x.nick || u.global_name || u.username || name;
      if (x.avatar) bild = `https://cdn.discordapp.com/guilds/${env.DISCORD_GUILD_ID}/users/${s.discord_id}/avatars/${x.avatar}.png?size=256`;
      else if (u.avatar) bild = `https://cdn.discordapp.com/avatars/${s.discord_id}/${u.avatar}.png?size=256`;
    }
    name = name.trim().slice(0, 80);
    if (!name || /discord|clyde/i.test(name)) name = "N-Bus Team"; // diese Wörter erlaubt Discord im Absender nicht
    const r = await fetch(`${D}/webhooks/${hook.id}/${hook.token}?wait=true`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, username: name, avatar_url: bild }) });
    return r.ok ? null : await discordGrund(r);
  } catch { return "Discord nicht erreichbar"; }
}
// Neue Bewerbung abgegeben: kurzer Hinweis ans Team (optional TEAM_CHANNEL_ID)
async function teamHinweis(env, appId) {
  if (!env.BOT || !env.TEAM_CHANNEL_ID) return;
  const a = await env.DB.prepare("SELECT discord_name, roblox_name, mc_score, mc_max, timed_out FROM applications WHERE id = ?").bind(appId).first();
  if (!a) return;
  await botSenden(env, env.TEAM_CHANNEL_ID, { content: `📨 Neue Fahrer-Bewerbung von **${a.discord_name}** (Roblox: ${a.roblox_name || "–"}) · Wissensfragen ${a.mc_score}/${a.mc_max}${a.timed_out ? " · Zeit abgelaufen" : ""}${env.ADMIN_URL ? `\nAuswerten: ${env.ADMIN_URL}` : ""}` });
}

// =====================================================================
//  Aufräumen (täglich per Cron)
// =====================================================================
async function cleanup(env) {
  const t = now(), day = 864e5, keep = Number(env.RETENTION_DAYS || 180) * day;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(t),
    env.DB.prepare("DELETE FROM oauth_states WHERE expires < ?").bind(t),
    env.DB.prepare("DELETE FROM roblox_states WHERE expires < ?").bind(t),
    env.DB.prepare("DELETE FROM rate WHERE reset < ?").bind(t - 3600_000),
    env.DB.prepare("DELETE FROM applications WHERE status IN ('verify','ready') AND created_at < ?").bind(t - 30 * day),
    env.DB.prepare("DELETE FROM applications WHERE status = 'expired' AND (answers IS NULL OR answers = '{}') AND submitted_at < ?").bind(t - 30 * day),
    env.DB.prepare("DELETE FROM applications WHERE status = 'rejected' AND decided_at < ?").bind(t - keep),
    env.DB.prepare("UPDATE applications SET answers = '{}', ai = '{}', ip_hash = NULL, ua = NULL WHERE status = 'accepted' AND decided_at < ?").bind(t - keep),
    env.DB.prepare("DELETE FROM audit WHERE at < ?").bind(t - keep),
  ]);
}
