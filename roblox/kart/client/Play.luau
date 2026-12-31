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

local ITEM: { [string]: { string } } = { turbo = { "🔥", "Turbo" }, aguacate = { "🥑", "Aguacate" }, trompo = { "🌀", "Trompo" } }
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
	local card = Hud.frame(hud, TL, { 0, 0, 20, 16 }, 250, 112)
	local place = Hud.text(card, TL, { 0, 0, 18, 8 }, 90, 66, "", 60, L, Hud.GOLD, true)
	local lap = Hud.text(card, TL, { 0, 0, 104, 18 }, 140, 26, "", 22, L)
	local time = Hud.text(card, TL, { 0, 0, 104, 46 }, 140, 26, "", 22, L)
	local note = Hud.text(card, TL, { 0, 0, 18, 80 }, 230, 22, "", 15, L)
	local slot = Hud.frame(hud, TR, { 1, 0, -20, 16 }, 120, 112)
	local icon = Hud.text(slot, T, { 0.5, 0, 0, 8 }, 110, 66, "", 54)
	local what = Hud.text(slot, T, { 0.5, 0, 0, 80 }, 116, 22, "", 16)
	local big = Hud.text(hud, C, { 0.5, 0.3, 0, 0 }, 1000, 130, "", 100, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	if seat > 0 then
		Controls.show({ space = "Derrape", use = "Usar" })
	end

	local self: any = setmetatable({
		world = world, track = track, seat = seat, folder = folder, models = models, hud = hud, send = send, view = nil, done = nil, over = false,
		line = Predict.line(), steer = 0, heading = nil, traps = {}, tops = {}, was = {}, shake = 0, wide = 70, seen = 0, count = nil, spin = 0,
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
	-- Aguacates y trompos que aparecen y desaparecen, por su número.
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
		local px, pz, pa = Geo.mix(p[1], q[1], k), Geo.mix(p[2], q[2], k), Geo.mixAngle(p[3], q[3], k)
		local fast, marks, charge = Geo.mix(p[4], q[4], k), q[5], 0
		local steer = math.clamp(-Geo.turnTo(p[3], q[3]) * 9, -1, 1)
		if i == self.seat and mine.now then
			local s = mine.now
			px, pz, pa = mine:at("x"), mine:at("z"), mine:at("a")
			fast, steer, charge = Rules.hypot(s.vx, s.vz), self.steer, math.abs(s.drift)
			marks = (if s.boost > 0 then 1 else 0) + (if s.spin > 0 then 2 else 0) + (if s.drift ~= 0 then 4 else 0)
		end
		local road = self.track
		local at = q[6] % road.n + 1
		local lat = math.abs((px - road.x[at]) * -math.cos(road.a[at]) + (pz - road.z[at]) * math.sin(road.a[at]))
		m:pose(px, pz, pa, { steer = steer, speed = fast, boost = bit32.btest(marks, 1), spin = bit32.btest(marks, 2), drift = bit32.btest(marks, 4), grass = lat > road.half, charge = charge }, dt)
		if i == me then
			x, z, angle, speed, boost = px, pz, pa, fast, bit32.btest(marks, 1)
		end
	end
	self.spin += dt * 14
	for _, o in b.tops do
		local rig = self.tops[o[1]]
		if rig then
			local ox, oz = o[2], o[3]
			for _, before in a.tops do
				if before[1] == o[1] then
					ox, oz = Geo.mix(before[2], ox, k), Geo.mix(before[3], oz, k)
				end
			end
			rig.at.body = CFrame.new(ox, 0, oz) * CFrame.Angles(0.12, self.spin, 0)
			rig:flush()
		end
	end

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
