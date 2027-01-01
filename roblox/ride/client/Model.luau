--!strict
-- La bici o la moto con quien la maneja. En su espacio, +Z es adelante y +X la izquierda.
local Config = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Config"))
local Geo = require(script.Parent.Geo)
local Person = require(script.Parent.Person)
local Model = {}
Model.__index = Model

local rgb = Color3.fromHex
local M = Enum.Material
local V = Vector3.new
local MOTO = Config.machine == "moto"
-- Un poco más grandes que de verdad, para que se vean bien de lejos.
local SIZE = 1.15
-- Radio de las ruedas, dónde van, y a qué altura gira el cuerpo en una pirueta.
local R = if MOTO then 0.33 else 0.35
local AXLE = if MOTO then 0.74 else 0.54
local MIDDLE = 0.85
local CRANK, PEDAL = V(0, 0.3, -0.04), 0.17

export type Rider = typeof(setmetatable({} :: {
	rig: Geo.Rig, flames: { BasePart }, smoke: ParticleEmitter, spark: ParticleEmitter, label: TextLabel?,
	roll: number, pedal: number, lean: number, pitch: number, down: number, joy: number, still: number, clock: number,
}, Model))

function Model.new(parent: Instance, seat: number, nick: string?, dust: Color3): Rider
	local rig = Geo.rig(parent)
	local main = Geo.COLORS[(seat - 1) % #Geo.COLORS + 1]
	local deep, white, dark, steel = main:Lerp(Color3.new(0, 0, 0), 0.5), rgb("f4f4f0"), rgb("1d2126"), rgb("c3c9d1")
	local function box(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.box(rig.model, x * SIZE, y * SIZE, z * SIZE, cf.Rotation + cf.Position * SIZE, color, material))
	end
	local function ball(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.ball(rig.model, x * SIZE, y * SIZE, z * SIZE, cf.Rotation + cf.Position * SIZE, color, material))
	end
	local function bar(joint: string, r: number, a: Vector3, b: Vector3, color: Color3, material: Enum.Material?)
		rig:add(joint, Geo.bar(rig.model, r * SIZE, a * SIZE, b * SIZE, color, material))
	end
	local function disc(joint: string, r: number, wide: number, color: Color3, material: Enum.Material?)
		rig:add(joint, Geo.cylinder(rig.model, r * SIZE, wide * SIZE, CFrame.Angles(0, 0, math.pi / 2), color, material))
	end
	local at, tilt = CFrame.new, CFrame.Angles
	for i, joint in { "front", "back" } do
		if MOTO then
			disc(joint, R, if i == 1 then 0.15 else 0.21, rgb("16181b"))
			disc(joint, R * 0.64, 0.22, steel, M.Metal)
			box(joint, 0.235, R * 1.2, 0.07, CFrame.identity, dark)
			box(joint, 0.235, 0.07, R * 1.2, CFrame.identity, dark)
		else
			-- Llanta delgada: un aro de trozos, para que se vea a través de los rayos.
			for k = 0, 15 do
				local a = (k + 0.5) / 16 * 2 * math.pi
				box(joint, 0.055, 0.045, 2 * math.pi * R / 16 + 0.012, tilt(a, 0, 0) * at(0, R - 0.022, 0), dark)
			end
			for k = 0, 3 do
				box(joint, 0.012, R * 1.9, 0.012, tilt(k * math.pi / 4, 0, 0), steel, M.Metal)
			end
			disc(joint, 0.04, 0.1, steel, M.Metal)
		end
	end
	local flames: { BasePart } = {}
	local base: Part
	if MOTO then
		-- Motor, tanque, carenado, asiento, colín y escape.
		base = box("body", 0.3, 0.34, 0.5, at(0, 0.46, 0.02), rgb("3a4049"), M.Metal)
		ball("body", 0.4, 0.34, 0.66, at(0, 0.84, 0.16), main)
		box("body", 0.34, 0.34, 0.62, at(0, 0.62, 0.2) * tilt(0.12, 0, 0), main)
		box("body", 0.36, 0.07, 0.6, at(0, 0.56, 0.22) * tilt(0.12, 0, 0), white)
		ball("body", 0.4, 0.5, 0.5, at(0, 0.84, 0.56), main)
		ball("body", 0.28, 0.28, 0.24, at(0, 1.06, 0.58) * tilt(-0.5, 0, 0), rgb("0b1016"), M.Glass)
		ball("body", 0.26, 0.12, 0.1, at(0, 0.8, 0.79), rgb("fff6d8"), M.Neon)
		box("body", 0.26, 0.09, 0.52, at(0, 0.82, -0.34), dark)
		box("body", 0.24, 0.16, 0.46, at(0, 0.86, -0.72) * tilt(0.25, 0, 0), main)
		box("body", 0.18, 0.06, 0.04, at(0, 0.92, -0.96), rgb("ff3b30"), M.Neon)
		for _, s in { -1, 1 } do
			bar("body", 0.035, V(s * 0.13, 0.5, -0.1), V(s * 0.13, R, -AXLE), steel, M.Metal)
			bar("fork", 0.032, V(s * 0.12, 0.02, 0), V(s * 0.12, 0.62, -0.24), steel, M.Metal)
			bar("fork", 0.022, V(s * 0.1, 0.6, -0.24), V(s * 0.36, 0.64, -0.3), dark)
		end
		bar("body", 0.07, V(-0.2, 0.42, -0.2), V(-0.24, 0.62, -0.86), steel, M.Metal)
		box("fork", 0.17, 0.05, 0.42, at(0, R + 0.06, -0.02), main)
	else
		-- El cuadro de tubos, el asiento y el manubrio curvo.
		local seatTop, head, crank = V(0, 0.84, -0.22), V(0, 0.8, 0.36), CRANK
		base = box("body", 0.09, 0.06, 0.27, at(0, 0.95, -0.25), dark)
		bar("body", 0.03, crank, V(0, 0.94, -0.25), main)
		bar("body", 0.034, crank, V(0, 0.72, 0.38), main)
		bar("body", 0.028, seatTop, head, main)
		bar("body", 0.034, V(0, 0.66, 0.4), V(0, 0.9, 0.34), white)
		for _, s in { -1, 1 } do
			bar("body", 0.014, V(s * 0.05, crank.Y, crank.Z), V(s * 0.05, R, -AXLE), main)
			bar("body", 0.014, seatTop, V(s * 0.05, R, -AXLE), main)
			bar("fork", 0.017, V(s * 0.05, 0, 0), V(s * 0.03, 0.34, -0.14), white)
			bar("fork", 0.016, V(s * 0.19, 0.6, -0.17), V(s * 0.19, 0.58, -0.03), dark)
			bar("fork", 0.016, V(s * 0.19, 0.58, -0.03), V(s * 0.19, 0.47, -0.06), dark)
			bar("crank", 0.014, V(s * 0.08, 0, 0), V(s * 0.08, -s * PEDAL, 0), steel, M.Metal)
			box("crank", 0.09, 0.025, 0.08, at(s * 0.13, -s * PEDAL, 0), dark)
		end
		bar("fork", 0.016, V(-0.19, 0.6, -0.17), V(0.19, 0.6, -0.17), dark)
		disc("crank", 0.09, 0.02, steel, M.Metal)
	end
	Person.dress(rig, seat, { shirt = main, second = white, shorts = if MOTO then deep else dark, sleeves = MOTO, helmet = if MOTO then main else white, gloves = dark }, SIZE)
	-- El turbo de la moto se ve en el escape; el de la bici, en el aire que corta.
	if MOTO then
		local flame = ball("body", 0.16, 0.16, 0.8, at(-0.25, 0.66, -1.26) * tilt(0.28, 0, 0), rgb("ff9a2e"), M.Neon)
		flame.Transparency = 1
		table.insert(flames, flame)
	end
	local tail = box("body", 0.3, 0.05, 0.05, at(0, 0.08, -AXLE), dark)
	tail.Transparency = 1
	local label: TextLabel? = nil
	if nick then
		Geo.nick(base, nick, 1.75)
		label = base:FindFirstChildWhichIsA("TextLabel", true)
	end
	return setmetatable({
		rig = rig, flames = flames, smoke = Geo.puffs(tail, false, dust), spark = Geo.puffs(tail, true, if MOTO then rgb("ff9a2e") else rgb("bfe9ff")), label = label,
		roll = 0, pedal = seat * 1.7, lean = 0, pitch = 0, down = 0, joy = 0, still = 1, clock = seat * 1.3,
	}, Model)
end

export type Doing = { steer: number, speed: number, y: number, flip: number, slope: number, air: boolean, fast: boolean, fall: boolean, rough: boolean, cheer: boolean }
function Model.pose(self: Rider, x: number, z: number, a: number, how: Doing, dt: number)
	self.clock += dt
	local function ease(from: number, to: number, rate: number): number
		return from + (to - from) * (1 - math.exp(-rate * dt))
	end
	local quick = math.clamp(how.speed / (if MOTO then 30 else 16), 0, 1)
	self.lean = ease(self.lean, if how.air then 0 else how.steer * quick * (if MOTO then 0.75 else 0.5), 7)
	self.pitch = ease(self.pitch, if how.air then how.slope * 0.5 else how.slope, 12)
	self.down = ease(self.down, if how.fall then 1 else 0, if how.fall then 12 else 5)
	self.joy = ease(self.joy, if how.cheer and not how.fall then 1 else 0, 5)
	self.still = ease(self.still, if how.speed < 1 and not how.air then 1 else 0, 8)
	self.roll = (self.roll + how.speed * dt / (R * SIZE)) % (2 * math.pi)
	local push = if how.air or how.fall or how.speed < 0.5 then 0 else 3.5 + how.speed * (if how.fast then 0.5 else 0.38)
	self.pedal = (self.pedal + push * dt) % (2 * math.pi)
	local down = self.down
	-- Parado sobre los pedales, la bici se mece de lado a lado.
	local sway = if how.fast and not MOTO then math.sin(self.pedal) * 0.1 else 0
	local shake = if how.rough and how.speed > 4 then math.sin(self.clock * 40) * 0.02 else 0
	local base = CFrame.new(x, how.y + shake, z) * CFrame.Angles(0, a, 0) * CFrame.Angles(0, 0, self.lean * (1 - down))
		* CFrame.new(0, MIDDLE * SIZE, 0) * CFrame.Angles(-how.flip - self.pitch, 0, 0) * CFrame.new(0, -MIDDLE * SIZE, 0)
	local at = self.rig.at
	local bike = base * CFrame.new(-0.3 * down, 0.1 * down, 0) * CFrame.Angles(0, 0, 1.38 * down + sway)
	local turn = -how.steer * (0.4 - 0.3 * quick)
	local front = bike * CFrame.new(0, R * SIZE, AXLE * SIZE) * CFrame.Angles(0, turn, 0)
	at.body, at.fork = bike, front
	at.front = front * CFrame.Angles(self.roll, 0, 0)
	at.back = bike * CFrame.new(0, R * SIZE, -AXLE * SIZE) * CFrame.Angles(self.roll, 0, 0)
	if not MOTO then
		at.crank = bike * CFrame.new(CRANK * SIZE) * CFrame.Angles(self.pedal, 0, 0)
	end

	-- Las manos siguen al manubrio y los pies a los pedales.
	local pose: Person.Pose
	local bars = CFrame.new(0, R, AXLE) * CFrame.Angles(0, turn, 0)
	local joy = self.joy
	if MOTO then
		local tuck = if how.fast then 1.02 else 0.72 - joy * 0.4
		pose = {
			hips = V(0, 0.95 + (if how.air then 0.12 else 0), -0.32), torso = CFrame.Angles(tuck, 0, 0), head = CFrame.Angles(-tuck + 0.15, turn * 0.6, 0),
			feet = { V(0.24, 0.42, -0.24), V(-0.24, 0.42, -0.24) }, hands = { bars * V(0.34, 0.68, -0.3), bars * V(-0.34, 0.68, -0.3) },
		}
	else
		local up = if how.fast or how.air then 0.14 else 0
		local tuck = 0.82 - up * 0.8 - joy * 0.45
		pose = {
			hips = V(0, 1.03 + up, -0.24 + up * 0.8), torso = CFrame.Angles(tuck, 0, 0), head = CFrame.Angles(-tuck + 0.12, turn * 0.6, 0),
			feet = {}, hands = { bars * V(0.19, 0.63, -0.08), bars * V(-0.19, 0.63, -0.08) }, toes = 0.2,
		}
		for i, s in { 1, -1 } do
			-- El pedal izquierdo empieza abajo y el derecho arriba, como las bielas.
			pose.feet[i] = CRANK + V(s * 0.13, -s * PEDAL * math.cos(self.pedal) + 0.08, -s * PEDAL * math.sin(self.pedal) - 0.05)
		end
	end
	if self.still > 0.02 then
		-- Detenido, apoya un pie en el piso.
		pose.feet[1] = pose.feet[1]:Lerp(V(0.36, 0.09, 0.02), self.still)
	end
	if joy > 0.02 then
		local wave = math.sin(self.clock * 9) * 0.1
		pose.hands[1] = pose.hands[1]:Lerp(V(0.5 + wave, 2, 0), joy)
	end
	if down > 0.02 then
		-- Cae sentado, a un lado de la máquina.
		pose = Person.mix(pose, {
			hips = V(0, 0.2, 0), torso = CFrame.Angles(-0.45, 0, 0), head = CFrame.Angles(0.7, 0, 0),
			feet = { V(0.24, 0.12, 0.72), V(-0.24, 0.4, 0.55) }, hands = { V(0.5, 0.1, -0.35), V(-0.5, 0.1, -0.35) }, knees = V(0, 1, 0.2),
		}, down)
	end
	Person.set(self.rig, base * CFrame.new(0.55 * down, 0, 0) * CFrame.Angles(0, 0, sway * 0.4), pose, SIZE)
	self.rig:flush()
	for _, flame in self.flames do
		flame.Transparency = if how.fast then 0.1 + math.random() * 0.3 else 1
	end
	self.smoke.Rate = if how.speed > 4 and not how.air and (how.fall or how.rough) then 30 else 0
	self.spark.Rate = if how.fast then 22 else 0
end

return Model
