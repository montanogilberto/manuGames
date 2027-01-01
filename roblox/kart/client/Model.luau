--!strict
-- El kart y su piloto. En su espacio, +Z es adelante y +X la izquierda.
local Geo = require(script.Parent.Geo)
local Model = {}
Model.__index = Model

local rgb = Color3.fromHex
local M = Enum.Material
local RAINBOW = { rgb("ff4d6d"), rgb("ffb02e"), rgb("ffe14d"), rgb("4ddf7a"), rgb("38a8ff"), rgb("b06bff") }
local WHEELS = { { 0.88, 1, true }, { -0.88, 1, true }, { 0.9, -0.95, false }, { -0.9, -0.95, false } }

export type Kart = typeof(setmetatable({} :: {
	rig: Geo.Rig, flames: { BasePart }, smoke: ParticleEmitter, spark: ParticleEmitter, bubble: BasePart, zap: ParticleEmitter, hue: number, roll: number, lean: number, whirl: number, label: TextLabel?,
}, Model))

function Model.new(parent: Instance, seat: number, nick: string?, dust: Color3): Kart
	local rig = Geo.rig(parent)
	local main = Geo.COLORS[seat]
	local deep = main:Lerp(Color3.new(0, 0, 0), 0.5)
	local white, dark, steel = rgb("f4f4f0"), rgb("23272d"), rgb("c3c9d1")
	local function box(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.box(rig.model, x, y, z, cf, color, material))
	end
	local function ball(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.ball(rig.model, x, y, z, cf, color, material))
	end
	local at, tilt = CFrame.new, CFrame.Angles
	local floor = box("body", 1.34, 0.12, 2.75, at(0, 0.27, 0.05), dark)
	-- Trompa, franja y lados.
	box("body", 0.86, 0.26, 1.2, at(0, 0.48, 1.12) * tilt(0.14, 0, 0), main)
	box("body", 0.2, 0.27, 1.22, at(0, 0.49, 1.12) * tilt(0.14, 0, 0), white)
	ball("body", 0.9, 0.3, 0.6, at(0, 0.41, 1.66), main)
	for _, s in { -1, 1 } do
		box("body", 0.38, 0.34, 1.15, at(s * 0.68, 0.45, 0.05), main)
		box("body", 0.39, 0.1, 1.16, at(s * 0.68, 0.29, 0.05), deep)
		box("body", 0.07, 0.7, 0.07, at(s * 0.5, 1.06, -1.4), steel, M.Metal)
		box("body", 0.05, 0.32, 0.54, at(s * 0.87, 1.45, -1.44), deep)
		rig:add("body", Geo.cylinder(rig.model, 0.1, 0.5, at(s * 0.32, 0.68, -1.6) * tilt(math.pi / 2, 0, 0), steel, M.Metal))
		-- Brazos hacia el volante.
		rig:add("body", Geo.bar(rig.model, 0.085, Vector3.new(s * 0.33, 1.28, -0.34), Vector3.new(s * 0.2, 1.02, 0.36), deep))
		box("body", 0.22, 0.24, 0.86, at(s * 0.17, 0.52, 0.4), rgb("2a3038"))
	end
	-- Alerón, motor, asiento, volante.
	box("body", 1.72, 0.07, 0.44, at(0, 1.45, -1.44) * tilt(-0.16, 0, 0), main)
	box("body", 0.22, 0.08, 0.45, at(0, 1.455, -1.44) * tilt(-0.16, 0, 0), white)
	box("body", 0.52, 0.5, 0.62, at(0, 0.62, -1.12), rgb("3a4049"), M.Metal)
	box("body", 0.64, 0.86, 0.17, at(0, 0.88, -0.7) * tilt(-0.2, 0, 0), rgb("1b1e23"))
	rig:add("body", Geo.cylinder(rig.model, 0.2, 0.05, at(0, 1.02, 0.42) * tilt(-0.95, 0, 0), rgb("101215")))
	rig:add("body", Geo.bar(rig.model, 0.05, Vector3.new(-0.9, 0.42, -0.95), Vector3.new(0.9, 0.42, -0.95), steel, M.Metal))
	rig:add("body", Geo.bar(rig.model, 0.05, Vector3.new(-0.88, 0.42, 1), Vector3.new(0.88, 0.42, 1), steel, M.Metal))
	-- El piloto.
	ball("driver", 0.68, 0.98, 0.46, at(0, 1, -0.38), deep)
	ball("driver", 0.72, 0.72, 0.72, at(0, 1.72, -0.24), main)
	ball("driver", 0.6, 0.3, 0.3, at(0, 1.72, 0.03), rgb("0b1016"), M.Glass)
	box("driver", 0.13, 0.08, 0.5, at(0, 2.05, -0.26), white)
	for i, w in WHEELS do
		local wide = if w[3] then 0.34 else 0.5
		local joint = "wheel" .. i
		rig:add(joint, Geo.cylinder(rig.model, 0.435, wide, tilt(0, 0, math.pi / 2), rgb("16181b")))
		rig:add(joint, Geo.cylinder(rig.model, 0.26, wide + 0.03, tilt(0, 0, math.pi / 2), steel, M.Metal))
		-- Una marca en el rin, para que se vea que gira.
		box(joint, wide + 0.05, 0.42, 0.09, CFrame.identity, dark)
	end
	local flames: { BasePart } = {}
	for _, s in { -1, 1 } do
		local flame = ball("body", 0.26, 0.26, 1.2, at(s * 0.32, 0.69, -2.3), rgb("ff9a2e"), M.Neon)
		flame.Transparency = 1
		table.insert(flames, flame)
	end
	-- Humo y chispas salen de atrás, a la altura del piso.
	local tail = box("body", 1.6, 0.1, 0.1, at(0, 0.2, -1), dark)
	tail.Transparency = 1
	-- La burbuja del escudo, y las chispas de quien recibió un rayo.
	local bubble = ball("body", 4.2, 3.6, 4.6, at(0, 0.9, 0), rgb("7fdcff"), M.ForceField)
	bubble.Transparency = 1
	local label: TextLabel? = nil
	if nick then
		Geo.nick(floor, nick, 2.9)
		label = floor:FindFirstChildWhichIsA("TextLabel", true)
	end
	return setmetatable({ rig = rig, flames = flames, smoke = Geo.puffs(tail, false, dust), spark = Geo.puffs(tail, true, rgb("3aa6ff")), bubble = bubble, zap = Geo.puffs(bubble, true, rgb("ffe14d")), hue = 0, roll = 0, lean = 0, whirl = 0, label = label }, Model)
end

export type Doing = { steer: number, speed: number, boost: boolean, spin: boolean, drift: boolean, grass: boolean, charge: number, shield: boolean, slow: boolean, rush: boolean }
function Model.pose(self: Kart, x: number, z: number, a: number, how: Doing, dt: number)
	local ease = 1 - math.exp(-10 * dt)
	self.lean += ((if how.drift then how.steer * 0.13 else how.steer * 0.05) - self.lean) * ease
	self.whirl = if how.spin then self.whirl + dt * 13 else 0
	self.roll = (self.roll + how.speed * dt / 0.435) % (2 * math.pi)
	-- Al derrapar, el kart apunta más hacia adentro de la curva.
	local slide = if how.drift then -how.steer * 0.22 else 0
	local base = CFrame.new(x, 0, z) * CFrame.Angles(0, a + slide + self.whirl, 0)
	local shake = if how.grass and how.speed > 4 then math.sin(self.roll * 3) * 0.035 else 0
	local body = base * CFrame.new(0, shake, 0) * CFrame.Angles(0, 0, self.lean)
	local joints = self.rig.at
	joints.body = body
	joints.driver = body * CFrame.Angles(0, 0, self.lean * 0.8)
	for i, w in WHEELS do
		joints["wheel" .. i] = base * CFrame.new(w[1] :: number, 0.435, w[2] :: number) * CFrame.Angles(0, if w[3] then -how.steer * 0.42 else 0, 0) * CFrame.Angles(self.roll, 0, 0)
	end
	self.rig:flush()
	for _, flame in self.flames do
		flame.Transparency = if how.boost or how.rush then 0.1 + math.random() * 0.3 else 1
	end
	if how.rush or self.hue > 0 then
		-- Con la súper velocidad el fuego es un arcoíris; al terminar vuelve a su color.
		self.hue = if how.rush then self.hue + dt * 12 else 0
		for i, flame in self.flames do
			flame.Color = if how.rush then RAINBOW[(math.floor(self.hue) + i) % #RAINBOW + 1] else rgb("ff9a2e")
		end
	end
	self.bubble.Transparency = if how.shield then 0.35 else 1
	self.zap.Rate = if how.slow then 50 else 0
	self.smoke.Rate = if how.speed > 6 and (how.spin or how.drift or how.grass) then 35 else 0
	-- El color dice cuánto turbo ganó el derrape.
	self.spark.Rate = if how.rush then 90 elseif how.charge > 0.7 then 45 else 0
	self.spark.Color = ColorSequence.new(if how.rush then RAINBOW[math.floor(self.hue) % #RAINBOW + 1] elseif how.charge > 1.5 then rgb("ff7a18") else rgb("3aa6ff"))
end

function Model.trap(parent: Instance, x: number, z: number): Model
	local g = Instance.new("Model")
	Geo.ball(g, 1, 1.35, 1, CFrame.new(x, 0.55, z) * CFrame.Angles(0.35, x, 0), rgb("2f5a2c"))
	Geo.ball(g, 0.86, 1.2, 0.86, CFrame.new(x, 0.62, z) * CFrame.Angles(0.35, x, 0) * CFrame.new(0, 0.05, 0.12), rgb("c9d96a"))
	Geo.ball(g, 0.42, 0.42, 0.42, CFrame.new(x, 0.62, z) * CFrame.Angles(0.35, x, 0) * CFrame.new(0, -0.1, 0.46), rgb("7a4a25"))
	g.Parent = parent
	return g
end
function Model.top(parent: Instance): Geo.Rig
	local rig = Geo.rig(parent)
	rig:add("body", Geo.ball(rig.model, 1.5, 0.7, 1.5, CFrame.new(0, 0.85, 0), rgb("e63b32")))
	rig:add("body", Geo.ball(rig.model, 1.1, 0.75, 1.1, CFrame.new(0, 0.92, 0), rgb("ffd24a")))
	rig:add("body", Geo.ball(rig.model, 0.5, 1, 0.5, CFrame.new(0, 0.5, 0), rgb("8b5a2b"), M.Wood))
	rig:add("body", Geo.cylinder(rig.model, 0.09, 0.6, CFrame.new(0, 1.45, 0), rgb("8b5a2b"), M.Wood))
	rig:add("body", Geo.box(rig.model, 1.6, 0.12, 0.2, CFrame.new(0, 0.87, 0), rgb("ffffff"), M.Neon))
	return rig
end
-- Un pastel de crema que vuela.
function Model.pie(parent: Instance): Geo.Rig
	local rig = Geo.rig(parent)
	rig:add("body", Geo.cylinder(rig.model, 0.85, 0.34, CFrame.new(0, 1.05, 0), rgb("d99a4e")))
	rig:add("body", Geo.ball(rig.model, 1.5, 0.8, 1.5, CFrame.new(0, 1.25, 0), rgb("fff6e6")))
	rig:add("body", Geo.ball(rig.model, 0.4, 0.4, 0.4, CFrame.new(0, 1.7, 0), rgb("e8203a")))
	rig:add("body", Geo.ball(rig.model, 0.3, 0.3, 0.3, CFrame.new(0.45, 1.5, 0), rgb("ffffff")))
	return rig
end
-- Un globo de agua, y el círculo donde va a caer.
function Model.balloon(parent: Instance, x: number, z: number, reach: number): Geo.Rig
	local rig = Geo.rig(parent)
	rig:add("ball", Geo.ball(rig.model, 1.7, 1.9, 1.7, CFrame.identity, rgb("38a8ff"), M.Glass))
	rig:add("ball", Geo.ball(rig.model, 0.35, 0.3, 0.35, CFrame.new(0, -1, 0), rgb("1f7fd0")))
	local floor = rig:add("floor", Geo.cylinder(rig.model, reach, 0.06, CFrame.identity, rgb("38a8ff"), M.Neon))
	floor.Transparency = 0.65
	rig.at.floor = CFrame.new(x, 0.08, z)
	return rig
end

return Model
