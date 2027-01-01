--!strict
-- Una partida de roboGMO: server/arcade/robo.ts en Luau. El servidor decide todo.
local Shared = game:GetService("ReplicatedStorage").Shared
local Config = require(Shared.Config)
local Rules = require(Shared.Rules)
local Inputs = require(script.Parent.Inputs)

local STEP, STEP_MS = Rules.STEP, Rules.STEP * 1000
local ARENA, ROBOT_R, LIFE, PULSE, STOMP = Rules.ARENA, Rules.ROBOT_R, Rules.LIFE, Rules.PULSE, Rules.STOMP
local FOES, BOLT, FOE_BOLT, SEATS = Rules.FOES, Rules.BOLT, Rules.FOE_BOLT, Rules.SEATS
local hypot, turnTo, keepIn, clear, lead = Rules.hypot, Rules.turnTo, Rules.keepIn, Rules.clear, Rules.lead
-- Entre una oleada y la siguiente, y del final a los resultados.
local PAUSE_MS, ENDING_MS, LONGEST_MS = 5000, 4500, 12 * 60_000
local HIT = 10
-- Fuerza de los tiros de la computadora cuando es compañera: las personas deciden la partida.
local MATE = 0.6
local MAX_GIFTS, MAX_FOES, MAX_SHOTS = 4, 18, 90
local SKILL = 0.5
-- Corredores y tiradores de cada oleada, para un robot y por cada uno más. La última trae al coloso.
local WAVES = {
	{ run = { 6, 4 }, shoot = { 0, 0 } },
	{ run = { 6, 4 }, shoot = { 2, 1.4 } },
	{ run = { 8, 6 }, shoot = { 3, 2.6 } },
	{ run = { 10, 7 }, shoot = { 4, 4 } },
	{ run = { 3, 2 }, shoot = { 1, 1 }, boss = true },
}

type Mind = { at: number, side: number, aim: number, off: number, seen: { [number]: boolean } }
type Pilot = { r: Rules.Robot, bot: boolean, life: number, points: number, falls: number, q: Inputs.Queue, shield: number, firedAt: number, hitAt: number, mind: Mind }
type Enemy = {
	id: number, kind: number, x: number, z: number, a: number, vx: number, vz: number, life: number, full: number,
	-- Segundos hasta que puede actuar, tirar, morder, pisar y llamar.
	born: number, load: number, bite: number, stomp: number, call: number, side: number, hitAt: number, turn: number,
}
-- `from` es un lugar, o 0 si lo tiró una máquina.
type Shot = { id: number, x: number, z: number, a: number, from: number, life: number, v: number, hurt: number }
type Rival = { x: number, z: number, vx: number, vz: number, r: number, near: number, n: number }

local Match = {}
Match.__index = Match
export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, mode: string, arena: string, random: () -> number, skill: number,
	pilots: { Pilot }, foes: { Enemy }, shots: { Shot }, gifts: { { x: number, z: number, kind: number } }, coming: { number },
	pulses: { { id: number, x: number, z: number, who: number, at: number } },
	t: number, id: number, wave: number, waveAt: number, comesAt: number, giftAt: number, spares: number, won: boolean?, endsAt: number, over: boolean,
}, Match))

local function round(v: number): number
	return math.floor(v * 100 + 0.5) / 100
end
-- Solo los que cumplen, en el mismo orden.
local function only<T>(list: { T }, keep: (T) -> boolean): { T }
	local out = {}
	for _, o in list do
		if keep(o) then
			table.insert(out, o)
		end
	end
	return out
end

-- Las personas van primero en `nicks`; el resto es de la computadora.
function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local how: any = Config.maps[1]
	for _, o in Config.maps do
		how = if o.id == map then o else how
	end
	local todos = how.mode == "todos"
	local pilots: { Pilot } = {}
	for i = 1, #nicks do
		local bot = i > people
		local r = Rules.newRobot(i - 1, if not todos and bot then MATE else 1, if todos then 15 else 7)
		if todos then
			r.a += math.pi
		end
		keepIn(r :: any, ROBOT_R, how.arena)
		pilots[i] = { r = r, bot = bot, life = LIFE, points = 0, falls = 0, q = Inputs.new(0), shield = 0, firedAt = -1e4, hitAt = -1e4, mind = { at = 0, side = 1, aim = r.a, off = 0, seen = {} } }
	end
	return setmetatable({
		map = map, nicks = nicks, mode = how.mode, arena = how.arena, random = random or math.random :: any, skill = SKILL, pilots = pilots, foes = {}, shots = {}, gifts = {}, coming = {}, pulses = {},
		t = -Rules.START_MS, id = 0, wave = 0, waveAt = 1500, comesAt = 0, giftAt = 9000, spares = if todos then 0 else 3, won = nil, endsAt = math.huge, over = false,
	}, Match)
end

local function finite(v: unknown): boolean
	return type(v) == "number" and v == v and math.abs(v) < 1e9
end
-- Lo que manda un jugador, revisado.
local function clean(raw: { unknown }): { number }?
	for i = 1, 4 do
		if not finite(raw[i]) then
			return nil
		end
	end
	local w = raw :: { number }
	if w[4] % 1 ~= 0 or w[4] < 0 then
		return nil
	end
	return { math.clamp(w[1], -1, 1), math.clamp(w[2], -1, 1), math.fmod(w[3], 2 * math.pi), bit32.band(w[4], 7) }
end
function Match.act(self: Match, seat: number, n: unknown, steps: unknown)
	local p = self.pilots[seat]
	if not p.bot then
		Inputs.push(p.q, self.t, n, steps, 0, clean)
	end
end
function Match.free(self: Match, seat: number): boolean
	return self.pilots[seat].bot and self.endsAt == math.huge and not self.over
end
function Match.take(self: Match, seat: number, nick: string)
	local p = self.pilots[seat]
	p.bot, p.q, p.r.power, p.points, p.falls, self.nicks[seat] = false, Inputs.new(self.t), 1, 0, 0, nick
end
function Match.leave(self: Match, seat: number)
	local p = self.pilots[seat]
	p.bot, p.r.power = true, if self.mode == "oleadas" then MATE else 1
end

-- Todo lo que puede lastimar a este robot, del más cercano al más lejano.
local function rivals(self: Match, seat: number): { Rival }
	local r = self.pilots[seat].r
	local all: { Rival } = {}
	local function put(o: any, wide: number)
		table.insert(all, { x = o.x, z = o.z, vx = o.vx, vz = o.vz, r = wide, near = hypot(o.x - r.x, o.z - r.z) - wide, n = #all })
	end
	if self.mode == "todos" then
		for i, p in self.pilots do
			if i ~= seat and p.r.down <= 0 and p.shield <= 0 then
				put(p.r, ROBOT_R)
			end
		end
	else
		for _, f in self.foes do
			if f.born <= 0 then
				put(f, FOES[f.kind].r)
			end
		end
	end
	table.sort(all, function(a, b)
		return if a.near ~= b.near then a.near < b.near else a.n < b.n
	end)
	return all
end
-- Hacia dónde caminar para llegar, rodeando los obstáculos.
local function toward(self: Match, x: number, z: number, gx: number, gz: number, wide: number): (number, number)
	local long = hypot(gx - x, gz - z)
	if long == 0 then
		long = 1
	end
	local dx, dz = (gx - x) / long, (gz - z) / long
	local near = math.huge
	for _, p in Rules.ARENAS[self.arena].posts do
		local px, pz, r = p[1], p[2], p[3]
		local along = (px - x) * dx + (pz - z) * dz
		local off = (px - x) * dz - (pz - z) * dx
		local room = r + wide + 0.3
		if along <= 0 or along > math.min(near, long + r) or along > 9 or math.abs(off) >= room then
			continue
		end
		near = along
		-- Por el lado donde hay menos que rodear.
		local s = if off > 0 then -1 else 1
		local ax, az = px + ((gz - z) / long) * s * (room + 0.4) - x, pz - ((gx - x) / long) * s * (room + 0.4) - z
		local l = hypot(ax, az)
		if l == 0 then
			l = 1
		end
		dx, dz = ax / l, az / l
	end
	return dx, dz
end

-- La computadora maneja con los mismos botones que una persona.
local function think(self: Match, seat: number): Rules.Input
	local p = self.pilots[seat]
	local r, mind, random, todos = p.r, p.mind, self.random, self.mode == "todos"
	-- En las oleadas siempre es igual de buena: lo que cambia son las máquinas.
	local skill = if todos then self.skill else 0.4
	local foes = rivals(self, seat)
	local target: Rival? = nil
	for _, o in foes do
		if clear(r.x, r.z, o.x, o.z, self.arena, BOLT.r) then
			target = o
			break
		end
	end
	target = target or foes[1]
	if self.t >= mind.at then
		mind.at = self.t + 500 + random() * 900
		if random() < 0.45 then
			mind.side *= -1
		end
		mind.off = (random() - 0.5) * (0.62 - skill * 0.52)
		local seen = 0
		for _ in mind.seen do
			seen += 1
		end
		if seen > 60 then
			table.clear(mind.seen)
		end
	end
	local mx, mz, buttons = 0, 0, 0
	local function go(x: number, z: number, k: number)
		local dx, dz = toward(self, r.x, r.z, x, z, ROBOT_R)
		mx += dx * k
		mz += dz * k
	end
	local gift: any, giftFar = nil, math.huge
	for _, g in self.gifts do
		local far = hypot(g.x - r.x, g.z - r.z)
		if (if g.kind == 0 then p.life < 70 else r.charge < 0.7) and far < giftFar then
			gift, giftFar = g, far
		end
	end
	local fallen: Pilot? = nil
	if not todos then
		for i, o in self.pilots do
			if i ~= seat and o.r.down > 0 then
				fallen = o
				break
			end
		end
	end
	if gift and (p.life < 45 or giftFar < 9) then
		go(gift.x, gift.z, 1.4)
	elseif fallen and hypot(fallen.r.x - r.x, fallen.r.z - r.z) > 2.2 and p.life > 35 then
		go(fallen.r.x, fallen.r.z, 0.9)
	end
	if target then
		local wantA = lead(r.x, r.z, target.x, target.z, target.vx * skill, target.vz * skill, BOLT.v) + mind.off
		local quick = (3.4 + skill * 7) * STEP
		mind.aim += math.max(-quick, math.min(quick, turnTo(mind.aim, wantA)))
		local seen = clear(r.x, r.z, target.x, target.z, self.arena, BOLT.r)
		if seen and target.near < 21 and math.abs(turnTo(mind.aim, wantA)) < 0.25 then
			buttons = 1
		end
		local far = target.near + target.r
		if far == 0 then
			far = 1
		end
		local dx, dz = (target.x - r.x) / far, (target.z - r.z) / far
		if not seen or target.near > 11 then
			go(target.x, target.z, 1)
		elseif target.near < 6 then
			mx -= dx
			mz -= dz
		end
		mx += -dz * mind.side * 0.7
		mz += dx * mind.side * 0.7
		local close = 0
		for _, o in foes do
			if o.near < PULSE - 2 then
				close += 1
			end
		end
		if r.charge >= 1 and (close > (if todos then 0 else 2) or (close > 0 and (p.life < 45 or target.r > 2))) and random() < 0.02 + skill * 0.06 then
			buttons += 4
		end
	else
		go(r.x * 0.4, r.z * 0.4, 0.3)
	end
	-- Los tiros que vienen hacia acá, y el pie del coloso.
	local dodge = false
	for _, s in self.shots do
		if s.from == seat or (not todos and s.from > 0) then
			continue
		end
		local sx, sz = r.x - s.x, r.z - s.z
		local ahead = sx * math.sin(s.a) + sz * math.cos(s.a)
		local off = sx * math.cos(s.a) - sz * math.sin(s.a)
		if ahead < 0 or ahead > s.v * 0.4 or math.abs(off) > 1.4 or mind.seen[s.id] then
			continue
		end
		if random() > skill * 0.12 then
			if random() < 0.08 then
				mind.seen[s.id] = true
			end
			continue
		end
		local k = if off >= 0 then 2.5 else -2.5
		mx += math.cos(s.a) * k
		mz -= math.sin(s.a) * k
		if r.rest <= 0 and random() < skill * 0.5 then
			dodge = true
		end
	end
	for _, f in self.foes do
		if f.stomp > 0 and hypot(f.x - r.x, f.z - r.z) < STOMP + 1 then
			mx += (r.x - f.x) * 0.6
			mz += (r.z - f.z) * 0.6
			if r.rest <= 0 and random() < 0.05 then
				dodge = true
			end
		end
	end
	local size = math.max(1, hypot(mx, mz))
	return { mx / size, mz / size, mind.aim, buttons + (if dodge then 2 else 0) }
end

local function fire(self: Match, x: number, z: number, a: number, from: number, v: number, life: number, hurt: number, out: number)
	self.id += 1
	table.insert(self.shots, { id = self.id, x = x + math.sin(a) * out, z = z + math.cos(a) * out, a = a, from = from, life = life, v = v, hurt = hurt })
	if #self.shots > MAX_SHOTS then
		table.remove(self.shots, 1)
	end
end
-- Una máquina recibe un golpe.
local function strike(self: Match, f: Enemy, hurt: number, seat: number)
	f.life -= hurt
	f.hitAt = self.t
	if f.life > 0 or not table.find(self.foes, f) then
		return
	end
	self.foes = only(self.foes, function(o)
		return o ~= f
	end)
	self.pilots[seat].points += 1
	if f.kind == 2 and self.random() < 0.3 and #self.gifts < MAX_GIFTS then
		table.insert(self.gifts, { x = f.x, z = f.z, kind = 0 })
	end
	-- Sin su coloso, nadie más sigue.
	if f.kind == 3 then
		self.foes, self.coming = {}, {}
	end
end
-- Un robot recibe un golpe de un lugar, o de una máquina (0).
local function wound(self: Match, seat: number, hurt: number, by: number)
	local p = self.pilots[seat]
	if p.r.down > 0 or p.shield > 0 or p.r.dash > 0 or self.endsAt < math.huge then
		return
	end
	p.life = math.max(0, p.life - hurt)
	p.hitAt = self.t
	if p.life > 0 then
		return
	end
	p.falls += 1
	if by > 0 then
		self.pilots[by].points += 1
	end
	if self.mode == "todos" then
		p.r.down = 3
	elseif self.spares > 0 then
		self.spares -= 1
		p.r.down = 5
	else
		p.r.down = math.huge
	end
end
local function pulse(self: Match, seat: number)
	local r, waves = self.pilots[seat].r, self.mode == "oleadas"
	self.id += 1
	table.insert(self.pulses, { id = self.id, x = r.x, z = r.z, who = seat, at = self.t })
	self.shots = only(self.shots, function(s)
		return s.from == seat or (waves and s.from > 0) or hypot(s.x - r.x, s.z - r.z) > PULSE
	end)
	local function push(o: any, k: number)
		local dx, dz = o.x - r.x, o.z - r.z
		local l = hypot(dx, dz)
		if l == 0 then
			l = 1
		end
		o.vx, o.vz = dx / l * k, dz / l * k
	end
	if waves then
		for _, f in table.clone(self.foes) do
			if f.born <= 0 and hypot(f.x - r.x, f.z - r.z) < PULSE + FOES[f.kind].r then
				if f.kind ~= 3 then
					push(f, 22)
					f.bite, f.load = 1.2, math.max(f.load, 1.2)
				end
				strike(self, f, if f.kind == 3 then 90 else 35, seat)
			end
		end
	else
		for i, o in self.pilots do
			if i ~= seat and o.r.down <= 0 and hypot(o.r.x - r.x, o.r.z - r.z) < PULSE then
				push(o.r, 30)
				wound(self, i, 30, seat)
			end
		end
	end
end
local function go(self: Match, seat: number, input: Rules.Input)
	local p = self.pilots[seat]
	local did = Rules.walk(p.r, input, self.arena)
	if self.endsAt < math.huge then
		return
	end
	if bit32.btest(did, 1) then
		p.firedAt = self.t
		p.shield = math.min(p.shield, 0.4)
		fire(self, p.r.x, p.r.z, p.r.a, seat, BOLT.v, BOLT.life, HIT * p.r.power, 1.2)
	end
	if bit32.btest(did, 4) then
		pulse(self, seat)
	end
end

local SPOTS = { { -18, -18 }, { 18, -18 }, { -18, 18 }, { 18, 18 }, { 0, -20 }, { 0, 20 }, { -20, 0 }, { 20, 0 } }
local function rise(self: Match, seat: number)
	local p = self.pilots[seat]
	p.r.down, p.life, p.shield = 0, if self.mode == "todos" then LIFE else 70, 2.2
	p.r.vx, p.r.vz, p.r.charge = 0, 0, math.max(p.r.charge, 0.4)
	if self.mode ~= "todos" then
		return
	end
	-- Lo más lejos posible de los demás.
	local best, most = nil :: any, -1
	for _, at in SPOTS do
		local s = { x = at[1], z = at[2] }
		keepIn(s, ROBOT_R, self.arena)
		local room = 99
		for _, o in self.pilots do
			if o ~= p and o.r.down <= 0 then
				room = math.min(room, hypot(o.r.x - s.x, o.r.z - s.z))
			end
		end
		if room > most then
			best, most = s, room
		end
	end
	p.r.x, p.r.z = best.x, best.z
end

local function enter(self: Match, kind: number)
	local random, r = self.random, FOES[kind].r + 0.6
	local spot = { x = 0, z = 0 }
	for _ = 1, 12 do
		local along = (random() * 2 - 1) * (ARENA - r)
		local edge = (if random() < 0.5 then -1 else 1) * (ARENA - r)
		if kind == 3 then
			spot.x, spot.z = 0, -(ARENA - 5)
		elseif random() < 0.5 then
			spot.x, spot.z = along, edge
		else
			spot.x, spot.z = edge, along
		end
		keepIn(spot, r, self.arena)
		local free = true
		for _, p in self.pilots do
			free = free and hypot(p.r.x - spot.x, p.r.z - spot.z) > 7
		end
		if free then
			break
		end
	end
	-- Contra un equipo completo también aguantan más.
	local more = #self.pilots - 1
	local life = FOES[kind].life * (if kind == 3 then (0.4 + 1.1 * (more / (SEATS - 1))) * (0.8 + self.skill * 0.4) else 1 + more * (0.05 + self.skill * 0.11))
	self.id += 1
	local load = 1.2 + random() * 1.5
	table.insert(self.foes, {
		id = self.id, kind = kind, x = spot.x, z = spot.z, a = math.atan2(-spot.x, -spot.z), vx = 0, vz = 0, life = life, full = life, born = if kind == 3 then 2.2 else 1,
		load = load, bite = 0, side = if random() < 0.5 then -1 else 1, hitAt = -1e4, stomp = 0, call = 6, turn = 0,
	})
end
local function waves(self: Match)
	local random, more = self.random, #self.pilots - 1
	if self.wave < #WAVES and #self.foes == 0 and #self.coming == 0 and self.waveAt == math.huge then
		-- Un descanso: quien se quedó sin repuestos regresa y todos se reparan un poco.
		self.waveAt, self.shots = self.t + PAUSE_MS, {}
		for i, p in self.pilots do
			if p.r.down > 0 then
				rise(self, i)
			else
				p.life = math.min(LIFE, p.life + 35)
			end
		end
	end
	if self.t >= self.waveAt then
		self.wave += 1
		local w = WAVES[self.wave]
		local all: { number } = {}
		for kind, of in { w.run, w.shoot } do
			for _ = 1, math.floor((of[1] + of[2] * more) * (0.8 + self.skill * 0.4) + 0.5) do
				table.insert(all, kind)
			end
		end
		for i = #all, 2, -1 do
			local j = math.floor(random() * i) + 1
			all[i], all[j] = all[j], all[i]
		end
		if w.boss then
			table.insert(all, 1, 3)
		end
		self.coming, self.waveAt, self.comesAt = all, math.huge, self.t
	end
	if #self.coming > 0 and self.t >= self.comesAt and #self.foes < MAX_FOES then
		enter(self, table.remove(self.coming, 1) :: number)
		self.comesAt = self.t + (500 + random() * 700) / (0.6 + #self.pilots * 0.4)
	end
end

-- Camina hacia el más cercano; de lejos tira en abanico y de cerca pisa. Herido, es más rápido y tira alrededor.
local function colossus(self: Match, f: Enemy, far: number, gx: number, gz: number): (number, number)
	local hard = self.skill
	local angry = f.life < f.full * 0.45
	f.call -= STEP
	if f.stomp > 0 then
		f.stomp -= STEP
		if f.stomp > 0 then
			return 0, 0
		end
		self.id += 1
		table.insert(self.pulses, { id = self.id, x = f.x, z = f.z, who = 0, at = self.t })
		for i, p in self.pilots do
			local dx, dz = p.r.x - f.x, p.r.z - f.z
			local l = hypot(dx, dz)
			if l == 0 then
				l = 1
			end
			if l < STOMP and p.r.down <= 0 and p.r.dash <= 0 then
				p.r.vx, p.r.vz = dx / l * 32, dz / l * 32
				wound(self, i, 18 + hard * 14, 0)
			end
		end
		f.load = 1.3
		return 0, 0
	end
	local mx, mz = 0, 0
	if far > 4.5 then
		local k = if angry then 1.35 else 1
		mx, mz = gx * k, gz * k
	end
	if far < STOMP - 1.2 and f.bite <= 0 then
		f.stomp, f.bite = 1.05 - hard * 0.2, 4
		return mx, mz
	end
	if f.load <= 0 then
		f.turn += 1
		if angry and f.turn % 2 == 1 then
			for i = 0, 13 do
				fire(self, f.x, f.z, f.a + (i / 14) * math.pi * 2, 0, FOE_BOLT * 0.8, 2.4, 10 + hard * 8, 2.7)
			end
		else
			for i = -2, 2 do
				fire(self, f.x, f.z, f.a + i * 0.2, 0, FOE_BOLT, 2, 10 + hard * 8, 2.7)
			end
		end
		f.load = (if angry then 1.9 else 2.5) - hard * 0.5
	end
	if f.call <= 0 then
		f.call = 11 - hard * 3
		for _ = 1, math.ceil(#self.pilots / 2) do
			if #self.foes + #self.coming >= 8 then
				break
			end
			table.insert(self.coming, 1)
		end
	end
	return mx, mz
end
local function moveFoes(self: Match)
	local hard, random = self.skill, self.random
	local alive: { number } = {}
	for i, p in self.pilots do
		if p.r.down <= 0 then
			table.insert(alive, i)
		end
	end
	for _, f in table.clone(self.foes) do
		if f.born > 0 then
			f.born -= STEP
			continue
		end
		local r, speed = FOES[f.kind].r, FOES[f.kind].speed
		local prey, far = 0, math.huge
		for _, i in alive do
			local o = self.pilots[i].r
			local d = hypot(o.x - f.x, o.z - f.z)
			if d < far then
				prey, far = i, d
			end
		end
		f.load -= STEP
		f.bite -= STEP
		local mx, mz = 0, 0
		if prey > 0 then
			local o = self.pilots[prey].r
			-- Entre mejores son, más apuntan a donde va el robot.
			local at = if f.kind == 1 then math.atan2(o.x - f.x, o.z - f.z) else lead(f.x, f.z, o.x, o.z, o.vx * hard, o.vz * hard, FOE_BOLT)
			local quick = (if f.kind == 3 then 1.5 else 5) * STEP
			local gx, gz = toward(self, f.x, f.z, o.x, o.z, r)
			local seen = clear(f.x, f.z, o.x, o.z, self.arena, 0.4)
			if f.stomp <= 0 then
				f.a += math.max(-quick, math.min(quick, turnTo(f.a, if f.kind == 1 then math.atan2(gx, gz) else at)))
			end
			if f.kind == 1 then
				if f.bite <= 0 then
					mx, mz = gx, gz
					if far < r + ROBOT_R + 0.3 then
						f.bite, f.vx, f.vz = 1.1, -math.sin(at) * 9, -math.cos(at) * 9
						wound(self, prey, 9 + hard * 9, 0)
					end
				end
			elseif f.kind == 2 then
				if random() < 0.004 then
					f.side *= -1
				end
				if not seen or far > 11.5 then
					mx, mz = gx, gz
				else
					local k = if far < 7 then -0.9 else 0
					mx, mz = math.sin(at) * k - math.cos(at) * f.side * 0.6, math.cos(at) * k + math.sin(at) * f.side * 0.6
				end
				-- Se detiene para apuntar, y eso se ve.
				if f.load < 0.5 then
					mx, mz = 0, 0
					if not seen or far > 17 then
						f.load = 0.5
					end
				end
				if f.load <= 0 then
					fire(self, f.x, f.z, f.a, 0, FOE_BOLT, 1.7, 9 + hard * 7, r + 0.3)
					f.load = 2.3 - hard * 0.9 + random() * 0.8
				end
			else
				mx, mz = colossus(self, f, far, gx, gz)
			end
		end
		local k = 1 - math.exp(-(if f.kind == 3 then 4 else 7) * STEP)
		local top = speed * (0.85 + hard * 0.3)
		f.vx += (mx * top - f.vx) * k
		f.vz += (mz * top - f.vz) * k
		f.x += f.vx * STEP
		f.z += f.vz * STEP
		keepIn(f :: any, r, self.arena)
	end
end

-- Nadie se para encima de otro.
local function apart(self: Match)
	local all: { { o: any, r: number, heavy: number } } = {}
	for _, f in self.foes do
		if f.born <= 0 then
			table.insert(all, { o = f, r = FOES[f.kind].r, heavy = if f.kind == 3 then 9 else 0.5 })
		end
	end
	for _, p in self.pilots do
		if p.r.down <= 0 then
			table.insert(all, { o = p.r, r = ROBOT_R, heavy = 1.5 })
		end
	end
	for i, a in all do
		for j = i + 1, #all do
			local b = all[j]
			local dx, dz = b.o.x - a.o.x, b.o.z - a.o.z
			local far = hypot(dx, dz)
			if far == 0 then
				far = 0.01
			end
			local over = a.r + b.r - far
			if over <= 0 then
				continue
			end
			local k = b.heavy / (a.heavy + b.heavy)
			local nx, nz = (if dx == 0 then 0.01 else dx) / far, dz / far
			a.o.x -= nx * over * k
			a.o.z -= nz * over * k
			b.o.x += nx * over * (1 - k)
			b.o.z += nz * over * (1 - k)
			keepIn(a.o, a.r, self.arena)
			keepIn(b.o, b.r, self.arena)
		end
	end
end
local function moveShots(self: Match)
	self.shots = only(self.shots, function(s)
		s.life -= STEP
		s.x += math.sin(s.a) * s.v * STEP
		s.z += math.cos(s.a) * s.v * STEP
		if s.life <= 0 or keepIn({ x = s.x, z = s.z }, BOLT.r, self.arena) then
			return false
		end
		if s.from > 0 and self.mode == "oleadas" then
			for _, o in self.foes do
				if o.born <= 0 and hypot(o.x - s.x, o.z - s.z) < FOES[o.kind].r + BOLT.r + 0.1 then
					if self.endsAt == math.huge then
						strike(self, o, s.hurt, s.from)
					end
					return false
				end
			end
			return true
		end
		for i, p in self.pilots do
			if i ~= s.from and p.r.down <= 0 and p.r.dash <= 0 and hypot(p.r.x - s.x, p.r.z - s.z) < ROBOT_R + BOLT.r then
				wound(self, i, s.hurt, s.from)
				return false
			end
		end
		return true
	end)
end
local function giveGifts(self: Match)
	local random = self.random
	if self.t >= self.giftAt then
		self.giftAt = self.t + 8000 + random() * 5000
		if #self.gifts < MAX_GIFTS then
			local x = (random() * 2 - 1) * (ARENA - 3)
			local z = (random() * 2 - 1) * (ARENA - 3)
			local g = { x = x, z = z, kind = if random() < 0.6 then 0 else 1 }
			keepIn(g :: any, 1.3, self.arena)
			table.insert(self.gifts, g)
		end
	end
	self.gifts = only(self.gifts, function(g)
		for _, p in self.pilots do
			if p.r.down <= 0 and hypot(p.r.x - g.x, p.r.z - g.z) < 1.9 and (if g.kind == 1 then p.r.charge < 1 else p.life < LIFE) then
				if g.kind == 1 then
					p.r.charge = 1
				else
					p.life = math.min(LIFE, p.life + 40)
				end
				return false
			end
		end
		return true
	end)
end
local function judge(self: Match)
	local standing, reached = false, false
	for _, p in self.pilots do
		standing = standing or p.r.down <= 0
		reached = reached or p.points >= Rules.GOAL
	end
	if self.mode == "todos" then
		if self.t >= Rules.TODOS_MS or reached then
			self.endsAt = self.t + ENDING_MS
		end
	elseif not standing and (self.spares == 0 or #self.pilots > 1) or self.t > LONGEST_MS then
		-- Sin nadie de pie no hay quien defienda la arena, aunque queden repuestos.
		self.won, self.endsAt = false, self.t + ENDING_MS
	elseif self.wave == #WAVES and #self.foes == 0 and #self.coming == 0 then
		self.won, self.endsAt, self.shots = true, self.t + ENDING_MS, {}
		for i, p in self.pilots do
			if p.r.down > 0 then
				rise(self, i)
			end
		end
	end
end

function Match.step(self: Match)
	if self.over then
		return
	end
	self.t += STEP_MS
	if self.t < 0 then
		return
	end
	for i, p in self.pilots do
		p.shield = math.max(0, p.shield - STEP)
		if p.bot then
			go(self, i, think(self, i))
		else
			Inputs.run(p.q, self.t, { 0, 0, p.r.a, 0 }, function(input)
				go(self, i, input)
			end, function()
				return false
			end)
		end
	end
	for i, p in self.pilots do
		if p.r.down <= 0 then
			continue
		end
		-- Un compañero a su lado ayuda a que se levante antes.
		local help = false
		if self.mode == "oleadas" then
			for _, o in self.pilots do
				help = help or (o ~= p and o.r.down <= 0 and hypot(o.r.x - p.r.x, o.r.z - p.r.z) < 3)
			end
		end
		p.r.down -= STEP * (if help then 2.5 else 1)
		if p.r.down <= 0 then
			rise(self, i)
		end
	end
	if self.endsAt == math.huge then
		if self.mode == "oleadas" then
			waves(self)
		end
		giveGifts(self)
	end
	if self.won ~= false then
		moveFoes(self)
	end
	apart(self)
	moveShots(self)
	self.pulses = only(self.pulses, function(p)
		return self.t - p.at < 500
	end)
	if self.endsAt == math.huge then
		judge(self)
	end
	if self.t >= self.endsAt then
		self.over = true
	end
end

-- Marcas de un robot: 1 caído, 2 esquiva, 4 dispara, 8 le pegaron, 16 con escudo.
-- De una máquina: 1 va a tirar, 2 va a pisar, 4 le pegaron, 8 va llegando.
function Match.view(self: Match): any
	local t = self.t
	local k, foes, shots, gifts, pulses = {}, {}, {}, {}, {}
	for i, p in self.pilots do
		k[i] = {
			round(p.r.x), round(p.r.z), round(p.r.a), math.ceil(p.life),
			(if p.r.down > 0 then 1 else 0) + (if p.r.dash > 0 then 2 else 0) + (if t - p.firedAt < 200 then 4 else 0) + (if t - p.hitAt < 180 then 8 else 0) + (if p.shield > 0 then 16 else 0),
			p.points,
		}
	end
	for i, f in self.foes do
		foes[i] = {
			f.id, f.kind, round(f.x), round(f.z), round(f.a), round(f.life / f.full),
			(if f.kind > 1 and f.load < 0.5 and f.born <= 0 then 1 else 0) + (if f.stomp > 0 then 2 else 0) + (if t - f.hitAt < 120 then 4 else 0) + (if f.born > 0 then 8 else 0),
		}
	end
	for i, s in self.shots do
		shots[i] = { s.id, round(s.x), round(s.z), round(s.a), s.from }
	end
	for i, g in self.gifts do
		gifts[i] = { round(g.x), round(g.z), g.kind }
	end
	for i, p in self.pulses do
		pulses[i] = { p.id, round(p.x), round(p.z), p.who }
	end
	local todos = self.mode == "todos"
	return {
		t = math.floor(t + 0.5), leftMs = if todos then math.max(0, math.floor(Rules.TODOS_MS - math.max(0, t) + 0.5)) else 0, k = k, foes = foes, shots = shots, gifts = gifts, pulses = pulses,
		wave = self.wave, waves = if todos then 0 else #WAVES, pause = if t < 0 or self.waveAt == math.huge or todos then 0 else math.ceil((self.waveAt - t) / 1000),
		left = #self.foes + #self.coming, spares = self.spares, won = self.won, ended = self.endsAt < math.huge, over = self.over,
	}
end
function Match.mine(self: Match, seat: number): any
	local p = self.pilots[seat]
	return { ack = p.q.ack, state = p.r }
end

function Match.results(self: Match): { any }
	local waves_, rows = self.mode == "oleadas", {}
	local function better(a: Pilot, b: Pilot): boolean
		return if a.points ~= b.points then a.points > b.points else a.falls < b.falls
	end
	for seat, p in self.pilots do
		-- Juntos: todos son primeros, o nadie.
		local place = if waves_ then (if self.won then 1 else 2) else 1
		if not waves_ then
			for _, o in self.pilots do
				place += if better(o, p) then 1 else 0
			end
		end
		rows[seat] = { seat = seat, place = place, nick = self.nicks[seat], note = `Derribó {p.points}`, gain = if place == 1 then 1 else 0 }
	end
	table.sort(rows, function(a, b)
		return if a.place ~= b.place then a.place < b.place else a.seat < b.seat
	end)
	return rows
end

return Match
