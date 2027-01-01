--!strict
-- Manejo de biciGMO y motoGMO. Es shared/arcade/ride.ts en Luau: mismos números y mismo orden de operaciones.
-- Las pistas son las de kartGMO, más las rampas. El servidor y cada jugador corren el mismo `ride`.
local Kart = require(script.Parent.Kart)
local Config = require(script.Parent.Config)
local Rules = {}

Rules.STEP, Rules.SEND_EVERY, Rules.SEATS, Rules.COUNTDOWN_MS, Rules.SHOULDER = Kart.STEP, Kart.SEND_EVERY, 6, Kart.COUNTDOWN_MS, Kart.SHOULDER
Rules.trackOf, Rules.spot, Rules.turnTo, Rules.settle, Rules.hypot = Kart.trackOf, Kart.spot, Kart.turnTo, Kart.settle, Kart.hypot
local STEP, GAP = Kart.STEP, 2
local turnTo, settle, spot = Kart.turnTo, Kart.settle, Kart.spot

export type Track = Kart.Track
export type Spec = { max: number, fast: number, rough: number, push: number, turn: number, drain: number, rest: number, draft: number, ramp: number, gravity: number, flip: number }
export type Ride = {
	x: number, z: number, a: number, vx: number, vz: number, at: number, run: number, lat: number, y: number, vy: number, air: boolean, flip: number,
	energy: number, fast: boolean, draft: boolean, fall: number, flips: number, falls: number, speed: number,
}
export type Input = { number } -- dirección, acelerar, frenar (en el aire, pirueta) y correr
Rules.IDLE = { 0, 0, 0, 0 } :: Input
-- Largo de una rampa y la mitad de su ancho.
Rules.RAMP = { long = 7, wide = 3 }
local LONG, WIDE = Rules.RAMP.long, Rules.RAMP.wide

local SPECS: { [string]: Spec } = {
	bici = { max = 16.5, fast = 22, rough = 8, push = 9, turn = 1.75, drain = 0.26, rest = 0.05, draft = 0.17, ramp = 1.5, gravity = 9.5, flip = 0.72 },
	moto = { max = 32, fast = 42, rough = 15, push = 16, turn = 1.7, drain = 0.5, rest = 0.03, draft = 0.09, ramp = 2, gravity = 17, flip = 0.8 },
}
Rules.MACHINE, Rules.LAPS = Config.machine, Config.laps
local spec = SPECS[Config.machine]
Rules.SPEC = spec

local RAMPS: { [string]: { { number } } } = {
	bahia = { { 0.074, 0 }, { 0.312, -2 }, { 0.436, 2 }, { 0.722, 0 } },
	canon = { { 0.04, 0 }, { 0.275, 2 }, { 0.451, 0 }, { 0.719, -2 } },
	fiordo = { { 0.05, 0 }, { 0.271, 2 }, { 0.454, -2 }, { 0.733, 0 } },
}
local built: { [string]: { Kart.Lane } } = {}
function Rules.rampsOf(track: Track): { Kart.Lane }
	local ramps = built[track.id]
	if not ramps then
		ramps = {}
		for _, r in RAMPS[track.id] or {} do
			table.insert(ramps, { i = math.floor(r[1] * track.n + 0.5), lat = r[2] })
		end
		built[track.id] = ramps
	end
	return ramps
end

local function round(v: number): number
	return math.floor(v + 0.5)
end

function Rules.gridRide(track: Track, place: number, speed: number): Ride
	local back = -3 - place * 1.5
	local lat = if place % 2 == 1 then 2.4 else -2.4
	local s = spot(track, back, lat)
	local at = round(back) % track.n
	return {
		x = s.x, z = s.z, a = track.a[at + 1], vx = 0, vz = 0, at = at, run = round(back), lat = lat, y = 0, vy = 0, air = false, flip = 0,
		energy = 0.6, fast = false, draft = false, fall = 0, flips = 0, falls = 0, speed = speed,
	}
end

-- Altura de la rampa bajo un punto de la pista, de 0 a 1.
local function rampAt(track: Track, r: Ride): number
	for _, ramp in Rules.rampsOf(track) do
		local points = (r.at - ramp.i + 2) % track.n - 2
		if points > 5 or math.abs(r.lat - ramp.lat) > WIDE then
			continue
		end
		local i = r.at + 1
		local a = track.a[i]
		local s = points * GAP + (r.x - track.x[i]) * math.sin(a) + (r.z - track.z[i]) * math.cos(a)
		if s > 0 and s < LONG then
			return s / LONG
		end
	end
	return 0
end

-- Un paso. Cambia `r`.
function Rules.ride(r: Ride, input: Input, track: Track)
	local steer, gas, brake, fast = input[1], input[2] == 1, input[3] == 1, input[4] == 1
	local free = r.fall <= 0
	r.fall = math.max(0, r.fall - STEP)
	local fx, fz = math.sin(r.a), math.cos(r.a)
	local ahead = r.vx * fx + r.vz * fz
	local side = r.vx * -fz + r.vz * fx
	-- Hace falta algo de reserva para empezar, para que una vacía no parpadee.
	r.fast = fast and free and not r.air and r.energy > (if r.fast then 0 else 0.08) and ahead > 3
	r.energy = math.max(0, math.min(1, r.energy + (if r.fast then -spec.drain elseif r.draft then spec.draft else spec.rest) * STEP))
	if not r.air then
		local rough = math.abs(r.lat) > track.half
		local max = (if r.fast then spec.fast elseif rough then spec.rough else spec.max) * r.speed * (if r.draft and not rough then 1.05 else 1)
		if not free then
			ahead *= 1 - 2.6 * STEP
		elseif brake then
			ahead = math.max(-3, ahead - spec.push * 2 * STEP)
		elseif r.fast then
			ahead += spec.push * 1.8 * STEP
		elseif gas and ahead < max then
			ahead += spec.push * (1.25 - 0.75 * math.max(0, ahead / max)) * STEP
		elseif not gas then
			ahead *= 1 - 0.5 * STEP
		end
		if ahead > max then
			ahead = math.max(max, ahead - spec.push * 1.6 * STEP)
		end
		side *= math.exp(-9 * STEP)
		-- Entre más rápido va, menos gira.
		local grip = math.min(1, math.max(math.abs(ahead) / 6, if gas or brake then 0.45 else 0)) * (1.12 - 0.3 * math.max(0, ahead / spec.fast))
		if free then
			r.a -= steer * (if ahead < -1 then -1 else 1) * spec.turn * grip * STEP
		end
	elseif free then
		r.a -= steer * 0.35 * STEP
	end
	-- Las flechas de luz empujan un momento.
	if not r.air and free then
		for _, p in track.pads do
			if math.abs((r.at - p.i + 2) % track.n - 2) <= 1 and math.abs(r.lat - p.lat) < 2.4 then
				ahead = math.max(ahead, spec.fast * r.speed)
				break
			end
		end
	end
	r.vx = fx * ahead - fz * side
	r.vz = fz * ahead + fx * side
	r.x += r.vx * STEP
	r.z += r.vz * STEP
	settle(r :: any, track)
	-- Pegado a un muro vuelve solo a la dirección de la pista, pero solo si apunta hacia afuera.
	if free and not r.air and ahead > 0 and math.abs(r.lat) >= track.half + Rules.SHOULDER - 1.05 then
		local off = turnTo(r.a, track.a[r.at + 1])
		if math.abs(off) < 2 and off * r.lat > 0 then
			r.a += math.max(-2 * STEP, math.min(2 * STEP, off))
		end
	end

	local ground = rampAt(track, r) * spec.ramp
	-- Por un lado, la rampa no se sube de golpe.
	if ground - r.y > 0.6 then
		ground = 0
	end
	if not r.air then
		if ground >= r.y - 0.1 then
			r.vy = if ground > 0 then math.max(0, ahead) * (spec.ramp / LONG) else 0
			r.y = ground
		else
			r.air = true
		end
	end
	if r.air then
		r.vy -= spec.gravity * STEP
		r.y += r.vy * STEP
		if brake and free then
			r.flip += ((2 * math.pi) / spec.flip) * STEP
		elseif r.flip > 0 then
			-- Al soltar casi derecho, el cuerpo termina la vuelta solo.
			local off = round(r.flip / (2 * math.pi)) * 2 * math.pi - r.flip
			if math.abs(off) < 1.6 then
				r.flip += math.max(-2.2 * STEP, math.min(2.2 * STEP, off))
			end
		end
		if r.y <= ground then
			local turns = round(r.flip / (2 * math.pi))
			if math.abs(r.flip - turns * 2 * math.pi) > 1 then
				r.fall = 1.2
				r.falls += 1
				r.vx *= 0.45
				r.vz *= 0.45
			else
				r.flips += turns
				r.energy = math.min(1, r.energy + 0.06 + turns * 0.38)
			end
			r.y, r.vy, r.flip, r.air = ground, 0, 0, false
		end
	end
end

return Rules
