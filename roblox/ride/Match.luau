--!strict
-- Una carrera de biciGMO o motoGMO: server/arcade/rides.ts en Luau. El servidor decide todo.
local Rules = require(game:GetService("ReplicatedStorage").Shared.Rules)
local Inputs = require(script.Parent.Inputs)

local STEP_MS = Rules.STEP * 1000
local SPEC, MOTO = Rules.SPEC, Rules.MACHINE == "moto"
local hypot, spot, turnTo = Rules.hypot, Rules.spot, Rules.turnTo
local BOX_MS = 6000
-- Lo que regresa una caja de la energía o del turbo.
local REFILL = 0.4
-- Cuando llega la primera persona, los demás tienen este tiempo.
local CLOSING_MS, LONGEST_MS = 30_000, 6 * 60_000
local WIDE = if MOTO then 0.7 else 0.55
local LAPS, SKILL = Rules.LAPS, 0.5

type Mind = { lane: number, laneAt: number, fastAt: number, fast: boolean, goal: number }
type Racer = { k: Rules.Ride, bot: boolean, mind: Mind, q: Inputs.Queue, done: number?, tricks: number }

local function round(v: number, k: number): number
	return math.floor(v * k + 0.5) / k
end
local function clock(ms: number): string
	return string.format("%d:%05.2f", ms // 60_000, ms % 60_000 / 1000)
end

local Match = {}
Match.__index = Match
export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, laps: number, track: Rules.Track, random: () -> number, racers: { Racer }, boxAt: { number }, bend: { number },
	t: number, closesAt: number, over: boolean,
}, Match))

local function botSpeed(dice: () -> number): number
	return 0.84 + SKILL * 0.13 + dice() * 0.03
end
-- Las personas van primero en `nicks`; el resto es de la computadora.
function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local dice = random or math.random :: any
	local track = Rules.trackOf(map)
	local n = track.n
	-- Qué tan cerrada es la curva en cada punto, en radianes por metro.
	local bend = {}
	for i = 0, n - 1 do
		bend[i + 1] = math.abs(turnTo(track.a[(i - 2) % n + 1], track.a[(i + 2) % n + 1])) / 8
	end
	local racers: { Racer } = {}
	for i = 0, #nicks - 1 do
		-- Las personas salen atrás: rebasar a la computadora es lo divertido.
		local bot = i >= people
		local place = if bot then i - people else #nicks - people + i
		table.insert(racers, { k = Rules.gridRide(track, place, if bot then botSpeed(dice) else 1), bot = bot, mind = { lane = 0, laneAt = 0, fastAt = 0, fast = false, goal = 0 }, q = Inputs.new(0), done = nil, tricks = 0 })
	end
	return setmetatable({ map = map, nicks = nicks, laps = LAPS, track = track, random = dice, racers = racers, boxAt = table.create(#track.boxes, 0), bend = bend, t = -Rules.COUNTDOWN_MS, closesAt = LONGEST_MS, over = false }, Match)
end

function Match.act(self: Match, seat: number, n: unknown, steps: unknown)
	local r = self.racers[seat]
	if not r.bot and not r.done then
		Inputs.push(r.q, self.t, n, steps, 0)
	end
end
function Match.free(self: Match, seat: number): boolean
	local r = self.racers[seat]
	return r.bot and not r.done and not self.over
end
function Match.take(self: Match, seat: number, nick: string)
	local r = self.racers[seat]
	r.bot, r.q, r.k.speed, r.tricks, self.nicks[seat] = false, Inputs.new(self.t), 1, 0, nick
end
function Match.leave(self: Match, seat: number)
	local r = self.racers[seat]
	r.bot, r.k.speed = true, 0.92
end

-- ¿Seguir girando? Solo empieza si alcanza a caer derecho; de vez en cuando se equivoca.
local function somersault(self: Match, k: Rules.Ride, mind: Mind): boolean
	local left = (k.vy + math.sqrt(math.max(0, k.vy * k.vy + 2 * SPEC.gravity * k.y))) / SPEC.gravity
	if k.flip == 0 then
		if mind.goal == 0 then
			local eager = if MOTO then 0.45 + SKILL * 0.5 else SKILL * 0.35
			mind.goal = if left > SPEC.flip * 1.1 and self.random() < eager then 2 * math.pi * (if self.random() < 0.14 * (1 - SKILL) then 0.6 else 1) else -1
		end
	elseif SKILL > 0.6 and k.flip > 5.8 and k.flip < 7 and left > SPEC.flip * 1.08 then
		mind.goal = 4 * math.pi
	end
	return k.flip < mind.goal - 0.1
end
-- La computadora maneja con los mismos botones que una persona.
local function pilot(self: Match, r: Racer): Rules.Input
	local k, mind, track, random, t = r.k, r.mind, self.track, self.random, self.t
	if k.air then
		return { 0, 1, if somersault(self, k, mind) then 1 else 0, 0 }
	end
	local speed = hypot(k.vx, k.vz)
	if t > mind.laneAt then
		mind.lane = (random() * 1.2 - 0.6) * track.half
		mind.laneAt = t + 1500 + random() * 2500
	end
	local lane = mind.lane
	-- Lo que vale la pena, de menos a más: el aire que corta alguien, una caja, una rampa.
	for _, o in self.racers do
		if o ~= r and o.k.run > k.run and (o.k.run - k.run) * 2 < 16 then
			lane = o.k.lat
			break
		end
	end
	if k.energy < 0.35 + SKILL * 0.3 then
		for i, b in track.boxes do
			local dx, dz = b.x - k.x, b.z - k.z
			local far = dx * math.sin(k.a) + dz * math.cos(k.a)
			if t >= self.boxAt[i] and far > 4 and far < 40 and math.abs(dx * -math.cos(k.a) + dz * math.sin(k.a)) < 4 then
				local best, near = 1, math.huge
				for j = 1, track.n do
					local d = hypot(track.x[j] - b.x, track.z[j] - b.z)
					if d < near then
						best, near = j, d
					end
				end
				lane = (b.x - track.x[best]) * -math.cos(track.a[best]) + (b.z - track.z[best]) * math.sin(track.a[best])
				break
			end
		end
	end
	local ramp = false
	for _, o in Rules.rampsOf(track) do
		if (o.i - k.at) % track.n * 2 < 45 then
			ramp, lane = true, o.lat
			break
		end
	end
	local goal = spot(track, k.at + 3 + speed * 0.2, lane)
	local off = turnTo(k.a, math.atan2(goal.x - k.x, goal.z - k.z))
	-- Lo más rápido que la deja tomar cada curva que viene, contando lo que puede frenar hasta ahí.
	local most, sharp = math.huge, 0
	for i = 0, 25 do
		local bend = self.bend[(k.at + i) % track.n + 1]
		sharp = math.max(sharp, bend)
		if bend > 0.01 then
			local v = (SPEC.turn * (0.62 + SKILL * 0.16)) / bend
			most = math.min(most, math.sqrt(v * v + 2 * SPEC.push * 1.4 * i * 2))
		end
	end
	if if mind.fast then k.energy < 0.04 else k.energy > 0.55 - SKILL * 0.2 and t > mind.fastAt and sharp < 0.05 then
		if mind.fast then
			mind.fastAt = t + 1000 + random() * 5000 * (1.3 - SKILL)
		end
		mind.fast = not mind.fast
	end
	local slow = speed > most
	return { math.clamp(-off * 2.8, -1, 1), if slow then 0 else 1, if slow and speed > most * 1.12 then 1 else 0, if mind.fast and not slow and not ramp then 1 else 0 }
end

local function go(self: Match, r: Racer, input: Rules.Input)
	local k = r.k
	local flips = k.flips
	Rules.ride(k, input, self.track)
	if not k.air then
		r.mind.goal = 0
	end
	if r.done then
		return
	end
	r.tricks += k.flips - flips
	if k.run >= self.laps * self.track.n then
		r.done = math.max(1, round(self.t, 1))
		if not r.bot then
			self.closesAt = math.min(self.closesAt, self.t + CLOSING_MS)
		end
	end
end

-- Justo detrás de alguien el aire ya se mueve: cuesta menos y la reserva regresa antes.
local function wind(self: Match)
	for _, r in self.racers do
		local k = r.k
		local fx, fz = math.sin(k.a), math.cos(k.a)
		k.draft = false
		if k.air then
			continue
		end
		for _, other in self.racers do
			local o = other.k
			if o == k or o.air or hypot(o.vx, o.vz) < 5 then
				continue
			end
			local dx, dz = o.x - k.x, o.z - k.z
			local far = dx * fx + dz * fz
			if far > 3 and far < 11 and math.abs(dx * -fz + dz * fx) < 1.3 then
				k.draft = true
				break
			end
		end
	end
end
local function touch(self: Match)
	local racers, track = self.racers, self.track
	for i, r in racers do
		local a = r.k
		for j = i + 1, #racers do
			local b = racers[j].k
			-- Uno salta sobre el otro.
			if math.abs(a.y - b.y) > 1.3 then
				continue
			end
			local dx, dz = b.x - a.x, b.z - a.z
			local far = hypot(dx, dz)
			if far == 0 then
				far = 0.01
			end
			if far >= WIDE * 2 then
				continue
			end
			local nx, nz = dx / far, dz / far
			local push = (WIDE * 2 - far) / 2
			a.x -= nx * push
			a.z -= nz * push
			b.x += nx * push
			b.z += nz * push
			local closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
			if closing > 0 then
				local v = closing * 0.55
				a.vx -= nx * v
				a.vz -= nz * v
				b.vx += nx * v
				b.vz += nz * v
			end
			Rules.settle(a :: any, track)
			Rules.settle(b :: any, track)
		end
	end
	for _, r in racers do
		local k = r.k
		if k.energy > 0.97 or k.y > 2 then
			continue
		end
		for i, b in track.boxes do
			local dx, dz = b.x - k.x, b.z - k.z
			if self.t >= self.boxAt[i] and dx * dx + dz * dz < 3.6 then
				self.boxAt[i] = self.t + BOX_MS
				k.energy = math.min(1, k.energy + REFILL)
				break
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
	wind(self)
	for _, r in self.racers do
		if r.bot or r.done then
			go(self, r, pilot(self, r))
		else
			Inputs.run(r.q, self.t, Rules.IDLE, function(input)
				go(self, r, input)
			end, function()
				return r.done ~= nil
			end)
		end
	end
	touch(self)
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
		return if p.k.run ~= q.k.run then p.k.run > q.k.run else a < b
	end)
	return seats
end

-- Marcas de cada quien: 1 corre, 2 caído, 4 en el aire, 8 terminó, 16 va detrás de alguien.
function Match.view(self: Match): any
	local k, boxes = {}, 0
	for i, r in self.racers do
		local o = r.k
		k[i] = {
			round(o.x, 100), round(o.z, 100), round(o.a, 1000), round(hypot(o.vx, o.vz), 10),
			(if o.fast then 1 else 0) + (if o.fall > 0 then 2 else 0) + (if o.air then 4 else 0) + (if r.done then 8 else 0) + (if o.draft then 16 else 0),
			o.run, round(o.y, 100), round(o.flip, 100),
		}
	end
	for i, at in self.boxAt do
		if self.t >= at then
			boxes += 2 ^ (i - 1)
		end
	end
	return { t = round(self.t, 1), k = k, order = order(self), boxes = boxes, over = self.over }
end
function Match.mine(self: Match, seat: number): any
	local r = self.racers[seat]
	return { ack = r.q.ack, state = r.k, done = r.done }
end

function Match.results(self: Match): { any }
	local rows = {}
	for place, seat in order(self) do
		local r = self.racers[seat]
		local note = if r.done then clock(r.done) elseif r.bot then "Seguía en la pista" else "No terminó"
		if MOTO then
			note ..= ` · {r.tricks} {if r.tricks == 1 then "pirueta" else "piruetas"}`
		end
		rows[place] = { seat = seat, place = place, nick = self.nicks[seat], note = note, gain = if place == 1 and r.done then 1 else 0 }
	end
	return rows
end

return Match
