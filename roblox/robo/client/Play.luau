--!strict
-- Una batalla de roboGMO vista por un jugador.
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

local Play = {}
Play.__index = Play
Play.HELP = if Controls.TOUCH then "Muévete con la palanca: apunta solo · Esquiva los tiros · Con el pulso lleno, úsalo de cerca" else "WASD: moverte · Ratón: apuntar y disparar · Shift: esquivar · E: pulso"

local ARENA, BOLT, FOE_BOLT, FOES, LIFE, STEP = Rules.ARENA, Rules.BOLT, Rules.FOE_BOLT, Rules.FOES, Rules.LIFE, Rules.STEP
-- Lo que pasa entre un aviso del servidor y el siguiente.
local EVERY_S = STEP * Rules.SEND_EVERY
local PINK, FIRE = Color3.fromHex("ff5fb0"), Color3.fromHex("ff5a2a")
local BROKEN = {
	{ Color3.fromHex("e8791f"), Color3.fromHex("59636e") }, { Color3.fromHex("7440b8"), Color3.fromHex("59636e") },
	{ Color3.fromHex("a3262b"), Color3.fromHex("3c434c"), Color3.fromHex("d9cdb4") },
}
local RADAR = 150
local AWAY = CFrame.new(0, -60, 0)

local function bar(parent: Instance, x: number, y: number, w: number, h: number, color: Color3): Frame
	local back = Hud.frame(parent, Vector2.new(0, 0), { 0, 0, x, y }, w, h, Color3.new(1, 1, 1), 0.82, h // 2)
	return Hud.frame(back, Vector2.new(0, 0), { 0, 0, 0, 0 }, w, h, color, 0, h // 2)
end

function Play.new(world: any, map: string, seat: number, nicks: { string }, send: (number, { { number } }) -> ()): any
	local folder = Instance.new("Folder")
	folder.Name = "Batalla"
	folder.Parent = workspace
	local robots, was = {}, {}
	for i, nick in nicks do
		robots[i] = Model.robot(folder, i, if i ~= seat then nick else nil)
		was[i] = { x = 0, z = 0, vx = 0, vz = 0, down = false }
	end
	local gifts = { {}, {} }
	for kind = 0, 1 do
		for i = 1, 4 do
			gifts[kind + 1][i] = Model.gift(folder, kind)
			Model.hideGift(gifts[kind + 1][i])
		end
	end

	local hud = Hud.layer()
	local TL, TR, T, B, C = Vector2.new(0, 0), Vector2.new(1, 0), Vector2.new(0.5, 0), Vector2.new(0.5, 1), Vector2.new(0.5, 0.5)
	local L, R = Enum.TextXAlignment.Left, Enum.TextXAlignment.Right
	local top = Hud.frame(hud, T, { 0.5, 0, 0, 12 }, 400, 72)
	local title = Hud.text(top, T, { 0.5, 0, 0, 6 }, 380, 36, "", 32, nil, Hud.GOLD, true)
	local line = Hud.text(top, T, { 0.5, 0, 0, 43 }, 390, 22, "", 17)
	local boss = Hud.frame(hud, T, { 0.5, 0, 0, 92 }, 400, 42)
	Hud.text(boss, T, { 0.5, 0, 0, 3 }, 380, 18, "Coloso", 15)
	local bossLife = bar(boss, 12, 24, 376, 11, FIRE)
	boss.Visible = false
	local big = Hud.text(hud, C, { 0.5, 0.3, 0, 0 }, 1100, 120, "", 84, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	local note = Hud.text(hud, C, { 0.5, 0.3, 0, 72 }, 1000, 32, "", 24)
	Hud.outline(note, 3)
	-- El equipo, o los lugares, con la vida de cada quien.
	local team = Hud.frame(hud, TR, { 1, 0, -14, 12 }, 220, 12 + #nicks * 36)
	local rows = {}
	for i = 1, #nicks do
		local y = 6 + (i - 1) * 36
		local dot = Hud.frame(team, TL, { 0, 0, 10, y + 5 }, 12, 24, Geo.COLORS[i], 0, 5)
		local nick = Hud.text(team, TL, { 0, 0, 30, y + 1 }, 140, 20, "", 15, L)
		nick.TextTruncate = Enum.TextTruncate.AtEnd
		rows[i] = { dot = dot, nick = nick, points = Hud.text(team, TR, { 1, 0, -10, y + 1 }, 40, 20, "", 16, R, Hud.GOLD, true), life = bar(team, 30, y + 23, 178, 7, Color3.fromHex("57d98a")) }
	end
	-- El radar: quién está dónde, para lo que no cabe en la pantalla.
	-- En el celular acostado, abajo de la lista está el botón del pulso: ahí el radar va a un lado.
	local size = (workspace.CurrentCamera :: Camera).ViewportSize
	local beside = Controls.TOUCH and size.X > size.Y
	local radar = Hud.frame(hud, TR, if beside then { 1, 0, -242, 12 } else { 1, 0, -14, 34 + #nicks * 36 }, RADAR, RADAR, Hud.DARK, 0.4, 12)
	for _, p in Rules.ARENAS[world.arena].posts do
		local r = math.max(6, p[3] / ARENA * RADAR)
		Hud.frame(radar, C, { (p[1] / ARENA + 1) / 2, (p[2] / ARENA + 1) / 2, 0, 0 }, r, r, Color3.new(1, 1, 1), 0.82, 40)
	end
	local dots = {}
	for i = 1, 34 do
		dots[i] = Hud.frame(radar, C, { 0, 0, 0, 0 }, 8, 8, Color3.new(1, 1, 1), 0, 10)
		dots[i].Visible = false
	end
	local vital = Hud.frame(hud, B, { 0.5, 1, 0, -12 }, 330, 76)
	vital.Visible = seat > 0
	Hud.text(vital, TL, { 0, 0, 14, 10 }, 60, 24, "Vida", 17, L)
	Hud.text(vital, TL, { 0, 0, 14, 42 }, 60, 24, "Pulso", 17, L)
	local life, charge = bar(vital, 74, 15, 196, 15, Color3.fromHex("57d98a")), bar(vital, 74, 47, 196, 15, Color3.fromHex("5fc8ff"))
	local lifeText, chargeText = Hud.text(vital, TR, { 1, 0, -10, 10 }, 46, 24, "", 18, R, nil, true), Hud.text(vital, TR, { 1, 0, -10, 42 }, 46, 24, "", 18, R, Hud.GOLD, true)
	-- Un marco rojo cuando te pegan.
	local hurt = Hud.frame(hud, C, { 0.5, 0.5, 0, 0 }, 0, 0, Color3.fromHex("ff2a1c"), 1, 0)
	hurt.Size, hurt.ZIndex = UDim2.fromScale(1, 1), -1
	if seat > 0 then
		Controls.show({ space = "Disparar", use = "Esquivar", down = "Pulso", stick = true })
	end

	local bolts = Model.crowd(70, function()
		return Geo.ball(folder, 0.34, 0.34, 1.2, AWAY, Color3.new(1, 1, 1), Enum.Material.Neon)
	end)
	local orbs = Model.crowd(70, function()
		return Geo.ball(folder, 0.56, 0.56, 0.56, AWAY, PINK, Enum.Material.Neon)
	end)
	local self: any = setmetatable({
		world = world, arena = world.arena, seat = seat, nicks = nicks, folder = folder, robots = robots, was = was, gifts = gifts, hud = hud, send = send, line = Predict.line(), view = nil, seen = nil, over = false, glow = World.GLOW[map],
		ui = { title = title, line = line, boss = boss, bossLife = bossLife, big = big, note = note, rows = rows, dots = dots, life = life, charge = charge, lifeText = lifeText, chargeText = chargeText, hurt = hurt },
		bolts = bolts, orbs = orbs, lights = Model.lights(folder), own = {}, foes = {}, spare = { {}, {}, {} }, aim = 0, did = 0, firedAt = -9, clock = 0, pulse = 0, count = nil, shout = "", shoutFor = 0,
		eye = nil, shake = 0, sting = 0, stomped = 0, call = "", waves = true,
	}, Play)
	self.mine = Predict.mine({ "x", "z" }, 6, function(state: any, input)
		self.did = Rules.walk(state, input, self.arena)
	end)
	return self
end

function Play.names(self: any, nicks: { string })
	self.nicks = nicks
	for i, m in self.robots do
		if m.label then
			m.label.Text = nicks[i]
		end
	end
end

local function say(self: any, text: string)
	self.shout, self.shoutFor = text, 1.7
end
local function texts(self: any, v: any)
	local ui, me, waves = self.ui, self.seat, self.waves
	local own = v.k[me]
	local down = own ~= nil and bit32.btest(own[5], 1)
	ui.title.Text = if waves then `Oleada {math.max(1, v.wave)} de {v.waves}` else string.format("%d:%02d", math.ceil(v.leftMs / 1000) // 60, math.ceil(v.leftMs / 1000) % 60)
	if waves then
		ui.line.Text = `{if v.wave == 0 then "Ya vienen" elseif v.pause > 0 then `Sigue en {v.pause} s` else `Quedan {v.left}`} · Repuestos: {v.spares}`
	else
		local best = 0
		for _, o in v.k do
			best = math.max(best, o[6])
		end
		ui.line.Text = `El primero en derribar {Rules.GOAL} gana · Van {best}`
	end
	local count = math.ceil(-v.t / 1000)
	self.call = if count > 3 then "¡Prepárate!" elseif count > 0 then tostring(count) elseif v.t < 900 then "¡A luchar!" elseif v.ended then (if not waves then "¡Se acabó!" elseif v.won then "¡Arena defendida!" else "Cayó la arena") else ""
	local wait = if self.state then math.ceil(self.state.down) else 0
	ui.note.Text = if me == 0
		then "Estás mirando esta partida"
		elseif v.ended then (if not waves then "" elseif v.won then "Ganaron juntos" else "Esta vez ganaron las máquinas")
		elseif down then (if wait > 60 then (if v.wave == v.waves then "Sin repuestos: tu equipo sigue luchando" else "Sin repuestos: vuelves en la próxima oleada") else `Te levantas en {wait} s{if waves then ". Si alguien se acerca, más rápido" else ""}`)
		else ""
	-- Las filas: en oleadas, por lugar; todos contra todos, del que más lleva al que menos.
	local order = {}
	for i in v.k do
		order[i] = i
	end
	if not waves then
		table.sort(order, function(a, b)
			return if v.k[a][6] ~= v.k[b][6] then v.k[a][6] > v.k[b][6] else a < b
		end)
	end
	for place, i in order do
		local row, o = ui.rows[place], v.k[i]
		row.dot.BackgroundColor3 = Geo.COLORS[i]
		row.nick.Text = if i == me then "Tú" else self.nicks[i]
		row.nick.TextTransparency = if bit32.btest(o[5], 1) then 0.5 else 0
		row.points.Text = tostring(o[6])
		row.life.Size = UDim2.fromOffset(o[4] / LIFE * 178, 7)
		row.life.BackgroundColor3 = if o[4] <= 30 then Color3.fromHex("ff7a5c") else Color3.fromHex("57d98a")
	end
	if own then
		ui.life.Size = UDim2.fromOffset(own[4] / LIFE * 196, 15)
		ui.life.BackgroundColor3 = if own[4] <= 30 then Color3.fromHex("ff7a5c") else Color3.fromHex("57d98a")
		ui.lifeText.Text = tostring(own[4])
	end
	local boss = nil
	for _, f in v.foes do
		boss = if f[2] == 3 then f else boss
	end
	ui.boss.Visible = boss ~= nil
	if boss then
		ui.bossLife.Size = UDim2.fromOffset(math.max(0, boss[6]) * 376, 11)
	end
	-- El radar.
	local n = 0
	local function dot(x: number, z: number, size: number, color: Color3)
		n += 1
		local d = ui.dots[n]
		if d then
			d.Visible, d.BackgroundColor3 = true, color
			d.Position, d.Size = UDim2.fromScale(0.5 + x / ARENA * 0.46, 0.5 + z / ARENA * 0.46), UDim2.fromOffset(size, size)
		end
	end
	for _, g in v.gifts do
		dot(g[1], g[2], 7, if g[3] == 1 then Color3.fromHex("5fc8ff") else Color3.fromHex("57ff8e"))
	end
	for _, f in v.foes do
		dot(f[3], f[4], if f[2] == 3 then 18 else 7, if f[2] == 3 then FIRE else Color3.fromHex("ffa07a"))
	end
	for i, o in v.k do
		if not bit32.btest(o[5], 1) then
			if i == me then
				dot(o[1], o[2], 14, Color3.new(1, 1, 1))
			end
			dot(o[1], o[2], 10, Geo.COLORS[i])
		end
	end
	for i = n + 1, #ui.dots do
		ui.dots[i].Visible = false
	end
end

local function wave(self: any, x: number, z: number, who: number)
	self.lights:dome(x, z, if who == 0 then FIRE else Geo.COLORS[who], if who == 0 then Rules.STOMP else Rules.PULSE)
	if self.eye and Rules.hypot(x - self.eye.X, z - self.eye.Z) < 16 then
		self.shake = math.max(self.shake, if who == 0 then 1 else 0.55)
	end
end

function Play.receive(self: any, v: any, mine: any)
	self.line:push(v)
	self.waves = v.waves > 0
	local old = self.view
	self.view = v
	if mine then
		self.state = mine.state
		if not self.mine.now then
			self.aim = mine.state.a
		end
		self.mine:receive(mine.ack, mine.state)
	end
	local count = math.ceil(-v.t / 1000)
	if self.count and count ~= self.count and count < 4 and count >= 0 then
		Sounds.count(count)
	end
	self.count = count
	if old then
		if v.wave > old.wave then
			say(self, if v.wave == v.waves then "¡El coloso!" else `Oleada {v.wave}`)
			Sounds.play("ping", if v.wave == v.waves then 0.4 else 0.8, 0.5)
		elseif v.pause > 0 and old.pause == 0 and v.wave > 0 then
			say(self, "¡Bien!")
			Sounds.good()
		end
		if v.won ~= nil and old.won == nil then
			if v.won then
				Sounds.good()
			else
				Sounds.bad()
			end
		end
		local p, q = old.k[self.seat], v.k[self.seat]
		if p and q then
			local fell = bit32.btest(q[5], 1) and not bit32.btest(p[5], 1)
			if q[4] < p[4] then
				self.sting, self.shake = 1, math.max(self.shake, if fell then 1 else 0.5)
				Sounds.play("land", 0.7, 0.5)
			elseif q[4] > p[4] and not bit32.btest(p[5], 1) then
				Sounds.play("ping", 1.7, 0.3)
			end
			if fell then
				Sounds.bad()
			end
		end
	end
	texts(self, v)
end

function Play.finish(self: any)
	self.over = true
	self.hud.Visible = false
end

-- El más cercano a la vista, contando a dónde va: para el dedo y el control.
local function nearest(self: any, r: any): number?
	local best: number?, far = nil, 20
	local function try(x: number, z: number, vx: number, vz: number)
		local d = Rules.hypot(x - r.x, z - r.z)
		if d < far and Rules.clear(r.x, r.z, x, z, self.arena, BOLT.r) then
			best, far = Rules.lead(r.x, r.z, x, z, vx, vz, BOLT.v), d
		end
	end
	if self.waves then
		for _, f in self.foes do
			if f.born >= 1 then
				try(f.x, f.z, f.vx, f.vz)
			end
		end
	else
		for i, o in self.was do
			if i ~= self.seat and not o.down then
				try(o.x, o.z, o.vx, o.vz)
			end
		end
	end
	return best
end
local function read(self: any): { number }
	local r = self.mine.now
	local mx, mz = Controls.stick()
	local size = Rules.hypot(mx, mz)
	if size > 1 then
		mx, mz = mx / size, mz / size
	end
	local c = Controls.read()
	local point = Controls.point()
	if point then
		-- Donde el ratón toca un plano a la altura de los tiros.
		local from, dir = point.Origin / Geo.SCALE, point.Direction
		if dir.Y < -0.01 then
			local hit = from + dir * ((1.2 - from.Y) / dir.Y)
			self.aim = math.atan2(hit.X - r.x, hit.Z - r.z)
		end
	else
		local to = nearest(self, r)
		if to then
			self.aim = to
		elseif size > 0.2 then
			self.aim = math.atan2(mx, mz)
		end
	end
	local buttons = (if c.space or c.click then 1 else 0) + (if c.dash then 2 else 0) + (if c.pulse then 4 else 0)
	return { math.floor(mx * 100 + 0.5) / 100, math.floor(mz * 100 + 0.5) / 100, math.floor(self.aim * 1000 + 0.5) / 1000, buttons }
end
-- Lo que acaba de hacer el robot propio se ve al instante; esperar al servidor se sentiría tarde.
local function act(self: any, r: any)
	local did = self.did
	if self.view.ended or did == 0 then
		return
	end
	if bit32.btest(did, 1) then
		self.firedAt = self.clock
		table.insert(self.own, { x = r.x + math.sin(r.a) * 1.2, z = r.z + math.cos(r.a) * 1.2, a = r.a, life = BOLT.life })
		self.lights:spark(Model.muzzle(r.x, r.z, r.a), Geo.COLORS[self.seat], 2, 0)
		Sounds.play("ping", 2.8, 0.07)
	end
	if bit32.btest(did, 2) then
		Sounds.play("jump", 1.5, 0.35)
	end
	if bit32.btest(did, 4) then
		wave(self, r.x, r.z, self.seat)
		Sounds.play("land", 0.5, 0.8)
	end
end

-- Lo que cambió de un momento al siguiente: estallidos, chispas y pulsos.
local function notice(self: any, v: any)
	local old = self.seen
	self.seen = v
	if old then
		local alive, flying = {}, {}
		for _, f in v.foes do
			alive[f[1]] = true
		end
		for _, f in old.foes do
			if not alive[f[1]] then
				local big = if f[2] == 3 then 4 elseif f[2] == 2 then 1.3 else 1
				self.lights:burst(Vector3.new(f[3], if f[2] == 3 then 2.2 else 0.8, f[4]), big, BROKEN[f[2]])
				Sounds.play("land", if f[2] == 3 then 0.4 else 1.1, if f[2] == 3 then 1 else 0.3)
				self.shake = math.max(self.shake, math.min(1, big * 0.2))
			end
		end
		for _, s in v.shots do
			flying[s[1]] = true
		end
		for _, s in old.shots do
			if not flying[s[1]] and s[5] ~= self.seat then
				self.lights:spark(Vector3.new(s[2], BOLT.high, s[3]), if s[5] == 0 then PINK else Geo.COLORS[s[5]], 4, 0)
			end
		end
	end
	for _, p in v.pulses do
		if p[1] > self.pulse then
			self.pulse = p[1]
			if p[4] ~= self.seat then
				wave(self, p[2], p[3], p[4])
				Sounds.play("land", if p[4] == 0 then 0.35 else 0.5, if p[4] == 0 then 1 else 0.5)
			end
		end
	end
end

function Play.frame(self: any, dt: number)
	local a, b, k = self.line:sample(dt)
	if not a then
		return
	end
	self.clock += dt
	local mix, mine, seat, ui, lights = Geo.mix, self.mine, self.seat, self.ui, self.lights
	if b ~= self.seen then
		notice(self, b)
	end
	if mine.now and not self.over and self.line:now() >= 0 then
		mine:advance(dt, function()
			return read(self)
		end, self.send, function(_, now)
			act(self, now)
		end)
	end
	self.shoutFor = math.max(0, self.shoutFor - dt)
	ui.big.Text = if self.call ~= "" then self.call elseif self.shoutFor > 0 then self.shout else ""
	local charge = if mine.now then mine.now.charge else 0
	ui.charge.Size = UDim2.fromOffset(math.max(1, charge * 196), 15)
	ui.charge.BackgroundColor3 = if charge >= 1 then Hud.GOLD else Color3.fromHex("5fc8ff")
	ui.chargeText.Text = if charge < 1 then "" elseif Controls.TOUCH then "¡Ya!" else "E"

	local most = 0
	for _, o in b.k do
		most = math.max(most, o[6])
	end
	for i, robot in self.robots do
		local p, q, o = a.k[i], b.k[i], self.was[i]
		-- Regresar en otro lugar no es caminar hasta ahí.
		local jump = Rules.hypot(q[1] - p[1], q[2] - p[2]) > 5
		local x, z, angle, marks = if jump then q[1] else mix(p[1], q[1], k), if jump then q[2] else mix(p[2], q[2], k), Geo.mixAngle(p[3], q[3], k), q[5]
		local vx, vz = if jump then 0 else (q[1] - p[1]) / EVERY_S, if jump then 0 else (q[2] - p[2]) / EVERY_S
		if i == seat and mine.now then
			local r = mine.now
			x, z, angle, vx, vz = mine:at("x"), mine:at("z"), r.a, r.vx, r.vz
			marks = bit32.band(marks, 24) + (if r.down > 0 then 1 else 0) + (if r.dash > 0 then 2 else 0) + (if self.clock - self.firedAt < 0.06 then 4 else 0)
		end
		local ease = 1 - math.exp(-14 * dt)
		o.vx += (vx - o.vx) * ease
		o.vz += (vz - o.vz) * ease
		o.x, o.z = x, z
		local down = bit32.btest(marks, 1)
		if down and not o.down then
			lights:burst(Vector3.new(x, 1, z), 1.7, { Geo.COLORS[i], Color3.fromHex("59636e"), Color3.fromHex("dfe5ea") })
			Sounds.play("land", 0.8, 0.6)
		elseif o.down and not down then
			lights:spark(Vector3.new(x, 0.4, z), Color3.fromHex("8fe9ff"), 24, 0)
		end
		o.down = down
		robot:pose(x, z, angle, {
			vx = o.vx, vz = o.vz, down = down, dash = bit32.btest(marks, 2), fire = bit32.btest(marks, 4), hit = bit32.btest(marks, 8), shield = bit32.btest(marks, 16),
			joy = b.ended and not down and (if self.waves then b.won == true else q[6] == most),
		}, dt)
	end

	-- Las máquinas: cada una conserva su cuerpo mientras viva.
	local before, now = {}, {}
	for _, f in a.foes do
		before[f[1]] = f
	end
	local boss = false
	for _, f in b.foes do
		local id, kind = f[1], f[2]
		now[id] = true
		local p = before[id] or f
		local x, z, angle = mix(p[3], f[3], k), mix(p[4], f[4], k), Geo.mixAngle(p[5], f[5], k)
		local o = self.foes[id]
		if not o then
			o = { model = table.remove(self.spare[kind]) or Model.foe(self.folder, kind), kind = kind, x = x, z = z, vx = 0, vz = 0, born = 0 }
			self.foes[id] = o
			lights:spark(Vector3.new(x, 0.3, z), Color3.fromHex("ff8a5c"), if kind == 3 then 30 else 8, 2)
		end
		if dt > 0 then
			local ease = 1 - math.exp(-10 * dt)
			o.vx += ((x - o.x) / dt - o.vx) * ease
			o.vz += ((z - o.z) / dt - o.vz) * ease
		end
		o.x, o.z = x, z
		o.born = if bit32.btest(f[7], 8) then math.min(0.95, o.born + dt / (if kind == 3 then 2 else 0.9)) else 1
		o.model:pose(x, z, angle, { speed = Rules.hypot(o.vx, o.vz), marks = f[7], life = f[6], born = o.born }, dt)
		if kind == 3 then
			boss = true
			self.stomped = if bit32.btest(f[7], 2) then self.stomped + dt else 0
			lights:warn(x, z, self.stomped / 0.95)
		end
	end
	for id, o in self.foes do
		if not now[id] then
			if o.kind == 3 then
				lights:warn(0, 0, 0)
			end
			o.model:away()
			table.insert(self.spare[o.kind], o.model)
			self.foes[id] = nil
		end
	end

	-- Los tiros de los demás van como los cuenta el servidor; los propios vuelan desde que se aprieta.
	local shots = {}
	for _, s in a.shots do
		shots[s[1]] = s
	end
	for _, s in b.shots do
		if s[5] ~= seat then
			local p = shots[s[1]]
			local back = (if s[5] == 0 then FOE_BOLT else BOLT.v) * EVERY_S * (1 - k)
			local x, z = if p then mix(p[2], s[2], k) else s[2] - math.sin(s[4]) * back, if p then mix(p[3], s[3], k) else s[3] - math.cos(s[4]) * back
			if s[5] == 0 then
				self.orbs:put(CFrame.new(x, BOLT.high, z))
			else
				self.bolts:put(CFrame.new(x, BOLT.high, z) * CFrame.Angles(0, s[4], 0), Geo.COLORS[s[5]]:Lerp(Color3.new(1, 1, 1), 0.35))
			end
		end
	end
	for i = #self.own, 1, -1 do
		local s = self.own[i]
		s.life -= dt
		s.x += math.sin(s.a) * BOLT.v * dt
		s.z += math.cos(s.a) * BOLT.v * dt
		local hit = false
		if self.waves then
			for _, f in self.foes do
				hit = hit or (f.born >= 1 and Rules.hypot(f.x - s.x, f.z - s.z) < FOES[f.kind].r + 0.35)
			end
		else
			for j, o in self.was do
				hit = hit or (j ~= seat and not o.down and Rules.hypot(o.x - s.x, o.z - s.z) < 1.2)
			end
		end
		if hit or s.life <= 0 or Rules.keepIn({ x = s.x, z = s.z }, BOLT.r, self.arena) then
			if s.life > 0 then
				lights:spark(Vector3.new(s.x, BOLT.high, s.z), Geo.COLORS[seat], 4, 0)
			end
			table.remove(self.own, i)
		else
			self.bolts:put(CFrame.new(s.x, BOLT.high, s.z) * CFrame.Angles(0, s.a, 0), Geo.COLORS[seat]:Lerp(Color3.new(1, 1, 1), 0.35))
		end
	end
	self.bolts:flush()
	self.orbs:flush()
	local used = { 0, 0 }
	for _, g in b.gifts do
		local kind = g[3] + 1
		used[kind] += 1
		local rig = self.gifts[kind][used[kind]]
		if rig then
			Model.placeGift(rig, g[1], g[2], self.clock)
		end
	end
	for kind, list in self.gifts do
		for i = used[kind] + 1, #list do
			Model.hideGift(list[i])
		end
	end
	lights:move(dt)

	-- La cámara ve desde arriba y atrás, siempre del mismo lado, y se adelanta un poco hacia donde apuntas.
	local size = (workspace.CurrentCamera :: Camera).ViewportSize
	local upright = size.X < size.Y
	local stay = math.max(1, seat)
	if seat == 0 then
		for i = #self.was, 1, -1 do
			stay = if self.was[i].down then stay else i
		end
	end
	local who = self.was[stay]
	local reach = if seat == 0 or who.down or not Controls.point() then 0 else 2.6
	local free = ARENA - (if upright then 6 else 10)
	local look = Vector3.new(math.clamp(who.x + math.sin(self.aim) * reach, -free, free), 0, math.clamp(who.z + math.cos(self.aim) * reach, -free - 1, free + 3))
	local eye = if self.eye then self.eye:Lerp(look, 1 - math.exp(-5 * dt)) else look
	self.eye = eye
	self.shake = math.max(0, self.shake - dt * 2.6)
	self.sting = math.max(0, self.sting - dt * 2.4)
	ui.hurt.BackgroundTransparency = 1 - self.sting * 0.3
	local jolt = Vector3.new(math.sin(self.clock * 61), 0, math.sin(self.clock * 83)) * self.shake * self.shake * 0.4
	local high, back = if upright then 26 elseif boss then 18.5 else 16.5, if upright then 16.5 elseif boss then 15 else 13.5
	-- Antes de empezar, baja desde el horizonte.
	local intro = math.clamp(-self.line:now() / 3500, 0, 1) ^ 2
	Stage.camera(Vector3.new(eye.X + intro * 9, high - intro * 9, eye.Z + back + intro * 12) + jolt, Vector3.new(eye.X, 0.6 + intro * 1.5, eye.Z - 0.8) + jolt, if upright then 56 else 50)
end

function Play.stop(self: any)
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
