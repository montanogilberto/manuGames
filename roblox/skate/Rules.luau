--!strict
-- Parques de patinetaGMO y cómo se mueve la patineta. Es shared/arcade/skate.ts en Luau: mismos números y mismo orden.
-- El servidor y cada jugador corren el mismo `skate`. Todo está en metros.
local Rules = {}

Rules.STEP = 1 / 60
Rules.SEND_EVERY = 3
Rules.SEATS = 6
Rules.START_MS = 4000
local STEP = Rules.STEP

local PARK = { x = 32, z = 21, pipe = 5, lip = 2.4 }
Rules.PARK = PARK

export type Hump = { x: number, z: number, w: number, d: number, h: number, sx: number, sz: number }
export type Rail = { x0: number, z0: number, x1: number, z1: number, h: number }
export type Park = { name: string, humps: { Hump }, bowls: { Hump }, rails: { Rail }, stars: { { number } } }
export type Input = { number } -- dirección, impulso o freno, salto, giro de la tabla
export type Skater = {
	x: number, z: number, y: number, a: number, v: number, vy: number, air: boolean, turned: number, trick: number,
	back: number, rail: number, way: number, pipe: boolean, fall: number, held: number,
	chain: number, times: number, hold: number, row: number, tricks: number, score: number, best: number, falls: number,
	did: string, halves: number, seen: string, fast: number, leap: number, speed: number, turn: number, power: number,
}

local function hump(x, z, w, d, h, sx, sz): Hump
	return { x = x, z = z, w = w, d = d, h = h, sx = sx, sz = sz }
end
local function rail(x0, z0, x1, z1, h): Rail
	return { x0 = x0, z0 = z0, x1 = x1, z1 = z1, h = h }
end
local PARKS: { [string]: Park } = {
	playa = {
		name = "Playa",
		humps = { hump(0, 0, 3, 2.6, 1.3, 4, 2.2), hump(-17, 8, 0.5, 3, 0.9, 3, 1.6), hump(17, -8, 0.5, 3, 0.9, 3, 1.6) },
		bowls = { hump(-18, -6.5, 1.2, 1.2, 1.3, 4, 4) },
		rails = { rail(-4, 0, 4, 0, 1.85), rail(-12, -9, 2, -9, 0.6), rail(-2, 10, 12, 10, 0.6), rail(20, 2, 20, 12, 0.6) },
		stars = { { 0, 6.5 }, { -17, 8 }, { 17, -8 }, { -18, -6.5 }, { 24, 14 }, { -5, -13 }, { 8, 14 } },
	},
	oasis = {
		name = "Oasis",
		humps = { hump(-12, 0, 1.4, 7, 1.5, 4, 2.2), hump(12, 0, 1.4, 7, 1.5, 4, 2.2), hump(0, 0, 1.6, 1.6, 0.8, 2.6, 2.6) },
		bowls = { hump(-22.6, 0, 0.8, 4, 1.2, 3.4, 4), hump(22.6, 0, 0.8, 4, 1.2, 3.4, 4) },
		rails = { rail(-12, -7, -12, 7, 2.05), rail(12, -7, 12, 7, 2.05), rail(-7, 11, 7, 11, 0.6), rail(-7, -11, 7, -11, 0.6) },
		stars = { { 0, 0 }, { -12, 11.5 }, { 12, -11.5 }, { -22.6, 0 }, { 22.6, 0 }, { 0, 14 }, { 0, -14 } },
	},
	hielo = {
		name = "Hielo",
		humps = { hump(0, 0, 9, 0.6, 1.1, 3, 3), hump(-20, -6, 1, 1, 1.2, 3, 3), hump(20, 6, 1, 1, 1.2, 3, 3) },
		bowls = { hump(20, -8, 1.2, 1.2, 1.2, 4, 4), hump(-20, 8, 1.2, 1.2, 1.2, 4, 4) },
		rails = { rail(-9, 0, 9, 0, 1.65), rail(-13, 11, 8, 8, 0.6), rail(-8, -8, 13, -11, 0.6) },
		stars = { { -20, -6 }, { 20, 6 }, { 0, 6 }, { 0, -6 }, { -20, 8 }, { 20, -8 }, { 13, 0 } },
	},
}
Rules.PARKS = PARKS

local function round(v: number): number
	return math.floor(v + 0.5)
end
local function smooth(a: number, b: number, v: number): number
	local t = math.max(0, math.min(1, (v - a) / (b - a)))
	return t * t * (3 - 2 * t)
end
local function lump(h: Hump, x: number, z: number): number
	return h.h * smooth(h.w + h.sx, h.w, math.abs(x - h.x)) * smooth(h.d + h.sz, h.d, math.abs(z - h.z))
end
-- Altura del concreto.
local function ground(park: Park, x: number, z: number): number
	local y = 0
	for _, h in park.humps do
		y = math.max(y, lump(h, x, z))
	end
	for _, h in park.bowls do
		y -= lump(h, x, z)
	end
	local edge = math.min(PARK.x - math.abs(x), PARK.z - math.abs(z))
	if edge < PARK.pipe then
		y = math.max(y, PARK.lip * math.min(1, 1 - edge / PARK.pipe) ^ 2)
	end
	return y
end
Rules.ground = ground

Rules.STILL = { 0, 0, 0, 0 } :: Input
Rules.MOST_TIMES = 10
Rules.FLIP_S = 0.42
Rules.FALL_S = 1.2
Rules.HOLD_S = 1.6
Rules.GRAVITY = 14
Rules.SPIN = 5.6
Rules.CROOKED = 1.05
local JUMP = 5.8
-- Cuánto más salta con el súper salto.
local LEAP = 1.55
local STRAIGHTEN = 3.2

-- `place` empieza en 0.
function Rules.newSkater(place: number): Skater
	return {
		x = -20 + place * 8, z = 15.5, y = 0, a = math.pi, v = 0, vy = 0, air = false, turned = 0, trick = 0, back = 0, rail = 0, way = 1, pipe = false,
		fall = 0, held = 0, chain = 0, times = 0, hold = 0, row = 0, tricks = 0, score = 0, best = 0, falls = 0, did = "", halves = 0, seen = "", fast = 0, leap = 0, speed = 1, turn = 1, power = 1,
	}
end

local function lose(s: Skater)
	s.chain, s.times, s.hold, s.row, s.seen = 0, 0, 0, 0, ""
end
-- Guarda los puntos de los trucos seguidos.
local function bank(s: Skater)
	local won = round(s.chain) * s.times
	s.score += won
	s.best = math.max(s.best, won)
	s.tricks += s.row
	lose(s)
end
Rules.bank = bank

-- Un truco más en el combo. Repetirlo vale la mitad, y desde la tercera vez ya no multiplica.
local LETTERS = { tabla = "T", aire = "A" }
local function earn(s: Skater, points: number, did: string)
	local star = did == "estrella"
	local letter = if did == "tubo" then tostring(s.rail) elseif did == "giro" then string.sub("abc", math.min(3, s.halves), math.min(3, s.halves)) else LETTERS[did] or ""
	local before = if star then 0 else select(2, string.gsub(s.seen, letter, ""))
	s.chain += points / 2 ^ before
	s.hold = Rules.HOLD_S
	s.did = did
	if before < 2 then
		s.times = math.min(Rules.MOST_TIMES, s.times + 1)
		if not star then
			s.seen ..= letter
		end
	end
	if not star then
		s.row += 1
	end
end
Rules.earn = earn

local function drop(s: Skater)
	s.fall = Rules.FALL_S
	s.falls += 1
	s.v, s.vy, s.air, s.pipe = 0, 0, false, false
	s.rail, s.trick, s.turned, s.back = 0, 0, 0, 0
	lose(s)
end
Rules.drop = drop
-- Las medias vueltas del salto cuentan, y el cuerpo termina viendo hacia adelante o hacia atrás.
local function straighten(s: Skater): boolean
	local halves = round(s.turned / math.pi)
	if halves % 2 ~= 0 then
		s.back = 1 - s.back
	end
	s.turned = 0
	if halves ~= 0 then
		s.halves = math.abs(halves)
		earn(s, s.halves * 150 * s.power, "giro")
	end
	return halves ~= 0
end
local function leave(s: Skater, vy: number)
	s.vy, s.air, s.pipe, s.turned = vy, true, false, 0
end

-- Dónde queda un punto a lo largo de un tubo: largo, metros recorridos, dirección y qué tan lejos hacia un lado.
local function along(r: Rail, x: number, z: number): (number, number, number, number, number)
	local dx, dz = r.x1 - r.x0, r.z1 - r.z0
	local long = math.sqrt(dx * dx + dz * dz)
	local ux, uz = dx / long, dz / long
	return long, (x - r.x0) * ux + (z - r.z0) * uz, ux, uz, math.abs((x - r.x0) * uz - (z - r.z0) * ux)
end
Rules.along = along
local function within(v: number, most: number): number
	return math.max(-most, math.min(most, v))
end

function Rules.skate(s: Skater, input: Input, park: Park)
	local steer, push, jump, flip = input[1], input[2], input[3], input[4]
	local pressed = jump == 1 and s.held % 2 == 0
	local kick = flip == 1 and s.held < 2
	s.held = jump + flip * 2
	s.fast = math.max(0, s.fast - STEP)
	s.leap = math.max(0, s.leap - STEP)
	local spring = JUMP * s.power * (if s.leap > 0 then LEAP else 1)
	if s.fall > 0 then
		s.fall = math.max(0, s.fall - STEP)
		s.y = ground(park, s.x, s.z)
		return
	end
	local mx, mz = PARK.x - 0.3, PARK.z - 0.3

	if s.rail > 0 then
		local r = park.rails[s.rail]
		local long, t, ux, uz = along(r, s.x, s.z)
		local go = t + s.way * s.v * STEP
		s.chain += 170 * s.power * STEP
		s.hold = Rules.HOLD_S
		s.x = r.x0 + ux * go
		s.z = r.z0 + uz * go
		s.y = r.h
		if pressed or go < 0 or go > long then
			s.rail = 0
			leave(s, if pressed then spring else 1.2)
		end
		return
	end

	if not s.air then
		local max = 11.5 * s.speed * (if s.fast > 0 then 1.4 else 1)
		if push > 0 and s.v < max then
			s.v += (if s.fast > 0 then 18 else 8.5) * (1 - (s.v / max) * 0.6) * STEP
		else
			s.v *= 1 - 0.16 * STEP
		end
		if push < 0 then
			s.v = math.max(0, s.v - 12 * STEP)
		end
		s.a -= steer * 2.7 * s.turn * math.min(1, s.v / 2.5) * STEP
		local fx, fz = math.sin(s.a), math.cos(s.a)
		local rise = (ground(park, s.x + fx * 0.3, s.z + fz * 0.3) - ground(park, s.x - fx * 0.3, s.z - fz * 0.3)) / 0.6
		s.v = math.max(if push > 0 then 1.2 else 0, s.v - 5.5 * rise * STEP)
		-- Sin fuerza para subir, rueda de regreso.
		if s.v == 0 and rise > 0.12 and push == 0 then
			s.a += math.pi
			s.back = 1 - s.back
			s.v = 0.3
		end
		local nx, nz = s.x + fx * s.v * STEP, s.z + fz * s.v * STEP
		local ox, oz = math.abs(nx) > mx, math.abs(nz) > mz
		if ox or oz then
			-- Sobre la orilla: sube y regresa hacia el parque, con el cuerpo viendo hacia donde veía.
			local looks = s.a + s.back * math.pi
			s.a = math.atan2(if ox then -fx else fx, if oz then -fz else fz)
			local off = math.atan2(math.sin(looks - s.a), math.cos(looks - s.a))
			s.back = if math.abs(off) > math.pi / 2 then 1 else 0
			leave(s, math.min(9, 2.4 + s.v * 0.66) * math.sqrt(s.power))
			s.turned = if s.back == 1 then off - math.sign(off) * math.pi else off
			s.pipe = true
			s.v = math.max(3, s.v * 0.6)
			s.x = within(nx, mx)
			s.z = within(nz, mz)
			return
		end
		s.x = nx
		s.z = nz
		local y = ground(park, s.x, s.z)
		local climb = (y - s.y) / STEP
		if pressed then
			leave(s, within(climb, 5) * 0.6 * (if climb > 0 then 1 else 0) + spring)
		elseif s.vy > 2.2 and climb < s.vy - Rules.GRAVITY * STEP then
			-- El piso se aleja más rápido de lo que caería: una loma también es rampa.
			leave(s, math.min(6.5, s.vy))
		else
			s.y = y
			s.vy = climb
			if s.times > 0 then
				s.hold -= STEP
				if s.hold <= 0 then
					bank(s)
				end
			end
			return
		end
	end

	-- En el aire.
	s.vy -= Rules.GRAVITY * STEP
	s.y += s.vy * STEP
	local go = s.v * (if s.pipe then 0.35 else 1) * STEP
	s.x = within(s.x + math.sin(s.a) * go, mx)
	s.z = within(s.z + math.cos(s.a) * go, mz)
	if math.abs(steer) > 0.15 then
		s.turned -= steer * Rules.SPIN * s.turn * STEP
	else
		local off = s.turned - round(s.turned / math.pi) * math.pi
		s.turned -= within(off, STRAIGHTEN * STEP)
	end
	if kick and s.trick <= 0 then
		s.trick = Rules.FLIP_S
	elseif s.trick > 0 then
		s.trick -= STEP
		if s.trick <= 0 then
			s.trick = 0
			earn(s, 200 * s.power, "tabla")
		end
	end
	if s.vy < 0 and s.trick == 0 then
		for i, r in park.rails do
			if math.abs(s.y - r.h) > 0.35 then
				continue
			end
			local long, t, ux, uz, far = along(r, s.x, s.z)
			if far > 1 or t < 0 or t > long then
				continue
			end
			straighten(s)
			s.way = if math.sin(s.a) * ux + math.cos(s.a) * uz >= 0 then 1 else -1
			s.a = math.atan2(ux * s.way, uz * s.way)
			s.v = math.max(6, s.v)
			s.rail = i
			s.air, s.pipe = false, false
			s.vy = 0
			s.y = r.h
			earn(s, 100, "tubo")
			return
		end
	end
	local y = ground(park, s.x, s.z)
	if s.y > y then
		return
	end
	s.y = y
	-- Las patinetas ruedan para los dos lados: las medias vueltas también valen.
	if s.trick > 0.15 or math.abs(s.turned - round(s.turned / math.pi) * math.pi) > Rules.CROOKED then
		drop(s)
		return
	end
	if s.trick > 0 then
		earn(s, 200 * s.power, "tabla")
	end
	if not straighten(s) and s.pipe then
		earn(s, 80, "aire")
	end
	s.vy, s.air, s.pipe, s.trick = 0, false, false, 0
end

return Rules
