--!strict
-- Una carrera de kartGMO: server/arcade/kart.ts en Luau. El servidor decide todo.
local Rules = require(game:GetService("ReplicatedStorage").Shared.Rules)
local Inputs = require(script.Parent.Inputs)

local STEP, STEP_MS = Rules.STEP, Rules.STEP * 1000
local BOX_MS = 5000
-- Cuando llega la primera persona, los demás tienen este tiempo.
local CLOSING_MS = 30_000
local LONGEST_MS = 6 * 60_000
local KART_R = 1.15
local LAPS = 3

type Racer = { k: Rules.Kart, bot: boolean, q: Inputs.Queue, done: number?, lane: number, laneAt: number, useAt: number }
type Trap = { id: number, x: number, z: number, from: number, since: number }
type Top = { id: number, at: number, lat: number, from: number, life: number, x: number, z: number, pie: boolean }
type Balloon = { id: number, x: number, z: number, from: number, left: number }

local function round(v: number, k: number): number
	return math.floor(v * k + 0.5) / k
end
local function clock(ms: number): string
	return string.format("%d:%05.2f", ms // 60_000, ms % 60_000 / 1000)
end

local Match = {}
Match.__index = Match

export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, laps: number, track: Rules.Track, random: () -> number, racers: { Racer },
	boxAt: { number }, traps: { Trap }, tops: { Top }, t: number, id: number, closesAt: number, over: boolean,
	balloons: { Balloon }, bolt: { number }?, swap: { number }?,
}, Match))

-- Las personas van primero en `nicks`; el resto es de la computadora.
function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local dice = random or math.random :: any
	local track = Rules.trackOf(map)
	local racers: { Racer } = {}
	for i = 0, #nicks - 1 do
		-- Las personas salen atrás: rebasar a la computadora es lo divertido.
		local bot = i >= people
		local place = if bot then i - people else #nicks - people + i
		table.insert(racers, { k = Rules.gridKart(track, place, if bot then 0.88 + dice() * 0.09 else 1), bot = bot, q = Inputs.new(0), done = nil, lane = 0, laneAt = 0, useAt = 0 })
	end
	return setmetatable({
		map = map, nicks = nicks, laps = LAPS, track = track, random = dice, racers = racers, boxAt = table.create(#track.boxes, 0),
		traps = {}, tops = {}, t = -Rules.COUNTDOWN_MS, id = 0, closesAt = LONGEST_MS, over = false,
		balloons = {}, bolt = nil, swap = nil,
	}, Match)
end

function Match.act(self: Match, seat: number, n: unknown, steps: unknown)
	local r = self.racers[seat]
	if not r.bot and not r.done then
		Inputs.push(r.q, self.t, n, steps, 0)
	end
end
-- ¿Puede alguien tomar este lugar de la computadora?
function Match.free(self: Match, seat: number): boolean
	local r = self.racers[seat]
	return r.bot and not r.done and not self.over
end
function Match.take(self: Match, seat: number, nick: string)
	local r = self.racers[seat]
	r.bot, r.q, r.k.top, self.nicks[seat] = false, Inputs.new(self.t), 1, nick
end
-- Quien se va deja su kart a la computadora.
function Match.leave(self: Match, seat: number)
	local r = self.racers[seat]
	r.bot, r.k.top = true, 0.92
end

local function pilot(self: Match, r: Racer): Rules.Input
	local k, track, random = r.k, self.track, self.random
	if self.t > r.laneAt then
		r.lane = (random() * 1.3 - 0.65) * track.half
		r.laneAt = self.t + 1500 + random() * 2500
	end
	local speed = Rules.hypot(k.vx, k.vz)
	local goal = Rules.spot(track, k.at + 5 + speed * 0.22, r.lane)
	local off = Rules.turnTo(k.a, math.atan2(goal.x - k.x, goal.z - k.z))
	local use = 0
	if k.item == "" then
		r.useAt = self.t + 1500 + random() * 4000
	elseif self.t > r.useAt and not k.held then
		use = 1
	end
	-- El ángulo crece hacia la izquierda.
	return { math.clamp(-off * 2.6, -1, 1), if math.abs(off) > 0.7 and speed > 16 then 0 else 1, 0, use }
end

local function speedOf(k: Rules.Kart): number
	return Rules.hypot(k.vx, k.vz)
end
-- Un escudo detiene un golpe y se rompe. A la súper velocidad nada la detiene.
local function saved(k: Rules.Kart): boolean
	if k.rush > 0 then
		return true
	end
	local had = k.shield > 0
	k.shield = 0
	return had
end
local function hit(k: Rules.Kart)
	if k.spin <= 0 and not saved(k) then
		k.spin, k.boost, k.drift = 1.1, 0, 0
	end
end
-- Quien va justo adelante y sigue en la carrera.
local function ahead(self: Match, seat: number): number?
	local run = self.racers[seat].k.run
	local who: number?, best = nil, math.huge
	for i, r in self.racers do
		if i ~= seat and not r.done and r.k.run > run and r.k.run < best then
			who, best = i, r.k.run
		end
	end
	return who
end
-- El rayo frena a todos los que van adelante.
local function strike(self: Match, seat: number): boolean
	if not ahead(self, seat) then
		return false
	end
	self.bolt = { (if self.bolt then self.bolt[1] else 0) + 1, seat }
	local run = self.racers[seat].k.run
	for _, r in self.racers do
		if not r.done and r.k.run > run and not saved(r.k) then
			r.k.slow, r.k.boost, r.k.drift = Rules.SLOWED, 0, 0
		end
	end
	return true
end
-- Cambia de lugar con quien va justo adelante, si no lo para un escudo.
local PLACE = { "x", "z", "a", "vx", "vz", "at", "run", "lat" }
local function trade(self: Match, seat: number): boolean
	local who = ahead(self, seat)
	if not who then
		return false
	end
	local me, other = self.racers[seat].k :: any, self.racers[who].k :: any
	if saved(other) then
		return true
	end
	for _, key in PLACE do
		me[key], other[key] = other[key], me[key]
	end
	me.drift, other.drift = 0, 0
	self.swap = { (if self.swap then self.swap[1] else 0) + 1, seat, who }
	return true
end
-- El globo de agua cae donde va a estar el siguiente kart, o un poco adelante si no hay ninguno cerca.
local function toss(self: Match, seat: number)
	local k = self.racers[seat].k
	local who = ahead(self, seat)
	local prey = who and self.racers[who].k
	local close = prey ~= nil and (prey.run - k.run) * Rules.GAP < 45
	local from = if prey and close then prey else k
	local s = Rules.spot(self.track, from.at + (speedOf(from) * Rules.FUSE + (if close then 0 else 14)) / Rules.GAP, from.lat)
	self.id += 1
	table.insert(self.balloons, { id = self.id, x = s.x, z = s.z, from = seat, left = Rules.FUSE })
end
local function explode(self: Match)
	local balloons: { Balloon } = {}
	for _, b in self.balloons do
		b.left -= STEP
		if b.left > 0 then
			table.insert(balloons, b)
			continue
		end
		for i, r in self.racers do
			if i ~= b.from and Rules.hypot(r.k.x - b.x, r.k.z - b.z) < Rules.BLAST then
				hit(r.k)
			end
		end
	end
	self.balloons = balloons
end

local function go(self: Match, seat: number, input: Rules.Input)
	local r = self.racers[seat]
	local k = r.k
	local thrown = Rules.drive(k, input, self.track)
	if thrown == "aguacate" then
		self.id += 1
		table.insert(self.traps, { id = self.id, x = k.x - math.sin(k.a) * 2.6, z = k.z - math.cos(k.a) * 2.6, from = seat, since = self.t })
	elseif thrown == "trompo" or thrown == "pastel" then
		local pie = thrown == "pastel"
		self.id += 1
		table.insert(self.tops, { id = self.id, at = k.at + 2, lat = k.lat, from = seat, life = if pie then 4 else 5, x = k.x, z = k.z, pie = pie })
	elseif thrown == "globo" then
		toss(self, seat)
	elseif thrown == "rayo" and not strike(self, seat) or thrown == "cambio" and not trade(self, seat) then
		-- Sin nadie adelante no se gasta.
		k.item = thrown
	end
	if not r.done and k.run >= self.laps * self.track.n then
		r.done = math.max(1, round(self.t, 1))
		if not r.bot then
			self.closesAt = math.min(self.closesAt, self.t + CLOSING_MS)
		end
	end
end
local function near(k: Rules.Kart, o: { x: number, z: number }): number
	local dx, dz = k.x - o.x, k.z - o.z
	return dx * dx + dz * dz
end

local function touch(self: Match)
	local racers, track = self.racers, self.track
	for i, r in racers do
		local a = r.k
		for j = i + 1, #racers do
			local b = racers[j].k
			local dx, dz = b.x - a.x, b.z - a.z
			local far = Rules.hypot(dx, dz)
			if far == 0 then
				far = 0.01
			end
			if far >= KART_R * 2 then
				continue
			end
			local nx, nz = dx / far, dz / far
			local push = (KART_R * 2 - far) / 2
			a.x -= nx * push
			a.z -= nz * push
			b.x += nx * push
			b.z += nz * push
			local closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
			if closing > 0 then
				local v = closing * 0.65
				a.vx -= nx * v
				a.vz -= nz * v
				b.vx += nx * v
				b.vz += nz * v
			end
			Rules.settle(a, track)
			Rules.settle(b, track)
		end
	end
	for _, r in racers do
		if r.k.item ~= "" then
			continue
		end
		for i, b in track.boxes do
			if self.t >= self.boxAt[i] and near(r.k, b) <= 4.5 then
				self.boxAt[i] = self.t + BOX_MS
				local place = 0
				for _, o in racers do
					if o.k.run > r.k.run then
						place += 1
					end
				end
				local list = Rules.ITEMS[if place == 0 then "front" elseif place >= #racers / 2 then "back" else "middle"]
				r.k.item = list[math.floor(self.random() * #list) + 1]
				break
			end
		end
	end
	local traps: { Trap } = {}
	for _, trap in self.traps do
		local kept = self.t - trap.since < 45_000
		for i, r in racers do
			-- Quien lo suelta tiene un momento para alejarse.
			if near(r.k, trap) < 3 and (i ~= trap.from or self.t - trap.since > 1500) then
				hit(r.k)
				kept = false
				break
			end
		end
		if kept then
			table.insert(traps, trap)
		end
	end
	while #traps > 30 do
		table.remove(traps, 1)
	end
	self.traps = traps
end

-- El trompo sigue la pista y va por el kart que tiene delante. El pastel también: es más rápido y gira más.
local function moveTops(self: Match)
	local track = self.track
	local tops: { Top } = {}
	for _, top in self.tops do
		top.at = (top.at + ((if top.pie then 66 else 50) * STEP) / Rules.GAP) % track.n
		top.life -= STEP
		local target: Rules.Kart?, best = nil, if top.pie then 60 else 25
		for i, r in self.racers do
			local far = (r.k.at - top.at) % track.n
			if i ~= top.from and far < best then
				target, best = r.k, far
			end
		end
		if target then
			local turn = (if top.pie then 26 else 12) * STEP
			top.lat += math.clamp(target.lat - top.lat, -turn, turn)
		end
		local s = Rules.spot(track, top.at, top.lat)
		top.x, top.z = s.x, s.z
		local kept = top.life > 0
		for i, r in self.racers do
			if i ~= top.from and near(r.k, top) < 5 then
				hit(r.k)
				kept = false
				break
			end
		end
		if kept then
			table.insert(tops, top)
		end
	end
	self.tops = tops
end

function Match.step(self: Match)
	if self.over then
		return
	end
	self.t += STEP_MS
	if self.t < 0 then
		return
	end
	for seat, r in self.racers do
		if r.bot or r.done then
			go(self, seat, pilot(self, r))
		else
			Inputs.run(r.q, self.t, Rules.IDLE, function(input)
				go(self, seat, input)
			end, function()
				return r.done ~= nil
			end)
		end
	end
	touch(self)
	moveTops(self)
	explode(self)
	local people, all, arrived = false, true, true
	for _, r in self.racers do
		all = all and r.done ~= nil
		if not r.bot then
			people = true
			arrived = arrived and r.done ~= nil
		end
	end
	if self.t >= self.closesAt or (if people then arrived else all) then
		self.over = true
	end
end

-- Lugares del primero al último.
local function order(self: Match): { number }
	local seats: { number } = {}
	for i in self.racers do
		seats[i] = i
	end
	table.sort(seats, function(a, b)
		local p, q = self.racers[a], self.racers[b]
		local pd, qd = p.done or math.huge, q.done or math.huge
		if pd ~= qd then
			return pd < qd
		end
		if p.k.run ~= q.k.run then
			return p.k.run > q.k.run
		end
		return a < b
	end)
	return seats
end

-- Lo que ven todos. Se arma una vez para todos los jugadores.
function Match.view(self: Match): any
	local k, traps, tops, pies, balloons, boxes = {}, {}, {}, {}, {}, 0
	for i, r in self.racers do
		local o = r.k
		k[i] = {
			round(o.x, 100), round(o.z, 100), round(o.a, 1000), round(Rules.hypot(o.vx, o.vz), 10),
			(if o.boost > 0 then 1 else 0) + (if o.spin > 0 then 2 else 0) + (if o.drift ~= 0 then 4 else 0) + (if r.done then 8 else 0)
				+ (if o.shield > 0 then 16 else 0) + (if o.slow > 0 then 32 else 0) + (if o.rush > 0 then 64 else 0),
			o.run,
		}
	end
	for i, at in self.boxAt do
		if self.t >= at then
			boxes += 2 ^ (i - 1)
		end
	end
	for i, o in self.traps do
		traps[i] = { o.id, round(o.x, 100), round(o.z, 100) }
	end
	for _, o in self.tops do
		table.insert(if o.pie then pies else tops, { o.id, round(o.x, 100), round(o.z, 100) })
	end
	for i, o in self.balloons do
		balloons[i] = { o.id, round(o.x, 100), round(o.z, 100), o.from }
	end
	return { t = round(self.t, 1), k = k, order = order(self), boxes = boxes, traps = traps, tops = tops, pies = pies, balloons = balloons, bolt = self.bolt, swap = self.swap, over = self.over }
end
-- Lo de un solo jugador: el último paso que se usó y su kart exacto después de él.
function Match.mine(self: Match, seat: number): any
	local r = self.racers[seat]
	return { ack = r.q.ack, state = r.k, done = r.done }
end

function Match.results(self: Match): { any }
	local rows = {}
	for place, seat in order(self) do
		local r = self.racers[seat]
		local won = place == 1 and r.done ~= nil
		rows[place] = { seat = seat, place = place, nick = self.nicks[seat], note = if r.done then clock(r.done) elseif r.bot then "Seguía en la pista" else "No terminó", gain = if won then 1 else 0 }
	end
	return rows
end

return Match
