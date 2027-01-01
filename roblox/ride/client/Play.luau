--!strict
-- Una carrera de biciGMO o motoGMO vista por un jugador.
local Shared = game:GetService("ReplicatedStorage"):WaitForChild("Shared")
local Rules = require(Shared:WaitForChild("Rules"))
local Controls = require(script.Parent.Controls)
local Geo = require(script.Parent.Geo)
local Hud = require(script.Parent.Hud)
local Model = require(script.Parent.Model)
local Predict = require(script.Parent.Predict)
local Sounds = require(script.Parent.Sounds)
local Stage = require(script.Parent.Stage)
local World = require(script.Parent.World)

local MOTO, LAPS, SPEC = Rules.MACHINE == "moto", Rules.LAPS, Rules.SPEC
local RISE = math.atan2(SPEC.ramp, Rules.RAMP.long)
local SPRINT = if MOTO then "Turbo" else "Correr"

local Play = {}
Play.__index = Play
Play.HELP = if Controls.TOUCH
	then `Avanza solo · {SPRINT} gasta energía · En el aire, Freno da una pirueta`
	else `Flechas o WASD · Espacio: {string.lower(SPRINT)} · Abajo: frenar, y en el aire, pirueta · Cae derecho`

local BAR = 300
local NEWS_S = 1.3
local function clock(ms: number): string
	local s = math.floor(ms / 1000)
	return string.format("%d:%02d", s // 60, s % 60)
end

function Play.new(world: any, map: string, seat: number, nicks: { string }, send: (number, { { number } }) -> ()): any
	local track = Rules.trackOf(map)
	local folder = Instance.new("Folder")
	folder.Name = "Carrera"
	folder.Parent = workspace
	local models = {}
	for i, nick in nicks do
		models[i] = Model.new(folder, i, if i ~= seat then nick else nil, World.DUST[map])
	end
	local hud = Hud.layer()
	local TL, T, C = Vector2.new(0, 0), Vector2.new(0.5, 0), Vector2.new(0.5, 0.5)
	local L = Enum.TextXAlignment.Left
	local card = Hud.card(hud, 112)
	local place = Hud.text(card, TL, { 0, 0, 18, 8 }, 90, 66, "", 60, L, Hud.GOLD, true)
	local lap = Hud.text(card, TL, { 0, 0, 104, 18 }, 140, 26, "", 22, L)
	local time = Hud.text(card, TL, { 0, 0, 104, 46 }, 140, 26, "", 22, L)
	local note = Hud.text(card, TL, { 0, 0, 18, 80 }, 230, 22, "", 15, L)
	local big = Hud.text(hud, C, { 0.5, 0.3, 0, 0 }, 1000, 130, "", 100, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	-- La energía, arriba para que no la tapen los dedos.
	local box = Hud.frame(hud, T, { 0.5, 0, 0, 16 }, BAR + 24, 58)
	box.Visible = seat > 0
	local word = Hud.text(box, T, { 0.5, 0, 0, 5 }, BAR, 24, "", 17)
	local back = Hud.frame(box, TL, { 0, 0, 12, 33 }, BAR, 15, Color3.new(1, 1, 1), 0.8, 7)
	local level = Hud.frame(back, TL, { 0, 0, 0, 0 }, BAR, 15, Hud.GOLD, 0, 7)
	if seat > 0 then
		Controls.show({ space = SPRINT, use = "Freno" })
	end

	local self: any = setmetatable({
		world = world, track = track, seat = seat, folder = folder, models = models, hud = hud, send = send, view = nil, done = nil, over = false, line = Predict.line(),
		steer = 0, heading = nil, lift = 0, shake = 0, wide = 62, count = nil, news = "", newsFor = 0, ui = { place = place, lap = lap, time = time, note = note, big = big, word = word, level = level }, call = "", own = nil,
	}, Play)
	self.mine = Predict.mine({ "x", "z", "a", "y" }, 12, function(state: any, input)
		Rules.ride(state, input, track)
	end)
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
	local own, was = mine and mine.state, self.own
	if own and was then
		if own.flips > was.flips then
			self.news, self.newsFor = if own.flips - was.flips > 1 then "¡Doble pirueta!" else "¡Pirueta!", NEWS_S
			Sounds.good()
		elseif own.energy > was.energy + 0.2 then
			Sounds.play("ping", 1.6, 0.35)
		end
		if own.falls > was.falls then
			self.news, self.newsFor, self.shake = "¡Te caíste!", NEWS_S, 1
			Sounds.bad()
		elseif was.air and not own.air then
			Sounds.play("land", 1, 0.35)
		elseif own.air and not was.air and own.vy > 1 then
			Sounds.play("jump", 1.1, 0.3)
		end
	end
	self.own = own and { flips = own.flips, falls = own.falls, energy = own.energy, air = own.air }
	if mine and not mine.done then
		self.mine:receive(mine.ack, own)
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
	if old and self.seat > 0 and lap > 1 and math.floor(old[6] / self.track.n) + 1 < lap then
		Sounds.good()
	end
	self.view = view
	local wrong = own and view.t > 0 and not mine.done and k[4] > 4 and math.abs(Rules.turnTo(own.a, self.track.a[own.at + 1])) > 2
	local ui = self.ui
	ui.place.Text = `{table.find(view.order, at)}º`
	ui.lap.Text = `Vuelta {lap}/{LAPS}`
	ui.time.Text = clock(math.max(0, self.done or view.t))
	ui.note.Text = if self.seat == 0
		then "Estás mirando esta carrera"
		elseif self.done and not view.over then "Esperando a los demás…"
		elseif MOTO and own and own.flips > 0 then `Piruetas: {own.flips}`
		elseif lap == LAPS then "Última vuelta"
		else ""
	self.call = if count > 3 then "¡Prepárate!" elseif count > 0 then tostring(count) elseif view.t < 900 then "¡Arranca!" elseif self.done and not view.over then "¡Meta!" elseif wrong then "¡Da la vuelta!" else ""
	local behind = bit32.btest(k[5], 16) and not self.done
	ui.word.Text = if not behind then (if MOTO then "Turbo" else "Energía") elseif MOTO then "Vas detrás: se carga más" else "Vas detrás: descansas"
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
	local mine, track = self.mine, self.track
	if mine.now and not self.over and self.line:now() >= 0 then
		local c = Controls.read()
		local brake = c.down or c.use
		-- Con los dedos avanza solo; en el aire el freno es la pirueta.
		local gas = if Controls.TOUCH then not brake else c.up
		mine:advance(dt, function()
			self.steer += math.clamp(c.side - self.steer, -0.11, 0.11)
			return { math.floor(self.steer * 100 + 0.5) / 100, if gas then 1 else 0, if brake then 1 else 0, if c.space then 1 else 0 }
		end, self.send)
	end
	local ui = self.ui
	self.newsFor = math.max(0, self.newsFor - dt)
	ui.big.Text = if self.call ~= "" then self.call elseif self.newsFor > 0 then self.news else ""
	local energy = if mine.now then mine.now.energy elseif self.own then self.own.energy else 0
	ui.level.Size = UDim2.fromOffset(math.max(1, energy * BAR), 15)
	ui.level.BackgroundColor3 = if energy < 0.15 then Color3.fromHex("ff7a5c") elseif mine.now and mine.now.fast then Color3.new(1, 1, 1) else Hud.GOLD

	local me = if self.seat > 0 then self.seat else b.order[1]
	local x, y, z, angle, speed, fast = 0, 0, 0, 0, 0, false
	for i, m in self.models do
		local p, q = a.k[i], b.k[i]
		local px, pz, pa = Geo.mix(p[1], q[1], k), Geo.mix(p[2], q[2], k), Geo.mixAngle(p[3], q[3], k)
		local py, flip, quick, marks = math.max(0, Geo.mix(p[7], q[7], k)), Geo.mixAngle(p[8], q[8], k), Geo.mix(p[4], q[4], k), q[5]
		local span = math.max(1, b.t - a.t) / 1000
		local climb = if a == b then 0 else (q[7] - p[7]) / span
		local steer = math.clamp(-Geo.turnTo(p[3], q[3]) / span * 0.8, -1, 1)
		if i == self.seat and mine.now then
			local s = mine.now
			px, pz, pa, py = mine:at("x"), mine:at("z"), mine:at("a"), math.max(0, mine:at("y"))
			-- Al caer, la vuelta empieza otra vez en cero.
			flip = if s.air and s.flip >= mine.last.flip then Geo.mix(mine.last.flip, s.flip, mine.left * 60) else s.flip
			quick, steer, climb = Rules.hypot(s.vx, s.vz), self.steer, s.vy
			marks = (if s.fast then 1 else 0) + (if s.fall > 0 then 2 else 0) + (if s.air then 4 else 0)
		end
		local at = q[6] % track.n + 1
		local lat = math.abs((px - track.x[at]) * -math.cos(track.a[at]) + (pz - track.z[at]) * math.sin(track.a[at]))
		local air = bit32.btest(marks, 4)
		m:pose(px, pz, pa, {
			steer = steer, speed = quick, y = py, flip = flip, air = air, fast = bit32.btest(marks, 1), fall = bit32.btest(marks, 2), rough = lat > track.half, cheer = bit32.btest(q[5], 8),
			slope = if air then math.atan2(climb, math.max(4, quick)) elseif py > 0.02 then RISE else 0,
		}, dt)
		if i == me then
			x, y, z, angle, speed, fast = px, py, pz, pa, quick, bit32.btest(marks, 1)
		end
	end

	-- La cámara va detrás, más cerca que en los karts; al terminar, da vueltas alrededor.
	local toward = if self.over then (self.heading or angle) + dt * 0.4 else angle
	self.heading = if self.heading and not self.over then self.heading + Geo.turnTo(self.heading, toward) * (1 - math.exp(-6 * dt)) else toward
	self.lift += (y * 0.75 - self.lift) * (1 - math.exp(-8 * dt))
	self.shake *= math.exp(-5 * dt)
	self.wide += ((if MOTO then 64 else 62) + (if fast then 13 else speed * 0.15) - self.wide) * (1 - math.exp(-5 * dt))
	local far, high = if MOTO then 5.6 else 4.7, if MOTO then 2.7 else 2.35
	local fx, fz = math.sin(self.heading), math.cos(self.heading)
	local jolt = Vector3.new(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5) * self.shake * 0.4
	Stage.camera(Vector3.new(x - fx * far, high + self.lift, z - fz * far) + jolt, Vector3.new(x + fx * 4, 1.1 + self.lift, z + fz * 4), self.wide)
end

function Play.stop(self: any)
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
