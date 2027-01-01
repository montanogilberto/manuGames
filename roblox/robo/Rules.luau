--!strict
-- La arena de roboGMO. Es shared/arcade/robots.ts en Luau: mismos números y mismo orden de operaciones.
-- El servidor y cada jugador corren el mismo `walk`; lo demás lo decide el servidor.
local Rules = {}

Rules.STEP, Rules.SEND_EVERY, Rules.SEATS, Rules.START_MS = 1 / 60, 3, 4, 4000
-- Mitad de cada lado de la arena.
Rules.ARENA, Rules.ROBOT_R, Rules.LIFE = 23, 0.95, 100
-- Metros que alcanza el pulso y segundos que tarda en cargarse.
Rules.PULSE, Rules.CHARGE = 8, 16
Rules.FIRE_REST = 0.17
-- Metros por segundo de un tiro, sus segundos y a qué altura vuela (solo para verse).
Rules.BOLT = { v = 34, life = 0.95, high = 1.25, r = 0.25 }
Rules.FOE_BOLT = 14
-- Todos contra todos: a cuántos hay que derribar y lo más que dura.
Rules.GOAL, Rules.TODOS_MS = 10, 150_000
-- Metros que alcanza el pisotón del coloso desde su centro.
Rules.STOMP = 7.5
local STEP, ARENA = Rules.STEP, Rules.ARENA

-- Obstáculos redondos: x, z, radio y altura.
Rules.ARENAS = {
	isla = { name = "Isla", land = "costa", posts = { { 0, 0, 2.6, 3 }, { -12, -9, 1.6, 2.4 }, { 12, 9, 1.6, 2.4 }, { -12, 10, 1.6, 2.4 }, { 12, -10, 1.6, 2.4 } } },
	ruinas = {
		name = "Ruinas", land = "desierto",
		posts = {
			{ 0, 0, 2, 3.4 }, { -8, 0, 1.3, 2.6 }, { 8, 0, 1.3, 2.6 }, { 0, -9, 1.3, 2.6 }, { 0, 9, 1.3, 2.6 },
			{ -15, -13, 1.8, 2.2 }, { 15, 13, 1.8, 2.2 }, { 15, -13, 1.8, 2.2 }, { -15, 13, 1.8, 2.2 },
		},
	},
	glaciar = { name = "Glaciar", land = "nieve", posts = { { 0, 0, 3.2, 3 }, { -14, 0, 2.2, 2.6 }, { 14, 0, 2.2, 2.6 }, { 0, -15, 1.8, 2.4 }, { 0, 15, 1.8, 2.4 } } },
} :: { [string]: { name: string, land: string, posts: { { number } } } }

-- 1 corredor, 2 tirador y 3 coloso: radio, vida y metros por segundo.
Rules.FOES = { { r = 0.85, life = 30, speed = 5.8 }, { r = 1, life = 50, speed = 3.4 }, { r = 2.6, life = 2800, speed = 2.4 } }

export type Robot = {
	x: number, z: number, a: number, vx: number, vz: number,
	-- Segundos que quedan de esquivar, y hasta poder otra vez; hacia dónde.
	dash: number, rest: number, dx: number, dz: number,
	-- Hasta el siguiente tiro; carga del pulso, de 0 a 1; segundos para levantarse.
	cool: number, charge: number, down: number,
	speed: number, turn: number, power: number,
}
export type Input = { number } -- movimiento x y z, hacia dónde apunta, y botones: 1 dispara, 2 esquiva, 4 pulso
type Spot = { x: number, z: number }

local function hypot(x: number, z: number): number
	return math.sqrt(x * x + z * z)
end
Rules.hypot = hypot
function Rules.turnTo(from: number, to: number): number
	local d = math.fmod(to - from, 2 * math.pi)
	return if d > math.pi then d - 2 * math.pi elseif d < -math.pi then d + 2 * math.pi else d
end

-- `place` empieza en 0; `far` son los metros al centro.
function Rules.newRobot(place: number, power: number, far: number): Robot
	local a = place / 4 * math.pi * 2 + 0.785
	return { x = math.sin(a) * far, z = math.cos(a) * far, a = a, vx = 0, vz = 0, dash = 0, rest = 0, dx = 0, dz = 0, cool = 0, charge = 0.4, down = 0, speed = 1, turn = 1, power = power }
end
-- Mantiene algo redondo fuera de los muros y los obstáculos. true = tocó uno.
function Rules.keepIn(o: Spot, r: number, arena: string): boolean
	local hit = false
	local most = ARENA - r
	if math.abs(o.x) > most then
		o.x, hit = math.sign(o.x) * most, true
	end
	if math.abs(o.z) > most then
		o.z, hit = math.sign(o.z) * most, true
	end
	for _, p in Rules.ARENAS[arena].posts do
		local dx, dz = o.x - p[1], o.z - p[2]
		local far = hypot(dx, dz)
		if far >= p[3] + r then
			continue
		end
		local k = (p[3] + r) / (if far == 0 then 1 else far)
		o.x = p[1] + (if far == 0 then 1 else dx) * k
		o.z = p[2] + dz * k
		hit = true
	end
	return hit
end

-- Un paso. Regresa lo que hizo, con los números de los botones.
function Rules.walk(r: Robot, input: Input, arena: string): number
	local mx, mz, a, buttons = input[1], input[2], input[3], input[4]
	r.dash = math.max(0, r.dash - STEP)
	r.rest = math.max(0, r.rest - STEP * r.turn)
	r.cool = math.max(0, r.cool - STEP)
	if r.down > 0 then
		r.vx, r.vz = 0, 0
		return 0
	end
	r.charge = math.min(1, r.charge + STEP / Rules.CHARGE)
	r.a = a
	local did = 0
	local size = hypot(mx, mz)
	if bit32.btest(buttons, 2) and r.rest <= 0 then
		r.dash, r.rest = 0.2, 2
		r.dx = if size > 0.2 then mx / size else math.sin(a)
		r.dz = if size > 0.2 then mz / size else math.cos(a)
		did += 2
	end
	if bit32.btest(buttons, 1) and r.cool <= 0 and r.dash <= 0 then
		r.cool = Rules.FIRE_REST
		did += 1
	end
	if bit32.btest(buttons, 4) and r.charge >= 1 then
		r.charge = 0
		did += 4
	end
	local k = 1 - math.exp(-12 * STEP)
	if r.dash > 0 then
		r.vx, r.vz = r.dx * 25, r.dz * 25
	else
		local top = (7.6 * r.speed) / math.max(1, size)
		r.vx += (mx * top - r.vx) * k
		r.vz += (mz * top - r.vz) * k
	end
	r.x += r.vx * STEP
	r.z += r.vz * STEP
	Rules.keepIn(r :: any, Rules.ROBOT_R, arena)
	return did
end
-- Nada sólido entre dos puntos, para algo de `r` de ancho.
function Rules.clear(ax: number, az: number, bx: number, bz: number, arena: string, r: number): boolean
	local dx, dz = bx - ax, bz - az
	local long = dx * dx + dz * dz
	if long == 0 then
		long = 1
	end
	for _, p in Rules.ARENAS[arena].posts do
		local t = math.max(0, math.min(1, ((p[1] - ax) * dx + (p[2] - az) * dz) / long))
		if hypot(ax + dx * t - p[1], az + dz * t - p[2]) < p[3] + r then
			return false
		end
	end
	return true
end
-- Hacia dónde apuntar para que un tiro alcance a algo que se mueve.
function Rules.lead(x: number, z: number, tx: number, tz: number, vx: number, vz: number, speed: number): number
	local t = math.min(0.9, hypot(tx - x, tz - z) / speed)
	return math.atan2(tx + vx * t - x, tz + vz * t - z)
end

return Rules
