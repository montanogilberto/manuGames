--!strict
-- Las arenas de roboGMO: una plataforma sobre el agua, con los obstáculos justo donde los tiene el servidor.
local Shared = game:GetService("ReplicatedStorage"):WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Rules = require(Shared:WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Stage = require(script.Parent.Stage)
local World = {}

local rgb = Color3.fromHex
local M = Enum.Material
local ARENA = Rules.ARENA
type Land = { look: Stage.Look, todos: Color3, floor: Color3, soil: Enum.Material, tile: Color3, paint: Color3, glow: Color3, wall: Color3, post: Color3, stone: Enum.Material, cap: Color3, sea: Color3, hill: { Color3 }, rock: Enum.Material, dust: Color3 }
local function look(card: string, clock: number, latitude: number, brightness: number, ambient: string, air: string, decay: string, density: number, haze: number, tint: string, saturation: number): Stage.Look
	return { card = rgb(card), clock = clock, latitude = latitude, brightness = brightness, ambient = rgb(ambient), air = rgb(air), decay = rgb(decay), density = density, haze = haze, tint = rgb(tint), saturation = saturation }
end
local LANDS: { [string]: Land } = {
	isla = {
		look = look("1f9e8f", 13, 24, 2.5, "8f9aa6", "c7dcec", "6a7f96", 0.2, 0.8, "fffdf6", 0.12), todos = rgb("136b8a"),
		floor = rgb("b9beb9"), soil = M.Concrete, tile = rgb("3f8b98"), paint = rgb("f3f1e6"), glow = rgb("35e0ff"), wall = rgb("d8d6cb"), post = rgb("d0cec4"), stone = M.Concrete, cap = rgb("f2a81f"),
		sea = rgb("1fa3bd"), hill = { rgb("4f8c3e"), rgb("649e49") }, rock = M.Grass, dust = rgb("e4ddc8"),
	},
	ruinas = {
		look = look("d9843b", 14.6, 20, 2.7, "a8978a", "f0cfa4", "a8703c", 0.28, 1.8, "fff1dc", 0.1), todos = rgb("a8452c"),
		floor = rgb("dcb684"), soil = M.Concrete, tile = rgb("bd8b58"), paint = rgb("8f4a2c"), glow = rgb("ffb12e"), wall = rgb("cfa070"), post = rgb("dcb07c"), stone = M.Concrete, cap = rgb("8f4a2c"),
		sea = rgb("2b8c8f"), hill = { rgb("b0683f"), rgb("c98250") }, rock = M.Sandstone, dust = rgb("d9a869"),
	},
	glaciar = {
		look = look("5aa3d8", 10, 48, 1.9, "8496b0", "a9c4e6", "6f8fbd", 0.24, 1, "eef4ff", 0.1), todos = rgb("4a4fa8"),
		floor = rgb("90afcc"), soil = M.Concrete, tile = rgb("56799c"), paint = rgb("f6fbff"), glow = rgb("7ef0ff"), wall = rgb("b4cbe0"), post = rgb("8fc0e6"), stone = M.Ice, cap = rgb("ffffff"),
		sea = rgb("2a5f8f"), hill = { rgb("8ba3c2"), rgb("e4eef8") }, rock = M.Snow, dust = rgb("eef5ff"),
	},
}
World.LOOKS = {} :: { [string]: Stage.Look }
World.GLOW, World.DUST = {} :: { [string]: Color3 }, {} :: { [string]: Color3 }
local arenaOf: { [string]: string } = {}
for _, o in Config.maps do
	local land = LANDS[o.arena]
	local mine = table.clone(land.look)
	if o.mode == "todos" then
		mine.card = land.todos
	end
	World.LOOKS[o.id], World.GLOW[o.id], World.DUST[o.id], arenaOf[o.id] = mine, land.glow, land.dust, o.arena
end

function World.build(id: string): any
	local arena = arenaOf[id]
	local land, posts = LANDS[arena], Rules.ARENAS[arena].posts
	local folder = Instance.new("Folder")
	folder.Name = "Mundo"
	local random = Random.new(#arena * 131)
	local at, tilt = CFrame.new, CFrame.Angles
	local edge = ARENA + 1.1

	-- El mar y la plataforma, con sus columnas.
	local sea = Geo.box(folder, 620, 1, 620, at(0, -2.6, 0), land.sea, M.Glass)
	sea.Reflectance = 0.12
	Geo.box(folder, 620, 1, 620, at(0, -5, 0), land.sea:Lerp(Color3.new(0, 0, 0), 0.35))
	Geo.box(folder, edge * 2, 1.2, edge * 2, at(0, -0.62, 0), land.floor, land.soil)
	Geo.box(folder, edge * 2 + 1, 0.5, edge * 2 + 1, at(0, -1.35, 0), land.wall:Lerp(Color3.new(0, 0, 0), 0.3), land.stone)
	for _, x in { -18, 0, 18 } do
		for _, z in { -edge, edge } do
			Geo.cylinder(folder, 1.2, 4, at(x, -3.2, z), land.wall:Lerp(Color3.new(0, 0, 0), 0.3), land.stone)
		end
	end
	-- Losetas de otro tono y las marcas pintadas.
	for _ = 1, 46 do
		local x, z = math.floor(random:NextNumber(-10, 10)) * 2.1 + 1.05, math.floor(random:NextNumber(-10, 10)) * 2.1 + 1.05
		Geo.box(folder, 2, 0.02, 2, at(x, -0.018, z), land.floor:Lerp(land.tile, 0.45), land.soil)
	end
	local function circle(r: number, wide: number, color: Color3, pieces: number, y: number, material: Enum.Material?)
		for i = 0, pieces - 1 do
			local a = (i + 0.5) / pieces * 2 * math.pi
			Geo.box(folder, wide, 0.03, 2 * math.pi * r / pieces + 0.03 * wide, at(math.cos(a) * r, y, math.sin(a) * r) * tilt(0, -a, 0), color, material)
		end
	end
	local middle = posts[1][3]
	circle(middle + 1.6, 0.35, land.paint, 36, 0.002)
	circle(middle + 2.5, 0.12, land.glow, 36, 0.004, M.Neon)
	circle(17, 0.3, land.paint, 64, 0.002)
	for _, s in { -1, 1 } do
		for i = 0, 21 do
			local color = if i % 2 == 0 then land.cap else rgb("20242b")
			local far = -ARENA + (i + 0.5) * ARENA * 2 / 22
			Geo.box(folder, ARENA * 2 / 22, 0.03, 0.7, at(far, 0.002, s * (ARENA - 0.4)), color)
			Geo.box(folder, 0.7, 0.03, ARENA * 2 / 22, at(s * (ARENA - 0.4), 0.003, far), color)
		end
	end
	-- El pretil, con su línea de luz. El de enfrente es más bajo para no tapar.
	for _, s in { -1, 1 } do
		local high = if s > 0 then 0.6 else 1.1
		Geo.box(folder, edge * 2, high, 0.9, at(0, high / 2, s * (ARENA + 0.55)), land.wall, land.stone)
		Geo.box(folder, edge * 2, 0.08, 0.14, at(0, high + 0.03, s * (ARENA + 0.3)), land.glow, M.Neon)
		Geo.box(folder, 0.9, 0.9, edge * 2, at(s * (ARENA + 0.55), 0.45, 0), land.wall, land.stone)
		Geo.box(folder, 0.14, 0.08, edge * 2, at(s * (ARENA + 0.3), 0.93, 0), land.glow, M.Neon)
		for _, e in { -1, 1 } do
			local corner = at(s * (ARENA + 0.6), 0, e * (ARENA + 0.6))
			Geo.cylinder(folder, 0.9, 1.8, corner * at(0, 0.9, 0), land.wall, land.stone)
			Geo.ball(folder, 0.9, 0.9, 0.9, corner * at(0, 2.1, 0), land.glow, M.Neon).CastShadow = false
		end
	end

	-- Los obstáculos.
	for i, p in posts do
		local x, z, r, high = p[1], p[2], p[3], p[4]
		if arena == "ruinas" then
			-- Columnas: tambores de piedra, algunos rotos.
			local levels = 3
			for k = 0, levels - 1 do
				Geo.cylinder(folder, r * (1 - k * 0.04), high / levels - 0.05, at(x + k * 0.05, high / levels * (k + 0.5), z) * tilt(0, i + k, 0), land.post:Lerp(land.cap, k % 2 * 0.18), land.stone)
			end
			Geo.cylinder(folder, r * 1.08, 0.3, at(x, 0.15, z), land.cap, land.stone)
			Geo.box(folder, r * 1.3, 0.5, r * 1.1, at(x + 0.1, high, z) * tilt(0.14, i, 0.1), land.post, land.stone)
		elseif arena == "glaciar" then
			Geo.cylinder(folder, r, high * 0.35, at(x, high * 0.175, z), land.post, land.stone)
			for k = 0, 5 do
				local a = k / 6 * 2 * math.pi + i
				local tall = high * random:NextNumber(0.75, 1.25)
				Geo.box(folder, r * 0.62, tall, r * 0.62, at(x + math.cos(a) * r * 0.55, tall / 2 - 0.1, z + math.sin(a) * r * 0.55) * tilt(0.12 * math.sin(a), a, -0.12 * math.cos(a)), land.post:Lerp(land.cap, random:NextNumber(0, 0.6)), M.Glacier)
			end
		else
			Geo.cylinder(folder, r, high - 0.3, at(x, (high - 0.3) / 2, z), land.post, land.stone)
			Geo.cylinder(folder, r * 0.86, 0.34, at(x, high - 0.15, z), land.cap)
			Geo.cylinder(folder, r * 0.5, 0.4, at(x, high - 0.1, z), rgb("20242b"))
			Geo.cylinder(folder, r * 1.03, 0.4, at(x, 0.35, z), rgb("20242b"))
		end
		for k = 0, 15 do
			local a = k / 16 * 2 * math.pi
			Geo.box(folder, 0.08, 0.1, 2 * math.pi * r / 16 + 0.05, at(x + math.cos(a) * (r + 0.06), high * 0.55, z + math.sin(a) * (r + 0.06)) * tilt(0, -a, 0), land.glow, M.Neon).CastShadow = false
		end
	end

	-- Islas alrededor, para el viaje de la cámara y los bordes.
	for i = 0, 17 do
		local a = i / 18 * 2 * math.pi + random:NextNumber(-0.1, 0.1)
		local far, size = random:NextNumber(66, 135), random:NextNumber(0, 1)
		local x, z, wide, high = math.sin(a) * far, math.cos(a) * far, 16 + size * 30, 6 + size * 16
		if z > 34 and math.abs(x) < 50 then
			continue
		end
		local color = land.hill[i % 2 + 1]
		if arena == "isla" then
			Geo.ball(folder, wide, high, wide * 0.8, at(x, -2, z), color, land.rock)
			Geo.cylinder(folder, wide * 0.52, 0.5, at(x, -2.1, z), rgb("ead9a8"), M.Sand)
		elseif arena == "ruinas" then
			for level = 0, 2 do
				local w = wide * (1 - level * 0.2)
				Geo.box(folder, w, high / 3, w * 0.8, at(x, high / 3 * (level + 0.5) - 2.4, z) * tilt(0, i + level * 0.1, 0), color:Lerp(rgb("7d4427"), level * 0.15), land.rock)
			end
		else
			Geo.box(folder, wide * 0.6, wide * 0.6, wide * 0.6, at(x, high * 0.4 - wide * 0.3, z) * tilt(0.7, i, 0.6), color, land.rock)
		end
	end
	return { folder = folder, arena = arena, center = Vector3.new(0, 1, 0), wide = 30, move = function() end }
end

return World
