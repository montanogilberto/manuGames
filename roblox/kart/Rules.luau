--!strict
-- Pistas y manejo de kartGMO. Es shared/arcade/kart.ts en Luau: mismos números y mismo orden de operaciones.
-- El servidor y cada jugador corren el mismo `drive`. Todo está en metros.
local Rules = {}

Rules.STEP = 1 / 60
Rules.SEND_EVERY = 3
Rules.SEATS = 6
Rules.COUNTDOWN_MS = 4000
local STEP = Rules.STEP
local GAP = 2
local SHOULDER = 5
Rules.SHOULDER = SHOULDER

export type Spot = { x: number, z: number }
export type Lane = { i: number, lat: number }
-- `i` va de 0 a n - 1; las listas de Luau empiezan en 1, así que el punto `i` es x[i + 1].
export type Track = {
	id: string, name: string, land: string, water: boolean, half: number, n: number,
	x: { number }, z: { number }, a: { number }, pads: { Lane }, boxes: { Spot },
}
export type Kart = {
	x: number, z: number, a: number, vx: number, vz: number, at: number, run: number, lat: number,
	boost: number, spin: number, shield: number, slow: number, rush: number, drift: number, item: string, held: boolean, top: number,
}
export type Input = { number } -- dirección, acelerar, frenar o derrapar, usar

type Shape = { name: string, land: string, water: boolean, half: number, points: { { number } }, pads: { { number } }, boxes: { number } }
local SHAPES: { [string]: Shape } = {
	costa = { name = "Costa", land = "costa", water = true, half = 8, points = { { 0, 0 }, { 0, 60 }, { 10, 115 }, { 60, 135 }, { 110, 110 }, { 105, 60 }, { 70, 30 }, { 75, -15 }, { 115, -50 }, { 90, -95 }, { 35, -90 }, { 5, -50 } }, pads = { { 0.09, 0 }, { 0.47, -3 }, { 0.86, 2 } }, boxes = { 0.16, 0.42, 0.66, 0.92 } },
	desierto = { name = "Desierto", land = "desierto", water = false, half = 7.5, points = { { 0, 0 }, { 0, 80 }, { -35, 120 }, { -85, 105 }, { -80, 55 }, { -125, 30 }, { -175, 60 }, { -205, 15 }, { -180, -45 }, { -120, -40 }, { -85, -85 }, { -30, -75 }, { 0, -40 } }, pads = { { 0.07, 0 }, { 0.36, 3 }, { 0.62, -3 }, { 0.9, 0 } }, boxes = { 0.13, 0.33, 0.55, 0.78 } },
	nieve = { name = "Nieve", land = "nieve", water = false, half = 7, points = { { 0, 0 }, { 0, 55 }, { 40, 85 }, { 35, 135 }, { 80, 165 }, { 130, 140 }, { 125, 90 }, { 165, 60 }, { 160, 5 }, { 115, -10 }, { 95, 30 }, { 55, 15 }, { 50, -35 }, { 15, -50 } }, pads = { { 0.06, 0 }, { 0.4, 2 }, { 0.7, -2 } }, boxes = { 0.12, 0.34, 0.52, 0.8 } },
	bahia = { name = "Bahía", land = "costa", water = true, half = 8, points = { { 0, 0 }, { 0, 70 }, { 15, 130 }, { 70, 155 }, { 120, 130 }, { 118, 80 }, { 160, 50 }, { 205, 70 }, { 240, 30 }, { 215, -35 }, { 160, -40 }, { 120, -85 }, { 60, -95 }, { 15, -60 } }, pads = { { 0.2, 2 }, { 0.55, -2 }, { 0.93, 0 } }, boxes = { 0.1, 0.33, 0.6, 0.84 } },
	canon = { name = "Cañón", land = "desierto", water = true, half = 8, points = { { 0, 0 }, { 0, 80 }, { 20, 140 }, { 75, 165 }, { 112, 122 }, { 80, 75 }, { 105, 28 }, { 158, 50 }, { 175, 115 }, { 225, 130 }, { 250, 70 }, { 215, 5 }, { 150, -25 }, { 120, -75 }, { 50, -80 }, { 10, -45 } }, pads = { { 0.12, 0 }, { 0.5, 3 }, { 0.8, -3 } }, boxes = { 0.17, 0.4, 0.58, 0.9 } },
	fiordo = { name = "Fiordo", land = "nieve", water = true, half = 7.5, points = { { 0, 0 }, { 0, 65 }, { 35, 110 }, { 95, 115 }, { 128, 72 }, { 95, 28 }, { 125, -15 }, { 172, 15 }, { 190, 70 }, { 235, 55 }, { 240, -15 }, { 190, -60 }, { 120, -72 }, { 75, -105 }, { 25, -75 } }, pads = { { 0.16, -2 }, { 0.52, 2 } }, boxes = { 0.09, 0.36, 0.64, 0.88 } },
}

-- Como Math.round de JavaScript.
local function round(v: number): number
	return math.floor(v + 0.5)
end
local function hypot(x: number, z: number): number
	return math.sqrt(x * x + z * z)
end
Rules.hypot = hypot
local function turnTo(from: number, to: number): number
	return (to - from + math.pi) % (2 * math.pi) - math.pi
end
Rules.turnTo = turnTo

-- Un lugar de la pista: `lat` metros a la derecha de su centro.
local function spot(track: Track, i: number, lat: number): Spot
	local k = round(i) % track.n + 1
	return { x = track.x[k] - math.cos(track.a[k]) * lat, z = track.z[k] + math.sin(track.a[k]) * lat }
end
Rules.spot = spot

local function build(id: string): Track
	local shape = SHAPES[id]
	local points = shape.points
	local dense: { { number } } = {}
	for i = 1, #points do
		local function at(k: number): { number }
			return points[(i - 1 + k) % #points + 1]
		end
		local p0, p1, p2, p3 = at(-1), at(0), at(1), at(2)
		for s = 0, 59 do
			local t = s / 60
			local function mix(k: number): number
				return 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t)
			end
			table.insert(dense, { mix(1), mix(2) })
		end
	end
	-- La misma distancia entre cada dos puntos.
	local lengths: { number } = {}
	local total = 0
	for i, p in dense do
		local q = dense[i % #dense + 1]
		lengths[i] = hypot(q[1] - p[1], q[2] - p[2])
		total += lengths[i]
	end
	local n = round(total / GAP)
	local x: { number }, z: { number }, a: { number } = {}, {}, {}
	local k, before = 1, 0
	for i = 0, n - 1 do
		local want = (i * total) / n
		while before + lengths[k] < want do
			before += lengths[k]
			k += 1
		end
		local f = (want - before) / lengths[k]
		local p, q = dense[k], dense[k % #dense + 1]
		table.insert(x, p[1] + (q[1] - p[1]) * f)
		table.insert(z, p[2] + (q[2] - p[2]) * f)
	end
	for i = 0, n - 1 do
		local ahead, back = (i + 1) % n + 1, (i - 1) % n + 1
		a[i + 1] = math.atan2(x[ahead] - x[back], z[ahead] - z[back])
	end
	local track: Track = { id = id, name = shape.name, land = shape.land, water = shape.water, half = shape.half, n = n, x = x, z = z, a = a, pads = {}, boxes = {} }
	for _, pad in shape.pads do
		table.insert(track.pads, { i = round(pad[1] * n), lat = pad[2] })
	end
	for _, f in shape.boxes do
		for _, s in { -0.6, -0.2, 0.2, 0.6 } do
			table.insert(track.boxes, spot(track, round(f * n), s * shape.half))
		end
	end
	return track
end
local built: { [string]: Track } = {}
function Rules.trackOf(id: string): Track
	local track = built[id]
	if not track then
		track = build(id)
		built[id] = track
	end
	return track
end

-- Lo que sale de las cajas (`doble` es lo que queda de un `triple`). A quien va adelante le toca con qué defenderse; a quien va atrás, con qué alcanzar.
Rules.ITEMS = {
	front = { "aguacate", "escudo", "aguacate", "turbo", "escudo" },
	middle = { "turbo", "trompo", "escudo", "pastel", "triple", "globo", "cambio" },
	back = { "triple", "rayo", "super", "pastel", "cambio", "globo", "super" },
}
-- Segundos que dura el escudo, que frena un rayo y que dura la súper velocidad.
local SHIELD = 9
Rules.SLOWED = 1.8
local RUSH = 3.5
-- Segundos que tarda en reventar un globo de agua, y metros que alcanza.
Rules.FUSE = 1.1
Rules.BLAST = 7
Rules.GAP = GAP
Rules.IDLE = { 0, 0, 0, 0 } :: Input

function Rules.gridKart(track: Track, place: number, top: number): Kart
	-- `run` empieza bajo cero: la línea está delante de todos.
	local back = -4 - place * 2
	local lat = if place % 2 == 1 then 3 else -3
	local s = spot(track, back, lat)
	local at = back % track.n
	return { x = s.x, z = s.z, a = track.a[at + 1], vx = 0, vz = 0, at = at, run = back, lat = lat, boost = 0, spin = 0, shield = 0, slow = 0, rush = 0, drift = 0, item = "", held = false, top = top }
end

-- Busca el punto más cercano de la pista, cuenta la distancia y mantiene al kart entre los muros.
local function settle(k: Kart, track: Track)
	local best, near = 0, math.huge
	for d = -5, 5 do
		local i = (k.at + d) % track.n + 1
		local dx, dz = k.x - track.x[i], k.z - track.z[i]
		local far = dx * dx + dz * dz
		if far < near then
			near = far
			best = d
		end
	end
	k.at = (k.at + best) % track.n
	k.run += best
	local i = k.at + 1
	local rx, rz = -math.cos(track.a[i]), math.sin(track.a[i])
	k.lat = (k.x - track.x[i]) * rx + (k.z - track.z[i]) * rz
	local wall = track.half + SHOULDER - 1
	if math.abs(k.lat) > wall then
		local over = k.lat - math.sign(k.lat) * wall
		k.x -= rx * over
		k.z -= rz * over
		k.lat -= over
		local out = k.vx * rx + k.vz * rz
		if out * math.sign(k.lat) > 0 then
			k.vx -= rx * out * 1.3
			k.vz -= rz * out * 1.3
		end
		k.vx *= 0.995
		k.vz *= 0.995
	end
end
Rules.settle = settle

-- Qué tan rápido se pierde la velocidad de lado. Las llantas agarran si resbalan poco; si se les exige más se sueltan, y en lo blando ceden antes.
local function sideGrip(side: number, drifting: boolean, soft: boolean): number
	if drifting then
		return if soft then 1.8 else 2.2
	end
	local t = math.clamp((math.abs(side) - 6.5) / 8, 0, 1)
	local hold = 8 - 3 * t * t * (3 - 2 * t)
	return if soft then hold * 0.62 else hold
end

local MAX = 29
-- Un paso. Cambia `k` y devuelve lo que se lanzó, para que el servidor lo ponga en la pista.
function Rules.drive(k: Kart, input: Input, track: Track): string
	local steer, gas, brake, use = input[1], input[2] == 1, input[3] == 1, input[4] == 1
	local thrown = ""
	local free = k.spin <= 0
	if use and not k.held and k.item ~= "" and free then
		local item = k.item
		k.item = if item == "triple" then "doble" elseif item == "doble" then "turbo" else ""
		if item == "escudo" then
			k.shield = SHIELD
		elseif item == "super" then
			k.rush, k.slow = RUSH, 0
		elseif item == "turbo" or item == "triple" or item == "doble" then
			k.boost = 1.6
		else
			thrown = item
		end
	end
	k.held = use
	k.boost = math.max(0, k.boost - STEP)
	k.spin = math.max(0, k.spin - STEP)
	k.shield = math.max(0, k.shield - STEP)
	k.slow = math.max(0, k.slow - STEP)
	k.rush = math.max(0, k.rush - STEP)

	local fx, fz = math.sin(k.a), math.cos(k.a)
	local ahead = k.vx * fx + k.vz * fz
	local side = k.vx * -fz + k.vz * fx -- a la derecha
	local grass = math.abs(k.lat) > track.half
	local max = (if k.rush > 0 then 47 elseif k.slow > 0 then (if grass then 11 else 17) elseif k.boost > 0 then 41 elseif grass then 13 else MAX) * k.top
	local drifting = free and brake and math.abs(steer) > 0.3 and ahead > 14
	if drifting then
		-- Cambiar de lado empieza de nuevo.
		k.drift = if math.sign(k.drift) == math.sign(steer) then k.drift + math.sign(steer) * STEP else math.sign(steer) * STEP
	else
		if math.abs(k.drift) > 0.7 and free then
			k.boost = math.max(k.boost, if math.abs(k.drift) > 1.5 then 1.1 else 0.6)
		end
		k.drift = 0
	end
	if not free then
		ahead *= 1 - 2.2 * STEP
	elseif brake and not drifting then
		ahead = math.max(-8, ahead - 38 * STEP)
	elseif k.rush > 0 then
		ahead += 60 * STEP
	elseif k.boost > 0 and k.slow <= 0 then
		ahead += 45 * STEP
	elseif gas and ahead < max then
		ahead += (if ahead < 12 then 22 else 13) * STEP
	elseif not gas then
		ahead *= 1 - 0.9 * STEP
	end
	if ahead > max then
		ahead = math.max(max, ahead - 40 * STEP)
	end
	side *= math.exp(-sideGrip(side, drifting, grass) * STEP)

	-- Contra un muro no hay velocidad, pero se debe poder girar y salir.
	local grip = math.min(1, math.max(math.abs(ahead) / 9, if gas or brake then 0.5 else 0))
	if free then
		k.a -= steer * (if ahead < -1 then -1 else 1) * (if drifting then 2.35 elseif k.rush > 0 then 2.2 else 1.75) * grip * STEP
	end
	-- La velocidad guarda su dirección mientras el kart gira: por eso derrapa.
	k.vx = fx * ahead - fz * side
	k.vz = fz * ahead + fx * side
	k.x += k.vx * STEP
	k.z += k.vz * STEP
	settle(k, track)
	-- Pegado a un muro, el kart vuelve solo a la dirección de la pista.
	if free and ahead > 0 and math.abs(k.lat) >= track.half + SHOULDER - 1.05 then
		local off = turnTo(k.a, track.a[k.at + 1])
		if math.abs(off) < 2 then
			k.a += math.max(-2 * STEP, math.min(2 * STEP, off))
		end
	end
	for _, pad in track.pads do
		if math.abs((k.at - pad.i + 2) % track.n - 2) <= 1 and math.abs(k.lat - pad.lat) < 2.4 then
			k.boost = math.max(k.boost, 0.9)
		end
	end
	return thrown
end

return Rules
