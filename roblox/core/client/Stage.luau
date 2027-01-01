--!strict
-- Luz, aire y cámara.
local Lighting = game:GetService("Lighting")
local Geo = require(script.Parent.Geo)

local Stage = {}

export type Look = {
	clock: number, latitude: number, brightness: number, ambient: Color3, air: Color3, decay: Color3, density: number, haze: number,
	tint: Color3, saturation: number, card: Color3,
}

local atmosphere = Instance.new("Atmosphere")
local grade = Instance.new("ColorCorrectionEffect")
local rays = Instance.new("SunRaysEffect")
local bloom = Instance.new("BloomEffect")
rays.Intensity = 0.06
bloom.Intensity, bloom.Size, bloom.Threshold = 0.5, 24, 1.6
for _, effect in { atmosphere, grade, rays, bloom } :: { Instance } do
	effect.Parent = Lighting
end

function Stage.apply(look: Look)
	Lighting.ClockTime = look.clock
	Lighting.GeographicLatitude = look.latitude
	Lighting.Brightness = look.brightness
	Lighting.Ambient = look.ambient
	Lighting.OutdoorAmbient = look.ambient
	Lighting.GlobalShadows = true
	atmosphere.Color, atmosphere.Decay, atmosphere.Density, atmosphere.Haze = look.air, look.decay, look.density, look.haze
	grade.TintColor, grade.Saturation = look.tint, look.saturation
end

-- En metros.
function Stage.camera(from: Vector3, to: Vector3, fov: number)
	local camera = workspace.CurrentCamera :: Camera
	camera.CameraType = Enum.CameraType.Scriptable
	camera.FieldOfView = fov
	camera.CFrame = CFrame.lookAt(from * Geo.SCALE, to * Geo.SCALE)
	camera.Focus = CFrame.new(to * Geo.SCALE)
end

return Stage
