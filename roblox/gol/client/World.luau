--!strict
-- El estadio de golGMO. La cámara ve hacia -Z: ahí está la tribuna grande.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Stage = require(script.Parent.Stage)
local World = {}

local rgb = Color3.fromHex
local M = Enum.Material
local FIELD, TALL = Rules.FIELD, Rules.TALL
local function look(card: string, clock: number, brightness: number, ambient: string, air: string, decay: string, density: number, haze: number, tint: string, saturation: number): Stage.Look
	return { card = rgb(card), clock = clock, latitude = 24, brightness = brightness, ambient = rgb(ambient), air = rgb(air), decay = rgb(decay), density = density, haze = haze, tint = rgb(tint), saturation = saturation }
end
World.LOOKS = {
	noche = look("27407a", 21, 1.6, "9aa6c4", "3a4a70", "1a2440", 0.2, 0.6, "f2f6ff", 0.12),
	tarde = look("d9783b", 15.3, 3, "b09888", "f0c29a", "a8643c", 0.28, 1.8, "fff0dc", 0.12),
	dia = look("2f9e57", 13, 2.7, "8f9aa6", "c7dcec", "6a7f96", 0.22, 0.8, "fffdf6", 0.12),
} :: { [string]: Stage.Look }

function World.build(id: string): any
	local folder = Instance.new("Folder")
	folder.Name = "Mundo"
	local night = id == "noche"
	local random = Random.new(11)
	local X, Z = FIELD.x, FIELD.z
	local at, tilt = CFrame.new, CFrame.Angles
	local white = rgb("f7f9f4")

	-- El suelo de afuera y el pasto a franjas.
	Geo.box(folder, 220, 1, 200, at(0, -0.62, 0), rgb("2c3038"), M.Concrete)
	local strips = 14
	for i = 0, strips - 1 do
		local wide = (X * 2 + 6) / strips
		Geo.box(folder, wide, 0.5, Z * 2 + 5, at(-X - 3 + (i + 0.5) * wide, -0.25, 0), if i % 2 == 0 then rgb("3f8f3c") else rgb("4ba045"), M.Grass)
	end
	-- Las líneas.
	local function mark(x: number, z: number, w: number, d: number)
		Geo.box(folder, w, 0.02, d, at(x, 0.012, z), white)
	end
	for _, s in { -1, 1 } do
		mark(0, s * (Z - 0.05), X * 2, 0.12)
		mark(s * X, 0, 0.12, Z * 2)
		mark(s * (X - 5.5), 0, 0.12, 13)
		for _, e in { -1, 1 } do
			mark(s * (X - 2.75), e * 6.5, 5.5, 0.12)
		end
		Geo.cylinder(folder, 0.14, 0.02, at(s * (X - 4), 0.014, 0), white)
	end
	mark(0, 0, 0.12, Z * 2)
	Geo.cylinder(folder, 0.2, 0.02, at(0, 0.014, 0), white)
	local around = 40
	for i = 0, around - 1 do
		local a = (i + 0.5) / around * 2 * math.pi
		Geo.box(folder, 0.12, 0.02, 2 * math.pi * 3.6 / around + 0.03, at(math.cos(a) * 3.6, 0.013, math.sin(a) * 3.6) * tilt(0, -a, 0), white)
	end

	-- Las porterías, con su red.
	for _, s in { -1, 1 } do
		local x, back = s * X, s * (X + FIELD.deep)
		for _, e in { -1, 1 } do
			local z = e * FIELD.goal
			Geo.cylinder(folder, 0.1, TALL + 0.1, at(x, TALL / 2, z), white)
			Geo.bar(folder, 0.05, Vector3.new(x, TALL, z), Vector3.new(back, TALL * 0.75, z), white)
			Geo.bar(folder, 0.05, Vector3.new(back, 0, z), Vector3.new(back, TALL * 0.75, z), white)
		end
		Geo.bar(folder, 0.1, Vector3.new(x, TALL, -FIELD.goal - 0.1), Vector3.new(x, TALL, FIELD.goal + 0.1), white)
		Geo.bar(folder, 0.05, Vector3.new(back, TALL * 0.75, -FIELD.goal), Vector3.new(back, TALL * 0.75, FIELD.goal), white)
		local function thread(a: Vector3, b: Vector3)
			local p = Geo.bar(folder, 0.018, a, b, white)
			p.CastShadow = false
			p.Transparency = 0.3
		end
		for i = 1, 13 do
			local z = -FIELD.goal + i * FIELD.goal * 2 / 14
			thread(Vector3.new(back, 0, z), Vector3.new(back, TALL * 0.75, z))
			thread(Vector3.new(x, TALL, z), Vector3.new(back, TALL * 0.75, z))
		end
		for i = 1, 4 do
			local y = i * TALL * 0.75 / 5
			thread(Vector3.new(back, y, -FIELD.goal), Vector3.new(back, y, FIELD.goal))
			for _, e in { -1, 1 } do
				thread(Vector3.new(x, y * 1.33, e * FIELD.goal), Vector3.new(back, y, e * FIELD.goal))
			end
		end
	end

	-- Las vallas con anuncios, donde rebota el balón.
	local ADS = { "golGMO", "¡Juega limpio!", "manuGames", "kartGMO", "¡Vamos!", "basketGMO" }
	local PAINT = { rgb("12366b"), rgb("0f7a4a"), rgb("a52a2a"), rgb("6a3fa0") }
	for i = 0, 5 do
		local wide = X * 2 / 6
		Geo.sign(folder, ADS[i + 1], wide - 0.1, 1, at(-X + (i + 0.5) * wide, 0.5, -Z - 0.15), PAINT[i % 4 + 1], white)
	end
	Geo.box(folder, X * 2, 0.5, 0.15, at(0, 0.25, Z + 0.15), PAINT[1])
	for _, s in { -1, 1 } do
		for _, e in { -1, 1 } do
			local deep = Z - FIELD.goal - 0.2
			Geo.box(folder, 0.15, 1, deep, at(s * (X + 0.15), 0.5, e * (FIELD.goal + 0.2 + deep / 2)), PAINT[if s > 0 then 2 else 3])
		end
	end

	-- Las gradas y su gente: una mitad de cada equipo.
	local fans: { { part: BasePart, x: number, y: number, z: number, beat: number, team: number } } = {}
	local function fan(x: number, y: number, z: number)
		local team = if x < 0 then 1 else 2
		local shirt = if random:NextNumber(0, 1) < 0.7 then Geo.TEAMS[team]:Lerp(Color3.new(1, 1, 1), random:NextNumber(0, 0.3)) else Color3.fromHSV(random:NextNumber(0, 1), 0.5, 0.85)
		local body = Geo.ball(folder, 0.62, 0.95, 0.5, at(x, y + 0.5, z), shirt)
		body.CastShadow = false
		Geo.ball(folder, 0.36, 0.4, 0.36, at(x, y + 1.16, z), rgb(({ "d9a47a", "8d5a3a", "f0c7a0", "b97a50" })[math.floor(random:NextNumber(1, 4.99))])).CastShadow = false
		table.insert(fans, { part = body, x = x, y = y + 0.5, z = z, beat = random:NextNumber(0, 6), team = team })
	end
	for row = 0, 7 do
		local y, z = 0.8 + row * 0.85, -Z - 4 - row * 1.25
		Geo.box(folder, X * 2 + 14, y + 0.6, 1.3, at(0, (y - 0.6) / 2, z), if row % 2 == 0 then rgb("59616d") else rgb("6a7380"), M.Concrete)
		for i = 0, 31 do
			if random:NextNumber(0, 1) < 0.8 then
				fan(-X - 5 + i * 1.68 + random:NextNumber(-0.2, 0.2), y, z)
			end
		end
	end
	-- El techo de la tribuna.
	Geo.box(folder, X * 2 + 16, 0.3, 11, at(0, 11.4, -Z - 9.5) * tilt(0.1, 0, 0), rgb("dfe5ec"), M.Metal)
	for i = -3, 3 do
		Geo.cylinder(folder, 0.16, 12, at(i * 8, 5.6, -Z - 14.2), rgb("c3c9d1"), M.Metal)
	end
	for _, s in { -1, 1 } do
		for row = 0, 4 do
			local y, x = 0.8 + row * 0.85, s * (X + 5.5 + row * 1.25)
			Geo.box(folder, 1.3, y + 0.6, Z * 2, at(x, (y - 0.6) / 2, 0), if row % 2 == 0 then rgb("59616d") else rgb("6a7380"), M.Concrete)
			for i = 0, 12 do
				if random:NextNumber(0, 1) < 0.75 then
					fan(x, y, -Z + 1 + i * 1.8)
				end
			end
		end
		-- Las torres de luz.
		for _, e in { -1, 1 } do
			local x, z = s * (X + 10), e * (Z + 7)
			Geo.cylinder(folder, 0.35, 17, at(x, 8.5, z), rgb("9aa3ad"), M.Metal)
			local head = at(x, 17.5, z) * tilt(0, math.atan2(-x, -z), 0) * tilt(0.5, 0, 0)
			Geo.box(folder, 4.6, 2.6, 0.4, head, rgb("3a4049"), M.Metal)
			for i = -1, 1 do
				for j = -1, 0 do
					local lamp = Geo.ball(folder, 1.1, 1.1, 0.5, head * at(i * 1.4, 0.6 + j * 1.2, 0.22), rgb(if night then "fffbe8" else "dfe6ea"), if night then M.Neon else M.Glass)
					lamp.CastShadow = false
				end
			end
		end
	end
	if night then
		-- La luz de las torres llega hasta la cancha con lámparas altas que no se ven.
		for i = -2, 2 do
			for _, e in { -1, 1 } do
				local lamp = Geo.box(folder, 0.1, 0.1, 0.1, at(i * 9.5, 9, e * 6.5), white)
				lamp.Transparency = 1
				local light = Instance.new("PointLight")
				light.Range, light.Brightness, light.Color = 60, 0.9, rgb("fff6df")
				light.Parent = lamp
			end
		end
	end

	-- La gente salta cuando anota su equipo; `World.joy` lo cambia la pantalla.
	local world = { folder = folder, center = Vector3.new(0, 1, 0), wide = 30, joy = { 0, 0 } }
	local clock, next_ = 0, 1
	function world.move(dt: number)
		clock += dt
		-- Se mueve una parte cada vez, para no cargar el teléfono.
		local parts, cfs = {}, {}
		for _ = 1, 40 do
			local f = fans[next_]
			next_ = next_ % #fans + 1
			local joy = world.joy[f.team]
			table.insert(parts, f.part)
			table.insert(cfs, Geo.studs(at(f.x, f.y + math.abs(math.sin(clock * (2 + joy * 5) + f.beat)) * (0.05 + joy * 0.5), f.z)))
		end
		workspace:BulkMoveTo(parts, cfs, Enum.BulkMoveMode.FireCFrameChanged)
	end
	return world
end

return World
