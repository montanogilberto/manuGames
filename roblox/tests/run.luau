-- Prueba los lugares ya armados (.rbxl) sin Roblox Studio: lune run tests/run.luau <carpeta> <golden.json> [kart|skate] [reglas|visita]
-- 1) Las reglas en Luau dan lo mismo que las originales en TypeScript.
-- 2) Servidor y jugadores corren juntos en un Roblox de mentira: votan, juegan, terminan y vuelven a votar.
-- Lo que no prueba: cómo se ve, los controles reales ni el motor de Roblox. Eso se prueba en Studio.
local fs = require("@lune/fs")
local net = require("@lune/serde")
local process = require("@lune/process")
local Fake = require("./fake")

local folder, golden = process.args[1], net.decode("json", fs.readFile(process.args[2]))
local only, part = process.args[3], process.args[4]

local function same(name: string, a: any, b: any, room: number)
	if type(a) == "number" and type(b) == "number" then
		if math.abs(a - b) > room then
			error(`{name}: {a} no es {b}`)
		end
	elseif a ~= b then
		error(`{name}: {a} no es {b}`)
	end
end

local tests: { [string]: (any) -> () } = {}
function tests.kart(place: any)
	local Rules = place:load("ReplicatedStorage.Shared.Rules")
	for _, g in golden.kart do
		local track = Rules.trackOf(g.id)
		same(g.id .. " n", track.n, g.n, 0)
		for i, b in g.boxes do
			same("caja", track.boxes[i].x, b[1], 1e-6)
			same("caja", track.boxes[i].z, b[2], 1e-6)
		end
		local k = Rules.gridKart(track, g.place, 1)
		for i, input in g.inputs do
			local n = i - 1
			if n % 400 == 0 then
				k.item = Rules.ITEMS[n // 400 % 3 + 1]
			end
			if n % 900 == 899 then
				k.spin = 1.1
			end
			same(`{g.id} lanza {n}`, Rules.drive(k, input, track), g.thrown[i], 0)
			if n % 20 == 0 then
				for j, v in { k.x, k.z, k.a, k.vx, k.vz, k.at, k.run, k.lat, k.boost, k.spin, k.drift } do
					same(`{g.id} paso {n} dato {j}`, v, g.trace[n // 20 + 1][j], 1e-5)
				end
			end
		end
	end
	print("  las 6 pistas y 24,000 pasos dan lo mismo que el juego original")
	-- La computadora termina todas las pistas.
	local Match = place:load("ServerScriptService.Game.Match")
	local times = {}
	for _, g in golden.kart do
		local race = Match.new({ "a", "b", "c", "d", "e", "f" }, 0, g.id)
		local steps = 0
		while not race.over do
			race:step()
			steps += 1
		end
		local rows = race:results()
		for _, row in rows do
			assert(row.note:match("^%d:%d%d%.%d%d$"), `{g.id}: {row.note}`)
		end
		table.insert(times, `{g.id} {rows[1].note}`)
	end
	print("  la computadora termina las 6 pistas: " .. table.concat(times, ", "))
end
function tests.skate(place: any)
	local Rules = place:load("ReplicatedStorage.Shared.Rules")
	for _, g in golden.skate do
		local s, park = Rules.newSkater(g.place), Rules.PARKS[g.id]
		for i, input in g.inputs do
			local n = i - 1
			Rules.skate(s, input, park)
			if n % 20 == 0 then
				for j, v in { s.x, s.y, s.z, s.a, s.v, s.vy, s.turned, s.trick, s.back, s.rail, s.fall, s.chain, s.times, s.score, s.tricks, s.falls, s.seen, s.did } do
					same(`{g.id} paso {n} dato {j}`, v, g.trace[n // 20 + 1][j], 1e-5)
				end
			end
		end
	end
	print("  los 3 parques y 72,000 pasos dan lo mismo que el juego original")
	local Match = place:load("ServerScriptService.Game.Match")
	for id in Rules.PARKS do
		local jam = Match.new({ "a", "b", "c", "d", "e", "f" }, 0, id)
		while not jam.over do
			jam:step()
		end
		local rows, falls = jam:results(), 0
		for _, r in jam.riders do
			falls += r.s.falls
		end
		assert(rows[1].gain > 0, "la computadora no hace puntos")
		print(`  {id}: la computadora hace de {rows[6].note} a {rows[1].note}, {falls} caídas entre 6`)
	end
end

-- Una visita completa con dos personas; la segunda llega a media partida y luego se va.
local function visit(place: any, name: string)
	local world = Fake.new(place)
	local ana = world:join("Ana", 1)
	world:run(1)
	assert(ana:says("Votar"), "no sale la votación")
	ana:tap("Votar")
	world:run(0.5)
	assert(ana:says("1 voto"), "no cuenta el voto")
	world:run(12)
	assert(world:match(), "no empieza la partida")
	ana.keys = { Up = true }
	world:run(8)
	local mine = world:match():mine(1).state
	assert(math.abs(mine.x) + math.abs(mine.z) > 0, "no hay jugador")
	local moved = if name == "kart" then mine.run > 0 else mine.v > 0 or mine.air
	assert(moved, "Ana no se mueve")
	assert(ana:gap() < 0.35, `lo que ve Ana está a {ana:gap()} m de lo que dice el servidor`)
	-- Mensajes que mandaría un tramposo.
	for _, bad in { { 1, 0 / 0, {} }, { 1, 5, "x" }, { 1, 1e300, { { 1 } } }, { 1, 9, { 1, 2, 3 } }, { "x", 1, {} }, { 1, 1e6, { { 0 / 0, 1, 1, 1 } } }, { 1, 0.5, { { 1, 1, 1, 1 } } } } do
		ana:cheat("Act", bad)
	end
	ana:cheat("Vote", { {} })
	ana:cheat("Ready", {})
	local beto = world:join("Beto", 2)
	world:run(3)
	assert(table.find(world:match().nicks, "Beto") == 2, "Beto no tomó el lugar de la computadora")
	assert(ana:label("Beto"), "Ana no ve el nombre de Beto")
	ana.keys = { Up = true, Right = true, Space = true, E = true }
	world:run(4)
	beto:leave()
	world:run(1)
	assert(world:match().over == false, "la partida se acabó cuando Beto se fue")
	ana.keys = { Up = true }
	local limit = 400
	while not ana:says("Resultados") and limit > 0 do
		world:run(1)
		limit -= 1
	end
	assert(limit > 0, "la partida no termina")
	world:run(9.5)
	assert(ana:says("Votar"), "no se vuelve a votar")
	assert(world.warnings == 0, "hubo avisos")
	print("  dos personas votan, juegan, una llega tarde y se va, termina y se vuelve a votar")
end

for _, name in { "kart", "skate" } do
	if only and only ~= name then
		continue
	end
	print(name)
	local place = Fake.open(`{folder}/{name}.rbxl`)
	if part ~= "visita" then
		tests[name](place)
	end
	if part ~= "reglas" then
		visit(place, name)
	end
end
