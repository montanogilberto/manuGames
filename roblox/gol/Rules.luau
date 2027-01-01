--!strict
-- Cancha y balón de golGMO. Es shared/arcade/gol.ts y ball.ts en Luau: mismos números y mismo orden de operaciones.
-- Todo está en metros, con el centro de la cancha en 0,0. El equipo 0 ataca a la derecha (+X).
local Rules = {}

Rules.STEP = 1 / 60
Rules.SEND_EVERY = 2
Rules.SEATS = 6
Rules.FIELD = { x = 21, z = 12.5, goal = 3.6, deep = 2.2 }
Rules.TALL = 2.4
Rules.PLAYER_R = 0.75
Rules.BALL_R = 0.45

-- El equipo de cada lugar: uno y uno.
function Rules.teamOf(seat: number): number
	return (seat - 1) % 2
end
local function hypot(x: number, z: number): number
	return math.sqrt(x * x + z * z)
end
Rules.hypot = hypot
function Rules.turn(from: number, to: number): number
	local d = math.fmod(to - from, 2 * math.pi)
	return if d > math.pi then d - 2 * math.pi elseif d < -math.pi then d + 2 * math.pi else d
end

export type Ball = { x: number, y: number, z: number, vx: number, vy: number, vz: number, wx: number, wy: number, wz: number }
local GRAVITY, AIR, GRASS, ROLLING = 18, 0.2, 0.9, 0.35
local CURVE, LIFT = 0.012, 0.004
local BOUNCE, HARD = 0.58, 0.42
local GRIP, SLICK = 0.3, 0.2

function Rules.newBall(): Ball
	return { x = 0, y = Rules.BALL_R, z = 0, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0 }
end
function Rules.spinning(b: Ball): number
	return math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz)
end
-- El giro de un balón que rueda a la velocidad que lleva.
function Rules.rollOn(b: Ball, r: number)
	b.wx = b.vz / r
	b.wz = -b.vx / r
	b.wy = 0
end

-- Donde se tocan, la superficie arrastra al balón: el giro se vuelve velocidad y la velocidad giro.
local function rub(b: Ball, r: number, nx: number, ny: number, nz: number, push: number, grip: number)
	local sx = b.vx - r * (b.wy * nz - b.wz * ny)
	local sy = b.vy - r * (b.wz * nx - b.wx * nz)
	local sz = b.vz - r * (b.wx * ny - b.wy * nx)
	local into = sx * nx + sy * ny + sz * nz
	local tx, ty, tz = sx - into * nx, sy - into * ny, sz - into * nz
	local slide = math.sqrt(tx * tx + ty * ty + tz * tz)
	if slide < 1e-6 then
		return
	end
	local k = -math.min(0.4, (grip * push) / slide)
	local jx, jy, jz = tx * k, ty * k, tz * k
	b.vx += jx
	b.vy += jy
	b.vz += jz
	local turn = -1.5 / r
	b.wx += turn * (ny * jz - nz * jy)
	b.wy += turn * (nz * jx - nx * jz)
	b.wz += turn * (nx * jy - ny * jx)
end
-- Pega contra algo quieto que mira hacia (nx, ny, nz).
local function strike(b: Ball, r: number, nx: number, ny: number, nz: number, keep: number, grip: number?): number
	local into = -(b.vx * nx + b.vy * ny + b.vz * nz)
	if into <= 0 then
		return 0
	end
	local push = into * (1 + keep)
	b.vx += nx * push
	b.vy += ny * push
	b.vz += nz * push
	rub(b, r, nx, ny, nz, push, grip or SLICK)
	return into
end
Rules.strike = strike

function Rules.fly(b: Ball, r: number, dt: number): number
	local low = b.y <= r + 0.05 and math.abs(b.vy) < 1
	if not low then
		-- El giro arrastra aire hacia un lado y el balón se va al otro.
		local ax, ay, az = CURVE * b.wy * b.vz - LIFT * b.wz * b.vy, LIFT * (b.wz * b.vx - b.wx * b.vz), LIFT * b.wx * b.vy - CURVE * b.wy * b.vx
		b.vx += ax * dt
		b.vy += ay * dt
		b.vz += az * dt
	end
	b.x += b.vx * dt
	b.z += b.vz * dt
	b.vy -= GRAVITY * dt
	b.y += b.vy * dt
	local hit = 0
	if b.y < r then
		b.y = r
		if b.vy < -2 then
			hit = strike(b, r, 0, 1, 0, HARD + (BOUNCE - HARD) / (1 - b.vy * 0.12), GRIP)
		else
			b.vy = 0
			rub(b, r, 0, 1, 0, GRAVITY * dt, GRIP)
		end
	end
	local slow = math.exp(-(if low then GRASS else AIR) * dt)
	if low then
		local speed = math.sqrt(b.vx * b.vx + b.vz * b.vz)
		slow *= if speed > ROLLING * dt then 1 - (ROLLING * dt) / speed else 0
	end
	b.vx *= slow
	b.vz *= slow
	local spin = if low then slow else math.exp(-0.25 * dt)
	b.wx *= spin
	b.wz *= spin
	b.wy *= if low then math.exp(-2.5 * dt) else spin
	return hit
end

-- Un poste parado en (px, pz) y un travesaño acostado sobre Z en (px, py).
function Rules.post(b: Ball, r: number, px: number, pz: number, thick: number): number
	local dx, dz = b.x - px, b.z - pz
	local far = math.sqrt(dx * dx + dz * dz)
	if far >= r + thick or far < 1e-6 then
		return 0
	end
	local nx, nz = dx / far, dz / far
	b.x = px + nx * (r + thick)
	b.z = pz + nz * (r + thick)
	return strike(b, r, nx, 0, nz, 0.7)
end
function Rules.bar(b: Ball, r: number, px: number, py: number, thick: number): number
	local dx, dy = b.x - px, b.y - py
	local far = math.sqrt(dx * dx + dy * dy)
	if far >= r + thick or far < 1e-6 then
		return 0
	end
	local nx, ny = dx / far, dy / far
	b.x = px + nx * (r + thick)
	b.y = py + ny * (r + thick)
	return strike(b, r, nx, ny, 0, 0.7)
end
-- La red, ya estirada `deep` metros, lo frena con suavidad.
function Rules.net(b: Ball, nx: number, nz: number, deep: number, dt: number)
	if deep <= 0 then
		return
	end
	local out = b.vx * nx + b.vz * nz
	local pull = (deep * 420 + math.max(0, -out) * 8) * dt
	local push = math.max(0, math.min(pull, if out < 0 then 0.6 - out else 1.2 - out))
	b.vx += nx * push
	b.vz += nz * push
	local rubbed = math.exp(-6 * dt)
	b.vy *= rubbed
	b.wx *= rubbed
	b.wy *= rubbed
	b.wz *= rubbed
	if nx ~= 0 then
		b.vz *= rubbed
	else
		b.vx *= rubbed
	end
end
-- Gira un tiro para que, con su curva, pase por donde se apuntó.
function Rules.aim(b: Ball, r: number, far: number, dt: number)
	local trial = table.clone(b)
	local x, z = b.x, b.z
	local n = 0
	while n < 90 and (trial.x - x) * (trial.x - x) + (trial.z - z) * (trial.z - z) < far * far do
		Rules.fly(trial, r, dt)
		n += 1
	end
	local off = math.atan2(trial.x - x, trial.z - z) - math.atan2(b.vx, b.vz)
	local c, s = math.cos(off), math.sin(off)
	b.vx, b.vz = b.vx * c - b.vz * s, b.vz * c + b.vx * s
end

return Rules
