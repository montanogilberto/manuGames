--!strict
-- La patineta y quien la monta. En su espacio, +Z es adelante y +X la izquierda; el cuerpo va de lado, viendo a la derecha.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Model = {}
Model.__index = Model

local rgb = Color3.fromHex
local V = Vector3.new
local SKINS = { "d9a47a", "8d5a3a", "f0c7a0", "b97a50", "6b422a", "e6b48c" }
-- Del piso a donde se paran los zapatos, y cada mitad de la pierna y del brazo.
local TOP, LEG, ARM = 0.19, 0.4, 0.29

export type Skater = typeof(setmetatable({} :: {
	rig: Geo.Rig, up: Vector3, is: { [string]: number }, stroke: number, clock: number, dust: ParticleEmitter, spark: ParticleEmitter, label: TextLabel?,
}, Model))

function Model.new(parent: Instance, seat: number, nick: string?, dust: Color3): Skater
	local rig = Geo.rig(parent)
	local main, second = Geo.COLORS[seat], Geo.COLORS[(seat + 1) % 6 + 1]
	local skin, dark, jeans = rgb(SKINS[seat]), rgb("17191d"), rgb("33415c")
	local at, tilt = CFrame.new, CFrame.Angles
	local function box(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3): Part
		return rig:add(joint, Geo.box(rig.model, x, y, z, cf, color))
	end
	local function ball(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3): Part
		return rig:add(joint, Geo.ball(rig.model, x, y, z, cf, color))
	end
	box("board", 0.29, 0.03, 0.74, at(0, 0, 0), dark)
	box("board", 0.29, 0.03, 0.72, at(0, -0.028, 0), second)
	for _, s in { -1, 1 } do
		box("board", 0.27, 0.04, 0.24, at(0, 0.03, s * 0.46) * tilt(-s * 0.35, 0, 0), dark)
		box("board", 0.2, 0.05, 0.05, at(0, -0.075, s * 0.3), rgb("c3c9d1"))
		for _, x in { -0.11, 0.11 } do
			rig:add("board", Geo.cylinder(rig.model, 0.05, 0.05, at(x, -0.12, s * 0.3) * tilt(0, 0, math.pi / 2), rgb("f4f4f0")))
		end
	end
	-- Cada hueso apunta hacia -Z de su articulación.
	for _, side in { "Front", "Rear" } do
		box("thigh" .. side, 0.17, 0.17, LEG + 0.08, CFrame.identity, jeans)
		box("shin" .. side, 0.14, 0.14, LEG + 0.04, CFrame.identity, jeans)
		box("shoe" .. side, 0.3, 0.1, 0.13, CFrame.identity, rgb("f4f4f0"))
		box("upper" .. side, 0.13, 0.13, ARM + 0.05, CFrame.identity, main)
		box("fore" .. side, 0.1, 0.1, ARM + 0.04, CFrame.identity, skin)
		ball("hand" .. side, 0.13, 0.13, 0.13, CFrame.identity, skin)
	end
	-- Torso y cabeza: +Y arriba y -X al frente.
	local chest = box("chest", 0.24, 0.5, 0.4, at(0, 0.24, 0), main)
	box("chest", 0.245, 0.09, 0.41, at(0, 0.26, 0), second)
	box("chest", 0.23, 0.14, 0.34, at(0, -0.03, 0), jeans)
	ball("head", 0.3, 0.33, 0.28, CFrame.identity, skin)
	ball("head", 0.37, 0.27, 0.34, at(0.015, 0.085, 0), second)
	for _, s in { -1, 1 } do
		ball("head", 0.03, 0.05, 0.04, at(-0.145, 0, s * 0.06), rgb("16181c"))
	end
	local foot = box("board", 0.2, 0.02, 0.5, at(0, -0.12, 0), dark)
	foot.Transparency = 1
	local label: TextLabel? = nil
	if nick then
		Geo.nick(chest, nick, 1.1)
		label = chest:FindFirstChildWhichIsA("TextLabel", true)
	end
	return setmetatable({
		rig = rig, up = V(0, 1, 0), is = { crouch = 0.3, push = 0, open = 0.5, tilt = 0, tuck = 0, down = 0, joy = 0 }, stroke = 0, clock = seat,
		dust = Geo.puffs(foot, false, dust), spark = Geo.puffs(foot, true, rgb("ffb347")), label = label,
	}, Model)
end

export type Doing = { steer: number, speed: number, air: boolean, fall: boolean, rail: boolean, push: boolean, part: number, times: number, joy: boolean }

-- La rodilla o el codo: donde se juntan dos huesos de largo `long`, doblados hacia `toward`.
local function joint(a: Vector3, b: Vector3, long: number, toward: Vector3): (Vector3, Vector3)
	local line = b - a
	local far = math.clamp(line.Magnitude, 0.05, long * 1.98)
	local dir = line.Unit
	local side = (toward - dir * toward:Dot(dir)).Unit
	return a + dir * (far / 2) + side * math.sqrt(long * long - far * far / 4), a + dir * far
end
local function smooth(a: number, b: number, v: number): number
	local t = math.clamp((v - a) / (b - a), 0, 1)
	return t * t * (3 - 2 * t)
end

function Model.pose(self: Skater, park: Rules.Park, x: number, y: number, z: number, yaw: number, how: Doing, dt: number)
	self.clock += dt
	local is = self.is
	local function to(key: string, want: number, rate: number)
		is[key] += (want - is[key]) * (1 - math.exp(-rate * dt))
	end
	local pushing = how.push and not how.air and not how.rail and not how.fall and how.speed < 10.8
	self.stroke = if pushing or is.push > 0.05 then (self.stroke + dt * 1.15) % 1 else 0
	to("push", if pushing then 1 else 0, 8)
	to("tuck", if how.air then (if how.part > 0 then 1 else 0.6) else 0, 13)
	to("crouch", if how.rail then 0.6 elseif how.air then 0.35 elseif pushing then 0.25 else 0.4 + math.abs(how.steer) * 0.15, 11)
	to("open", if how.rail then 1.2 elseif how.air then 1 else 0.35 + math.abs(how.steer) * 0.3, 9)
	to("tilt", if how.air or how.fall then 0 else how.steer * math.min(1, how.speed / 7), 9)
	to("joy", if how.joy then 1 else 0, 7)
	is.down = if how.fall then smooth(0, 0.22, how.part) * (1 - smooth(0.66, 0.97, how.part)) else 0

	-- Sigue la inclinación del piso, o se endereza en el aire.
	local e = 0.3
	local slope = if how.air or how.rail then V(0, 1, 0) else V(Rules.ground(park, x - e, z) - Rules.ground(park, x + e, z), 2 * e, Rules.ground(park, x, z - e) - Rules.ground(park, x, z + e)).Unit
	self.up = self.up:Lerp(slope, 1 - math.exp(-(if how.air then 9 else 24) * dt)).Unit
	local ahead = V(math.sin(yaw), 0, math.cos(yaw))
	local left = self.up:Cross(ahead).Unit
	local base = CFrame.fromMatrix(V(x, y, z), left, self.up, left:Cross(self.up)) * CFrame.Angles(0, 0, is.tilt * 0.22)

	local at = self.rig.at
	local flip = if how.fall then 0 else how.part
	local lift = is.tuck * 0.26
	local roll = if how.fall then smooth(0, 0.35, how.part) * (1 - smooth(0.7, 0.92, how.part)) else 0
	at.board = base * CFrame.new(0, TOP - 0.02 + lift - math.sin(flip * math.pi) * 0.1, roll * 1.4) * CFrame.Angles(0, roll * 2.2, flip * math.pi * 2)

	-- Puntos del cuerpo, en el espacio de la patineta.
	local down, push, crouch, joy = is.down, is.push, is.crouch, is.joy
	local stand = TOP + lift + math.sin(flip * math.pi) * 0.1 + 0.05
	local hips = V(0.06 + crouch * 0.16, stand + 0.78 - crouch * 0.42 - is.tuck * 0.12, 0.04 * push):Lerp(V(0, 0.24, -0.5), down)
	local lean = 0.12 + crouch * 0.5
	local torso = CFrame.new(hips) * CFrame.Angles(0, -0.35 * (1 - down), 0) * CFrame.Angles(0, 0, lean * (1 - down) - joy * 0.3) * CFrame.Angles(-down * 0.5, 0, 0)
	at.chest = base * torso
	-- La cabeza ve hacia donde va.
	at.head = base * CFrame.new((torso * CFrame.new(0, 0.68, 0)).Position) * CFrame.Angles(0, math.pi / 2 * (0.75 + 0.25 * push) , 0) * CFrame.Angles(0, 0, 0.05 + down * 0.3)
	local function limb(name: string, a: Vector3, b: Vector3)
		at[name] = base * CFrame.lookAt((a + b) / 2, b, V(0.02, 0.1, 1))
	end
	local toes = V(-1, 0.1, 0.15)
	-- El pie de atrás baja de la patineta, empuja el piso y regresa.
	local t = self.stroke
	local swing = if t < 0.55 then V(-0.27, 0.05, Geo.mix(0.3, -0.7, t / 0.55)) else V(-0.27, 0.05 + math.sin((t - 0.55) / 0.45 * math.pi) * 0.24, Geo.mix(-0.7, 0.3, smooth(0.55, 1, t)))
	for _, side in { "Front", "Rear" } do
		local s = if side == "Front" then 1 else -1
		local foot = V(0, stand, s * 0.29)
		if s < 0 then
			foot = foot:Lerp(swing, push)
		end
		foot = foot:Lerp(V(-0.25 * s, 0.1, 0.25), down)
		local hip = hips + V(0, 0, s * 0.1 * (1 - down)) + V(s * 0.1 * down, 0, 0)
		local knee, ankle = joint(hip, foot, LEG, toes:Lerp(V(0, 1, 0), down))
		limb("thigh" .. side, hip, knee)
		limb("shin" .. side, knee, ankle)
		at["shoe" .. side] = base * CFrame.new(ankle + V(-0.05, -0.02, 0)) * CFrame.Angles(0, if s < 0 then -push * 1.2 else 0, 0)
		local shoulder = (torso * CFrame.new(0, 0.44, s * 0.24)).Position
		local wave = math.sin(self.clock * 6 + s) * (if how.rail then 0.12 else 0.02)
		local reach = V(-0.12, -0.34 + is.open * 0.3 + wave, s * (0.18 + is.open * 0.28)):Lerp(V(-0.05, 0.5, s * 0.2), joy)
		local elbow, hand = joint(shoulder, shoulder + reach, ARM, V(0.6, -0.6, s * 0.3))
		limb("upper" .. side, shoulder, elbow)
		limb("fore" .. side, elbow, hand)
		at["hand" .. side] = base * CFrame.new(hand)
	end
	self.rig:flush()
	self.spark.Rate = if how.rail then 60 elseif how.times >= 3 and not how.fall then 12 + how.times * 3 else 0
	self.dust.Rate = if how.fall and how.part < 0.3 then 40 elseif not how.air and not how.rail and how.speed > 5 and math.abs(how.steer) > 0.55 then 14 else 0
end

return Model
