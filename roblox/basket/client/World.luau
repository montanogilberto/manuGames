--!strict
-- La cancha de basketGMO, en un muelle sobre el mar. La cámara ve hacia -Z.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Stage = require(script.Parent.Stage)
local World = {}

local rgb = Color3.fromHex
local M = Enum.Material
local COURT, HOOP, BOARD, ARC = Rules.COURT, Rules.HOOP, Rules.BOARD, Rules.ARC
local function look(card: string, clock: number, brightness: number, ambient: string, air: string, decay: string, density: number, haze: number, tint: string, saturation: number): Stage.Look
	return { card = rgb(card), clock = clock, latitude = 24, brightness = brightness, ambient = rgb(ambient), air = rgb(air), decay = rgb(decay), density = density, haze = haze, tint = rgb(tint), saturation = saturation }
end
World.LOOKS = {
	tarde = look("e0743c", 17.5, 2.6, "a08a80", "f3c19a", "b0603c", 0.28, 1.8, "fff0de", 0.14),
	dia = look("1f9e8f", 10, 2.7, "8f9aa6", "c7dcec", "6a7f96", 0.22, 0.8, "fffdf6", 0.12),
	noche = look("3a3f86", 21, 1.7, "9ea6c8", "3a4a70", "1a2440", 0.2, 0.6, "f4f4ff", 0.14),
} :: { [string]: Stage.Look }

function World.build(id: string): any
	local folder = Instance.new("Folder")
	folder.Name = "Mundo"
	local night = id == "noche"
	local random = Random.new(23)
	local at, tilt = CFrame.new, CFrame.Angles
	local X, Z = COURT.x, COURT.z
	local white = rgb("f7f5ef")

	-- El mar y el muelle, sobre pilotes.
	local sea = Geo.box(folder, 500, 1, 420, at(0, -3.4, -60), if night then rgb("1b4a78") else rgb("1f9fbd"), M.Glass)
	sea.Reflectance = 0.15
	Geo.box(folder, 500, 1, 420, at(0, -6, -60), rgb("17607e"))
	local planks = 24
	for i = 0, planks - 1 do
		local wide = (X * 2 + 16) / planks
		Geo.box(folder, wide - 0.04, 0.4, Z * 2 + 12, at(-X - 8 + (i + 0.5) * wide, -0.24, -1), if i % 2 == 0 then rgb("a87a4c") else rgb("9c6f43"), M.WoodPlanks)
	end
	for i = -3, 3 do
		for _, z in { -Z - 6, Z + 4 } do
			Geo.cylinder(folder, 0.35, 6, at(i * 7, -3.2, z), rgb("6b4a30"), M.Wood)
		end
	end
	-- La cancha pintada.
	Geo.box(folder, X * 2 + 1.6, 0.06, Z * 2 + 1.6, at(0, -0.02, 0), rgb("1c6e7d"))
	Geo.box(folder, X * 2, 0.06, Z * 2, at(0, -0.01, 0), rgb("d98a4e"))
	local function mark(x: number, z: number, w: number, d: number, color: Color3?)
		Geo.box(folder, w, 0.02, d, at(x, 0.026, z), color or white)
	end
	local function curve(cx: number, r: number, from: number, to: number, pieces: number)
		for i = 0, pieces - 1 do
			local a = from + (i + 0.5) / pieces * (to - from)
			Geo.box(folder, 0.07, 0.02, r * math.abs(to - from) / pieces + 0.03, at(cx + math.cos(a) * r, 0.027, math.sin(a) * r) * tilt(0, -a, 0), white)
		end
	end
	mark(0, 0, 0.07, Z * 2)
	curve(0, 1.8, 0, 2 * math.pi, 32)
	for _, s in { -1, 1 } do
		mark(0, s * Z, X * 2, 0.07)
		mark(s * X, 0, 0.07, Z * 2)
		-- La pintura y la línea de 3, con sus tramos rectos en las esquinas.
		Geo.box(folder, 5.8, 0.02, 4.9, at(s * (X - 2.9), 0.022, 0), Geo.TEAMS[if s > 0 then 1 else 2])
		mark(s * (X - 5.8), 0, 0.07, 4.9)
		for _, e in { -1, 1 } do
			mark(s * (X - 2.9), e * 2.45, 5.8, 0.07)
		end
		local bend = math.asin(ARC.z / ARC.r)
		curve(s * HOOP.x, ARC.r, if s > 0 then math.pi - bend else -bend, if s > 0 then math.pi + bend else bend, 30)
		local straight = X - (HOOP.x - ARC.r * math.cos(bend))
		for _, e in { -1, 1 } do
			mark(s * (X - straight / 2), e * ARC.z, straight, 0.07)
		end
	end

	-- Los tableros, los aros y las redes.
	local nets: { { part: BasePart, a: Vector3, b: Vector3 } } = {}
	local sideNets: { { number } } = { {}, {} }
	for n, s in { 1, -1 } do
		local goal, board = s * HOOP.x, s * BOARD.x
		local steel = rgb("3a4049")
		Geo.cylinder(folder, 0.16, 3.6, at(s * (X + 1.1), 1.8, 0), steel, M.Metal)
		Geo.bar(folder, 0.1, Vector3.new(s * (X + 1.1), 3.5, 0), Vector3.new(board + s * 0.05, 3.35, 0), steel, M.Metal)
		Geo.box(folder, 1, 0.5, 1.2, at(s * (X + 1.1), 0.25, 0), Geo.TEAMS[if s > 0 then 1 else 2])
		local glass = Geo.box(folder, 0.05, BOARD.high - BOARD.low, BOARD.half * 2, at(board + s * 0.02, (BOARD.low + BOARD.high) / 2, 0), rgb("e9f4fb"), M.Glass)
		glass.Transparency = 0.35
		local function edge(y: number, z: number, h: number, d: number)
			Geo.box(folder, 0.07, h, d, at(board - s * 0.01, y, z), white)
		end
		edge(BOARD.low, 0, 0.06, BOARD.half * 2)
		edge(BOARD.high, 0, 0.06, BOARD.half * 2)
		edge(3.2, 0, 0.05, 0.6)
		edge(3.62, 0, 0.05, 0.6)
		for _, e in { -1, 1 } do
			edge((BOARD.low + BOARD.high) / 2, e * BOARD.half, BOARD.high - BOARD.low, 0.06)
			edge(3.41, e * 0.3, 0.42, 0.05)
		end
		local orange = rgb("f2591f")
		Geo.box(folder, math.abs(board - goal) - HOOP.r, 0.05, 0.14, at((board + goal + s * HOOP.r) / 2, HOOP.y, 0), orange, M.Metal)
		for i = 0, 15 do
			local a, b = i / 16 * 2 * math.pi, (i + 1) / 16 * 2 * math.pi
			Geo.bar(folder, 0.022, Vector3.new(goal + math.cos(a) * HOOP.r, HOOP.y, math.sin(a) * HOOP.r), Vector3.new(goal + math.cos(b) * HOOP.r, HOOP.y, math.sin(b) * HOOP.r), orange, M.Metal)
		end
		for i = 0, 9 do
			for _, turn in { -1, 1 } do
				local a = i / 10 * 2 * math.pi
				local b = a + turn * 0.9
				local from = Vector3.new(goal + math.cos(a) * HOOP.r, HOOP.y, math.sin(a) * HOOP.r)
				local till = Vector3.new(goal + math.cos(b) * HOOP.r * 0.6, HOOP.y - 0.45, math.sin(b) * HOOP.r * 0.6)
				local p = Geo.bar(folder, 0.01, from, till, white)
				p.CastShadow = false
				table.insert(nets, { part = p, a = from, b = till })
				table.insert(sideNets[n], #nets)
			end
		end
	end

	-- La gente, en dos gradas de madera al fondo.
	local fans: { { part: BasePart, x: number, y: number, z: number, beat: number, team: number } } = {}
	for row = 0, 3 do
		local y, z = 0.5 + row * 0.6, -Z - 2.6 - row * 0.95
		Geo.box(folder, X * 2 - 2, 0.16, 0.9, at(0, y, z), rgb("c79a63"), M.WoodPlanks)
		for i = -2, 2 do
			Geo.box(folder, 0.16, y, 0.7, at(i * 5.6, y / 2, z), rgb("6b4a30"), M.Wood)
		end
		for i = 0, 23 do
			if random:NextNumber(0, 1) < 0.8 then
				local x = -X + 1.9 + i * 1.05 + random:NextNumber(-0.1, 0.1)
				local team = if x < 0 then 2 else 1
				local shirt = if random:NextNumber(0, 1) < 0.65 then Geo.TEAMS[team]:Lerp(Color3.new(1, 1, 1), random:NextNumber(0, 0.35)) else Color3.fromHSV(random:NextNumber(0, 1), 0.5, 0.9)
				local body = Geo.ball(folder, 0.56, 0.85, 0.45, at(x, y + 0.48, z), shirt)
				body.CastShadow = false
				Geo.ball(folder, 0.32, 0.36, 0.32, at(x, y + 1.06, z), rgb(({ "d9a47a", "8d5a3a", "f0c7a0", "b97a50" })[math.floor(random:NextNumber(1, 4.99))])).CastShadow = false
				table.insert(fans, { part = body, x = x, y = y + 0.48, z = z, beat = random:NextNumber(0, 6), team = team })
			end
		end
	end
	Geo.sign(folder, "🏀  basketGMO  🏀", 11, 1.3, at(0, 5, -Z - 6.6), rgb("20242b"), rgb("ffd24a"))
	for _, s in { -1, 1 } do
		Geo.cylinder(folder, 0.12, 5.6, at(s * 5, 2.6, -Z - 6.7), rgb("6b4a30"), M.Wood)
		-- Barandal, faroles con focos colgados y palmeras a los lados.
		for i = 0, 6 do
			Geo.cylinder(folder, 0.06, 1, at(s * (X + 7.6), 0.45, -Z - 6 + i * 3.6), rgb("f4f4f0"))
		end
		Geo.box(folder, 0.1, 0.08, 22, at(s * (X + 7.6), 0.95, -Z + 4.6), rgb("f4f4f0"))
		for _, e in { -1, 1 } do
			local x, z = s * (X + 2.6), e * (Z + 2.2) - (if e > 0 then 0 else 4)
			Geo.cylinder(folder, 0.1, 7, at(x, 3.3, z), rgb("3a4049"), M.Metal)
			local lamp = Geo.ball(folder, 0.9, 0.9, 0.9, at(x, 7, z), rgb("fff1c9"), if night or id == "tarde" then M.Neon else M.Glass)
			lamp.CastShadow = false
			if night then
				local light = Instance.new("PointLight")
				light.Range, light.Brightness, light.Color = 60, 1.4, rgb("ffeccb")
				light.Parent = lamp
			end
		end
		local x = s * (X + 5.4)
		Geo.cylinder(folder, 1, 0.7, at(x, 0.3, -Z - 2), rgb("c8643c"))
		Geo.bar(folder, 0.17, Vector3.new(x, 0.4, -Z - 2), Vector3.new(x + s * 0.6, 5.4, -Z - 2), rgb("8d6a45"), M.Wood)
		for i = 1, 7 do
			local cf = at(x + s * 0.6, 5.4, -Z - 2) * tilt(0, i * math.pi * 2 / 7, 0) * tilt(0.42 + i % 2 * 0.25, 0, 0) * at(0, 0, 1.3)
			Geo.ball(folder, 0.7, 0.14, 2.9, cf, if i % 2 == 0 then rgb("3f8f3a") else rgb("57a845"))
		end
	end
	if night then
		for i = -1, 1 do
			local lamp = Geo.box(folder, 0.1, 0.1, 0.1, at(i * 9, 8, 0), white)
			lamp.Transparency = 1
			local light = Instance.new("PointLight")
			light.Range, light.Brightness, light.Color = 60, 1, rgb("fff3dc")
			light.Parent = lamp
		end
	end
	-- Focos de colores de lado a lado, islas y barcos a lo lejos.
	for i = 0, 26 do
		local k = i / 26
		local bulb = Geo.ball(folder, 0.2, 0.24, 0.2, at((k * 2 - 1) * (X + 2.6), 7.5 - math.sin(k * math.pi) * 1.3, -Z - 6.2), ({ rgb("ffd24a"), rgb("ff7a5c"), rgb("6fd6ff"), rgb("9be86a") })[i % 4 + 1], M.Neon)
		bulb.CastShadow = false
	end
	for i, island in { { -95, -150, 46, 17 }, { -20, -190, 70, 24 }, { 80, -160, 54, 19 } } do
		Geo.ball(folder, island[3], island[4] * 2, island[3] * 0.6, at(island[1], -4, island[2]), if i % 2 == 0 then rgb("5d8f6a") else rgb("4f7f5e"), M.Grass)
	end
	for i, boat in { { -42, -62 }, { 38, -80 } } do
		Geo.ball(folder, 7, 1.8, 2.2, at(boat[1], -2.6, boat[2]), if i == 1 then rgb("f4f4f0") else rgb("d93a34"))
		Geo.cylinder(folder, 0.08, 7, at(boat[1], 1, boat[2]), rgb("8d6a45"), M.Wood)
		Geo.box(folder, 2.4, 5, 0.08, at(boat[1] + 1.4, 1.6, boat[2]), if i == 1 then rgb("ffb347") else white)
	end

	local world = { folder = folder, center = Vector3.new(0, 1.5, 0), wide = 21, joy = { 0, 0 }, swish = { 0, 0 } }
	local clock, next_ = 0, 1
	function world.move(dt: number)
		clock += dt
		local parts, cfs = {}, {}
		for _ = 1, 24 do
			local f = fans[next_]
			next_ = next_ % #fans + 1
			local joy = world.joy[f.team]
			table.insert(parts, f.part)
			table.insert(cfs, Geo.studs(at(f.x, f.y + math.abs(math.sin(clock * (2 + joy * 5) + f.beat)) * (0.04 + joy * 0.4), f.z)))
		end
		-- La red se mueve cuando entra el balón.
		for n, list in sideNets do
			if world.swish[n] > 0 then
				world.swish[n] = math.max(0, world.swish[n] - dt * 1.5)
				local s = world.swish[n]
				for _, i in list do
					local t = nets[i]
					local b = t.b + Vector3.new(math.sin(clock * 24 + i) * 0.07, math.sin(clock * 18) * 0.14, math.cos(clock * 21 + i) * 0.07) * s
					table.insert(parts, t.part)
					table.insert(cfs, Geo.studs(CFrame.lookAt((t.a + b) / 2, b, Vector3.new(0.01, 1, 0.02)) * tilt(math.pi / 2, 0, 0) * tilt(0, 0, math.pi / 2)))
				end
			end
		end
		workspace:BulkMoveTo(parts, cfs, Enum.BulkMoveMode.FireCFrameChanged)
	end
	return world
end

return World
