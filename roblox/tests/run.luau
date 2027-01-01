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

-- Los mismos dados que tests/golden.ts.
local function dice(seed: number): () -> number
	return function()
		seed = seed * 16807 % 2147483647
		return seed / 2147483647
	end
end
local ITEMS = { "turbo", "aguacate", "trompo", "escudo", "rayo", "triple", "super", "cambio", "pastel", "globo" }

-- Carreras y rondas enteras con los mismos dados que el original.
local function races(Match: any)
	local steps, used = 0, { bolts = 0, swaps = 0 }
	for _, g in golden.races do
		local race, i = Match.new({ "a", "b", "c", "d", "e", "f" }, 0, g.id, dice(g.seed)), 0
		while not race.over do
			race:step()
			if i % 30 == 0 then
				local got: { any } = { #race.traps, 0, #race.balloons, if race.bolt then race.bolt[1] else 0, if race.swap then race.swap[1] else 0 }
				got[2] = #race.tops
				for _, r in race.racers do
					for _, key in { "x", "z", "run", "item", "spin", "shield", "slow", "rush" } do
						table.insert(got, r.k[key])
					end
				end
				for j, v in got do
					same(`carrera en {g.id} paso {i} dato {j}`, v, g.trace[i // 30 + 1][j], 1e-3)
				end
			end
			i += 1
		end
		steps += i
		used.bolts += if race.bolt then race.bolt[1] else 0
		used.swaps += if race.swap then race.swap[1] else 0
		for place, row in race:results() do
			same(`carrera en {g.id} lugar {place}`, row.note, g.notes[place], 0)
		end
	end
	assert(used.bolts > 0 and used.swaps > 0, "nadie usó el rayo o el cambio")
	print(`  {#golden.races} carreras enteras con poderes ({steps} pasos, {used.bolts} rayos, {used.swaps} cambios) dan lo mismo que el juego original`)
end
local function jams(Match: any)
	local used, shoves = 0, 0
	for _, g in golden.jams do
		local jam, i = Match.new({ "a", "b", "c", "d", "e", "f" }, 6, g.id, dice(g.seed)), 0
		while not jam.over do
			if i % 12 == 0 then
				for seat, a in g.acts[i // 12 + 1] do
					jam:act(seat, i + 12, table.create(12, { a.steer, 1, a.jump, 0 }))
					if a.power then
						jam:act(seat, "power", {})
					end
					if a.attack then
						jam:act(seat, "attack", {})
					end
				end
			end
			jam:step()
			if i % 30 == 0 then
				local powers = jam.powers
				local got: { any } = { #powers.gifts, if powers.last then powers.last.n else 0, if jam.shoved then jam.shoved[1] else 0, if jam.shoved then jam.shoved[3] else 0 }
				for seat, r in jam.riders do
					for _, key in { "x", "y", "z", "v", "fall", "fast", "leap", "score", "falls" } do
						table.insert(got, r.s[key])
					end
					table.insert(got, powers.seats[seat].has)
					table.insert(got, powers.seats[seat].ice)
				end
				for j, v in got do
					same(`ronda en {g.id} paso {i} dato {j}`, v, g.trace[i // 30 + 1][j], 1e-3)
				end
			end
			i += 1
		end
		used += if jam.powers.last then jam.powers.last.n else 0
		shoves += jam.shoved[1]
	end
	assert(used > 0, "nadie usó un poder")
	print(`  {#golden.jams} rondas enteras con {used} poderes y {shoves} empujones dan lo mismo que el juego original`)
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
				k.item = ITEMS[n // 400 + 1]
			end
			if n % 900 == 899 then
				k.spin = 1.1
			end
			if n % 700 == 699 then
				k.slow = 1.8
			end
			same(`{g.id} lanza {n}`, Rules.drive(k, input, track), g.thrown[i], 0)
			if n % 20 == 0 then
				for j, v in { k.x, k.z, k.a, k.vx, k.vz, k.at, k.run, k.lat, k.boost, k.spin, k.drift, k.shield, k.slow, k.rush } do
					same(`{g.id} paso {n} dato {j}`, v, g.trace[n // 20 + 1][j], 1e-5)
				end
			end
		end
	end
	print("  las 6 pistas y 24,000 pasos dan lo mismo que el juego original")
	local Match = place:load("ServerScriptService.Game.Match")
	races(Match)
	-- La computadora termina todas las pistas.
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
			if n % 1000 == 500 then
				s.fast = 4
			elseif n % 1000 == 700 then
				s.leap = 7
			end
			Rules.skate(s, input, park)
			if n % 20 == 0 then
				for j, v in { s.x, s.y, s.z, s.a, s.v, s.vy, s.turned, s.trick, s.back, s.rail, s.fall, s.chain, s.times, s.score, s.tricks, s.falls, s.seen, s.did, s.fast, s.leap } do
					same(`{g.id} paso {n} dato {j}`, v, g.trace[n // 20 + 1][j], 1e-5)
				end
			end
		end
	end
	print("  los 3 parques y 72,000 pasos dan lo mismo que el juego original")
	local Match = place:load("ServerScriptService.Game.Match")
	jams(Match)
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
	-- Un golpe de otro no se puede adelantar, pero se corrige enseguida: lo que no debe pasar es que la diferencia se quede.
	local function agrees(when: string)
		local least = math.huge
		for _ = 1, 20 do
			least = math.min(least, ana:gap())
			if least < 0.1 then
				return
			end
			world:run(0.1)
		end
		error(`{when}, lo que ve Ana sigue a {least} m de lo que dice el servidor`)
	end
	agrees("al empezar")
	-- Ana usa un poder: lo decide el servidor y ella lo ve.
	if name == "kart" then
		for _, item in { "pastel", "globo", "escudo", "super" } do
			ana.keys = { Up = true }
			world:run(0.3)
			world:match():mine(1).state.item = item
			world:run(0.3)
			ana.keys = { Up = true, E = true }
			world:run(0.4)
			assert(world:match():mine(1).state.item ~= item, `no se usó {item}`)
		end
		assert(world:match():mine(1).state.rush > 0, "no corre con la súper velocidad")
		assert(ana:says("¡Súper velocidad!"), "no sale el aviso del poder")
	else
		-- Nadie la tira mientras se prueba.
		for kind, key in { rayo = "fast", salto = "leap" } do
			local game = world:match()
			game.riders[1].safeAt = game.t + 5000
			while game.riders[1].s.fall > 0 do
				world:run(0.1)
			end
			game.powers.seats[1].has = kind
			world:run(0.3)
			assert(ana:says("Tecla F"), "no sale el poder guardado")
			ana.keys = { Up = true, F = true, Q = true }
			world:run(0.4)
			assert(game:mine(1).state[key] > 0, `no se usó {kind}`)
			ana.keys = { Up = true }
		end
		assert(world:match().shoved, "no empuja")
	end
	agrees("con poderes")
	-- Mensajes que mandaría un tramposo.
	for _, bad in { { 1, 0 / 0, {} }, { 1, 5, "x" }, { 1, 1e300, { { 1 } } }, { 1, 9, { 1, 2, 3 } }, { "x", 1, {} }, { 1, 1e6, { { 0 / 0, 1, 1, 1 } } }, { 1, 0.5, { { 1, 1, 1, 1 } } }, { 1, "power" }, { 1, "attack" }, { 1, "nada", 7 } } do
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
