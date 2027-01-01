--!strict
-- Las pistas de kartGMO más las rampas de biciGMO y motoGMO.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Road = require(script.Parent.Road)
local World = { LOOKS = Road.LOOKS, DUST = Road.DUST }

local rgb = Color3.fromHex
function World.build(id: string): any
	local world = Road.build(id)
	local track = Rules.trackOf(id)
	local long, half, high = Rules.RAMP.long, Rules.RAMP.wide, Rules.SPEC.ramp
	local angle, slope = math.atan2(high, long), math.sqrt(high * high + long * long)
	for _, ramp in Rules.rampsOf(track) do
		local s = Rules.spot(track, ramp.i, ramp.lat)
		local at = CFrame.new(s.x, 0, s.z) * CFrame.Angles(0, track.a[ramp.i % track.n + 1], 0)
		-- La tabla inclinada, con franjas para verla de lejos.
		local deck = at * CFrame.Angles(-angle, 0, 0)
		local stripes = 7
		for i = 0, stripes - 1 do
			Geo.box(world.folder, half * 2, 0.14, slope / stripes + 0.01, deck * CFrame.new(0, -0.07, (i + 0.5) * slope / stripes), if i % 2 == 0 then rgb("ffb21f") else rgb("23272d"))
		end
		-- El relleno, en escalones que nunca pasan de la tabla.
		for i = 1, 6 do
			local top = high * i / 7 - 0.12
			if top > 0.05 then
				Geo.box(world.folder, half * 2 - 0.1, top, long / 7, at * CFrame.new(0, top / 2, (i + 0.5) * long / 7), rgb("8d5f38"), Enum.Material.WoodPlanks)
			end
		end
		for _, side in { -1, 1 } do
			Geo.box(world.folder, 0.16, 0.2, slope, deck * CFrame.new(side * half, 0.02, slope / 2), rgb("f4f4f0"))
		end
	end
	return world
end

return World
