--!strict
-- Una carrera vista por un jugador.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Controls = require(script.Parent.Controls)
local Geo = require(script.Parent.Geo)
local Hud = require(script.Parent.Hud)
local Model = require(script.Parent.Model)
local Predict = require(script.Parent.Predict)
local Sounds = require(script.Parent.Sounds)
local Stage = require(script.Parent.Stage)
local World = require(script.Parent.World)

local Play = {}
Play.__index = Play
Play.HELP = if Controls.TOUCH then "El kart acelera solo · Derrapa en las curvas y suelta para ganar turbo" else "Flechas o WASD · Espacio: derrapar (suelta para ganar turbo) · E: usar objeto"

local ITEM: { [string]: { string } } = {
	turbo = { "🔥", "Turbo" }, aguacate = { "🥑", "Aguacate" }, trompo = { "🌀", "Trompo" },
	escudo = { "🛡️", "Escudo" }, rayo = { "⚡", "Rayo" }, triple = { "🔥", "Turbo × 3" }, doble = { "🔥", "Turbo × 2" }, super = { "🌈", "Súper velocidad" },
	cambio = { "🔀", "Cambio de lugar" }, pastel = { "🥧", "Pastel volador" }, globo = { "🎈", "Globo de agua" },
}
local LAPS = 3
local function clock(ms: number): string
	local s = math.floor(ms / 1000)
	return string.format("%d:%02d", s // 60, s % 60)
end

function Play.new(world: any, map: string, seat: number, nicks: { string }, send: (number, { { number } }) -> ()): any
	local track = Rules.trackOf(map)
	local folder = Instance.new("Folder")
	folder.Name = "Karts"
	folder.Parent = workspace
	local models = {}
	for i, nick in nicks do
		models[i] = Model.new(folder, i, if i ~= seat then nick else nil, World.DUST[map])
	end
	local hud = Hud.layer()
	local TL, TR, T, C = Vector2.new(0, 0), Vector2.new(1, 0), Vector2.new(0.5, 0), Vector2.new(0.5, 0.5)
	local L = Enum.TextXAlignment.Left
	local card = Hud.card(hud, 112)
	local place = Hud.text(card, TL, { 0, 0, 18, 8 }, 90, 66, "", 60, L, Hud.GOLD, true)
	local lap = Hud.text(card, TL, { 0, 0, 104, 18 }, 140, 26, "", 22, L)
	local time = Hud.text(card, TL, { 0, 0, 104, 46 }, 140, 26, "", 22, L)
	local note = Hud.text(card, TL, { 0, 0, 18, 80 }, 230, 22, "", 15, L)
	local slot = Hud.frame(hud, TR, { 1, 0, -20, 16 }, 120, 112)
	local icon = Hud.text(slot, T, { 0.5, 0, 0, 8 }, 110, 66, "", 54)
	local what = Hud.text(slot, T, { 0.5, 0, 0, 74 }, 114, 34, "", 14)
	what.TextWrapped = true
	local big = Hud.text(hud, C, { 0.5, 0.3, 0, 0 }, 1000, 130, "", 100, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	if seat > 0 then
		Controls.show({ space = "Derrape", use = "Usar" })
	end

	local self: any = setmetatable({
		world = world, track = track, seat = seat, folder = folder, models = models, hud = hud, send = send, view = nil, done = nil, over = false,
		line = Predict.line(), steer = 0, heading = nil, traps = {}, tops = {}, pies = {}, balloons = {}, cry = Hud.cry(hud), was = {}, shake = 0, wide = 70, seen = 0, count = nil, spin = 0,
	}, Play)
	self.mine = Predict.mine({ "x", "z", "a" }, 12, function(state: any, input)
		Rules.drive(state, input, track)
	end)
	self.set = function(p: number, l: number, t: number, n: string, item: string, b: string)
		place.Text = `{p}º`
		lap.Text = `Vuelta {l}/{LAPS}`
		time.Text = clock(t)
		note.Text = n
		icon.Text = if item ~= "" then ITEM[item][1] else ""
		what.Text = if item ~= "" then ITEM[item][2] else "Sin objeto"
		big.Text = b
	end
	return self
end

function Play.names(self: any, nicks: { string })
	for i, m in self.models do
		if m.label then
			m.label.Text = nicks[i]
		end
	end
end

-- Lo que hicieron los poderes desde la noticia anterior: sonidos y avisos.
local function news(self: any, old: any, view: any)
	local seat = self.seat
	if view.bolt and (not old.bolt or old.bolt[1] ~= view.bolt[1]) then
		Sounds.play("ping", 0.3, 0.5)
		if view.bolt[2] == seat then
			self.cry("¡Rayo para todos!")
		end
	end
	if view.swap and (not old.swap or old.swap[1] ~= view.swap[1]) then
		local _, who, whom = table.unpack(view.swap)
		for _, i in { who, whom } do
			Geo.burst(self.folder, view.k[i][1], 1.2, view.k[i][2], Color3.fromHex("c58bff"), 40)
		end
		if who == seat or whom == seat then
			self.cry(if who == seat then "¡Cambio de lugar!" else "¡Te cambiaron de lugar!")
			Sounds.good()
		end
	end
	for i, k in view.k do
		local was, now = old.k[i][5], k[5]
		local function starts(bit: number): boolean
			return bit32.btest(now, bit) and not bit32.btest(was, bit)
		end
		if starts(32) then
			Geo.burst(self.folder, k[1], 2, k[2], Color3.fromHex("ffe14d"), 30)
		end
		if bit32.btest(was, 16) and not bit32.btest(now, 16) then
			Geo.burst(self.folder, k[1], 1.2, k[2], Color3.fromHex("7fdcff"), 24)
		end
		if i == seat then
			if starts(32) then
				self.cry("¡Zaz! Te cayó un rayo")
				self.shake = 0.6
			elseif starts(64) then
				self.cry("¡Súper velocidad!")
				Sounds.good()
			elseif starts(16) then
				self.cry("¡Escudo!")
				Sounds.play("ping", 1.1, 0.35)
			end
		end
	end
end

function Play.receive(self: any, view: any, mine: any)
	self.line:push(view)
	self.world.boxes(view.boxes)
	self.done = mine and mine.done
	if mine and not mine.done then
		self.mine:receive(mine.ack, mine.state)
	else
		self.mine.now = nil
	end
	local at = if self.seat > 0 then self.seat else view.order[1]
	local k = view.k[at]
	local old = self.view and self.view.k[at]
	local count = math.ceil(-view.t / 1000)
	if self.count and count ~= self.count and count < 4 and count >= 0 then
		Sounds.count(count)
	end
	self.count = count
	local lap = math.clamp(math.floor(k[6] / self.track.n) + 1, 1, LAPS)
	if old and self.seat > 0 then
		if bit32.btest(k[5], 1) and not bit32.btest(old[5], 1) then
			Sounds.play("jump", 1.4, 0.35)
		end
		if bit32.btest(k[5], 2) and not bit32.btest(old[5], 2) then
			Sounds.bad()
			self.shake = 1
		end
		if mine and self.item == "" and mine.state.item ~= "" then
			Sounds.play("ping", 1.6, 0.35)
		end
		if lap > 1 and math.floor(old[6] / self.track.n) + 1 < lap then
			Sounds.good()
		end
	end
	if self.view then
		news(self, self.view, view)
	end
	local item = if mine then mine.state.item else ""
	self.item = item
	self.view = view
	local wrong = mine and view.t > 0 and not mine.done and k[4] > 6 and math.abs(Rules.turnTo(mine.state.a, self.track.a[mine.state.at + 1])) > 2
	self.set(
		table.find(view.order, at), lap, math.max(0, self.done or view.t),
		if self.seat == 0 then "Estás mirando esta carrera" elseif self.done and not view.over then "Esperando a los demás…" elseif lap == LAPS then "Última vuelta" else "",
		item,
		if count > 3 then "¡Prepárate!" elseif count > 0 then tostring(count) elseif view.t < 900 then "¡Arranca!" elseif self.done and not view.over then "¡Meta!" elseif wrong then "¡Da la vuelta!" else ""
	)
	-- Aguacates, trompos, pasteles y globos que aparecen y desaparecen, por su número.
	local now = {}
	for _, o in view.traps do
		now[o[1]] = true
		if not self.traps[o[1]] then
			self.traps[o[1]] = Model.trap(self.folder, o[2], o[3])
		end
	end
	for _, o in view.tops do
		now[o[1]] = true
		if not self.tops[o[1]] then
			self.tops[o[1]] = Model.top(self.folder)
		end
	end
	for _, o in view.pies do
		now[o[1]] = true
		if not self.pies[o[1]] then
			self.pies[o[1]] = Model.pie(self.folder)
		end
	end
	for _, o in view.balloons do
		now[o[1]] = true
		if not self.balloons[o[1]] then
			-- La curva se dibuja aquí; el servidor dice cuándo revienta.
			local from = view.k[o[4]]
			self.balloons[o[1]] = { rig = Model.balloon(self.folder, o[2], o[3], Rules.BLAST), age = 0, x = o[2], z = o[3], fromX = from[1], fromZ = from[2] }
		end
	end
	for id, rig in self.pies do
		if not now[id] then
			rig.model:Destroy()
			self.pies[id] = nil
		end
	end
	for id, o in self.balloons do
		if not now[id] then
			Geo.burst(self.folder, o.x, 0.8, o.z, Color3.fromHex("5bbcff"), 70)
			Sounds.play("land", 0.7, 0.5)
			o.rig.model:Destroy()
			self.balloons[id] = nil
		end
	end
	for id, g in self.traps do
		if not now[id] then
			g:Destroy()
			self.traps[id] = nil
		end
	end
	for id, rig in self.tops do
		if not now[id] then
			rig.model:Destroy()
			self.tops[id] = nil
		end
	end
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
		mine:advance(dt, function()
			-- Las teclas son todo o nada; el volante gira poco a poco.
			self.steer += math.clamp(c.side - self.steer, -0.12, 0.12)
			local gas = if Controls.TOUCH then not c.down else c.up
			return { math.floor(self.steer * 100 + 0.5) / 100, if gas then 1 else 0, if c.space or c.down then 1 else 0, if c.use then 1 else 0 }
		end, self.send)
	end
	local me = if self.seat > 0 then self.seat else b.order[1]
	local x, z, angle, speed, boost = 0, 0, 0, 0, false
	for i, m in self.models do
		local p, q = a.k[i], b.k[i]
		-- Cambiar de lugar con otro no es manejar hasta allá.
		local f = if math.abs(q[1] - p[1]) + math.abs(q[2] - p[2]) > 8 then 1 else k
		local px, pz, pa = Geo.mix(p[1], q[1], f), Geo.mix(p[2], q[2], f), Geo.mixAngle(p[3], q[3], k)
		local fast, marks, charge = Geo.mix(p[4], q[4], k), q[5], 0
		local steer = math.clamp(-Geo.turnTo(p[3], q[3]) * 9, -1, 1)
		if i == self.seat and mine.now then
			local s = mine.now
			px, pz, pa = mine:at("x"), mine:at("z"), mine:at("a")
			fast, steer, charge = Rules.hypot(s.vx, s.vz), self.steer, math.abs(s.drift)
			marks = (if s.boost > 0 then 1 else 0) + (if s.spin > 0 then 2 else 0) + (if s.drift ~= 0 then 4 else 0)
				+ (if s.shield > 0 then 16 else 0) + (if s.slow > 0 then 32 else 0) + (if s.rush > 0 then 64 else 0)
		end
		local road = self.track
		local at = q[6] % road.n + 1
		local lat = math.abs((px - road.x[at]) * -math.cos(road.a[at]) + (pz - road.z[at]) * math.sin(road.a[at]))
		m:pose(px, pz, pa, {
			steer = steer, speed = fast, boost = bit32.btest(marks, 1), spin = bit32.btest(marks, 2), drift = bit32.btest(marks, 4), grass = lat > road.half, charge = charge,
			shield = bit32.btest(marks, 16), slow = bit32.btest(marks, 32), rush = bit32.btest(marks, 64),
		}, dt)
		if i == me then
			x, z, angle, speed, boost = px, pz, pa, fast, bit32.btest(marks, 1 + 64)
		end
	end
	self.spin += dt * 14
	for _, kind in { "tops", "pies" } do
		for _, o in b[kind] do
			local rig = self[kind][o[1]]
			if rig then
				local ox, oz = o[2], o[3]
				for _, before in a[kind] do
					if before[1] == o[1] then
						ox, oz = Geo.mix(before[2], ox, k), Geo.mix(before[3], oz, k)
					end
				end
				rig.at.body = CFrame.new(ox, 0, oz) * CFrame.Angles(0.12, self.spin, 0)
				rig:flush()
			end
		end
	end
	for _, o in self.balloons do
		o.age += dt
		local t = math.min(1, o.age / Rules.FUSE)
		o.rig.at.ball = CFrame.new(Geo.mix(o.fromX, o.x, t), 1.4 + math.sin(t * math.pi) * 6 - t * 0.5, Geo.mix(o.fromZ, o.z, t))
		o.rig:flush()
	end
	self.cry(nil, dt)

	-- La cámara va detrás y gira con un poco de retraso; al terminar, da vueltas alrededor.
	local toward = if self.over then (self.heading or angle) + dt * 0.4 else angle
	self.heading = if self.heading and not self.over then self.heading + Geo.turnTo(self.heading, toward) * (1 - math.exp(-6 * dt)) else toward
	self.shake *= math.exp(-5 * dt)
	self.wide += ((if boost then 86 else 68 + speed * 0.25) - self.wide) * (1 - math.exp(-5 * dt))
	local fx, fz = math.sin(self.heading), math.cos(self.heading)
	local jolt = Vector3.new(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5) * self.shake * 0.5
	Stage.camera(Vector3.new(x - fx * 6.4, 3.3, z - fz * 6.4) + jolt, Vector3.new(x + fx * 4, 1.1, z + fz * 4), self.wide)
end

function Play.stop(self: any)
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
