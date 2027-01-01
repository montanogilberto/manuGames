--!strict
-- Las cápsulas del piso, la luz de quien trae un poder puesto y el hielo. Solo dibuja: el servidor decide.
local Geo = require(script.Parent.Geo)
local PowerView = {}
PowerView.__index = PowerView

local rgb = Color3.fromHex
local M = Enum.Material
PowerView.POWERS = {
	rayo = { icon = "⚡", name = "Rayo", color = rgb("ffd23c"), shout = "¡Súper velocidad!" },
	hielo = { icon = "❄️", name = "Hielo", color = rgb("6fd6ff"), shout = "¡Congelado!" },
	salto = { icon = "🚀", name = "Súper salto", color = rgb("7dff8a"), shout = "¡Súper salto!" },
} :: { [string]: { icon: string, name: string, color: Color3, shout: string } }
local POWERS = PowerView.POWERS

type Aura = { rig: Geo.Rig, ring: BasePart, ice: BasePart, spark: ParticleEmitter }
type Capsule = { rig: Geo.Rig, x: number, y: number, z: number, color: Color3 }
export type PowerView = typeof(setmetatable({} :: { folder: Instance, auras: { Aura }, capsules: { [number]: Capsule }, clock: number }, PowerView))

function PowerView.new(folder: Instance, seats: number): PowerView
	local auras: { Aura } = {}
	for i = 1, seats do
		local rig = Geo.rig(folder)
		local ring = rig:add("body", Geo.cylinder(rig.model, 0.85, 0.05, CFrame.new(0, 0.05, 0), Color3.new(1, 1, 1), M.Neon))
		local ice = rig:add("body", Geo.box(rig.model, 1.15, 1.95, 1.15, CFrame.new(0, 0.98, 0), rgb("9fe6ff"), M.Glass))
		ring.Transparency, ice.Transparency = 1, 1
		auras[i] = { rig = rig, ring = ring, ice = ice, spark = Geo.puffs(ring, true, Color3.new(1, 1, 1)) }
	end
	return setmetatable({ folder = folder, auras = auras, capsules = {}, clock = 0 }, PowerView)
end

local function capsule(folder: Instance, kind: string, x: number, y: number, z: number): Capsule
	local rig, p = Geo.rig(folder), POWERS[kind]
	local ball = rig:add("ball", Geo.ball(rig.model, 1.45, 1.45, 1.45, CFrame.identity, p.color, M.Neon))
	ball.Transparency = 0.5
	local ring = rig:add("floor", Geo.cylinder(rig.model, 0.85, 0.05, CFrame.new(0, 0.05, 0), p.color, M.Neon))
	ring.Transparency = 0.4
	-- Su dibujo siempre ve hacia la cámara, pegado al frente de la cápsula.
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromScale(3.4, 3.4)
	gui.StudsOffset = Vector3.new(0, 0, 2.3)
	gui.MaxDistance = 220
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextScaled = true
	label.Text = p.icon
	label.Parent = gui
	gui.Parent = ball
	return { rig = rig, x = x, y = y, z = z, color = p.color }
end

-- `at`: dónde se dibuja cada quien ahora. `high`: altura del piso.
function PowerView.frame(self: PowerView, view: any, at: { Vector3 }, dt: number, high: (number, number) -> number)
	self.clock += dt
	local there: { [number]: boolean } = {}
	for _, g in view.gifts do
		there[g.id] = true
		local o = self.capsules[g.id]
		if not o then
			o = capsule(self.folder, g.kind, g.x, high(g.x, g.z), g.z)
			self.capsules[g.id] = o
		end
		o.rig.at.floor = CFrame.new(o.x, o.y, o.z)
		o.rig.at.ball = CFrame.new(o.x, o.y + 1.1 + math.sin(self.clock * 3.5 + g.id) * 0.12, o.z)
		o.rig:flush()
	end
	for id, o in self.capsules do
		if not there[id] then
			Geo.burst(self.folder, o.x, o.y + 1, o.z, o.color, 22)
			o.rig.model:Destroy()
			self.capsules[id] = nil
		end
	end
	for i, a in self.auras do
		local bits = view.on[i]
		local color = if bit32.btest(bits, 1) then POWERS.rayo.color elseif bit32.btest(bits, 8) then POWERS.salto.color else nil
		a.ice.Transparency = if bit32.btest(bits, 4) then 0.45 else 1
		a.ring.Transparency = if color then 0.35 else 1
		a.spark.Rate = if color then 26 else 0
		if color then
			a.ring.Color, a.spark.Color = color, ColorSequence.new(color)
		end
		a.rig.at.body = CFrame.new(at[i])
		a.rig:flush()
	end
end

return PowerView
