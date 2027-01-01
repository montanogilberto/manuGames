--!strict
-- Piezas del mundo. Todo se mide en metros, como las reglas; aquí se convierte a studs.
local Geo = {}

Geo.SCALE = 3
local S = Geo.SCALE

-- De metros a studs, con el mismo giro.
local function studs(cf: CFrame): CFrame
	return cf + cf.Position * (S - 1)
end
Geo.studs = studs

local function set(p: BasePart, parent: Instance?, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?)
	p.Anchored = true
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Material = material or Enum.Material.SmoothPlastic
	p.Color = color
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Size = size * S
	p.CFrame = studs(cf)
	p.Parent = parent
end

function Geo.box(parent: Instance?, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
	local p = Instance.new("Part")
	set(p, parent, Vector3.new(x, y, z), cf, color, material)
	return p
end
-- Un cilindro parado: `r` es el radio y `h` lo alto. Los de Roblox están acostados sobre X.
local UPRIGHT = CFrame.Angles(0, 0, math.pi / 2)
function Geo.cylinder(parent: Instance?, r: number, h: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
	local p = Instance.new("Part")
	p.Shape = Enum.PartType.Cylinder
	set(p, parent, Vector3.new(h, r * 2, r * 2), cf * UPRIGHT, color, material)
	return p
end
-- Una bola, que puede ser más larga hacia un lado.
function Geo.ball(parent: Instance?, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
	local p = Instance.new("Part")
	set(p, parent, Vector3.new(x, y, z), cf, color, material)
	local mesh = Instance.new("SpecialMesh")
	mesh.MeshType = Enum.MeshType.Sphere
	mesh.Parent = p
	return p
end
-- Una barra de `a` a `b`.
function Geo.bar(parent: Instance?, r: number, a: Vector3, b: Vector3, color: Color3, material: Enum.Material?): Part
	return Geo.cylinder(parent, r, (b - a).Magnitude, CFrame.lookAt((a + b) / 2, b, Vector3.new(0.01, 1, 0.02)) * CFrame.Angles(math.pi / 2, 0, 0), color, material)
end

-- Letreros. `width` y `height` en metros.
function Geo.sign(parent: Instance?, text: string, width: number, height: number, cf: CFrame, color: Color3, ink: Color3)
	local p = Geo.box(parent, width, height, 0.15, cf, color)
	for _, face in { Enum.NormalId.Front, Enum.NormalId.Back } do
		local gui = Instance.new("SurfaceGui")
		gui.Face = face
		gui.CanvasSize = Vector2.new(100 * width / height, 100)
		local label = Instance.new("TextLabel")
		label.Size = UDim2.fromScale(1, 1)
		label.BackgroundTransparency = 1
		label.Font = Enum.Font.GothamBlack
		label.TextSize = 70
		label.TextColor3 = ink
		label.Text = text
		label.Parent = gui
		gui.Parent = p
	end
end

-- El nombre que flota sobre alguien.
function Geo.nick(part: BasePart, text: string, height: number)
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(180, 24)
	gui.StudsOffsetWorldSpace = Vector3.new(0, height * S, 0)
	gui.MaxDistance = 260
	gui.AlwaysOnTop = false
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Font = Enum.Font.GothamBold
	label.TextSize = 16
	label.TextColor3 = Color3.new(1, 1, 1)
	label.TextStrokeTransparency = 0.4
	label.Text = text
	label.Parent = gui
	gui.Parent = part
end

-- Humo, polvo o chispas que salen de una pieza. Se prende y apaga con `Rate`.
function Geo.puffs(part: BasePart, spark: boolean, color: Color3): ParticleEmitter
	local e = Instance.new("ParticleEmitter")
	e.Texture = if spark then "rbxasset://textures/particles/sparkles_main.dds" else "rbxasset://textures/particles/smoke_main.dds"
	e.Color = ColorSequence.new(color)
	e.Rate = 0
	e.Lifetime = NumberRange.new(0.3, if spark then 0.5 else 0.9)
	e.Speed = NumberRange.new(2, if spark then 14 else 6)
	e.SpreadAngle = Vector2.new(40, 40)
	e.Acceleration = Vector3.new(0, if spark then -30 else 4, 0)
	e.LightEmission = if spark then 1 else 0
	e.Size = if spark then NumberSequence.new(0.5, 0) else NumberSequence.new(1, 5)
	e.Transparency = NumberSequence.new(if spark then 0 else 0.45, 1)
	e.Parent = part
	return e
end

-- Un estallido de chispas en un lugar.
function Geo.burst(parent: Instance, x: number, y: number, z: number, color: Color3, many: number)
	local p = Geo.box(parent, 0.5, 0.5, 0.5, CFrame.new(x, y, z), color)
	p.Transparency = 1
	local e = Geo.puffs(p, true, color)
	e.Speed = NumberRange.new(8, 26)
	e.SpreadAngle = Vector2.new(180, 180)
	e.Lifetime = NumberRange.new(0.4, 0.8)
	e.Size = NumberSequence.new(1.2, 0)
	e:Emit(many)
	task.delay(1, function()
		p:Destroy()
	end)
end

-- Un cuerpo hecho de piezas que siguen a sus articulaciones. Las articulaciones se cambian en `at` y `flush` mueve todo junto.
local Rig = {}
Rig.__index = Rig
export type Rig = typeof(setmetatable({} :: { model: Model, at: { [string]: CFrame }, parts: { BasePart }, joints: { string }, offsets: { CFrame } }, Rig))
function Geo.rig(parent: Instance): Rig
	local model = Instance.new("Model")
	model.Parent = parent
	return setmetatable({ model = model, at = {}, parts = {}, joints = {}, offsets = {} }, Rig)
end
-- La pieza se arma alrededor del origen de su articulación.
function Rig.add<P>(self: Rig, joint: string, part: P & BasePart): P & BasePart
	table.insert(self.parts, part)
	table.insert(self.joints, joint)
	table.insert(self.offsets, part.CFrame)
	return part
end
function Rig.flush(self: Rig)
	local cfs: { CFrame } = {}
	for i, joint in self.joints do
		cfs[i] = studs(self.at[joint]) * self.offsets[i]
	end
	workspace:BulkMoveTo(self.parts, cfs, Enum.BulkMoveMode.FireCFrameChanged)
end

function Geo.mix(a: number, b: number, k: number): number
	return a + (b - a) * k
end
function Geo.turnTo(from: number, to: number): number
	return (to - from + math.pi) % (2 * math.pi) - math.pi
end
function Geo.mixAngle(a: number, b: number, k: number): number
	return a + Geo.turnTo(a, b) * k
end

Geo.COLORS = {
	Color3.fromHex("e63b32"), Color3.fromHex("2f7de1"), Color3.fromHex("f2b81f"),
	Color3.fromHex("20b26b"), Color3.fromHex("9a4fd6"), Color3.fromHex("ff7f2a"),
}
-- Los equipos de los juegos de balón: verde y rojo.
Geo.TEAMS = { Color3.fromHex("12a566"), Color3.fromHex("d93a34") }

return Geo
