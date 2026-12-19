--[[
	IBIS Echtzeit-Export
	====================
	Schickt den Fahrplan (aus ServerStorage.IBIS) und die Echtzeit (IBIS.Echtzeit) an deinen Cloudflare Worker,
	damit die Website "N-Bus Auskunft" sie anzeigt.

	Einbau:  ServerScriptService (normales Script)
	Nötig:   Game Settings > Security > "Allow HTTP Requests" = an
	Ändern:  nur die zwei Zeilen URL und TOKEN unten

	- Fahrplan: einmal beim Serverstart (und alle 10 Minuten erneut)
	- Echtzeit: alle 5 Sekunden alle Fahrten, die gerade Echtzeit haben (Bus im Kurs angemeldet)
	Mehrere Server gleichzeitig sind kein Problem: der Worker führt sie zusammen.
]]

local URL = "https://ibis-echtzeit.DEINNAME.workers.dev" -- Adresse deines Workers (ohne / am Ende)
local TOKEN = "HIER-DEIN-GEHEIMES-TOKEN"                 -- dasselbe Token wie im Worker (Secret TOKEN)

local TAKT_ECHTZEIT = 5      -- Sekunden
local TAKT_FAHRPLAN = 600    -- Sekunden

local HttpService = game:GetService("HttpService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local IBIS = require(ReplicatedStorage:WaitForChild("IBIS"))
local SERVER = (game.JobId ~= "" and game.JobId) or ("studio-" .. HttpService:GenerateGUID(false))

if string.find(URL, "DEINNAME", 1, true) or string.find(TOKEN, "HIER-", 1, true) then
	warn("[IBIS Export] Bitte URL und TOKEN oben im Script eintragen. Export ist aus.")
	return
end

-------------------------------------------------------------------------------- Werte JSON-tauglich machen
local function hex(c: Color3): string
	return string.format("#%02x%02x%02x", math.round(c.R * 255), math.round(c.G * 255), math.round(c.B * 255))
end

local function wert(v, tiefe)
	tiefe = tiefe or 0
	local t = typeof(v)
	if t == "Vector3" then return { x = math.round(v.X), y = math.round(v.Y), z = math.round(v.Z) } end
	if t == "Color3" then return hex(v) end
	if t == "string" or t == "number" or t == "boolean" then return v end
	if t == "Instance" then return v.Name end
	if t == "table" and tiefe < 8 then
		local n, istListe = 0, true
		for k in v do
			n += 1
			if type(k) ~= "number" then istListe = false end
		end
		if istListe and n == #v then
			local out = {}
			for i, x in ipairs(v) do out[i] = wert(x, tiefe + 1) end
			return out
		end
		local out = {}
		for k, x in v do
			local w = wert(x, tiefe + 1)
			if w ~= nil then out[tostring(k)] = w end
		end
		return out
	end
	return nil
end

-------------------------------------------------------------------------------- Senden
local fehlerGemeldet = {}
local function senden(pfad: string, daten): boolean
	local ok, antwort = pcall(function()
		return HttpService:RequestAsync({
			Url = URL .. pfad,
			Method = "POST",
			Headers = { ["Content-Type"] = "application/json", ["Authorization"] = "Bearer " .. TOKEN },
			Body = HttpService:JSONEncode(daten),
		})
	end)
	local erfolg = ok and antwort.Success
	if not erfolg then
		local grund = ok and (tostring(antwort.StatusCode) .. " " .. tostring(antwort.Body)) or tostring(antwort)
		if not fehlerGemeldet[pfad] then
			fehlerGemeldet[pfad] = true
			warn("[IBIS Export] " .. pfad .. " fehlgeschlagen: " .. grund)
		end
	elseif fehlerGemeldet[pfad] then
		fehlerGemeldet[pfad] = nil
		print("[IBIS Export] " .. pfad .. " geht wieder")
	end
	return erfolg
end

-------------------------------------------------------------------------------- Fahrplan aus der Datenbank
local function module(ordnerName: string)
	local liste = {}
	local ordner = IBIS.Datenbank and IBIS.Datenbank:FindFirstChild(ordnerName)
	if not ordner then return liste end
	for _, m in ordner:GetDescendants() do
		if m:IsA("ModuleScript") then table.insert(liste, m) end
	end
	return liste
end

local function fahrplan()
	local daten = { Betreiber = {}, Stationen = {}, Ziele = {}, Linien = {} }
	for _, art in { "Betreiber", "Stationen", "Ziele" } do
		for _, m in module(art) do
			local ok, inhalt = pcall(require, m)
			if ok and type(inhalt) == "table" then
				if art == "Betreiber" and inhalt.OperatorId then inhalt = { [inhalt.OperatorId] = inhalt } end
				for k, v in inhalt do daten[art][tostring(k)] = wert(v) end
			end
		end
	end
	for _, m in module("Linien") do
		local ok, inhalt = pcall(require, m)
		if ok and type(inhalt) == "table" then daten.Linien[m.Name] = wert(inhalt) end
	end
	return daten
end

-------------------------------------------------------------------------------- Echtzeit
local function fahrzeugName(f)
	if typeof(f) == "Instance" then
		return f:GetAttribute("Wagennummer") and tostring(f:GetAttribute("Wagennummer")) or f.Name
	end
	return f and tostring(f) or nil
end

local function echtzeit()
	local fahrten = {}
	for umlauf in IBIS.Echtzeit do
		local e = IBIS.getEchtzeit(umlauf) -- nur heutiger Betriebstag, prüft auch ob noch gemeldet wird
		if e and not e.Geerbt and not e.Abgebrochen and not (e.Fertig and os.time() - (e.Stand or 0) > 120) then
			fahrten[tostring(umlauf)] = {
				Linie = e.Linie, Route = e.Route, Station = e.Station, Verspaetung = e.Verspaetung,
				Fahrzeug = fahrzeugName(e.Fahrzeug), Stand = e.Stand, Fertig = e.Fertig or nil,
				Position = e.Position and wert(e.Position) or nil, Geschwindigkeit = e.Geschwindigkeit,
				Auslastung = e.Auslastung, Grund = e.Grund,
			}
		end
	end
	return { server = SERVER, stand = os.time(), fahrten = fahrten }
end

-------------------------------------------------------------------------------- Takt
task.spawn(function()
	while true do
		if senden("/fahrplan", fahrplan()) then print("[IBIS Export] Fahrplan gesendet") end
		task.wait(TAKT_FAHRPLAN)
	end
end)

local letzte, seitLetzter = "", 0
while true do
	local daten = echtzeit()
	local text = HttpService:JSONEncode(daten.fahrten)
	seitLetzter += TAKT_ECHTZEIT
	-- nur bei Änderung senden, sonst alle 30 s als Lebenszeichen
	if text ~= letzte or seitLetzter >= 30 then
		if senden("/echtzeit", daten) then letzte, seitLetzter = text, 0 end
	end
	task.wait(TAKT_ECHTZEIT)
end
