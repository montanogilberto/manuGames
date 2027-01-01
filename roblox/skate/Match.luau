--!strict
-- Una ronda de patinetaGMO: server/arcade/patineta.ts en Luau. El servidor decide todo.
local Rules = require(game:GetService("ReplicatedStorage").Shared.Rules)
local Inputs = require(script.Parent.Inputs)
local Powers = require(script.Parent.Powers)

local STEP_MS = Rules.STEP * 1000
local STAR_MS = 9000
local STAR_POINTS = 150
local ENDS_MS = 2 * 60_000
local SKILL = 0.5
-- Empujar: metros que alcanza, lo que se espera para el siguiente, la paz de quien se cayó (en milisegundos) y sus puntos.
local SHOVE = { reach = 2.6, rest = 2500, peace = 4500, points = 100 }

-- Lo que busca la computadora: un tubo (y por qué punta) o un lugar.
type Goal = { rail: Rules.Rail?, way: number, lined: boolean, x: number, z: number, ends: number }
type Plan = { turn: number, flips: number, wrong: boolean }
type Rider = { s: Rules.Skater, bot: boolean, q: Inputs.Queue, pushing: boolean, goal: Goal?, plan: Plan?, hopAt: number, shoveAt: number, safeAt: number }

local function round(v: number, k: number): number
	return math.floor(v * k + 0.5) / k
end
local function hypot(x: number, z: number): number
	return math.sqrt(x * x + z * z)
end
-- 12345 -> 12,345
local function points(v: number): string
	local text = tostring(v)
	local count = 1
	while count > 0 do
		text, count = string.gsub(text, "^(%d+)(%d%d%d)", "%1,%2")
	end
	return text
end

local Match = {}
Match.__index = Match

export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, park: Rules.Park, random: () -> number, riders: { Rider }, starAt: { number }, t: number, over: boolean,
	powers: Powers.Powers, shoved: { number }?,
}, Match))

function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local dice = random or math.random :: any
	local park = Rules.PARKS[map]
	local riders: { Rider } = {}
	for i = 1, #nicks do
		riders[i] = { s = Rules.newSkater(i - 1), bot = i > people, q = Inputs.new(0), pushing = false, goal = nil, plan = nil, hopAt = 0, shoveAt = 0, safeAt = 3000 }
	end
	return setmetatable({
		map = map, nicks = nicks, park = park, random = dice, riders = riders,
		starAt = table.create(#park.stars, 0), t = -Rules.START_MS, over = false,
		powers = Powers.new(#nicks, { x = Rules.PARK.x - 7, z = Rules.PARK.z - 7, reach = 1.7 }, dice), shoved = nil,
	}, Match)
end

-- Se resbala y se cae, salvo que se acabe de levantar.
local function topple(self: Match, i: number): boolean
	local r = self.riders[i]
	if r.s.fall > 0 or self.t < r.safeAt then
		return false
	end
	Rules.drop(r.s)
	r.safeAt = self.t + SHOVE.peace
	return true
end
local function power(self: Match, i: number)
	local seat, s = self.powers.seats[i], self.riders[i].s
	local kind = seat.has
	if kind == "" or s.fall > 0 then
		return
	end
	local victim = self.powers:use(i, self.riders)
	if kind == "rayo" then
		s.fast = seat.fast
	elseif kind == "salto" then
		s.leap = seat.leap
	elseif victim then
		topple(self, victim)
	end
end
-- Un empujón hacia adelante: quien está junto se cae.
local function shove(self: Match, i: number)
	local r = self.riders[i]
	local s = r.s
	if self.t < r.shoveAt or s.fall > 0 then
		return
	end
	r.shoveAt = self.t + SHOVE.rest
	if not s.air and s.rail == 0 then
		s.v = math.min(14, s.v + 3)
	end
	local who, best = 0, SHOVE.reach
	for o, other in self.riders do
		local far = hypot(other.s.x - s.x, other.s.z - s.z)
		if o ~= i and math.abs(other.s.y - s.y) <= 1.2 and far < best then
			who, best = o, far
		end
	end
	if who > 0 and topple(self, who) then
		s.score += SHOVE.points
	else
		who = 0
	end
	self.shoved = { (if self.shoved then self.shoved[1] else 0) + 1, i, who }
end

-- `n` es el número del último paso, o lo que decide el servidor: "power" (usar el poder) o "attack" (empujar).
function Match.act(self: Match, seat: number, n: unknown, steps: unknown)
	local r = self.riders[seat]
	if r.bot or self.over then
		return
	end
	if n == "power" or n == "attack" then
		if self.t >= 0 then
			(if n == "power" then power else shove)(self, seat)
		end
	else
		Inputs.push(r.q, self.t, n, steps, -1)
	end
end
function Match.free(self: Match, seat: number): boolean
	return self.riders[seat].bot and not self.over
end
function Match.take(self: Match, seat: number, nick: string)
	local r = self.riders[seat]
	-- Los puntos de la computadora no son de quien llega.
	local s = Rules.newSkater(seat - 1)
	self.powers:clear(seat)
	r.s, r.bot, r.q, r.goal, r.plan, self.nicks[seat] = s, false, Inputs.new(self.t), nil, nil, nick
	r.shoveAt, r.safeAt = 0, self.t + 3000
end
function Match.leave(self: Match, seat: number)
	local r = self.riders[seat]
	r.bot, r.goal, r.plan = true, nil, nil
end

local function choose(self: Match, s: Rules.Skater): Goal
	local park, random = self.park, self.random
	local ends = self.t + 7000
	local dice = random()
	local function near(x: number, z: number): number
		return hypot(x - s.x, z - s.z) + random() * 14
	end
	if dice < 0.3 + SKILL * 0.25 then
		local best, goal = math.huge, nil :: Goal?
		for _, rail in park.rails do
			for _, way in { 1, -1 } do
				local far = near(if way > 0 then rail.x0 else rail.x1, if way > 0 then rail.z0 else rail.z1)
				if far < best then
					best = far
					goal = { rail = rail, way = way, lined = false, x = 0, z = 0, ends = ends }
				end
			end
		end
		return goal :: Goal
	end
	if dice < 0.75 then
		local best, goal = math.huge, nil :: Goal?
		for i, star in park.stars do
			local far = near(star[1], star[2])
			if self.t >= self.starAt[i] and far < best then
				best = far
				goal = { rail = nil :: Rules.Rail?, way = 1, lined = false, x = star[1], z = star[2], ends = ends }
			end
		end
		if goal then
			return goal
		end
	end
	-- Por encima de la orilla más cercana que tiene delante.
	local sin, cos = math.sin(s.a), math.cos(s.a)
	local side = math.abs(sin) > math.abs(cos)
	return {
		rail = nil :: Rules.Rail?, way = 1, lined = false, ends = ends,
		x = if side then math.sign(sin) * (Rules.PARK.x + 3) else s.x * 0.8,
		z = if side then s.z * 0.8 else math.sign(cos) * (Rules.PARK.z + 3),
	}
end

-- La computadora ve lo mismo que una persona y aprieta los mismos botones.
local function pilot(self: Match, r: Rider): Rules.Input
	local s, park, random, t = r.s, self.park, self.random, self.t
	if s.fall > 0 then
		r.goal, r.plan = nil, nil
		return Rules.STILL
	end
	if s.rail > 0 then
		r.goal, r.plan = nil, nil
		local long, at = Rules.along(park.rails[s.rail], s.x, s.z)
		local left = if s.way > 0 then long - at else at
		return { 0, 1, if left < 0.5 and s.held % 2 == 0 and random() < SKILL then 1 else 0, 0 }
	end
	if s.air then
		local high = math.max(0, s.y - Rules.ground(park, s.x, s.z))
		local left = (s.vy + math.sqrt(s.vy * s.vy + 2 * Rules.GRAVITY * high)) / Rules.GRAVITY
		local onRail = r.goal ~= nil and r.goal.rail ~= nil
		local plan = r.plan
		if not plan then
			local dares = random() < 0.35 + SKILL * 0.65
			local flips = if dares and not onRail and left > Rules.FLIP_S + 0.12 and random() < 0.65 then math.min(1, math.floor((left - 0.1) / (Rules.FLIP_S + 0.05))) else 0
			-- Lo que cabe en el tiempo que hay, y sobra un poco.
			local halves = if dares and not onRail and flips == 0 then math.floor(((left - 0.05) * Rules.SPIN) / math.pi + 0.12) else 0
			plan = { turn = halves * math.pi * (if random() < 0.5 then 1 else -1), flips = flips, wrong = not onRail and random() < 0.05 + (1 - SKILL) * 0.2 }
			r.plan = plan
		end
		assert(plan)
		local more = plan.turn - s.turned
		local steer = if math.abs(more) > Rules.CROOKED * 0.3 and math.abs(plan.turn) > 0.1 then -math.sign(more) else 0
		local flip = 0
		if s.trick == 0 and s.held < 2 then
			if plan.wrong and left < Rules.FLIP_S * 0.7 then
				flip = 1
			elseif plan.flips > 0 and left > Rules.FLIP_S + 0.05 then
				flip = 1
				plan.flips -= 1
			end
		end
		return { steer, 1, 0, flip }
	end
	r.plan = nil
	local goal = r.goal
	if not goal or t > goal.ends then
		goal = choose(self, s)
		r.goal = goal
	end
	assert(goal)
	local x, z, jump = goal.x, goal.z, 0
	local rail = goal.rail
	if rail then
		local way = goal.way
		local long, at, ux, uz, far = Rules.along(rail, s.x, s.z)
		-- Metros que faltan para el principio del tubo.
		local left = if way > 0 then -at else at - long
		local facing = (math.sin(s.a) * ux + math.cos(s.a) * uz) * way
		if left < -1 then
			goal.lined = false
		end
		if left > 3 and far < 1.6 and facing > 0.8 then
			goal.lined = true
		end
		local lead = if goal.lined then left - 3 else 8
		x = (if way > 0 then rail.x0 else rail.x1) - ux * way * lead
		z = (if way > 0 then rail.z0 else rail.z1) - uz * way * lead
		if goal.lined and left < s.v * 0.56 and far < 1 and facing > 0.9 then
			jump = 1
		end
	else
		if hypot(x - s.x, z - s.z) < 1.6 then
			r.goal = nil
		end
		-- Otro truco antes de que termine el combo, hasta tener suficiente que guardar.
		local more = s.times > 0 and s.times < 2 + SKILL * 6 and s.hold < 0.9
		if t > r.hopAt and s.v > 5 and random() < (if more then SKILL * 0.12 else 0.006) then
			jump = 1
			r.hopAt = t + 1200
		end
	end
	local to = math.atan2(x - s.x, z - s.z) - s.a
	local off = math.atan2(math.sin(to), math.cos(to))
	local fast = if math.abs(off) > 0.9 and s.v > 6 then -1 elseif s.v < 11.5 * (0.7 + SKILL * 0.3) then 1 else 0
	-- El ángulo crece hacia la izquierda.
	return { math.clamp(-off * 2.6, -1, 1), fast, if s.held % 2 == 1 then 0 else jump, 0 }
end

local function go(self: Match, r: Rider, input: Rules.Input)
	local s = r.s
	r.pushing = input[2] > 0 and not s.air and s.rail == 0
	Rules.skate(s, input, self.park)
	if s.fall > 0 then
		return
	end
	for i, star in self.park.stars do
		local dx, dz = star[1] - s.x, star[2] - s.z
		if self.t < self.starAt[i] or dx * dx + dz * dz > 2.6 or s.y - Rules.ground(self.park, star[1], star[2]) > 2.6 then
			continue
		end
		self.starAt[i] = self.t + STAR_MS
		Rules.earn(s, STAR_POINTS, "estrella")
	end
end

local function never(): boolean
	return false
end
function Match.step(self: Match)
	if self.over then
		return
	end
	self.t += STEP_MS
	if self.t < 0 then
		return
	end
	for _, r in self.riders do
		if r.bot then
			go(self, r, pilot(self, r))
		else
			Inputs.run(r.q, self.t, Rules.STILL, function(input)
				go(self, r, input)
			end, never)
		end
	end
	local powers, random = self.powers, self.random
	powers:step(Rules.STEP, self.riders)
	for i, r in self.riders do
		if r.bot and powers:wants(i, random() < 0.01) then
			power(self, i)
		end
	end
	for i, r in self.riders do
		if r.bot and self.t > r.shoveAt and random() < 0.004 + SKILL * 0.006 then
			for j, o in self.riders do
				if j ~= i and hypot(o.s.x - r.s.x, o.s.z - r.s.z) < SHOVE.reach then
					shove(self, i)
					break
				end
			end
		end
	end
	if self.t >= ENDS_MS then
		-- Lo que va en camino cuenta, salvo lo que ya terminó en el piso.
		for _, r in self.riders do
			Rules.bank(r.s)
		end
		self.over = true
	end
end

function Match.view(self: Match): any
	local k, score, chain, stars = {}, {}, {}, 0
	for i, r in self.riders do
		local s = r.s
		k[i] = {
			round(s.x, 100), round(s.y, 100), round(s.z, 100), round(s.a, 1000), round(s.turned + s.back * math.pi, 1000),
			round(if s.fall > 0 then 1 - s.fall / Rules.FALL_S elseif s.trick > 0 then 1 - s.trick / Rules.FLIP_S else 0, 100),
			(if s.air then 1 else 0) + (if s.fall > 0 then 2 else 0) + (if s.rail > 0 then 4 else 0) + (if r.pushing then 8 else 0), round(s.v, 10),
		}
		score[i] = s.score
		chain[i] = { round(s.chain, 1), s.times }
	end
	for i, at in self.starAt do
		if self.t >= at then
			stars += 2 ^ (i - 1)
		end
	end
	return { t = round(self.t, 1), left = math.max(0, round(ENDS_MS - math.max(0, self.t), 1)), k = k, score = score, chain = chain, stars = stars, shove = self.shoved, powers = self.powers:view(), over = self.over }
end
function Match.mine(self: Match, seat: number): any
	local r = self.riders[seat]
	return { ack = r.q.ack, state = r.s, power = self.powers.seats[seat].has }
end

function Match.results(self: Match): { any }
	local rows: { any } = {}
	for seat, r in self.riders do
		local place = 1
		for _, o in self.riders do
			if o.s.score > r.s.score then
				place += 1
			end
		end
		rows[seat] = { seat = seat, place = place, nick = self.nicks[seat], note = points(r.s.score) .. " puntos", gain = r.s.score }
	end
	table.sort(rows, function(a: any, b: any): boolean
		return if a.place ~= b.place then a.place < b.place else a.seat < b.seat
	end)
	return rows
end

return Match
