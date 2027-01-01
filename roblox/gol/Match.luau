--!strict
-- Un partido de golGMO: server/arcade/gol.ts en Luau. El servidor decide todo.
local Rules = require(game:GetService("ReplicatedStorage").Shared.Rules)

local STEP, STEP_MS = Rules.STEP, Rules.STEP * 1000
local FIELD, TALL, PLAYER_R, BALL_R = Rules.FIELD, Rules.TALL, Rules.PLAYER_R, Rules.BALL_R
local hypot, turn = Rules.hypot, Rules.turn
local SPEED = 8.6
-- A esta distancia un jugador toma el balón.
local REACH = 1.35
-- Un botón apretado justo antes de llegar al balón todavía cuenta.
local EARLY = 0.25
local MATCH_MS, EXTRA_MS = 2 * 60_000, 60_000

export type Player = {
	x: number, z: number, vx: number, vz: number, a: number, team: number, keeper: boolean, bot: boolean,
	mx: number, mz: number, shoot: number, pass: number, cool: number, think: number,
}

local clamp = math.clamp
local function round(v: number): number
	return math.floor(v * 100 + 0.5) / 100
end
local function sideOf(team: number): number
	return if team == 0 then 1 else -1
end

local Match = {}
Match.__index = Match
export type Match = typeof(setmetatable({} :: {
	map: string, nicks: { string }, random: () -> number, pace: number, players: { Player }, ball: Rules.Ball, own: number, safe: number, toucher: number,
	score: { number }, goals: { number }, left: number, phase: string, wait: number, golden: boolean, scorer: number, kicks: number, lastTeam: number, over: boolean, t: number,
}, Match))

-- Todos a su lugar. `kickoff`: el equipo que saca.
local function line(self: Match, kickoff: number?)
	local placed = { [0] = 0, [1] = 0 }
	for _, p in self.players do
		local s = sideOf(p.team)
		p.vx, p.vz, p.shoot, p.pass, p.cool, p.a = 0, 0, 0, 0, 0, math.atan2(s, 0)
		if p.keeper then
			p.x, p.z = -s * (FIELD.x - 1), 0
			continue
		end
		local n = placed[p.team]
		placed[p.team] += 1
		p.x = -s * (if n == 0 then (if kickoff == p.team then 2 else 5) else 9.5)
		p.z = if n == 0 then 0 elseif n == 1 then -5 else 5
	end
	self.ball = Rules.newBall()
	self.own, self.safe = 0, 0
end

-- Las personas van primero en `nicks`; el resto es de la computadora. Los dos últimos jugadores son los porteros.
function Match.new(nicks: { string }, people: number, map: string, random: (() -> number)?): Match
	local players: { Player } = {}
	local function add(team: number, bot: boolean, keeper: boolean)
		table.insert(players, { x = 0, z = 0, vx = 0, vz = 0, a = 0, team = team, keeper = keeper, bot = bot, mx = 0, mz = 0, shoot = 0, pass = 0, cool = 0, think = 0 })
	end
	for i in nicks do
		add(Rules.teamOf(i), i > people, false)
	end
	add(0, true, true)
	add(1, true, true)
	local self = setmetatable({
		map = map, nicks = nicks, random = random or math.random :: any, pace = 0.86, players = players, ball = Rules.newBall(), own = 0, safe = 0, toucher = 0,
		score = { 0, 0 }, goals = table.create(#nicks, 0), left = MATCH_MS, phase = "ready", wait = 3, golden = false, scorer = 0, kicks = 0, lastTeam = 0, over = false, t = 0,
	}, Match)
	line(self)
	return self
end

local function finite(v: unknown): boolean
	return type(v) == "number" and v == v and math.abs(v) < 1e9
end
-- `what`: hacia dónde va la palanca (x, z) y si se acaba de apretar tirar o pasar.
function Match.act(self: Match, seat: number, _n: unknown, what: unknown)
	local p = self.players[seat]
	if not p or p.bot or p.keeper or type(what) ~= "table" then
		return
	end
	local w = what :: { unknown }
	if not finite(w[1]) or not finite(w[2]) then
		return
	end
	local x, z = w[1] :: number, w[2] :: number
	local size = math.max(1, hypot(x, z))
	p.mx, p.mz = x / size, z / size
	if w[3] == 1 then
		p.shoot = EARLY
	end
	if w[4] == 1 then
		p.pass = EARLY
	end
end
function Match.free(self: Match, seat: number): boolean
	return self.players[seat].bot and not self.over
end
function Match.take(self: Match, seat: number, nick: string)
	local p = self.players[seat]
	p.bot, p.mx, p.mz, self.nicks[seat] = false, 0, 0, nick
end
function Match.leave(self: Match, seat: number)
	local p = self.players[seat]
	p.bot, p.mx, p.mz = true, 0, 0
end

-- `curl` es el giro de lado.
local function kick(self: Match, p: Player, tx: number, tz: number, speed: number, up: number, curl: number)
	local ball = self.ball
	local far = hypot(tx - ball.x, tz - ball.z)
	if far == 0 then
		far = 1
	end
	ball.vx = ((tx - ball.x) / far) * speed
	ball.vz = ((tz - ball.z) / far) * speed
	ball.vy = up
	Rules.rollOn(ball, BALL_R)
	ball.wy = curl
	if curl ~= 0 then
		Rules.aim(ball, BALL_R, math.min(16, math.max(3, FIELD.x - ball.x * sideOf(p.team))), STEP)
	end
	p.a = math.atan2(tx - p.x, tz - p.z)
	p.cool, p.shoot, p.pass = 0.35, 0, 0
	self.own = 0
	self.kicks += 1
end
local function shoot(self: Match, p: Player)
	local goal = sideOf(p.team) * FIELD.x
	-- Si ve cerca de la portería, va a la esquina que deja libre el portero.
	local keeper = self.players[#self.nicks + 2 - p.team]
	local corner = (if keeper.z > 0 then -1 else 1) * FIELD.goal * 0.72
	local aim = turn(p.a, math.atan2(goal - p.x, corner - p.z))
	local a = if math.abs(aim) < 0.95 then p.a + aim * 0.85 + (self.random() - 0.5) * 0.12 else p.a
	local up = 2.5 + self.random() * 2
	kick(self, p, self.ball.x + math.sin(a) * 10, self.ball.z + math.cos(a) * 10, 25, up, ((p.vx * math.cos(a) - p.vz * math.sin(a)) / SPEED) * 55)
end
local function mateFor(self: Match, p: Player): Player?
	local best: Player?, value = nil, math.huge
	for _, o in self.players do
		if o == p or o.team ~= p.team or o.keeper then
			continue
		end
		local far = hypot(o.x - p.x, o.z - p.z)
		local off = math.abs(turn(p.a, math.atan2(o.x - p.x, o.z - p.z)))
		local rival = math.huge
		for _, r in self.players do
			if r.team ~= p.team then
				rival = math.min(rival, hypot(r.x - o.x, r.z - o.z))
			end
		end
		local cost = (if p.bot then 0 else off * 9) + far * 0.5 - rival - sideOf(p.team) * o.x * (if p.bot then 0.3 else 0)
		if cost < value then
			value, best = cost, o
		end
	end
	return best
end
local function pass(self: Match, p: Player)
	local mate = mateFor(self, p)
	if not mate then
		kick(self, p, self.ball.x + math.sin(p.a) * 10, self.ball.z + math.cos(p.a) * 10, 15, 1, 0)
		return
	end
	local far = hypot(mate.x - p.x, mate.z - p.z)
	kick(self, p, mate.x + mate.vx * far * 0.045, mate.z + mate.vz * far * 0.045, 11 + far * 0.75, if far > 14 then 3.5 else 0.6, 0)
end

-- La computadora juega con `p`.
local function think(self: Match, p: Player, i: number, chases: boolean)
	local ball, players = self.ball, self.players
	local s = sideOf(p.team)
	local has = self.own == i
	local function to(x: number, z: number, near: number?)
		local dx, dz = x - p.x, z - p.z
		local far = hypot(dx, dz)
		local k = if far < (near or 0.3) then 0 else math.min(1, far) / far
		p.mx, p.mz = dx * k, dz * k
	end
	if p.keeper then
		if has then
			p.mx, p.mz = 0, 0
			p.think -= STEP
			if p.think <= 0 then
				pass(self, p)
			end
			return
		end
		local near = math.abs(ball.x + s * FIELD.x) < 5 and math.abs(ball.z) < 5 and self.own == 0 and hypot(ball.vx, ball.vz) < 8
		if near then
			to(ball.x, ball.z, 0.05)
		else
			to(-s * (FIELD.x - 1), clamp(ball.z * 0.55, -FIELD.goal * 0.85, FIELD.goal * 0.85), 0.15)
		end
		return
	end
	if has then
		local goal = s * FIELD.x
		local far = hypot(goal - p.x, p.z)
		local near: Player?, close = nil, math.huge
		for _, o in players do
			if o.team ~= p.team and not o.keeper then
				local d = hypot(o.x - p.x, o.z - p.z)
				if d < close then
					near, close = o, d
				end
			end
		end
		p.think -= STEP
		-- Le da la vuelta a quien tiene enfrente.
		local dodge = if near and close < 4 and (near.x - p.x) * s > 0 then (if p.z >= near.z then 4 else -4) else 0
		to(goal, clamp(p.z * 0.4 + dodge, -FIELD.z + 2, FIELD.z - 2))
		if p.think > 0 then
			return
		end
		if far < 12 + self.random() * 3 then
			p.a = math.atan2(goal - p.x, -p.z)
			shoot(self, p)
		elseif near and close < 2.6 and mateFor(self, p) and self.random() < 0.05 then
			pass(self, p)
		end
		return
	end
	if chases then
		to(ball.x + ball.vx * 0.22, ball.z + ball.vz * 0.22, 0.05)
		return
	end
	local place = 0
	for _, o in players do
		if o == p then
			break
		elseif o.team == p.team and not o.keeper then
			place += 1
		end
	end
	local wing = if place % 2 == 1 then 1 else -1
	if self.own > 0 and players[self.own].team == p.team then
		to(clamp(ball.x + s * 6, -FIELD.x + 3, FIELD.x - 4), wing * (4 + math.abs(ball.z) * 0.3), 0.6)
	else
		to(clamp((ball.x - s * FIELD.x) / 2, -FIELD.x + 3, FIELD.x - 3), ball.z * 0.45 + wing * 2, 0.6)
	end
end

local function move(self: Match)
	local players, ball = self.players, self.ball
	-- El más cercano de cada equipo va por el balón.
	local chasers: { [Player]: boolean } = {}
	for team = 0, 1 do
		local best: Player?, near = nil, math.huge
		for _, p in players do
			if p.team == team and not p.keeper then
				local far = hypot(p.x - ball.x, p.z - ball.z)
				if far < near then
					best, near = p, far
				end
			end
		end
		if best then
			chasers[best] = true
		end
	end
	for i, p in players do
		if p.bot then
			think(self, p, i, chasers[p] == true)
		end
		local max = SPEED * (if p.keeper then 0.72 elseif p.bot then self.pace else 1) * (if self.own == i then 0.88 else 1)
		local k = 1 - math.exp(-11 * STEP)
		p.vx += (p.mx * max - p.vx) * k
		p.vz += (p.mz * max - p.vz) * k
		p.x += p.vx * STEP
		p.z += p.vz * STEP
		if hypot(p.mx, p.mz) > 0.15 then
			p.a += turn(p.a, math.atan2(p.mx, p.mz)) * (1 - math.exp(-14 * STEP))
		elseif p.keeper then
			p.a = math.atan2(ball.x - p.x, ball.z - p.z)
		end
		p.cool = math.max(0, p.cool - STEP)
		p.shoot = math.max(0, p.shoot - STEP)
		p.pass = math.max(0, p.pass - STEP)
	end
	for i, a in players do
		for j = i + 1, #players do
			local b = players[j]
			local dx, dz = b.x - a.x, b.z - a.z
			local far = hypot(dx, dz)
			if far == 0 then
				far = 0.01
			end
			local over = PLAYER_R * 2 - far
			if over <= 0 then
				continue
			end
			a.x -= (dx / far) * over / 2
			a.z -= (dz / far) * over / 2
			b.x += (dx / far) * over / 2
			b.z += (dz / far) * over / 2
		end
	end
	for _, p in players do
		p.x = clamp(p.x, -FIELD.x + PLAYER_R, FIELD.x - PLAYER_R)
		p.z = clamp(p.z, -FIELD.z + PLAYER_R, FIELD.z - PLAYER_R)
	end
end

local function goal(self: Match, team: number)
	self.score[team + 1] += 1
	self.lastTeam = team
	local by = self.toucher
	self.scorer = if by > 0 and by <= #self.nicks and self.players[by].team == team then by else 0
	if self.scorer > 0 then
		self.goals[self.scorer] += 1
	end
	self.own, self.phase, self.wait = 0, "goal", 2.4
end
local function roll(self: Match)
	local ball, players = self.ball, self.players
	self.safe = math.max(0, self.safe - STEP)
	if self.phase == "play" and ball.y < 1.7 then
		local speed = hypot(ball.vx, ball.vz)
		local best, near = 0, math.huge
		local owner = players[self.own]
		for i, p in players do
			if p.cool > 0 or i == self.own then
				continue
			end
			if owner and (self.safe > 0 or owner.team == p.team or owner.keeper) then
				continue
			end
			local far = hypot(p.x - ball.x, p.z - ball.z)
			-- Para quitárselo a alguien hay que estar más cerca.
			if far < (if owner then 1.15 else REACH) and far < near then
				near, best = far, i
			end
		end
		local p = players[best]
		if p and p.keeper and speed > 19 and self.random() < 0.55 then
			-- Muy fuerte para detenerlo: rebota.
			ball.vx = sideOf(p.team) * speed * 0.35
			ball.vz += (self.random() - 0.5) * 14
			ball.vy = 4
			Rules.rollOn(ball, BALL_R)
			p.cool, self.toucher = 0.4, best
			self.kicks += 1
		elseif p then
			if owner then
				owner.cool = 0.5
			end
			self.own, self.toucher, self.safe = best, best, 0.45
			p.think = if p.keeper then 0.8 else 0.35 + self.random() * 0.4
		end
	end
	local owner = players[self.own]
	if owner and self.phase == "play" then
		if owner.shoot > 0 then
			shoot(self, owner)
		elseif owner.pass > 0 then
			pass(self, owner)
		else
			local k = 1 - math.exp(-16 * STEP)
			ball.x += (owner.x + math.sin(owner.a) * 1.1 - ball.x) * k
			ball.z += (owner.z + math.cos(owner.a) * 1.1 - ball.z) * k
			ball.vx, ball.vz, ball.y, ball.vy = owner.vx, owner.vz, BALL_R, 0
			Rules.rollOn(ball, BALL_R)
			ball.x = clamp(ball.x, -FIELD.x + BALL_R, FIELD.x - BALL_R)
			ball.z = clamp(ball.z, -FIELD.z + BALL_R, FIELD.z - BALL_R)
			return
		end
	end
	Rules.fly(ball, BALL_R, STEP)
	local s = if ball.x > 0 then 1 else -1
	for _, z in { -FIELD.goal, FIELD.goal } do
		if ball.y < TALL then
			Rules.post(ball, BALL_R, s * FIELD.x, z, 0.1)
		end
	end
	if math.abs(ball.z) < FIELD.goal then
		Rules.bar(ball, BALL_R, s * FIELD.x, TALL, 0.1)
	end
	local beyond = math.abs(ball.x) - FIELD.x
	local wide = math.abs(ball.z) > FIELD.goal or ball.y > TALL
	if beyond > BALL_R and self.phase == "play" then
		goal(self, if ball.x > 0 then 0 else 1)
		return
	end
	if self.phase == "goal" and beyond > 0 then
		Rules.net(ball, -s, 0, beyond + BALL_R - FIELD.deep + 0.25, STEP)
		Rules.net(ball, 0, if ball.z > 0 then -1 else 1, math.abs(ball.z) + BALL_R - FIELD.goal, STEP)
		if ball.y > TALL - BALL_R then
			ball.y = TALL - BALL_R
			ball.vy = math.min(0, ball.vy)
		end
	elseif wide and beyond > -BALL_R then
		ball.x = s * (FIELD.x - BALL_R)
		Rules.strike(ball, BALL_R, -s, 0, 0, 0.75)
	end
	if math.abs(ball.z) > FIELD.z - BALL_R then
		local t = math.sign(ball.z)
		ball.z = t * (FIELD.z - BALL_R)
		Rules.strike(ball, BALL_R, 0, 0, -t, 0.75)
	end
end

local function finish(self: Match)
	self.phase, self.over = "over", true
end
function Match.step(self: Match)
	if self.over then
		return
	end
	self.t += STEP_MS
	if self.phase == "ready" then
		self.wait -= STEP
		if self.wait <= 0 then
			self.phase = "play"
		end
		return
	end
	if self.phase == "goal" then
		self.wait -= STEP
		if self.wait <= 0 then
			if self.golden or self.left <= 0 then
				finish(self)
				return
			end
			line(self, 1 - self.lastTeam)
			self.phase, self.wait = "ready", 1.2
			return
		end
	else
		self.left -= STEP_MS
		if self.left <= 0 then
			if self.golden or self.score[1] ~= self.score[2] then
				self.left = 0
				finish(self)
				return
			end
			self.golden, self.left = true, EXTRA_MS
		end
	end
	move(self)
	roll(self)
end

-- Lo que ven todos. `t` son milisegundos de la partida, para suavizar el movimiento.
function Match.view(self: Match): any
	local ball, p = self.ball, {}
	for i, o in self.players do
		p[i] = { round(o.x), round(o.z), round(o.a), round(hypot(o.vx, o.vz)) }
	end
	local spun = self.own == 0 and (ball.y > BALL_R + 0.02 or math.abs(ball.wy) > 1) and Rules.spinning(ball) > 0.5
	return {
		t = math.round(self.t), p = p, ball = { round(ball.x), round(ball.z), round(ball.y) }, spin = if spun then { math.round(ball.wx), math.round(ball.wy), math.round(ball.wz) } else nil,
		own = self.own, score = table.clone(self.score), left = math.max(0, math.ceil(self.left / 1000)), phase = self.phase, golden = self.golden, scorer = self.scorer, kicks = self.kicks, over = self.over,
	}
end
function Match.mine(_self: Match, _seat: number): any
	return nil
end

function Match.results(self: Match): { any }
	local a, b = self.score[1], self.score[2]
	local rows = {}
	for seat, nick in self.nicks do
		local team, goals = self.players[seat].team, self.goals[seat]
		local won = (a > b) == (team == 0) and a ~= b
		rows[seat] = {
			seat = seat, place = if a == b or won then 1 else 2, nick = nick, team = team,
			note = `{if team == 0 then "Verde" else "Rojo"} · {if goals == 1 then "1 gol" else `{goals} goles`}`, gain = if won then 1 else 0, goals = goals,
		}
	end
	table.sort(rows, function(p, q)
		if p.place ~= q.place then
			return p.place < q.place
		end
		if p.team ~= q.team then
			return p.team < q.team
		end
		return if p.goals ~= q.goals then p.goals > q.goals else p.seat < q.seat
	end)
	return rows
end

return Match
