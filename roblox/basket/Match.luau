--!strict
-- Un partido de basketGMO: server/arcade/basket.ts en Luau. El servidor decide todo.
local Rules = require(game:GetService("ReplicatedStorage").Shared.Rules)

local STEP, STEP_MS = Rules.STEP, Rules.STEP * 1000
local COURT, HOOP, BOARD, ARC = Rules.COURT, Rules.HOOP, Rules.BOARD, Rules.ARC
local PLAYER_R, BALL_R, CHARGE, GREEN, FEINT, CLOSE, SHOT_CLOCK = Rules.PLAYER_R, Rules.BALL_R, Rules.CHARGE, Rules.GREEN, Rules.FEINT, Rules.CLOSE, Rules.SHOT_CLOCK
local hypot, turn, toHoop, sideOf, clamp = Rules.hypot, Rules.turn, Rules.toHoop, Rules.sideOf, math.clamp
local SPEED = 7
-- Altura de las manos con los brazos arriba y los pies en el piso.
local HANDS = 2.55
local REACH = 1
local JUMP = 5.2
-- Los cuerpos caen más rápido que el balón, que debe ser fácil de seguir.
local FALL, GRAVITY = 14, 11
-- Segundos que tarda en subir al aro.
local RISE = 0.46
local EARLY = 0.25
local MATCH_MS, EXTRA_MS = 2 * 60_000, 60_000

export type Player = {
	x: number, z: number, vx: number, vz: number, a: number, h: number, vh: number, team: number, bot: boolean, mx: number, mz: number,
	down: boolean, press: number, pass: number, charge: number, rise: number, fromX: number, fromZ: number, dunk: boolean,
	cool: number, grab: number, think: number, want: number, side: number,
}
type Shot = { by: number, worth: number, sure: boolean, dunk: boolean, touched: boolean, tried: { [number]: boolean } }
type Ball = { x: number, z: number, y: number, vx: number, vz: number, vy: number }
type Spot = { x: number, z: number }

local function round(v: number): number
	return math.floor(v * 100 + 0.5) / 100
end
local function away(a: Spot, b: Spot): number
	return hypot(a.x - b.x, a.z - b.z)
end

local Match = {}
Match.__index = Match
export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, random: () -> number, skill: number, players: { Player }, ball: Ball, own: number, safe: number, shot: Shot?,
	to: number, thrower: number, cut: { [number]: boolean }, give: number?, giveFor: number, turnOf: number?, clock: number, score: { number }, points: { number },
	left: number, phase: string, wait: number, golden: boolean, last: { any }?, thrown: number, rim: number, time: number, over: boolean,
}, Match))

-- Probabilidad de un tiro: `far` en metros, `close` cuánto estorba un rival (0 a 1) y `filled` qué tan llena iba la barra.
function Match.oddsOf(far: number, close: number, filled: number): number
	local base = if far < 3 then 0.93 elseif far < ARC.r then 0.93 - (far - 3) * 0.055 else math.max(0.04, 0.72 - (far - ARC.r) * 0.1)
	local off = math.max(0, math.abs(filled - GREEN) - Rules.greenHalf(far))
	local timing = if off == 0 then 1.12 else math.max(0.12, 0.86 - off * 2.7)
	return clamp(base * timing * (1 - close * 0.52), 0.02, 0.97)
end

-- Todos a su lugar, para el salto del centro.
local function line(self: Match)
	local placed = { [0] = 0, [1] = 0 }
	for _, p in self.players do
		local s, n = sideOf(p.team), placed[p.team]
		placed[p.team] += 1
		p.vx, p.vz, p.h, p.vh, p.press, p.pass, p.charge, p.rise, p.cool, p.grab = 0, 0, 0, 0, 0, 0, -1, -1, 0, 0
		p.a, p.x, p.z = math.atan2(s, 0), -s * (if n == 0 then 0.9 else 4.2), if n == 0 then 0 elseif n == 1 then -3.6 else 3.6
	end
	self.ball = { x = 0, z = 0, y = 1.5, vx = 0, vz = 0, vy = 0 }
	self.own, self.to, self.thrower, self.shot, self.give, self.turnOf, self.safe, self.clock = 0, 0, 0, nil, nil, nil, 0, SHOT_CLOCK
end

-- Las personas van primero en `nicks`; el resto es de la computadora.
function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local players: { Player } = {}
	for i in nicks do
		players[i] = {
			x = 0, z = 0, vx = 0, vz = 0, a = 0, h = 0, vh = 0, team = Rules.teamOf(i), bot = i > people, mx = 0, mz = 0,
			down = false, press = 0, pass = 0, charge = -1, rise = -1, fromX = 0, fromZ = 0, dunk = false, cool = 0, grab = 0, think = 0, want = 1, side = 1,
		}
	end
	local self = setmetatable({
		map = map, nicks = nicks, random = random or math.random :: any, skill = 0.5, players = players, ball = { x = 0, z = 0, y = 1.5, vx = 0, vz = 0, vy = 0 }, own = 0, safe = 0, shot = nil :: Shot?,
		to = 0, thrower = 0, cut = {}, give = nil :: number?, giveFor = 0, turnOf = nil :: number?, clock = SHOT_CLOCK, score = { 0, 0 }, points = table.create(#nicks, 0),
		left = MATCH_MS, phase = "ready", wait = 3, golden = false, last = nil :: { any }?, thrown = 0, rim = 0, time = 0, over = false,
	}, Match)
	line(self)
	return self
end

local function call(self: Match, what: string, who: number)
	self.last = { (if self.last then self.last[1] else 0) + 1, what, who }
end
-- Cuánto estorban los rivales a un tiro, de 0 a 1.
local function crowd(self: Match, p: Player): number
	local goal = math.atan2(sideOf(p.team) * HOOP.x - p.x, -p.z)
	local most = 0
	for _, o in self.players do
		if o.team ~= p.team then
			local front = if math.abs(turn(goal, math.atan2(o.x - p.x, o.z - p.z))) < 1.2 then 1 else 0.45
			most = math.max(most, clamp(1 - (away(o, p) - 0.95) / 1.5, 0, 1) * front * (if o.h > 0.25 then 1 else 0.72))
		end
	end
	return most
end
local function throwTo(self: Match, p: Player, x: number, y: number, z: number, time: number)
	local ball = self.ball
	ball.vx, ball.vz, ball.vy = (x - ball.x) / time, (z - ball.z) / time, (y - ball.y) / time + (GRAVITY * time) / 2
	p.cool, p.press, p.pass, p.charge = 0.4, 0, 0, -1
	self.thrower, self.own = self.own, 0
	self.thrown += 1
end
local function aim(self: Match, p: Player, i: number, chance: number, filled: number)
	local ball, random = self.ball, self.random
	local goal = sideOf(p.team) * HOOP.x
	local far = hypot(goal - p.x, p.z)
	if far == 0 then
		far = 0.01
	end
	local sure = random() < chance
	ball.x, ball.z, ball.y = p.x + math.sin(p.a) * 0.25, p.z + math.cos(p.a) * 0.25, HANDS + p.h
	local worth = Rules.worthOf(p.team, p.x, p.z)
	local x, z = goal, 0
	if not sure then
		-- Muy pronto se queda corto y muy tarde se pasa; lo demás es suerte. Apunta al aro mismo.
		local way = if filled < GREEN - 0.02 then -1 elseif filled > GREEN + 0.02 then 1 elseif random() < 0.5 then -1 else 1
		local long = way * (0.27 + random() * 0.2) * (if far > ARC.r + 3 then 1.8 else 1)
		local wide = (random() - 0.5) * 0.5
		local ux, uz = (goal - p.x) / far, -p.z / far
		x += ux * long - uz * wide
		z += uz * long + ux * wide
	end
	throwTo(self, p, x, HOOP.y, z, 0.72 + far * 0.062)
	self.shot = { by = i, worth = worth, sure = sure, dunk = false, touched = false, tried = {} }
	self.to = 0
end
-- Suelta la barra.
local function release(self: Match, i: number)
	local p = self.players[i]
	local filled = p.charge
	p.charge = -1
	if self.own ~= i or filled < FEINT then
		return
	end
	aim(self, p, i, Match.oddsOf(toHoop(p.team, p.x, p.z), crowd(self, p), filled), filled)
end
-- Empieza un tiro: la barra, o directo al aro si está cerca.
local function begin(self: Match, p: Player)
	p.press, p.pass = 0, 0
	if p.h > 0 then
		return
	end
	local goal = sideOf(p.team) * HOOP.x
	if toHoop(p.team, p.x, p.z) > CLOSE then
		p.charge = 0
		return
	end
	local stopped = false
	for _, o in self.players do
		if o.team ~= p.team and away(o, p) < 1.25 and hypot(goal - o.x, o.z) < hypot(goal - p.x, p.z) + 0.1 then
			stopped = true
		end
	end
	p.rise, p.fromX, p.fromZ, p.dunk, p.a = 0, p.x, p.z, not stopped and hypot(p.vx, p.vz) > 2, math.atan2(goal - p.x, -p.z)
end
-- Metros al rival más cercano.
local function room(self: Match, p: Player): number
	local near = 99
	for _, o in self.players do
		if o.team ~= p.team then
			near = math.min(near, away(o, p))
		end
	end
	return near
end
local function mateFor(self: Match, p: Player): number
	local best, value = 0, math.huge
	for i, o in self.players do
		if o == p or o.team ~= p.team then
			continue
		end
		local off = math.abs(turn(p.a, math.atan2(o.x - p.x, o.z - p.z)))
		-- La computadora le pasa más el balón a las personas: vinieron a jugar.
		local cost = (if p.bot then (if o.bot then 0 else -2) else off * 4) + away(o, p) * 0.25 - math.min(3, room(self, o)) + toHoop(p.team, o.x, o.z) * (if p.bot then 0.25 else 0)
		if cost < value then
			value, best = cost, i
		end
	end
	return best
end
local function pass(self: Match, p: Player)
	local i = mateFor(self, p)
	p.pass = 0
	local mate = self.players[i]
	if not mate then
		return
	end
	local time = 0.12 + away(mate, p) / 15
	p.a = math.atan2(mate.x - p.x, mate.z - p.z)
	local ball = self.ball
	ball.x, ball.z, ball.y = p.x + math.sin(p.a) * 0.5, p.z + math.cos(p.a) * 0.5, 1.6
	throwTo(self, p, clamp(mate.x + mate.vx * time * 0.8, -COURT.x, COURT.x), 1.45, clamp(mate.z + mate.vz * time * 0.8, -COURT.z, COURT.z), time)
	self.to, self.shot, self.cut = i, nil, {}
end

local function finite(v: unknown): boolean
	return type(v) == "number" and v == v and math.abs(v) < 1e9
end
-- `what`: hacia dónde va la palanca (x, z), si el botón de tirar está abajo y si se acaba de apretar pasar.
function Match.act(self: Match, seat: number, _n: unknown, what: unknown)
	local p = self.players[seat]
	if not p or p.bot or type(what) ~= "table" then
		return
	end
	local w = what :: { unknown }
	if not finite(w[1]) or not finite(w[2]) then
		return
	end
	local x, z = w[1] :: number, w[2] :: number
	local size = math.max(1, hypot(x, z))
	p.mx, p.mz = x / size, z / size
	if w[4] == 1 then
		p.pass = EARLY
	end
	local down = w[3] == 1
	if down == p.down then
		return
	end
	p.down = down
	if down then
		p.press = EARLY
	elseif p.charge >= 0 then
		-- El tiempo que estuvo apretado se mide aquí, no en la computadora del jugador.
		release(self, seat)
	end
end
function Match.free(self: Match, seat: number): boolean
	return self.players[seat].bot and not self.over
end
local function cover(p: Player, on: boolean)
	p.bot, p.mx, p.mz, p.down, p.press, p.pass, p.charge, p.think = on, 0, 0, false, 0, 0, -1, 0.3
end
function Match.take(self: Match, seat: number, nick: string)
	cover(self.players[seat], false)
	self.nicks[seat] = nick
end
function Match.leave(self: Match, seat: number)
	cover(self.players[seat], true)
end

-- El de la lista que está más cerca de `o`.
local function nearest(list: { Player }, o: Spot): Player?
	local best: Player?, near = nil, math.huge
	for _, p in list do
		local far = away(p, o)
		if far < near then
			best, near = p, far
		end
	end
	return best
end

-- La computadora juega con `p`.
local function think(self: Match, p: Player, i: number, chases: boolean)
	local ball, players, skill, random = self.ball, self.players, self.skill, self.random
	local s = sideOf(p.team)
	local goal = s * HOOP.x
	-- Pasa estas veces por segundo.
	local function often(rate: number): boolean
		return random() < rate * STEP
	end
	local function to(x: number, z: number, near: number?)
		local dx, dz = clamp(x, -COURT.x, COURT.x) - p.x, clamp(z, -COURT.z, COURT.z) - p.z
		local far = hypot(dx, dz)
		local k = if far < (near or 0.25) then 0 else math.min(1, far) / far
		p.mx, p.mz = dx * k, dz * k
	end
	local function jump()
		if p.h == 0 and p.cool <= 0 then
			p.press = EARLY
		end
	end
	local mates: { Player }, rivals: { Player } = {}, {}
	for _, o in players do
		table.insert(if o.team == p.team then mates else rivals, o)
	end
	p.think -= STEP
	if self.own == i then
		if p.rise >= 0 then
			return
		end
		if p.charge >= 0 then
			p.mx, p.mz = 0, 0
			if p.charge >= p.want then
				release(self, i)
			end
			return
		end
		local far = toHoop(p.team, p.x, p.z)
		local near = nearest(rivals, p)
		local open = if near then away(near, p) else 99
		-- Le da la vuelta a quien tiene enfrente.
		local ahead = near ~= nil and open < 2.4 and hypot(goal - near.x, near.z) < far
		if ahead and often(1.2) then
			p.side = if p.side == 1 then -1 else 1
		end
		if math.abs(p.z) > COURT.z - 1.2 then
			p.side = if (p.z > 0) == (s > 0) then 1 else -1
		end
		local per = if far == 0 then 1 else far
		local ux, uz = (goal - p.x) / per, -p.z / per
		local dodge = if ahead then 2.2 * p.side else 0
		to(p.x + ux * 2.5 + uz * dodge, p.z + uz * 2.5 - ux * dodge)
		if p.think > 0 then
			return
		end
		local function start()
			p.want = GREEN + (random() + random() - 1) * (0.42 - skill * 0.38)
			begin(self, p)
		end
		if far < CLOSE - 0.2 then
			start()
			return
		end
		if self.clock < 3 or self.left < 1800 then
			if far < 10 or self.clock < 1.4 then
				start()
			end
			return
		end
		if far < ARC.r + 0.9 and often((if far > ARC.r then 4 else 1) * (if open > 2 then 2.4 + skill * 1.5 elseif open > 1.5 then 0.9 else 0.15)) then
			start()
			return
		end
		local mate = players[mateFor(self, p)]
		if not mate then
			return
		end
		local better = room(self, mate) > 1.8 and toHoop(p.team, mate.x, mate.z) < far + (if mate.bot then 1 else 4)
		if often(if open < 1.3 then (if better then 1.6 else 0.15) elseif better then (if mate.bot then 0.7 else 1.1) else 0.02) then
			pass(self, p)
		end
		return
	end
	local shot = self.shot
	local high = self.own == 0 and ball.y > 2.5 and ball.y < 3.4 and ball.vy < 1 and hypot(ball.x - p.x, ball.z - p.z) < 1.3
	if high and not (shot and not shot.touched) and often(4 + skill * 5) then
		jump()
	end
	if self.to == i or chases then
		local t = clamp(ball.y / 6, 0.05, 0.4)
		to(ball.x + ball.vx * t, ball.z + ball.vz * t, 0.05)
		return
	end
	local holder: Player? = players[self.own]
	local having = if holder then holder.team elseif self.give ~= nil then self.give else self.turnOf
	local place = (table.find(mates, p) :: number) - 1
	if having == p.team then
		-- A las bandas, y de vez en cuando un corte al aro.
		local wing = if place % 2 == 1 then 1 else -1
		if shot then
			to(goal - s * 1.6, wing * 1.2, 0.4)
			return
		end
		if math.sin(self.time * 0.9 + place * 2.4) > 0.72 then
			to(goal - s * 1.5, wing * 1.2, 0.5)
		else
			to(goal - s * (5.2 + 1.4 * math.sin(self.time * 0.5 + place)), wing * (5.2 + math.sin(self.time * 0.7 + place * 2)), 0.5)
		end
		return
	end
	-- Un rival para cada quien: el más cercano al balón va con quien lo tiene.
	local near: Player? = if holder then nearest(mates, holder) else nil
	local man: Player? = nil
	if near and p == near then
		man = holder
	else
		local rest, order = {}, 0
		for _, o in rivals do
			if o ~= holder then
				table.insert(rest, o)
			end
		end
		for _, o in mates do
			if o == p then
				break
			elseif o ~= near then
				order += 1
			end
		end
		man = rest[order % math.max(1, #rest) + 1] or holder or rivals[1]
	end
	if not man then
		return
	end
	if shot then
		to(-goal + s * 1.5, clamp(man.z, -1.5, 1.5), 0.4)
		return
	end
	-- Entre su rival y el aro que defiende.
	local far = hypot(-goal - man.x, man.z)
	if far == 0 then
		far = 1
	end
	local gap = if man == holder then math.min(far * 0.5, 1.15 - skill * 0.35) else math.min(far * 0.5, 2.7)
	to(man.x + ((-goal - man.x) / far) * gap + man.vx * 0.12, man.z - (man.z / far) * gap + man.vz * 0.12, 0.15)
	if man == holder and away(man, p) < 2 and ((man.charge > 0.42 and often(0.4 + skill * 2)) or (man.rise > 0.15 and often(1.5 + skill * 5))) then
		jump()
	end
end

-- Una mano detiene el tiro de `p`.
local function stop(self: Match, who: number, p: Player)
	local ball, o = self.ball, self.players[who]
	if self.own > 0 then
		ball.x, ball.z, ball.y = p.x, p.z, HANDS + p.h
	end
	p.charge, p.cool = -1, 0.6
	local a = math.atan2(p.x - o.x, p.z - o.z) + (self.random() - 0.5) * 1.8
	ball.vx, ball.vz, ball.vy = math.sin(a) * 5, math.cos(a) * 5, 1.5
	self.own, self.to, self.shot = 0, 0, nil
	self.thrown += 1
	call(self, "block", who)
end
-- Camino al aro con el balón en la mano.
local function goUp(self: Match, p: Player, i: number)
	if self.own ~= i then
		p.rise = -1
		return
	end
	p.rise = math.min(1, p.rise + STEP / RISE)
	local goal = sideOf(p.team) * HOOP.x
	local far = hypot(goal - p.fromX, p.fromZ)
	if far == 0 then
		far = 1
	end
	local k = p.rise * math.max(0, 1 - 0.72 / far)
	p.x, p.z, p.vx, p.vz = p.fromX + (goal - p.fromX) * k, p.fromZ * (1 - k), 0, 0
	p.h = 0.92 * math.sin((p.rise * math.pi) / 2)
	if p.rise < 1 then
		return
	end
	p.rise, p.vh = -1, 0
	local wall = 0
	for j, o in self.players do
		if o.team ~= p.team and o.h > 0.4 and away(o, p) < 1.35 then
			wall = j
			break
		end
	end
	if wall > 0 and self.random() < 0.45 then
		stop(self, wall, p)
		return
	end
	if not p.dunk then
		aim(self, p, i, 0.9 * (1 - crowd(self, p) * 0.4), GREEN)
		return
	end
	throwTo(self, p, goal, HOOP.y, 0, 0.3)
	local ball = self.ball
	ball.x, ball.z, ball.y, ball.vx, ball.vz, ball.vy = goal, 0, HOOP.y + 0.22, 0, 0, -4
	self.shot = { by = i, worth = 2, sure = true, dunk = true, touched = false, tried = {} }
	self.to = 0
end

local function move(self: Match)
	local players, ball = self.players, self.ball
	local chasers: { [Player]: boolean } = {}
	if self.own == 0 and self.to == 0 then
		for team = 0, 1 do
			if self.give ~= nil and self.give ~= team then
				continue
			end
			local best: Player?, near = nil, math.huge
			for _, p in players do
				if p.team == team and away(p, ball) < near then
					best, near = p, away(p, ball)
				end
			end
			if best then
				chasers[best] = true
			end
		end
	end
	for i, p in players do
		if p.bot then
			if self.phase == "play" then
				think(self, p, i, chasers[p] == true)
			else
				p.mx, p.mz = 0, 0
			end
		end
		local has = self.own == i
		if p.press > 0 and self.phase == "play" then
			if has then
				if p.charge < 0 and p.rise < 0 then
					begin(self, p)
				end
			-- Sin el balón salta, salvo que le venga un pase: entonces la barra empieza al recibirlo.
			elseif self.to ~= i and p.h == 0 then
				p.press, p.vh, p.h = 0, JUMP, 0.001
			end
		end
		if p.charge >= 0 then
			if not has then
				p.charge = -1
			else
				p.charge += STEP / CHARGE
				p.h = 0.42 * clamp((p.charge - 0.3) / 0.4, 0, 1)
				if p.charge > 1.15 then
					release(self, i)
				end
			end
		elseif p.rise >= 0 then
			goUp(self, p, i)
		elseif p.h > 0 then
			p.vh -= FALL * STEP
			p.h += p.vh * STEP
			if p.h <= 0 then
				p.h, p.vh = 0, 0
				p.cool = math.max(p.cool, 0.08)
			end
		end
		if p.rise < 0 then
			local max = SPEED * (if p.bot then 0.8 + self.skill * 0.16 else 1) * (if p.charge >= 0 then 0.16 elseif has then 0.9 else 1)
			-- En el aire no hay de dónde empujarse.
			local k = 1 - math.exp(-(if p.h > 0 and p.charge < 0 then 1.5 else 10) * STEP)
			p.vx += (p.mx * max - p.vx) * k
			p.vz += (p.mz * max - p.vz) * k
			p.x += p.vx * STEP
			p.z += p.vz * STEP
			local look = if p.charge >= 0 then math.atan2(sideOf(p.team) * HOOP.x - p.x, -p.z) elseif hypot(p.mx, p.mz) > 0.15 then math.atan2(p.mx, p.mz) elseif has then p.a else math.atan2(ball.x - p.x, ball.z - p.z)
			p.a += turn(p.a, look) * (1 - math.exp(-13 * STEP))
		end
		p.cool = math.max(0, p.cool - STEP)
		p.press = math.max(0, p.press - STEP)
		p.pass = math.max(0, p.pass - STEP)
	end
	for i, a in players do
		for j = i + 1, #players do
			local b = players[j]
			local far = away(a, b)
			if far == 0 then
				far = 0.01
			end
			local over = PLAYER_R * 2 - far
			if over <= 0 then
				continue
			end
			-- A quien sube al aro no se le empuja.
			local ka = if a.rise >= 0 then 0 elseif b.rise >= 0 then 1 else 0.5
			local kb = 1 - ka
			local ux, uz = (b.x - a.x) / far, (b.z - a.z) / far
			a.x -= ux * over * ka
			a.z -= uz * over * ka
			b.x += ux * over * kb
			b.z += uz * over * kb
		end
	end
	for _, p in players do
		p.x = clamp(p.x, -COURT.x - 0.7, COURT.x + 0.7)
		p.z = clamp(p.z, -COURT.z - 0.6, COURT.z + 0.6)
	end
end

local function take(self: Match, i: number)
	local p = self.players[i]
	local before: Player?, thrower: Player? = self.players[self.own], self.players[self.thrower]
	if before then
		before.cool, before.charge = 0.7, -1
	end
	if (before and before.team ~= p.team) or (self.to > 0 and thrower and thrower.team ~= p.team) then
		call(self, "steal", i)
	end
	if self.turnOf ~= p.team then
		self.clock = SHOT_CLOCK
	end
	-- Después de una canasta hay tiempo para salir.
	self.safe = if self.give ~= nil then 1.3 else 0.5
	self.turnOf, self.own, self.to, self.thrower, self.shot, self.give = p.team, i, 0, 0, nil, nil
	p.grab, p.think, p.pass = 0, 0.25 + self.random() * 0.4, 0
	if p.down and not p.bot and p.h == 0 then
		begin(self, p)
	else
		p.press = 0
	end
end
-- Los rivales junto al balón intentan quitárselo.
local function steal(self: Match, owner: Player)
	for i, o in self.players do
		if o.team == owner.team then
			continue
		end
		if self.safe > 0 or o.cool > 0 or o.h > 0 or away(o, self.ball) > 0.95 then
			o.grab = math.max(0, o.grab - STEP * 2)
			continue
		end
		o.grab += STEP * (if o.bot then 0.45 + self.skill * 0.7 else 1.3)
		if o.grab < 0.55 then
			continue
		end
		o.grab = 0
		if self.random() < 0.45 then
			take(self, i)
			return
		end
		o.cool = 0.8
	end
end

local function finish(self: Match)
	self.phase, self.wait = "end", 1.8
end
local function basket(self: Match, team: number)
	local ball, shot = self.ball, self.shot
	local by = if shot and self.players[shot.by].team == team then shot.by else 0
	local worth = if by > 0 and shot then shot.worth else 2
	ball.vx *= 0.12
	ball.vz *= 0.12
	ball.vy = -2.6
	self.shot, self.to = nil, 0
	if self.phase ~= "play" then
		return
	end
	self.score[team + 1] += worth
	if by > 0 then
		self.points[by] += worth
	end
	call(self, if shot and shot.dunk then "dunk" elseif worth == 3 then "three" else "two", by)
	self.give, self.giveFor, self.turnOf, self.clock = 1 - team, 5, 1 - team, SHOT_CLOCK
	if (self.golden or self.left <= 0) and self.score[1] ~= self.score[2] then
		finish(self)
	end
end
-- Los aros, los tableros y el balón que entra.
local function iron(self: Match, bx: number, by: number)
	local ball, shot = self.ball, self.shot
	local s = if ball.x < 0 then -1 else 1
	local goal = s * HOOP.x
	local flat = hypot(ball.x - goal, ball.z)
	if by >= HOOP.y and ball.y < HOOP.y and flat < HOOP.r - 0.04 then
		basket(self, if s > 0 then 0 else 1)
		return
	end
	if shot and shot.sure and not shot.touched then
		return
	end
	local function hit(nx: number, ny: number, nz: number, deep: number, back: number)
		ball.x += nx * deep
		ball.y += ny * deep
		ball.z += nz * deep
		local v = ball.vx * nx + ball.vy * ny + ball.vz * nz
		if v < 0 then
			ball.vx -= nx * v * (1 + back)
			ball.vy -= ny * v * (1 + back)
			ball.vz -= nz * v * (1 + back)
			if v < -0.8 then
				self.rim += 1
			end
		end
		if shot then
			shot.touched = true
		end
		self.clock = SHOT_CLOCK
	end
	local wall = s * BOARD.x
	if math.abs(ball.x - wall) < BALL_R + 0.03 and math.abs(ball.z) < BOARD.half and ball.y > BOARD.low and ball.y < BOARD.high then
		local n = math.sign(bx - wall)
		hit(if n == 0 then -s else n, 0, 0, BALL_R + 0.03 - math.abs(ball.x - wall), 0.55)
	end
	-- El punto más cercano del aro. (`flat` es de antes del tablero, como en el original.)
	local d = math.max(flat, 0.01)
	local rx, rz = ((ball.x - goal) / d) * HOOP.r, (ball.z / d) * HOOP.r
	local nx, ny, nz = ball.x - goal - rx, ball.y - HOOP.y, ball.z - rz
	local far = math.sqrt(nx * nx + ny * ny + nz * nz)
	if far == 0 then
		far = 0.01
	end
	if far < BALL_R + 0.025 then
		hit(nx / far, ny / far, nz / far, BALL_R + 0.025 - far, 0.5 + self.random() * 0.15)
	end
end
local function roll(self: Match)
	local ball, players = self.ball, self.players
	self.safe = math.max(0, self.safe - STEP)
	if self.give ~= nil then
		self.giveFor -= STEP
		if self.giveFor <= 0 then
			self.give = nil
		end
	end
	local owner: Player? = players[self.own]
	if owner then
		if self.phase == "play" and owner.pass > 0 and owner.rise < 0 then
			pass(self, owner)
			return
		end
		local up = owner.charge >= 0 or owner.rise >= 0
		-- Se bota enfrente y a un lado del cuerpo.
		local front, right = if up then 0.25 else 0.55, if up then 0 else 0.34
		local sin, cos = math.sin(owner.a), math.cos(owner.a)
		ball.x, ball.z, ball.y = owner.x + sin * front + cos * right, owner.z + cos * front - sin * right, if up then HANDS + owner.h else 0.9 + owner.h
		ball.vx, ball.vz, ball.vy = owner.vx, owner.vz, 0
		if not up and self.phase == "play" then
			steal(self, owner)
		end
		return
	end
	local bx, by = ball.x, ball.y
	ball.x += ball.vx * STEP
	ball.z += ball.vz * STEP
	ball.y += ball.vy * STEP - (GRAVITY * STEP * STEP) / 2
	ball.vy -= GRAVITY * STEP
	if ball.y < BALL_R then
		ball.y = BALL_R
		ball.vy = if ball.vy < -1 then -ball.vy * 0.72 else 0
		ball.vx *= 0.86
		ball.vz *= 0.86
		if self.shot then
			self.shot.touched = true
		end
		self.to = 0
	end
	if ball.y < BALL_R + 0.02 then
		local slow = math.exp(-0.9 * STEP)
		ball.vx *= slow
		ball.vz *= slow
	end
	if math.abs(ball.x) > COURT.fenceX - BALL_R then
		ball.x = math.sign(ball.x) * (COURT.fenceX - BALL_R)
		ball.vx *= -0.6
	end
	if math.abs(ball.z) > COURT.fenceZ - BALL_R then
		ball.z = math.sign(ball.z) * (COURT.fenceZ - BALL_R)
		ball.vz *= -0.6
	end
	iron(self, bx, by)
	if self.phase ~= "play" then
		return
	end
	local shot = self.shot
	if shot and not shot.touched then
		local shooter = players[shot.by]
		if ball.vy > -1 and not shot.dunk then
			for i, o in players do
				if o.team == shooter.team or o.h < 0.15 or shot.tried[i] or away(o, ball) > 0.9 or ball.y > HANDS + o.h + 0.2 then
					continue
				end
				shot.tried[i] = true
				if self.random() < 0.55 then
					stop(self, i, shooter)
					return
				end
			end
		end
		-- Nadie lo puede tomar en camino.
		if ball.vy > 0 or ball.y > 2.3 then
			return
		end
	end
	local best, value = 0, math.huge
	for i, p in players do
		if p.cool > 0 or (self.give ~= nil and p.team ~= self.give) then
			continue
		end
		local far = away(p, ball)
		if far > (if self.to == i then 1.3 else REACH) or ball.y > HANDS + p.h + 0.1 then
			continue
		end
		-- Un pase es rápido: un rival en su camino tiene una oportunidad.
		if self.to > 0 and p.team ~= players[self.to].team then
			if far > 0.8 or self.cut[i] then
				continue
			end
			self.cut[i] = true
			if self.random() > 0.4 then
				continue
			end
		end
		-- En la pelea por el balón, quien saltó más alto la tiene más fácil.
		local cost = far - p.h * 0.6
		if cost < value then
			value, best = cost, i
		end
	end
	if best > 0 then
		take(self, best)
	end
end

function Match.step(self: Match)
	if self.over then
		return
	end
	self.time += STEP
	if self.phase == "ready" then
		self.wait -= STEP
		if self.wait <= 0 then
			self.phase = "play"
			self.ball.vy = 6.6
			self.ball.vx = (self.random() - 0.5) * 0.5
			self.ball.vz = (self.random() - 0.5) * 0.5
		end
		return
	end
	if self.phase == "end" then
		self.wait -= STEP
		if self.wait <= 0 then
			self.phase, self.over = "over", true
			return
		end
	else
		self.left = math.max(0, self.left - STEP_MS)
		-- Un tiro en el aire cuando se acaba el tiempo todavía cuenta.
		if self.left <= 0 and not (self.shot and not self.shot.touched) then
			if self.golden or self.score[1] ~= self.score[2] then
				finish(self)
				return
			end
			self.golden, self.left = true, EXTRA_MS
			line(self)
			self.phase, self.wait = "ready", 2
			return
		end
		local holder: Player? = self.players[self.own]
		if holder then
			self.clock -= STEP
			if self.clock <= 0 and holder.rise < 0 then
				call(self, "clock", self.own)
				-- El balón es para el otro equipo.
				holder.charge, holder.rise, holder.cool = -1, -1, 0.8
				self.ball.vx, self.ball.vz, self.ball.vy = 0, 0, 1
				self.own, self.to, self.shot, self.give, self.giveFor, self.clock = 0, 0, nil, 1 - holder.team, 4, SHOT_CLOCK
			end
		end
	end
	move(self)
	roll(self)
end

-- Lo que ven todos. `t` son milisegundos de la partida, para suavizar el movimiento.
function Match.view(self: Match): any
	local ball, p = self.ball, {}
	for i, o in self.players do
		p[i] = { round(o.x), round(o.z), round(o.a), round(hypot(o.vx, o.vz)), round(o.h), if o.charge >= 0 then 1 elseif o.rise >= 0 then 2 elseif o.h > 0 then 3 else 0 }
	end
	return {
		t = math.round(self.time * 1000), p = p, ball = { round(ball.x), round(ball.z), round(ball.y) }, own = self.own, score = table.clone(self.score), left = math.ceil(self.left / 1000), phase = self.phase,
		golden = self.golden, clock = math.max(0, math.ceil(self.clock)), call = self.last, thrown = self.thrown, rim = self.rim, over = self.over,
	}
end
-- Qué tan llena va la barra de esta persona, o -1.
function Match.mine(self: Match, seat: number): any
	return { charge = round(self.players[seat].charge) }
end

function Match.results(self: Match): { any }
	local a, b = self.score[1], self.score[2]
	local rows = {}
	for seat, nick in self.nicks do
		local team, points = self.players[seat].team, self.points[seat]
		local won = (a > b) == (team == 0) and a ~= b
		rows[seat] = {
			seat = seat, place = if a == b or won then 1 else 2, nick = nick, team = team,
			note = `{if team == 0 then "Verde" else "Rojo"} · {if points == 1 then "1 punto" else `{points} puntos`}`, gain = if won then 1 else 0, points = points,
		}
	end
	table.sort(rows, function(p, q)
		if p.place ~= q.place then
			return p.place < q.place
		end
		if p.team ~= q.team then
			return p.team < q.team
		end
		return if p.points ~= q.points then p.points > q.points else p.seat < q.seat
	end)
	return rows
end

return Match
