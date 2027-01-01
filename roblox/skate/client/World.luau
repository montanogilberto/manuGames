--!strict
-- Los parques de patinetaGMO: el concreto se arma con losas a partir de la misma altura que usan las reglas.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Stage = require(script.Parent.Stage)
local World = {}

local rgb = Color3.fromHex
local M = Enum.Material
local PARK = Rules.PARK
-- El agua está más alta que el piso del parque y más baja que su terraza.
local LEVEL = 1.3
local DECK = { x = 39, z = 28 }

type Paint = { floor: Color3, bowl: { Color3 }, hump: Color3, pipe: { Color3 }, line: Color3, deck: Color3, wood: Enum.Material, water: Color3, land: Color3, soil: Enum.Material, dust: Color3 }
local PAINTS: { [string]: Paint } = {
	playa = {
		floor = rgb("cfcac0"), bowl = { rgb("2aa0b4"), rgb("1c6fa8"), rgb("f3ecdb") }, hump = rgb("f6a92e"), pipe = { rgb("159aa3"), rgb("f3ecdb"), rgb("ee5a3e") },
		line = rgb("159aa3"), deck = rgb("a87b50"), wood = M.WoodPlanks, water = rgb("1fa3bd"), land = rgb("ecdcae"), soil = M.Sand, dust = rgb("d9cba6"),
	},
	oasis = {
		floor = rgb("d9b98c"), bowl = { rgb("3fb7a5"), rgb("1f8f86"), rgb("f6e3bd") }, hump = rgb("e07a3f"), pipe = { rgb("b5533a"), rgb("f0cf96"), rgb("7a3b6b") },
		line = rgb("b5533a"), deck = rgb("c08a55"), wood = M.WoodPlanks, water = rgb("2a9d96"), land = rgb("dba866"), soil = M.Sand, dust = rgb("d9a869"),
	},
	hielo = {
		floor = rgb("cfe3f2"), bowl = { rgb("7fc1ea"), rgb("4a8fd0"), rgb("ffffff") }, hump = rgb("9ad4f2"), pipe = { rgb("5aa3d8"), rgb("f4faff"), rgb("6a62c9") },
		line = rgb("5aa3d8"), deck = rgb("8a97a8"), wood = M.Slate, water = rgb("2f6f96"), land = rgb("eef5fb"), soil = M.Snow, dust = rgb("eef5ff"),
	},
}
local function look(card: string, clock: number, latitude: number, brightness: number, ambient: string, air: string, decay: string, density: number, haze: number, tint: string, saturation: number): Stage.Look
	return { card = rgb(card), clock = clock, latitude = latitude, brightness = brightness, ambient = rgb(ambient), air = rgb(air), decay = rgb(decay), density = density, haze = haze, tint = rgb(tint), saturation = saturation }
end
World.LOOKS = {
	playa = look("1f9e8f", 14.5, 24, 2.6, "8f98a5", "c7dcec", "6a7f96", 0.22, 0.8, "fffaf0", 0.14),
	oasis = look("d9843b", 16.8, 20, 2.4, "9a8474", "f0cfa4", "a8703c", 0.28, 1.8, "fff1dc", 0.1),
	hielo = look("5aa3d8", 10, 48, 2.2, "93a5bd", "dce9f7", "8fa8c6", 0.3, 1.5, "f3f8ff", 0.06),
} :: { [string]: Stage.Look }
World.DUST = { playa = PAINTS.playa.dust, oasis = PAINTS.oasis.dust, hielo = PAINTS.hielo.dust } :: { [string]: Color3 }

-- El piso: cuadros de medio metro. Los vecinos que siguen el mismo plano se juntan en una sola losa.
local CELL = 0.5
local function slabs(parent: Instance, park: Rules.Park, paint: Paint)
	local nx, nz = PARK.x * 2 / CELL, PARK.z * 2 / CELL
	local high: { { number } } = {}
	for i = 0, nx do
		high[i] = {}
		for j = 0, nz do
			high[i][j] = Rules.ground(park, i * CELL - PARK.x, j * CELL - PARK.z)
		end
	end
	type Cell = { y: number, gx: number, gz: number, color: Color3 }
	local cells: { { Cell? } } = {}
	local function snap(v: number): number
		return math.floor(v * 1000 + 0.5) / 1000
	end
	for i = 0, nx - 1 do
		cells[i] = {}
		for j = 0, nz - 1 do
			local a, b, c, d = high[i][j], high[i + 1][j], high[i][j + 1], high[i + 1][j + 1]
			local y = (a + b + c + d) / 4
			local x, z = (i + 0.5) * CELL - PARK.x, (j + 0.5) * CELL - PARK.z
			local edge = math.min(PARK.x - math.abs(x), PARK.z - math.abs(z))
			local color = if y < -0.05 then paint.bowl[if y < -1.02 then 3 else math.floor(-y / 0.3) % 2 + 1]
				elseif edge < PARK.pipe and y > 0.3 then paint.pipe[if y > 1.75 then 3 elseif y > 1.3 then 2 else 1]
				elseif y > 0.3 then paint.hump
				else paint.floor
			cells[i][j] = { y = snap(y), gx = snap((b + d - a - c) / 2 / CELL), gz = snap((c + d - a - b) / 2 / CELL), color = color }
		end
	end
	local function same(p: Cell, q: Cell?): boolean
		return q ~= nil and p.y == q.y and p.gx == q.gx and p.gz == q.gz and p.color == q.color
	end
	for i = 0, nx - 1 do
		for j = 0, nz - 1 do
			local cell = cells[i][j]
			if not cell then
				continue
			end
			local w, d = 1, 1
			if cell.gx == 0 then
				while i + w < nx and same(cell, cells[i + w][j]) do
					w += 1
				end
			end
			if cell.gz == 0 then
				local fits = true
				while fits and j + d < nz do
					for m = i, i + w - 1 do
						fits = fits and same(cell, cells[m][j + d])
					end
					if fits then
						d += 1
					end
				end
			end
			for m = i, i + w - 1 do
				for o = j, j + d - 1 do
					cells[m][o] = nil
				end
			end
			local up = Vector3.new(-cell.gx, 1, -cell.gz).Unit
			local right = Vector3.new(1, cell.gx, 0).Unit
			local at = Vector3.new((i + w / 2) * CELL - PARK.x, cell.y, (j + d / 2) * CELL - PARK.z)
			-- Un poco más grandes, para que no quede luz entre ellas.
			local flat = cell.gx == 0 and cell.gz == 0
			local over = if flat then 0 else 0.05
			Geo.box(parent, w * CELL * math.sqrt(1 + cell.gx ^ 2) + over, 0.4, d * CELL * math.sqrt(1 + cell.gz ^ 2) + over,
				CFrame.fromMatrix(at - up * (if flat then 0.2 else 0.203), right, up, right:Cross(up)), cell.color, M.Concrete)
		end
	end
end

local function palm(parent: Instance, at: Vector3, size: number, turn: number)
	local high = 4.5 + size * 3
	local lean = Vector3.new(math.sin(turn), 0, math.cos(turn))
	local middle, top = at + Vector3.new(0, high * 0.5, 0) + lean * 0.4, at + Vector3.new(0, high, 0) + lean * 1.2
	Geo.bar(parent, 0.24, at, middle, rgb("8d6a45"), M.Wood)
	Geo.bar(parent, 0.18, middle, top, rgb("9a7650"), M.Wood)
	for i = 1, 7 do
		local cf = CFrame.new(top) * CFrame.Angles(0, turn + i * math.pi * 2 / 7, 0) * CFrame.Angles(0.42 + i % 2 * 0.25, 0, 0) * CFrame.new(0, 0, 1.4)
		Geo.ball(parent, 0.75, 0.14, 3.1, cf, if i % 2 == 0 then rgb("3f8f3a") else rgb("57a845"))
	end
end
local function pine(parent: Instance, at: Vector3, size: number)
	local high = 4.5 + size * 3.5
	Geo.cylinder(parent, 0.2, high * 0.4, CFrame.new(at + Vector3.new(0, high * 0.2, 0)), rgb("6b4a33"), M.Wood)
	for i = 0, 3 do
		local wide = (1 - i * 0.22) * high * 0.42
		local y = high * (0.3 + i * 0.19)
		Geo.ball(parent, wide, high * 0.3, wide, CFrame.new(at + Vector3.new(0, y, 0)), if i % 2 == 0 then rgb("2c5e48") else rgb("37705a"))
		Geo.ball(parent, wide * 0.8, high * 0.16, wide * 0.8, CFrame.new(at + Vector3.new(0.05, y + high * 0.085, 0)), rgb("f4f8fc"))
	end
end

function World.build(id: string): any
	local park, paint = Rules.PARKS[id], PAINTS[id]
	local folder = Instance.new("Folder")
	folder.Name = "Mundo"
	slabs(folder, park, paint)
	local random = Random.new(#id * 31 + #park.stars)
	local function dice(a: number, b: number): number
		return random:NextNumber(a, b)
	end

	-- Terraza alrededor, con su borde de metal, y el agua afuera.
	local lip = PARK.lip
	local dx, dz = DECK.x - PARK.x, DECK.z - PARK.z
	for _, s in { -1, 1 } do
		Geo.box(folder, dx, 2.6, DECK.z * 2, CFrame.new(s * (PARK.x + dx / 2), lip - 1.3, 0), paint.deck, paint.wood)
		Geo.box(folder, PARK.x * 2, 2.6, dz, CFrame.new(0, lip - 1.3, s * (PARK.z + dz / 2)), paint.deck, paint.wood)
		Geo.bar(folder, 0.07, Vector3.new(s * PARK.x, lip, -PARK.z), Vector3.new(s * PARK.x, lip, PARK.z), rgb("c3c9d1"), M.Metal)
		Geo.bar(folder, 0.07, Vector3.new(-PARK.x, lip, s * PARK.z), Vector3.new(PARK.x, lip, s * PARK.z), rgb("c3c9d1"), M.Metal)
		-- Barandal.
		for _, y in { 0.55, 1.05 } do
			Geo.bar(folder, 0.05, Vector3.new(s * (DECK.x - 0.3), lip + y, -DECK.z), Vector3.new(s * (DECK.x - 0.3), lip + y, DECK.z), rgb("f4f4f0"))
			Geo.bar(folder, 0.05, Vector3.new(-DECK.x, lip + y, s * (DECK.z - 0.3)), Vector3.new(DECK.x, lip + y, s * (DECK.z - 0.3)), rgb("f4f4f0"))
		end
		for x = -DECK.x + 0.3, DECK.x, 5.18 do
			Geo.cylinder(folder, 0.07, 1.1, CFrame.new(x, lip + 0.55, s * (DECK.z - 0.3)), rgb("f4f4f0"))
		end
		for z = -DECK.z + 5.7, DECK.z - 5, 5.4 do
			Geo.cylinder(folder, 0.07, 1.1, CFrame.new(s * (DECK.x - 0.3), lip + 0.55, z), rgb("f4f4f0"))
		end
		-- El agua no puede pasar por el parque, que está más abajo.
		local seaX = Geo.box(folder, 260, 1, 600, CFrame.new(s * (DECK.x + 130), LEVEL - 0.5, 0), paint.water, M.Glass)
		local seaZ = Geo.box(folder, DECK.x * 2, 1, 272, CFrame.new(0, LEVEL - 0.5, s * (DECK.z + 136)), paint.water, M.Glass)
		seaX.Reflectance, seaZ.Reflectance = 0.15, 0.15
		-- Líneas pintadas a lo largo.
		Geo.box(folder, 46, 0.02, 0.45, CFrame.new(0, 0.01, s * 13.2), paint.line)
		Geo.box(folder, 46, 0.02, 0.15, CFrame.new(0, 0.01, s * 13.7), paint.hump)
	end
	Geo.sign(folder, "patinetaGMO", 12, 1.8, CFrame.new(0, lip + 3.2, -DECK.z + 1), rgb("20242b"), rgb("ffd24a"))
	for _, s in { -1, 1 } do
		Geo.cylinder(folder, 0.1, 3.4, CFrame.new(s * 5.4, lip + 1.7, -DECK.z + 1), rgb("20242b"))
	end
	for _, x in { -36, 0, 36 } do
		for _, z in { -25, 25 } do
			local px = if x == 0 then 9 else x
			Geo.cylinder(folder, 0.09, 6.4, CFrame.new(px, lip + 3.2, z), rgb("3a4049"), M.Metal)
			Geo.box(folder, 1.3, 0.16, 0.5, CFrame.new(px, lip + 6.4, z), rgb("fff2cf"), M.Neon)
		end
	end
	for i = 1, 14 do
		local side = if i % 2 == 0 then 1 else -1
		local at = Vector3.new(-33 + (i - 1) // 2 * 11 + dice(-1.5, 1.5), lip, side * (DECK.z - 2.4))
		if math.abs(at.X) < 8 and side < 0 or math.abs(math.abs(at.X) - 9) < 1.5 then
			continue
		end
		if id == "hielo" then
			pine(folder, at, dice(0, 1))
		else
			palm(folder, at, dice(0, 1), dice(0, 6))
		end
	end

	-- Tubos.
	for _, r in park.rails do
		local a, b = Vector3.new(r.x0, r.h - 0.06, r.z0), Vector3.new(r.x1, r.h - 0.06, r.z1)
		Geo.bar(folder, 0.07, a, b, rgb("ffd24a"), M.Metal)
		local posts = math.max(2, math.floor((b - a).Magnitude / 3) + 1)
		for i = 0, posts - 1 do
			local p = a:Lerp(b, 0.03 + i / (posts - 1) * 0.94)
			local floor = Rules.ground(park, p.X, p.Z)
			Geo.cylinder(folder, 0.05, p.Y - floor, CFrame.new(p.X, (p.Y + floor) / 2, p.Z), rgb("3a4049"), M.Metal)
		end
	end

	-- Islas y montes a lo lejos.
	for i = 0, 15 do
		local angle = i / 16 * math.pi * 2 + dice(-0.15, 0.15)
		local far = dice(120, 200)
		local at = Vector3.new(math.sin(angle) * far, LEVEL, math.cos(angle) * far)
		local wide = dice(34, 70)
		Geo.ball(folder, wide, 9, wide * 0.8, CFrame.new(at) * CFrame.Angles(0, angle, 0), paint.land, paint.soil)
		if id == "hielo" then
			local size = dice(22, 44)
			Geo.box(folder, size, size, size, CFrame.new(at + Vector3.new(0, size * 0.62 - size * 0.866, 0)) * CFrame.Angles(0, dice(0, 2), 0) * CFrame.Angles(math.atan(1 / math.sqrt(2)), 0, 0) * CFrame.Angles(0, 0, math.pi / 4), rgb("a9c4de"), M.Glacier)
		else
			local green = id == "playa"
			Geo.ball(folder, wide * 0.7, dice(16, 34), wide * 0.55, CFrame.new(at) * CFrame.Angles(0, angle, 0), if green then rgb("4f8c3e") else rgb("c4733f"), if green then M.Grass else M.Sandstone)
			for _ = 1, 2 do
				palm(folder, at + Vector3.new(dice(-0.3, 0.3) * wide, 3, -math.sign(at.Z) * wide * 0.3), dice(0, 1), dice(0, 6))
			end
		end
	end

	local stars: { Geo.Rig } = {}
	for i, star in park.stars do
		local rig = Geo.rig(folder)
		for turn = 0, 2 do
			rig:add("body", Geo.box(rig.model, 0.62, 0.62, 0.16, CFrame.Angles(0, 0, turn * math.pi / 6), rgb("ffc22e"), M.Neon))
		end
		rig.at.body = CFrame.new(star[1], Rules.ground(park, star[1], star[2]) + 1.1, star[2])
		stars[i] = rig
	end
	local spin = 0
	return {
		folder = folder, center = Vector3.new(0, 1, 0), wide = 46,
		stars = function(bits: number)
			for i, rig in stars do
				local on = bit32.btest(bits, bit32.lshift(1, i - 1))
				for _, p in rig.parts do
					p.Transparency = if on then 0 else 1
				end
			end
		end,
		move = function(dt: number)
			spin += dt
			for i, rig in stars do
				rig.at.body = CFrame.new(rig.at.body.Position) * CFrame.Angles(0, spin * 2 + i, 0)
				rig:flush()
			end
		end,
	}
end

return World
