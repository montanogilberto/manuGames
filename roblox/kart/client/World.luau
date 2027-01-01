--!strict
-- Las pistas de kartGMO, que también usan biciGMO y motoGMO, hechas con piezas a partir de los mismos puntos que usan las reglas.
local Shared = game:GetService("ReplicatedStorage"):WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Rules = require(Shared:WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Stage = require(script.Parent.Stage)
local World = {}

local rgb = Color3.fromHex
local M = Enum.Material

type Land = { look: Stage.Look, ground: Color3, soil: Enum.Material, road: Color3, wall: { Color3 }, curb: { Color3 }, dust: Color3 }
local function look(card: string, clock: number, latitude: number, brightness: number, ambient: string, air: string, decay: string, density: number, haze: number, tint: string, saturation: number): Stage.Look
	return { card = rgb(card), clock = clock, latitude = latitude, brightness = brightness, ambient = rgb(ambient), air = rgb(air), decay = rgb(decay), density = density, haze = haze, tint = rgb(tint), saturation = saturation }
end
local LANDS: { [string]: Land } = {
	costa = {
		look = look("1f9e8f", 14.5, 24, 2.6, "8a94a3", "c7dcec", "6a7f96", 0.26, 1, "fffaf0", 0.12),
		ground = rgb("5f9e45"), soil = M.Grass, road = rgb("55595f"), wall = { rgb("f4f4f0"), rgb("2f7de1") }, curb = { rgb("e63b32"), rgb("f7f5ef") }, dust = rgb("a99a63"),
	},
	desierto = {
		look = look("d9843b", 16.8, 20, 2.4, "9a8474", "f0cfa4", "a8703c", 0.32, 2, "fff1dc", 0.08),
		ground = rgb("dba866"), soil = M.Sand, road = rgb("6b6058"), wall = { rgb("b5623a"), rgb("e9c48a") }, curb = { rgb("c8452e"), rgb("f3e2c2") }, dust = rgb("d9a869"),
	},
	nieve = {
		look = look("5aa3d8", 10, 48, 2.3, "93a5bd", "dce9f7", "8fa8c6", 0.32, 1.6, "f3f8ff", 0.06),
		ground = rgb("e9f1f9"), soil = M.Snow, road = rgb("5b636e"), wall = { rgb("bcd9ef"), rgb("ffffff") }, curb = { rgb("2f7de1"), rgb("ffffff") }, dust = rgb("eef5ff"),
	},
}
World.LOOKS = {} :: { [string]: Stage.Look }
World.DUST = {} :: { [string]: Color3 }
for _, id in { "costa", "desierto", "nieve", "bahia", "canon", "fiordo" } do
	local land = LANDS[Rules.trackOf(id).land]
	World.LOOKS[id], World.DUST[id] = land.look, land.dust
end

-- Un cubo parado en una esquina: la punta sale del piso como un monte.
local PEAK = CFrame.Angles(math.atan(1 / math.sqrt(2)), 0, 0) * CFrame.Angles(0, 0, math.pi / 4)
local function peak(parent: Instance, x: number, z: number, high: number, turn: number, color: Color3, cap: Color3?)
	local size = high * 1.5
	local tip = size * math.sqrt(3) / 2
	Geo.box(parent, size, size, size, CFrame.new(x, high - tip, z) * CFrame.Angles(0, turn, 0) * PEAK, color, M.Slate)
	if cap then
		local top = size * 0.36
		Geo.box(parent, top, top, top, CFrame.new(x, high * 1.015 - top * math.sqrt(3) / 2, z) * CFrame.Angles(0, turn, 0) * PEAK, cap, M.Snow)
	end
end

local function palm(parent: Instance, x: number, z: number, size: number, turn: number)
	local high = 5 + size * 3
	local lean = Vector3.new(math.sin(turn), 0, math.cos(turn))
	local top = Vector3.new(x, high, z) + lean * 1.3
	local middle = Vector3.new(x, high * 0.5, z) + lean * 0.4
	Geo.bar(parent, 0.24, Vector3.new(x, -0.2, z), middle, rgb("8d6a45"), M.Wood)
	Geo.bar(parent, 0.18, middle, top, rgb("9a7650"), M.Wood)
	for i = 1, 7 do
		local cf = CFrame.new(top) * CFrame.Angles(0, turn + i * math.pi * 2 / 7, 0) * CFrame.Angles(0.42 + i % 2 * 0.25, 0, 0) * CFrame.new(0, 0, 1.4)
		Geo.ball(parent, 0.75, 0.14, 3.1, cf, if i % 2 == 0 then rgb("3f8f3a") else rgb("57a845"))
	end
end
local function cactus(parent: Instance, x: number, z: number, size: number, turn: number)
	local high = 2 + size * 2
	local green = rgb("4d8a4a")
	local at = CFrame.new(x, 0, z) * CFrame.Angles(0, turn, 0)
	Geo.cylinder(parent, 0.34, high, at * CFrame.new(0, high / 2, 0), green)
	Geo.ball(parent, 0.68, 0.68, 0.68, at * CFrame.new(0, high, 0), green)
	for _, s in { -1, 1 } do
		local y = high * (0.45 + s * 0.08)
		Geo.bar(parent, 0.2, (at * CFrame.new(0, y, 0)).Position, (at * CFrame.new(s * 0.9, y, 0)).Position, green)
		Geo.cylinder(parent, 0.2, 1.1, at * CFrame.new(s * 0.9, y + 0.5, 0), green)
		Geo.ball(parent, 0.4, 0.4, 0.4, at * CFrame.new(s * 0.9, y + 1.05, 0), green)
	end
end
local function pine(parent: Instance, x: number, z: number, size: number, turn: number)
	local high = 4.5 + size * 4
	Geo.cylinder(parent, 0.22, high * 0.4, CFrame.new(x, high * 0.2, z), rgb("6b4a33"), M.Wood)
	for i = 0, 3 do
		local wide = (1 - i * 0.22) * high * 0.42
		local y = high * (0.3 + i * 0.19)
		Geo.ball(parent, wide, high * 0.3, wide, CFrame.new(x, y, z), if i % 2 == 0 then rgb("2c5e48") else rgb("37705a"))
		Geo.ball(parent, wide * 0.8, high * 0.16, wide * 0.8, CFrame.new(x + 0.05, y + high * 0.085, z) * CFrame.Angles(0, turn, 0), rgb("f4f8fc"))
	end
end
local function rock(parent: Instance, x: number, z: number, size: number, turn: number, color: Color3)
	local s = 0.8 + size * 1.8
	Geo.box(parent, s * 1.3, s, s, CFrame.new(x, s * 0.2, z) * CFrame.Angles(turn, turn * 2, 0.4), color, M.Slate)
end

function World.build(id: string): any
	local track = Rules.trackOf(id)
	local land = LANDS[track.land]
	local folder = Instance.new("Folder")
	folder.Name = "Mundo"
	local n, half = track.n, track.half
	local wall = half + Rules.SHOULDER
	local x0: number, x1: number, z0: number, z1: number = math.huge, -math.huge, math.huge, -math.huge
	for i = 1, n do
		local x: number, z: number = track.x[i], track.z[i]
		x0 = if x < x0 then x else x0
		x1 = if x > x1 then x else x1
		z0 = if z < z0 then z else z0
		z1 = if z > z1 then z else z1
	end
	local cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
	local random = Random.new(#id * 977 + n)
	local function dice(a: number, b: number): number
		return random:NextNumber(a, b)
	end

	-- El suelo, y el mar al oeste en las pistas que lo tienen.
	local west = if track.water then -19 else x0 - 150
	local east, long = x1 + 150, z1 - z0 + 300
	Geo.box(folder, east - west, 2, long, CFrame.new((west + east) / 2, -1.03, cz), land.ground, land.soil)
	if track.water then
		local sand = if track.land == "nieve" then rgb("c9d8e6") else rgb("ead9a8")
		Geo.box(folder, 5, 2, long, CFrame.new(west - 1.5, -1.05, cz), sand, M.Sand)
		Geo.box(folder, 16, 1, long, CFrame.new(west - 10.8, -1.7, cz) * CFrame.Angles(0, 0, 0.16), sand, M.Sand)
		local sea = Geo.box(folder, 420, 1, long + 100, CFrame.new(west - 218, -1.45, cz), if track.land == "nieve" then rgb("2f6f96") else rgb("1fa3bd"), M.Glass)
		sea.Reflectance = 0.15
		Geo.box(folder, 420, 1, long + 100, CFrame.new(west - 222, -3.4, cz), rgb("17607e"))
	end

	-- Una tira a lo largo de la pista, a `lat` metros del centro.
	local function strip(lat: number, wide: number, high: number, y: number, each: number, color: (number) -> Color3, material: Enum.Material?, extra: number)
		for i = 0, n - 1, each do
			local to = math.min(i + each, n)
			local a, b = Rules.spot(track, i, lat), Rules.spot(track, to, lat)
			local from, till = Vector3.new(a.x, y, a.z), Vector3.new(b.x, y, b.z)
			local turn = math.abs(Rules.turnTo(track.a[i + 1], track.a[to % n + 1]))
			-- Vecinas a distinta altura por un pelo, para que no parpadeen donde se enciman.
			local lift = (i // each) % 2 * 0.008
			Geo.box(folder, wide, high, (till - from).Magnitude + extra + wide * turn, CFrame.lookAt((from + till) / 2 + Vector3.new(0, lift - high / 2, 0), till + Vector3.new(0, lift - high / 2, 0)), color(i // each), material)
		end
	end
	strip(0, half * 2, 0.3, 0, 2, function()
		return land.road
	end, M.Asphalt, 0.1)
	for _, s in { -1, 1 } do
		strip(s * (half - 0.35), 0.7, 0.3, 0.03, 1, function(i)
			return land.curb[i % 2 + 1]
		end, nil, 0.02)
		strip(s * (wall + 0.25), 0.5, 1.4, 1, 2, function(i)
			return land.wall[i // 2 % 2 + 1]
		end, nil, 0.05)
	end
	-- La línea del centro, a rayas.
	for i = 6, n - 4, 6 do
		local s = Rules.spot(track, i, 0)
		Geo.box(folder, 0.22, 0.02, 2.4, CFrame.new(s.x, 0.012, s.z) * CFrame.Angles(0, track.a[i + 1], 0), rgb("e8e6df"))
	end

	-- La salida: la línea y su arco.
	local start = CFrame.new(track.x[1], 0, track.z[1]) * CFrame.Angles(0, track.a[1], 0)
	local cells = math.floor(half * 2)
	for row = 0, 1 do
		for i = 0, cells - 1 do
			Geo.box(folder, half * 2 / cells, 0.03, 1, start * CFrame.new(-half + (i + 0.5) * half * 2 / cells, 0.025, row), if (i + row) % 2 == 0 then rgb("16181c") else rgb("f7f7f4"))
		end
	end
	for _, s in { -1, 1 } do
		Geo.box(folder, 0.8, 8, 0.8, start * CFrame.new(s * (wall + 1), 4, 0.5), rgb("e63b32"))
		Geo.box(folder, 1.6, 0.6, 1.6, start * CFrame.new(s * (wall + 1), 0.3, 0.5), rgb("20242b"))
	end
	Geo.sign(folder, `🏁  {Config.name}  🏁`, wall * 2 + 2, 2.2, start * CFrame.new(0, 7.2, 0.5), rgb("20242b"), rgb("ffd24a"))

	-- Impulsos: tres flechas de luz.
	for _, pad in track.pads do
		local s = Rules.spot(track, pad.i, pad.lat)
		local at = CFrame.new(s.x, 0, s.z) * CFrame.Angles(0, track.a[pad.i % n + 1], 0)
		Geo.box(folder, 4.4, 0.04, 5.4, at * CFrame.new(0, 0.02, 0), rgb("17324d"))
		for i = -1, 1 do
			for _, side in { -1, 1 } do
				Geo.box(folder, 2.1, 0.06, 0.5, at * CFrame.new(side * 0.72, 0.04, i * 1.6) * CFrame.Angles(0, side * 0.7, 0), rgb("35e0ff"), M.Neon)
			end
		end
	end

	-- Plantas y piedras, siempre fuera de los muros y nunca en el mar.
	local function clearOf(x: number, z: number, room: number): boolean
		if track.water and x < west + 3 then
			return false
		end
		for i = 1, n, 2 do
			local dx, dz = track.x[i] - x, track.z[i] - z
			if dx * dx + dz * dz < room * room then
				return false
			end
		end
		return true
	end
	local plants, tries = 0, 0
	while plants < 85 and tries < 700 do
		tries += 1
		local s = Rules.spot(track, dice(0, n), (if dice(0, 1) < 0.5 then -1 else 1) * (wall + 2.5 + dice(0, 1) ^ 1.6 * 38))
		if not clearOf(s.x, s.z, wall + 2.4) then
			continue
		end
		plants += 1
		local size, turn = dice(0, 1), dice(0, math.pi * 2)
		if plants % 5 == 0 then
			rock(folder, s.x, s.z, size, turn, if track.land == "costa" then rgb("8d8f8c") elseif track.land == "desierto" then rgb("b0683f") else rgb("8c9bb0"))
		elseif track.land == "costa" then
			palm(folder, s.x, s.z, size, turn)
		elseif track.land == "desierto" then
			cactus(folder, s.x, s.z, size, turn)
		else
			pine(folder, s.x, s.z, size, turn)
		end
	end
	-- Montes alrededor.
	local reach = math.max(x1 - x0, z1 - z0) / 2 + 60
	for i = 0, 27 do
		local angle = i / 28 * math.pi * 2 + dice(-0.08, 0.08)
		local far = reach + dice(10, 70)
		local x, z = cx + math.sin(angle) * far, cz + math.cos(angle) * far
		local size = dice(0, 1)
		if track.water and x < west + 45 or not clearOf(x, z, wall + 34) then
			continue
		end
		if track.land == "costa" then
			local wide = 50 + size * 40
			Geo.ball(folder, wide, 22 + size * 26, wide * 0.8, CFrame.new(x, -2, z) * CFrame.Angles(0, angle, 0), rgb(if i % 2 == 0 then "4f8c3e" else "649e49"), M.Grass)
		elseif track.land == "desierto" then
			local wide, high = 26 + size * 24, 14 + size * 20
			local at = CFrame.new(x, 0, z) * CFrame.Angles(0, dice(0, 3), 0)
			for level = 0, 2 do
				local w = wide * (1 - level * 0.13)
				Geo.box(folder, w, high / 3, w * 0.8, at * CFrame.new(0, high / 3 * (level + 0.5), 0) * CFrame.Angles(0, level * 0.06, 0), rgb(({ "a85a36", "c4733f", "d98f55" })[level + 1]), M.Sandstone)
			end
		else
			peak(folder, x, z, 24 + size * 34, dice(0, 2), rgb("6f829c"), rgb("ffffff"))
		end
	end

	-- Las cajas de objetos, que se quitan y ponen durante la carrera.
	local boxes: { { Part } } = {}
	for i, b in track.boxes do
		local at = CFrame.new(b.x, 1.1, b.z)
		local glass = Geo.box(folder, 1.35, 1.35, 1.35, at, Geo.COLORS[(i - 1) % 6 + 1], M.Glass)
		glass.Transparency = 0.35
		boxes[i] = { glass, Geo.ball(folder, 0.75, 0.75, 0.75, at, rgb("fff2b0"), M.Neon) }
	end
	local spin = 0
	return {
		folder = folder, center = Vector3.new(cx, 4, cz), wide = reach * 0.95,
		-- Un bit por cada caja que se puede tomar.
		boxes = function(bits: number)
			for i, parts in boxes do
				local on = bit32.btest(bits, bit32.lshift(1, i - 1))
				parts[1].Transparency = if on then 0.35 else 1
				parts[2].Transparency = if on then 0 else 1
			end
		end,
		move = function(dt: number)
			spin += dt
			for i, b in track.boxes do
				boxes[i][1].CFrame = Geo.studs(CFrame.new(b.x, 1.15 + math.sin(spin * 2 + i) * 0.12, b.z) * CFrame.Angles(0.5, spin * 1.4 + i, 0.5))
			end
		end,
	}
end

return World
