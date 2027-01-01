--!strict
-- Una ronda de patineta vista por un jugador.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Controls = require(script.Parent.Controls)
local Geo = require(script.Parent.Geo)
local Hud = require(script.Parent.Hud)
local Model = require(script.Parent.Model)
local PowerView = require(script.Parent.PowerView)
local Predict = require(script.Parent.Predict)
local Sounds = require(script.Parent.Sounds)
local Stage = require(script.Parent.Stage)
local World = require(script.Parent.World)

local Play = {}
Play.__index = Play
Play.HELP = if Controls.TOUCH then "Salta y gira en el aire · Cae derecho · Junta cápsulas y usa su poder" else "Flechas o WASD · Espacio: saltar · En el aire: gira con las flechas, E voltea la tabla · F: poder · Q: empujar"

-- Hasta dónde llega la cámara: la terraza.
local DECK_X, DECK_Z = 38, 27
local TRICK = { tabla = "Giro de tabla", tubo = "Tubo", aire = "Aire", estrella = "Estrella" }
local function nameOf(s: any): string
	return if s.did == "giro" then `Giro {s.halves * 180}°` else TRICK[s.did] or ""
end
local function points(v: number): string
	local text, count = tostring(math.floor(v)), 1
	while count > 0 do
		text, count = string.gsub(text, "^(%d+)(%d%d%d)", "%1,%2")
	end
	return text
end

function Play.new(world: any, map: string, seat: number, nicks: { string }, send: (any, { { number } }) -> ()): any
	local park = Rules.PARKS[map]
	local folder = Instance.new("Folder")
	folder.Name = "Patinetas"
	folder.Parent = workspace
	local models = {}
	for i, nick in nicks do
		models[i] = Model.new(folder, i, if i ~= seat then nick else nil, World.DUST[map])
	end
	local hud = Hud.layer()
	local TL, TR, T, C, W = Vector2.new(0, 0), Vector2.new(1, 0), Vector2.new(0.5, 0), Vector2.new(0.5, 0.5), Vector2.new(0, 0.5)
	local L, R = Enum.TextXAlignment.Left, Enum.TextXAlignment.Right
	local card = Hud.card(hud, 96)
	local score = Hud.text(card, TL, { 0, 0, 18, 8 }, 220, 48, "", 42, L, Hud.GOLD, true)
	local place = Hud.text(card, TL, { 0, 0, 18, 60 }, 220, 24, "", 18, L)
	local time = Hud.text(hud, T, { 0.5, 0, 0, 12 }, 240, 54, "", 46, nil, nil, true)
	Hud.outline(time, 4)
	local board = Hud.frame(hud, TR, { 1, 0, -20, 16 }, 250, 12 + #nicks * 28)
	local rows = {}
	for i in nicks do
		local line = Hud.frame(board, T, { 0.5, 0, 0, 6 + (i - 1) * 28 }, 238, 26, Color3.new(1, 1, 1), 1, 6)
		local name = Hud.text(line, W, { 0, 0.5, 22, 0 }, 130, 24, "", 15, L)
		name.TextTruncate = Enum.TextTruncate.AtEnd
		rows[i] = { line = line, dot = Hud.frame(line, W, { 0, 0.5, 6, 0 }, 9, 18, Color3.new(1, 1, 1), 0, 3), name = name, score = Hud.text(line, Vector2.new(1, 0.5), { 1, 0.5, -8, 0 }, 80, 24, "", 15, R) }
	end
	local big = Hud.text(hud, C, { 0.5, 0.3, 0, 0 }, 1000, 130, "", 100, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	local combo = Hud.text(hud, C, { 0.5, 0.69, 0, 0 }, 900, 60, "", 48, nil, Hud.GOLD, true)
	Hud.outline(combo, 4)
	local line = Hud.text(hud, C, { 0.5, 0.69, 0, 44 }, 900, 30, "", 22)
	Hud.outline(line, 3)
	local hold = Hud.frame(hud, C, { 0.5, 0.69, 0, 70 }, 0, 6, Hud.GOLD, 0, 3)
	if seat > 0 then
		Controls.show({ space = "Saltar", use = "Tabla", down = "Freno", power = "Poder", attack = "Empuja" })
	end
	-- Con teclado, el poder que se guarda y su tecla salen abajo del marcador de todos.
	local slot = Hud.frame(hud, TR, { 1, 0, -20, 40 + #nicks * 28 }, 130, 112)
	slot.Visible = seat > 0 and not Controls.TOUCH
	local icon = Hud.text(slot, T, { 0.5, 0, 0, 6 }, 120, 60, "", 48)
	local what = Hud.text(slot, T, { 0.5, 0, 0, 66 }, 126, 20, "", 15)
	local key = Hud.text(slot, T, { 0.5, 0, 0, 86 }, 126, 18, "", 13)

	local self: any = setmetatable({
		world = world, park = park, seat = seat, nicks = nicks, folder = folder, models = models, hud = hud, send = send, view = nil, over = false,
		line = Predict.line(), steer = 0, shake = 0, tricks = {}, ended = nil, count = nil, pushing = false, eased = nil, heading = nil,
		power = PowerView.new(folder, #nicks), cry = Hud.cry(hud), held = {}, at = {}, has = "",
		ui = { score = score, place = place, time = time, rows = rows, big = big, combo = combo, line = line, hold = hold, icon = icon, what = what, key = key },
	}, Play)
	self.mine = Predict.mine({ "x", "y", "z" }, 8, function(state: any, input)
		Rules.skate(state, input, park)
	end)
	return self
end

function Play.names(self: any, nicks: { string })
	self.nicks = nicks
	for i, m in self.models do
		if m.label then
			m.label.Text = nicks[i]
		end
	end
end

-- Lo que cambió un paso propio, para los sonidos y las palabras.
local function notice(self: any, old: any, s: any)
	if s.fall > 0 and old.fall <= 0 then
		self.tricks, self.ended, self.shake = {}, { text = "¡Te caíste!", left = 1.3 }, 1
		Sounds.bad()
		return
	end
	if old.times > 0 and s.times == 0 then
		local won = s.score - old.score
		self.tricks, self.ended = {}, { text = `+{points(won)}`, left = 1.4 }
		if won >= 1500 then
			Sounds.good()
		else
			Sounds.play("ping", 1.3, 0.35)
		end
	end
	if s.row > old.row then
		self.ended = nil
		table.insert(self.tricks, nameOf(s))
		Sounds.play("ping", 0.9 + s.times * 0.12, 0.35)
	elseif s.air and not old.air then
		Sounds.play("jump", 1.2, 0.25)
	elseif old.air and not s.air then
		Sounds.play("land", 1.1, 0.3)
	end
	while #self.tricks > 4 do
		table.remove(self.tricks, 1)
	end
end

-- Lo que se guarda para usarlo.
local function keep(self: any, kind: string)
	local ui, p = self.ui, PowerView.POWERS[kind]
	if p and self.has == "" then
		Sounds.play("ping", 1.6, 0.4)
	end
	self.has = kind
	ui.icon.Text = if p then p.icon else ""
	ui.what.Text = if p then p.name else "Sin poder"
	ui.key.Text = if p then "Tecla F" else "Junta una cápsula"
	Controls.say("power", if p then p.icon else "Poder", p ~= nil)
end
-- Empujones y poderes desde la noticia anterior: sonidos y avisos.
local function news(self: any, old: any, view: any)
	local seat = self.seat
	local push, last = view.shove, view.powers.last
	if last and (not old.powers.last or old.powers.last.n ~= last.n) then
		Sounds.play("ping", if last.kind == "hielo" then 2.2 else 0.8, if last.who == seat then 0.45 else 0.15)
		if last.who == seat then
			self.cry(PowerView.POWERS[last.kind].shout)
		end
	end
	if seat > 0 and bit32.btest(view.powers.on[seat], 4) and not bit32.btest(old.powers.on[seat], 4) then
		self.cry("¡Te congelaron!")
	end
	if push and (not old.shove or old.shove[1] ~= push[1]) then
		local _, who, whom = table.unpack(push)
		local k = view.k[who]
		Geo.burst(self.folder, k[1] + math.sin(k[4]), k[2] + 1, k[3] + math.cos(k[4]), Color3.fromHex("ffe14d"), 20)
		if who == seat or whom == seat then
			Sounds.play("land", if whom > 0 then 0.6 else 1.6, 0.5)
		end
		if whom > 0 and who == seat then
			self.cry("¡Empujón! +100")
		elseif whom > 0 and whom == seat then
			self.cry("¡Te empujaron!")
		end
	end
end

function Play.receive(self: any, view: any, mine: any)
	self.line:push(view)
	self.world.stars(view.stars)
	if self.view then
		news(self, self.view, view)
	end
	if mine then
		self.mine:receive(mine.ack, mine.state)
		keep(self, mine.power)
		-- Las estrellas las da el servidor.
		if self.view then
			for i, star in self.park.stars do
				local bit = bit32.lshift(1, i - 1)
				if bit32.btest(self.view.stars, bit) and not bit32.btest(view.stars, bit) and math.abs(star[1] - mine.state.x) + math.abs(star[2] - mine.state.z) < 5 then
					table.insert(self.tricks, TRICK.estrella)
					self.ended = nil
					Sounds.play("ping", 2, 0.4)
				end
			end
		end
	end
	local count = math.ceil(-view.t / 1000)
	if self.count and count ~= self.count and count < 4 and count >= 0 then
		Sounds.count(count)
	end
	self.count = count
	self.view = view
	local ui = self.ui
	local at = self.seat
	local order = {}
	for i in view.score do
		order[i] = i
	end
	table.sort(order, function(a: number, b: number): boolean
		return if view.score[a] ~= view.score[b] then view.score[a] > view.score[b] else a < b
	end)
	for i, seat in order do
		local row = ui.rows[i]
		row.line.BackgroundTransparency = if seat == at then 0.8 else 1
		row.dot.BackgroundColor3 = Geo.COLORS[seat]
		row.name.Text = self.nicks[seat]
		row.score.Text = points(view.score[seat])
	end
	local secs = math.ceil(view.left / 1000)
	ui.time.Text = string.format("%d:%02d", secs // 60, secs % 60)
	ui.time.TextColor3 = if secs <= 10 then Color3.fromHex("ff6b57") else Color3.new(1, 1, 1)
	if at > 0 then
		local higher = 1
		for _, s in view.score do
			if s > view.score[at] then
				higher += 1
			end
		end
		ui.score.Text = points(view.score[at])
		ui.place.Text = `{higher}º de {#view.score}`
	else
		ui.score.Text = points(view.score[order[1]])
		ui.place.Text = "Estás mirando esta ronda"
	end
	ui.big.Text = if count > 3 then "¡Prepárate!" elseif count > 0 then tostring(count) elseif view.t < 900 then "¡A patinar!" elseif view.over then "¡Tiempo!" else ""
end

function Play.finish(self: any)
	self.over = true
	self.hud.Visible = false
end

function Play.frame(self: any, dt: number)
	local a, b, k = self.line:sample(dt)
	if not a then
		return
	end
	local mine = self.mine
	if mine.now and not self.over and self.line:now() >= 0 then
		local c = Controls.read()
		-- Estos dos los decide el servidor, así que van aparte de los pasos.
		for _, name in { "power", "attack" } do
			local on = (c :: any)[name]
			if on and not self.held[name] then
				self.send(name, {})
			end
			self.held[name] = on
		end
		mine:advance(dt, function()
			-- Las teclas son todo o nada; la patineta gira poco a poco.
			self.steer += math.clamp(c.side - self.steer, -0.14, 0.14)
			-- Con el dedo se impulsa sola.
			local push = if c.down then -1 elseif Controls.TOUCH or c.up then 1 else 0
			self.pushing = push > 0
			return { math.floor(self.steer * 100 + 0.5) / 100, push, if c.space then 1 else 0, if c.use then 1 else 0 }
		end, self.send, function(old, now)
			notice(self, old, now)
		end)
	end
	local top = 0
	for _, s in b.score do
		top = math.max(top, s)
	end
	local me = if self.seat > 0 then self.seat else table.find(b.score, top) or 1
	local x, y, z, way, speed, air = 0, 0, 0, 0, 0, false
	for i, m in self.models do
		local p, q = a.k[i], b.k[i]
		local px, py, pz = Geo.mix(p[1], q[1], k), Geo.mix(p[2], q[2], k), Geo.mix(p[3], q[3], k)
		local pway, yaw = Geo.mixAngle(p[4], q[4], k), Geo.mixAngle(p[4] + p[5], q[4] + q[5], k)
		local marks, fast, times = q[7], Geo.mix(p[8], q[8], k), b.chain[i][2]
		-- La vuelta de la tabla va de 0 a 1 y empieza de nuevo.
		local part = if q[6] >= p[6] then Geo.mix(p[6], q[6], k) else q[6]
		local steer = math.clamp(-Geo.turnTo(p[4], q[4]) * 7, -1, 1)
		if i == self.seat and mine.now then
			local s, old = mine.now, mine.last
			px, py, pz = mine:at("x"), mine:at("y"), mine:at("z")
			local f = mine.left / Rules.STEP
			pway = Geo.mixAngle(old.a, s.a, f)
			yaw = Geo.mixAngle(old.a + old.turned + old.back * math.pi, s.a + s.turned + s.back * math.pi, f)
			fast, times, steer = s.v, s.times, self.steer
			part = if s.fall > 0 then 1 - s.fall / Rules.FALL_S elseif s.trick > 0 then 1 - s.trick / Rules.FLIP_S else 0
			marks = (if s.air then 1 else 0) + (if s.fall > 0 then 2 else 0) + (if s.rail > 0 then 4 else 0) + (if self.pushing and not s.air and s.rail == 0 and not self.over then 8 else 0)
		end
		local how = { steer = steer, speed = fast, air = bit32.btest(marks, 1), fall = bit32.btest(marks, 2), rail = bit32.btest(marks, 4), push = bit32.btest(marks, 8), part = part, times = times, joy = b.over and b.score[i] == top }
		m:pose(self.park, px, py, pz, yaw, how, dt)
		self.at[i] = Vector3.new(px, py, pz)
		if i == me then
			x, y, z, way, speed, air = px, py, pz, pway, fast, how.air
		end
	end

	self.power:frame(b.powers, self.at, dt, function(px: number, pz: number): number
		return Rules.ground(self.park, px, pz)
	end)
	self.cry(nil, dt)

	-- El combo.
	local ui = self.ui
	local s = mine.now
	if self.ended then
		self.ended.left -= dt
		if self.ended.left <= 0 then
			self.ended = nil
		end
	end
	if s and s.times > 0 and not self.over then
		ui.combo.Text = `{points(math.floor(s.chain / 10 + 0.5) * 10)} × {s.times}`
		ui.line.Text = table.concat(self.tricks, " + ")
		ui.hold.Size = UDim2.fromOffset(math.max(0, s.hold / Rules.HOLD_S) * 260, 6)
	else
		ui.combo.Text = if self.ended then self.ended.text else ""
		ui.line.Text = ""
		ui.hold.Size = UDim2.fromOffset(0, 6)
	end

	-- La cámara sigue hacia donde va, sin dar el tirón cuando rebota en la orilla.
	if self.over then
		self.heading = (self.heading or way) + dt * 0.4
	else
		self.heading = if self.heading then self.heading + Geo.turnTo(self.heading, way) * (1 - math.exp(-(if air then 2.2 else 4.5) * dt)) else way
	end
	self.eased = if self.eased then self.eased + (y - self.eased) * (1 - math.exp(-6 * dt)) else y
	self.shake *= math.exp(-6 * dt)
	local fx, fz = math.sin(self.heading), math.cos(self.heading)
	local back = 5.2 + speed * 0.09
	local cx, cz = math.clamp(x - fx * back, -DECK_X, DECK_X), math.clamp(z - fz * back, -DECK_Z, DECK_Z)
	-- Nunca debajo del concreto ni de la terraza.
	local inside = math.abs(cx) < Rules.PARK.x and math.abs(cz) < Rules.PARK.z
	local floor = if inside then Rules.ground(self.park, cx, cz) else Rules.PARK.lip
	local jolt = Vector3.new(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5) * self.shake * 0.4
	Stage.camera(Vector3.new(cx, math.max(self.eased + 2.7, floor + 1.1), cz) + jolt, Vector3.new(x + fx * 1.5, self.eased + 1, z + fz * 1.5), 70)
end

function Play.stop(self: any)
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
