// =====================================================================
//  N-Bus Bewerbungen – Cloudflare Worker
//  Discord-Login (nur Mitglieder des N-Bus-Servers), Roblox-Verifizierung,
//  serverseitiger Timer (60 Min., pausiert bei geschlossener Seite),
//  Fragenpool, Anti-Betrug-Auswertung, KI-Prüfung (Sapling), Admin-API.
//  Einrichtung: siehe ANLEITUNG.md
// =====================================================================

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
const POOL = [
  // ---------- Zur Person (Freitext) ----------
  { id: "p1", cat: "person", type: "text", min: 60, q: "Warum möchtest du bei N-Bus Fahrer werden?" },
  { id: "p2", cat: "person", type: "text", min: 40, q: "Ein Teammitglied sagt dir, dass du etwas falsch gemacht hast. Wie reagierst du?" },
  { id: "p3", cat: "person", type: "text", min: 40, q: "Ein anderer Spieler beleidigt dich im Chat, während du fährst. Was machst du?" },
  { id: "p4", cat: "person", type: "text", min: 30, q: "Wie oft und zu welchen Zeiten kannst du ungefähr fahren?" },
  { id: "p5", cat: "person", type: "text", min: 50, q: "Was bedeutet für dich gutes Rollenspiel (RP) im Busbetrieb? Nenne ein Beispiel." },
  { id: "p6", cat: "person", type: "text", min: 40, q: "Mitten in deiner Schicht hast du keine Lust mehr. Wie gehst du vor?" },
  // ---------- Zur Person (Einschätzung) ----------
  { id: "pm1", cat: "person", type: "mc", q: "Du bist mitten in deinem Kurs, musst aber dringend offline. Was ist richtig?",
    o: ["Leitstelle Bescheid geben und den Bus ordentlich abstellen", "Einfach das Spiel verlassen", "Den Bus irgendwo am Straßenrand stehen lassen", "Einem Fahrgast sagen, er soll weiterfahren"], a: 0 },
  { id: "pm2", cat: "person", type: "mc", trick: true, q: "Ein Spieler verspricht dir Robux oder Admin-Rechte, wenn du ihm dein Passwort gibst. Was tust du?",
    o: ["Ablehnen und es dem Team melden", "Passwort geben, wenn er nett ist", "Nur ein altes Passwort geben", "Erst die Robux nehmen, dann entscheiden"], a: 0 },

  // ---------- Technik (Busse) ----------
  { id: "t1", cat: "technik", type: "mc", q: "Wofür steht „LE“ beim Citaro C2 LE?",
    o: ["Low Entry – nur der vordere Teil ist niederflurig", "Long Edition – ein verlängerter Bus", "Light Electric – ein Elektrobus", "Linien-Express – fährt nur Schnellbus"], a: 0 },
  { id: "t2", cat: "technik", type: "mc", trick: true, q: "Stimmt das? „Der Citaro C2 LE ist im ganzen Fahrgastraum stufenlos niederflurig.“",
    o: ["Falsch", "Richtig"], a: 0 },
  { id: "t3", cat: "technik", type: "mc", q: "Was unterscheidet den C2 Solo 3-Türer vom C2 Solo 2-Türer?",
    o: ["Er hat eine zusätzliche Tür – Fahrgäste steigen schneller ein und aus", "Er ist ein Gelenkbus", "Er hat mehr Motorleistung", "Es gibt keinen Unterschied"], a: 0 },
  { id: "t4", cat: "technik", type: "mc", trick: true, q: "Welcher unserer Busse ist ein Gelenkbus?",
    o: ["Keiner davon", "C2 Solo 3-Türer", "C2 Solo 2-Türer", "C2 LE"], a: 0 },
  { id: "t5", cat: "technik", type: "mc", q: "Was macht die Absenkung („Kneeling“)?",
    o: ["Der Bus senkt sich zur Bordsteinseite ab, damit man leichter einsteigt", "Der Bus bremst von selbst", "Der Motor geht aus", "Die Türen werden verriegelt"], a: 0 },
  { id: "t6", cat: "technik", type: "mc", q: "Wann darfst du die Türen öffnen?",
    o: ["Erst wenn der Bus an der Haltestelle steht", "Sobald der Bus langsamer als 10 km/h ist", "Jederzeit, wenn ein Fahrgast drückt", "Nur am ZOB"], a: 0 },
  { id: "t7", cat: "technik", type: "mc", q: "An welcher Tür steigen Fahrgäste mit Rollstuhl oder Kinderwagen beim Citaro meistens ein?",
    o: ["An der zweiten Tür (dort ist die Rampe und der Platz dafür)", "An der ersten Tür beim Fahrer", "An der letzten Tür", "Durch den Notausstieg"], a: 0 },
  { id: "tt1", cat: "technik", type: "text", min: 40, q: "Was machst du, bevor du mit einem Bus losfährst? Nenne mindestens drei Dinge." },
  { id: "tt2", cat: "technik", type: "text", min: 40, q: "Während der Fahrt leuchtet eine Warnlampe auf oder der Bus macht Probleme. Was tust du?" },

  // ---------- Betriebsablauf ----------
  { id: "b1", cat: "betrieb", type: "mc", q: "Was meldest du am Bordrechner (IBIS) vor Fahrtbeginn an?",
    o: ["Linie bzw. Kurs und das Ziel", "Nur die Uhrzeit", "Gar nichts, das macht der Bus allein", "Die Namen der Fahrgäste"], a: 0 },
  { id: "b2", cat: "betrieb", type: "mc", q: "Was bedeutet „Dienstfahrt“ auf dem Zielschild?",
    o: ["Der Bus fährt ohne Fahrgäste, z. B. zum Betriebshof", "Eine Expresslinie", "Eine Fahrt nur für Teammitglieder", "Ein Schulbus"], a: 0 },
  { id: "b3", cat: "betrieb", type: "mc", q: "Du hast 6 Minuten Verspätung. Was ist richtig?",
    o: ["Normal und sicher weiterfahren, bei Problemen die Leitstelle informieren", "Haltestellen auslassen, um aufzuholen", "Schneller fahren als erlaubt", "Die Fahrt abbrechen"], a: 0 },
  { id: "b4", cat: "betrieb", type: "mc", trick: true, q: "Du bist 2 Minuten zu früh an einer Haltestelle. Was machst du?",
    o: ["Warten, bis die Abfahrtszeit erreicht ist", "Sofort weiterfahren – früher ist besser", "Ohne zu halten durchfahren", "Einen Umweg fahren"], a: 0 },
  { id: "b5", cat: "betrieb", type: "mc", q: "Wie erreichst du die Leitstelle aus dem Bus?",
    o: ["Über den Sprechwunsch am Bordrechner (Taste „Leitstelle“)", "Durch Hupen", "Mit dem Warnblinker", "Gar nicht"], a: 0 },
  { id: "b6", cat: "betrieb", type: "mc", q: "Was ist ein „Kurs“ (Umlauf)?",
    o: ["Die feste Reihenfolge von Fahrten, die ein Bus nacheinander fährt", "Ein Fahrschulkurs", "Die Höchstgeschwindigkeit", "Die Farbe der Linie"], a: 0 },
  { id: "b7", cat: "betrieb", type: "mc", trick: true, q: "Ein Mitspieler blockiert absichtlich deinen Bus. Was ist richtig?",
    o: ["Ruhig bleiben und es der Leitstelle oder dem Team melden", "Ihn mit dem Bus wegschieben", "Zurücktrollen, damit er aufhört", "Den Bus verlassen und gehen"], a: 0 },
  { id: "bt1", cat: "betrieb", type: "text", min: 40, q: "Ein Fahrgast steigt ein und hat kein Ticket. Wie reagierst du?" },
  { id: "bt2", cat: "betrieb", type: "text", min: 40, q: "Du baust einen Unfall mit dem Bus. Was machst du Schritt für Schritt?" },

  // ---------- Verkehrsregeln ----------
  { id: "v1", cat: "verkehr", type: "mc", q: "Wie schnell darfst du innerorts fahren, wenn kein Schild etwas anderes sagt?",
    o: ["50 km/h", "30 km/h", "60 km/h", "70 km/h"], a: 0 },
  { id: "v2", cat: "verkehr", type: "mc", q: "Ein Fußgänger will über den Zebrastreifen. Was tust du?",
    o: ["Anhalten und ihn gehen lassen", "Hupen, damit er wartet", "Schnell vorbeifahren", "Nur halten, wenn er schon auf der Straße ist"], a: 0 },
  { id: "v3", cat: "verkehr", type: "mc", q: "Die Ampel wird gelb und du kannst noch sicher anhalten. Was ist richtig?",
    o: ["Anhalten", "Gas geben", "Hupen und weiterfahren", "Egal, gelb ist wie grün"], a: 0 },
  { id: "v4", cat: "verkehr", type: "mc", trick: true, q: "Du hast Verspätung und die Ampel ist rot. Darfst du mit dem Linienbus fahren?",
    o: ["Nein, Rot gilt auch für Busse", "Ja, Linienbusse dürfen das", "Ja, mit eingeschaltetem Warnblinker", "Nur wenn keine Fahrgäste drin sind"], a: 0 },
  { id: "v5", cat: "verkehr", type: "mc", q: "Wer darf auf einer Busspur fahren?",
    o: ["Linienbusse (und Fahrzeuge, die per Zusatzschild erlaubt sind)", "Alle Autos", "Nur Lkw", "Niemand"], a: 0 },
  { id: "v6", cat: "verkehr", type: "mc", q: "Du willst innerorts mit Blinker von einer Haltestelle losfahren. Was müssen die anderen tun?",
    o: ["Dich abfahren lassen und notfalls warten", "Schneller an dir vorbeifahren", "Hupen", "Nichts, du musst warten bis niemand kommt"], a: 0 },
  { id: "v7", cat: "verkehr", type: "mc", q: "Wo gilt „rechts vor links“?",
    o: ["An Kreuzungen ohne Ampel und ohne Vorfahrtsschilder", "Überall, immer", "Nirgends mehr", "Nur auf der Autobahn"], a: 0 },
  { id: "v8", cat: "verkehr", type: "mc", trick: true, q: "Wie schnell darf ein Bus mit stehenden Fahrgästen höchstens fahren – auch außerorts?",
    o: ["60 km/h", "80 km/h", "100 km/h", "So schnell wie die anderen Autos"], a: 0 },
  { id: "vt1", cat: "verkehr", type: "text", min: 40, q: "Hinter dir kommt ein Rettungswagen mit Blaulicht und Martinshorn. Was machst du?" },
  { id: "vt2", cat: "verkehr", type: "text", min: 40, q: "Es regnet stark und es ist dunkel. Was änderst du an deiner Fahrweise?" },
];
const POOL_BY_ID = Object.fromEntries(POOL.map(q => [q.id, q]));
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
export default {
  async fetch(req, env, ctx) {
    try { return await handle(req, env, ctx); }
    catch (e) { console.error(e && e.stack || e); return json(req, env, { error: "Interner Fehler. Bitte versuche es gleich noch einmal." }, 500); }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(cleanup(env)); },
};

async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });

  if (p === "/auth/discord" && req.method === "GET") return authStart(req, env, url);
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
    if (raw.length > 20_000) return json(req, env, { error: "Anfrage zu groß." }, 413);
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
    if (p === "/api/admin/me" && req.method === "GET") return json(req, env, { name: s.name });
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

  if (p === "/api/me" && req.method === "GET") { app = await tick(env, ctx, app); return json(req, env, publicState(app)); }
  if (p === "/api/roblox/claim" && req.method === "POST") return robloxClaim(req, env, app, body, ip);
  if (p === "/api/roblox/check" && req.method === "POST") return robloxCheck(req, env, app);
  if (p === "/api/start" && req.method === "POST") return startApp(req, env, app, body, ip);
  if (p === "/api/beat" && req.method === "POST") return beat(req, env, ctx, app, body);
  if (p === "/api/answer" && req.method === "POST") return saveAnswer(req, env, ctx, app, body);
  if (p === "/api/submit" && req.method === "POST") {
    app = await tick(env, ctx, app);
    if (app.status === "in_progress") await finalize(env, ctx, app, false);
    return json(req, env, publicState(app));
  }
  return json(req, env, { error: "Unbekannt." }, 404);
}

// =====================================================================
//  Hilfsfunktionen
// =====================================================================
const now = () => Date.now();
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
async function authStart(req, env, url) {
  const mode = url.searchParams.get("mode") === "admin" ? "admin" : "apply";
  if (!(await rateLimit(env, "auth:" + await ipHash(req, env), 20, 600_000)))
    return new Response("Zu viele Anmeldeversuche. Bitte 10 Minuten warten.", { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const state = randToken(24);
  await env.DB.prepare("INSERT INTO oauth_states (state, mode, expires) VALUES (?, ?, ?)").bind(state, mode, now() + 600_000).run();
  const q = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID, response_type: "code", redirect_uri: env.REDIRECT_URI,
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
      Location: (mode === "admin" ? env.ADMIN_URL : env.FRONTEND_URL) + "#" + new URLSearchParams(params),
      "Set-Cookie": "nb_state=; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    },
  });
  if (!state) return back("apply", { error: "login" });
  const st = await env.DB.prepare("DELETE FROM oauth_states WHERE state = ? RETURNING mode, expires").bind(state).first();
  const mode = st?.mode || "apply";
  if (url.searchParams.get("error")) return back(mode, { error: "abgebrochen" });
  if (!st || st.expires < now() || !code || state !== cookie) return back(mode, { error: "login" });

  const basic = "Basic " + btoa(env.DISCORD_CLIENT_ID + ":" + env.DISCORD_CLIENT_SECRET);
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
  if (mode === "admin") {
    const ids = list(env.ADMIN_DISCORD_IDS), roles = list(env.ADMIN_ROLE_IDS);
    isAdmin = ids.includes(user.id) || (member && (member.roles || []).some(r => roles.includes(r))) ? 1 : 0;
    if (!isAdmin) { await audit(env, user.id, "admin_denied", null, name); return back("admin", { error: "keinadmin" }); }
  } else {
    if (!member) return back("apply", { error: "keinmitglied" });
    const ip = await ipHash(req, env);
    await env.DB.prepare(
      `INSERT INTO applications (id, discord_id, discord_name, discord_created, discord_joined, status, ip_hash, ua, created_at)
       VALUES (?, ?, ?, ?, ?, 'verify', ?, ?, ?)
       ON CONFLICT(discord_id) DO UPDATE SET discord_name = excluded.discord_name, discord_joined = excluded.discord_joined`)
      .bind(randToken(9), user.id, name, snowflakeTime(user.id), Date.parse(member.joined_at) || null, ip,
        (req.headers.get("User-Agent") || "").slice(0, 200), now()).run();
  }
  const token = randToken(32);
  await env.DB.prepare("INSERT INTO sessions (token_hash, discord_id, name, is_admin, expires) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(token), user.id, name, isAdmin, now() + (isAdmin ? ADMIN_SESSION_MS : SESSION_MS)).run();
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
  return json(req, env, publicState(app));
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
  return json(req, env, publicState(app));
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

function publicState(app) {
  const s = {
    status: app.status,
    discord: app.discord_name,
    roblox: app.roblox_id ? { name: app.roblox_name, id: app.roblox_id, verified: !!app.roblox_verified, code: app.roblox_verified ? null : app.roblox_code } : null,
    limitMin: LIMIT_MS / 60000,
  };
  if (app.status === "in_progress") {
    s.remainingMs = Math.max(0, LIMIT_MS - app.used_ms);
    s.questions = clientQuestions(app);
    const ans = JSON.parse(app.answers || "{}");
    s.answers = Object.fromEntries(Object.entries(ans).map(([k, v]) => [k, v.v]));
  }
  if (["submitted", "accepted", "rejected"].includes(app.status)) {
    s.submittedAt = app.submitted_at;
    s.timedOut = !!app.timed_out;
  }
  if (["accepted", "rejected"].includes(app.status) && app.reply) s.reply = app.reply;
  return s;
}

async function startApp(req, env, app, body, ip) {
  if (app.status !== "ready") return err(req, env, app.status === "in_progress" ? "Deine Bewerbung läuft bereits." : "Bitte zuerst den Roblox-Account bestätigen.");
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
  return json(req, env, publicState(fresh));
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
  if (app.status !== "in_progress") return json(req, env, { error: "Die Zeit ist abgelaufen oder die Bewerbung ist schon abgegeben.", state: publicState(app) }, 409);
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
  const r = await env.DB.prepare(
    "UPDATE applications SET status = 'submitted', submitted_at = ?, timed_out = ?, mc_score = ?, mc_max = ? WHERE id = ? AND status = 'in_progress'")
    .bind(now(), timedOut ? 1 : 0, score, max, app.id).run();
  app.status = "submitted"; app.timed_out = timedOut ? 1 : 0; app.submitted_at = now();
  if (r.meta.changes) {
    await audit(env, timedOut ? "system" : app.discord_id, timedOut ? "timeout" : "submit", app.id, `${score}/${max}`);
    ctx.waitUntil(runAi(env, app.id));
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
  if (app.timed_out) add("gelb", "Zeit abgelaufen – automatisch abgegeben");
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
    `SELECT id, discord_name, discord_created, discord_joined, roblox_name, roblox_created, status, created_at, started_at, submitted_at,
            mc_score, mc_max, timed_out, pauses, focus_lost, hidden_ms, answers, ai, decided_at
     FROM applications ORDER BY COALESCE(submitted_at, started_at, created_at) DESC LIMIT 500`).all();
  const rows = results.map(a => {
    const fl = computeFlags(a);
    return {
      id: a.id, discord: a.discord_name, roblox: a.roblox_name, status: a.status, created: a.created_at,
      submitted: a.submitted_at, mc: a.mc_max ? `${a.mc_score}/${a.mc_max}` : null,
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
    "SELECT id, discord_name, answers FROM applications WHERE id <> ? AND status IN ('in_progress','submitted','accepted','rejected') LIMIT 400").bind(id).all();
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
  const id = String(body.id || "");
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return err(req, env, "Ungültig.");
  const a = await env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(id).first();
  if (!a) return err(req, env, "Nicht gefunden.", 404);
  const actor = s.discord_id + " " + (s.name || "");
  const act = String(body.action || "");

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
    if (!["submitted", "accepted", "rejected"].includes(a.status)) return err(req, env, "Diese Bewerbung ist noch nicht abgegeben.");
    await env.DB.prepare("UPDATE applications SET status = ?, reply = ?, decided_by = ?, decided_at = ? WHERE id = ?")
      .bind(d, String(body.reply || "").slice(0, 600), actor, now(), id).run();
    await audit(env, actor, d === "accepted" ? "angenommen" : "abgelehnt", id, body.reply || "");
    let role = null;
    if (d === "accepted" && env.DISCORD_BOT_TOKEN && env.DRIVER_ROLE_ID) {
      const r = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members/${a.discord_id}/roles/${env.DRIVER_ROLE_ID}`, {
        method: "PUT", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "X-Audit-Log-Reason": "Bewerbung angenommen" },
      });
      role = r.ok ? "vergeben" : "fehlgeschlagen (HTTP " + r.status + ")";
      await audit(env, actor, "discord_rolle", id, role);
    }
    return json(req, env, { ok: true, role });
  }
  if (act === "reopen") {
    const min = clampInt(body.minutes, 5, 60);
    if (!["submitted", "in_progress"].includes(a.status)) return err(req, env, "Nur bei abgegebenen oder laufenden Bewerbungen möglich.");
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
    await env.DB.prepare("DELETE FROM sessions WHERE discord_id = ? AND is_admin = 0").bind(a.discord_id).run();
    await audit(env, actor, "gelöscht", id, `${a.discord_name} / ${a.roblox_name || "-"}`);
    return json(req, env, { ok: true });
  }
  return err(req, env, "Unbekannte Aktion.");
}

// =====================================================================
//  Aufräumen (täglich per Cron)
// =====================================================================
async function cleanup(env) {
  const t = now(), day = 864e5, keep = Number(env.RETENTION_DAYS || 180) * day;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(t),
    env.DB.prepare("DELETE FROM oauth_states WHERE expires < ?").bind(t),
    env.DB.prepare("DELETE FROM rate WHERE reset < ?").bind(t - 3600_000),
    env.DB.prepare("DELETE FROM applications WHERE status IN ('verify','ready') AND created_at < ?").bind(t - 30 * day),
    env.DB.prepare("DELETE FROM applications WHERE status = 'rejected' AND decided_at < ?").bind(t - keep),
    env.DB.prepare("UPDATE applications SET answers = '{}', ai = '{}', ip_hash = NULL, ua = NULL WHERE status = 'accepted' AND decided_at < ?").bind(t - keep),
    env.DB.prepare("DELETE FROM audit WHERE at < ?").bind(t - keep),
  ]);
}
