-- Prueba los lugares ya armados (.rbxl) sin Roblox Studio: lune run tests/run.luau <carpeta> [juego] [reglas|visita]
-- 1) Las reglas en Luau dan lo mismo que las originales en TypeScript.
-- 2) Servidor y jugadores corren juntos en un Roblox de mentira: votan, juegan, terminan y vuelven a votar.
-- Lo que no prueba: cómo se ve, los controles reales ni el motor de Roblox. Eso se prueba en Studio.
local fs = require("@lune/fs")
local net = require("@lune/serde")
local process = require("@lune/process")
local Fake = require("./fake")

local folder, only, part = process.args[1], process.args[2], process.args[3]
-- Lo que hizo el juego original: un archivo por juego, que solo se lee si hace falta.
local golden: any = {}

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

-- Dados que se pueden poner donde iban los del original.
local rng = { s = 1 }
local function roll()
	rng.s = rng.s * 16807 % 2147483647
	return rng.s / 2147483647
end
-- Lo que tiene `want` y no es igual en `got`.
local function differ(got: any, want: any): string?
	for key, v in want do
		local o = got[key]
		if type(v) == "table" then
			local inside = o and differ(o, v)
			if inside then
				return `{key}.{inside}`
			end
		elseif o == nil or type(v) == "number" and math.abs(o - v) > 1e-7 or type(v) ~= "number" and o ~= v then
			return `{key}: {o} no es {v}`
		end
	end
	return nil
end
-- Partidos enteros con los mismos dados: la computadora decide lo mismo y el balón va al mismo lugar.
local function whole(place: any, games: any, count: string)
	local Match = place:load("ServerScriptService.Game.Match")
	local steps = 0
	for n, g in games do
		local game, map = Match.new({ "a", "b", "c", "d", "e", "f" }, g.people, "dia", roll), 0
		rng.s = g.seed
		local i = 0
		while not game.over do
			if i % 12 == 0 then
				map += 1
				game:act(1, 0, g.acts[map])
			end
			game:step()
			if i % 30 == 0 then
				local want = g.trace[i // 30 + 1]
				local got = { game.ball.x, game.ball.y, game.ball.z, game.own, game.score[1], game.score[2], game[count] }
				for _, p in game.players do
					table.insert(got, p.x)
					table.insert(got, p.z)
				end
				for j, v in got do
					same(`partido {n} paso {i} dato {j}`, v, want[j], 1e-4)
				end
			end
			i += 1
		end
		steps += i
		for _, row in game:results() do
			same(`partido {n} lugar {row.seat}`, row.note, g.notes[row.seat], 0)
		end
	end
	print(`  {#games} partidos enteros ({steps} pasos) dan lo mismo que el juego original`)
end
function tests.gol(place: any)
	whole(place, golden.gol, "kicks")
end
local function seats(list: { number })
	local set = {}
	for _, i in list do
		set[i + 1] = true
	end
	return set
end
-- Dos rivales a la misma distancia de alguien: cuál es «el más cercano» depende del último decimal.
local function tied(players: { any }): boolean
	for _, p in players do
		for i, a in players do
			for j = i + 1, #players do
				local b = players[j]
				if a ~= p and b ~= p and math.abs(math.sqrt((a.x - p.x) ^ 2 + (a.z - p.z) ^ 2) - math.sqrt((b.x - p.x) ^ 2 + (b.z - p.z) ^ 2)) < 1e-9 then
					return true
				end
			end
		end
	end
	return false
end
function tests.basket(place: any)
	local Match = place:load("ServerScriptService.Game.Match")
	local steps, ties, ended = 0, 0, 0
	for n, g in golden.basket do
		local game = Match.new({ "a", "b", "c", "d", "e", "f" }, g.people, "dia", roll)
		for i = 1, #g.states - 1 do
			local a, b = g.states[i], g.states[i + 1]
			rng.s = a.dice
			for j, p in a.players do
				for key, v in p do
					game.players[j][key] = v
				end
			end
			for key, v in a.just do
				game[key] = v
			end
			game.ball, game.score, game.cut = table.clone(a.ball), table.clone(a.score), seats(a.cut)
			game.own, game.to, game.thrower = a.own + 1, a.to + 1, a.thrower + 1
			game.give, game.turnOf = if a.give < 0 then nil else a.give, if a.turnOf < 0 then nil else a.turnOf
			game.shot = nil
			if type(a.shot) == "table" then
				game.shot = table.clone(a.shot)
				game.shot.by, game.shot.tried = a.shot.by + 1, seats(a.shot.tried)
			end
			if type(a.act) == "table" then
				game:act(1, 0, a.act)
			end
			local even = tied(game.players)
			game:step()
			steps += 1
			local off = differ(game, { players = b.players, ball = b.ball, score = b.score, own = b.own + 1, to = b.to + 1, thrower = b.thrower + 1 }) or differ(game, b.just) or differ({ game.give or -1, game.turnOf or -1, rng.s }, { b.give, b.turnOf, b.dice })
			if off then
				assert(even, `partido {n} paso {i}: {off}`)
				ties += 1
			end
		end
		game:step()
		if g.notes then
			ended += 1
			assert(game.over, "no termina a tiempo")
		end
	end
	assert(ties < steps / 500, `{ties} empates son demasiados`)
	print(`  {steps} pasos de {#golden.basket} partidos ({ended} hasta el final) dan lo mismo que el juego original, menos {ties} empates exactos`)
	-- Y uno entero, sin ayuda.
	rng.s = 7
	local game = Match.new({ "a", "b", "c", "d", "e", "f" }, 0, "dia", roll)
	while not game.over do
		game:step()
	end
	print(`  la computadora termina {game.score[1]} a {game.score[2]}`)
end
local function rides(place: any, games: any)
	local Rules = place:load("ReplicatedStorage.Shared.Rules")
	local Match = place:load("ServerScriptService.Game.Match")
	local best = {}
	for _, g in games do
		local track = Rules.trackOf(g.id)
		for i, r in g.ramps do
			same("rampa", Rules.rampsOf(track)[i].i, r[1], 0)
			same("rampa", Rules.rampsOf(track)[i].lat, r[2], 0)
		end
		local k = Rules.gridRide(track, g.place, 1)
		for i, input in g.inputs do
			local n = i - 1
			k.draft = n % 700 > 500
			Rules.ride(k, input, track)
			if n % 20 == 0 then
				for j, v in { k.x, k.z, k.a, k.y, k.vy, k.at, k.run, k.lat, k.energy, k.flip, k.fall, k.flips, k.falls } do
					same(`{g.id} paso {n} dato {j}`, v, g.trace[n // 20 + 1][j], 1e-5)
				end
			end
		end
		local race = Match.new({ "a", "b", "c", "d", "e", "f" }, 0, g.id, roll)
		for i = 1, #g.states - 1 do
			local a, b = g.states[i], g.states[i + 1]
			rng.s, race.t, race.boxAt = a.dice, a.t, table.clone(a.boxAt)
			for j, r in a.racers do
				race.racers[j].mind = table.clone(r.mind) :: any
				for key, v in r.k do
					race.racers[j].k[key] = v
				end
			end
			race:step()
			local off = differ(race, { racers = b.racers, boxAt = b.boxAt }) or differ({ rng.s }, { b.dice })
			assert(not off, `{g.id} carrera, paso {i}: {off}`)
		end
		while not race.over do
			race:step()
		end
		for _, row in race:results() do
			assert(row.note:match("^%d:%d%d%.%d%d"), `{g.id}: {row.note}`)
		end
		table.insert(best, `{g.id} {race:results()[1].note}`)
	end
	print(`  {#games} pistas y carreras dan lo mismo que el juego original; la computadora termina: ` .. table.concat(best, ", "))
end
function tests.bici(place: any)
	rides(place, golden.bici)
end
function tests.moto(place: any)
	rides(place, golden.moto)
end

function tests.robo(place: any)
	local Match = place:load("ServerScriptService.Game.Match")
	local steps, ends, boss = 0, 0, false
	-- Los lugares y las clases de máquina empiezan en 1; un tiro de las máquinas es del lugar 0.
	local function up(list: any, key: string): any
		local out = {}
		for i, o in list do
			out[i] = table.clone(o)
			out[i][key] += 1
		end
		return out
	end
	local function read(s: any): any
		local pilots = {}
		for i, p in s.pilots do
			local seen = {}
			for _, n in p.mind.seen do
				seen[n] = true
			end
			pilots[i] = { r = p.r, life = p.life, points = p.points, falls = p.falls, shield = p.shield, firedAt = p.firedAt, hitAt = p.hitAt, mind = { at = p.mind.at, side = p.mind.side, aim = p.mind.aim, off = p.mind.off, seen = seen } }
		end
		local coming = {}
		for i, kind in s.coming do
			coming[i] = kind + 1
		end
		return { pilots = pilots, foes = up(s.foes, "kind"), shots = up(s.shots, "from"), gifts = s.gifts, coming = coming, pulses = up(s.pulses, "who"), just = s.just }
	end
	local function huge(v: any): any
		return if type(v) == "number" and v > 1e200 then math.huge else v
	end
	for _, g in golden.robo do
		local game = Match.new({ "a", "b", "c", "d" }, g.people, if g.mode == "todos" then `{g.arena}_todos` else g.arena, roll)
		for i = 1, #g.states - 1 do
			local s, next_ = g.states[i], g.states[i + 1]
			if next_.i ~= s.i + 1 then
				continue
			end
			local a, b = read(s), read(next_)
			rng.s = s.dice
			for key, v in a.just do
				game[key] = huge(v)
			end
			-- Lo que JSON manda como null no llega.
			game.won = if a.just.won == nil or type(a.just.won) ~= "boolean" then nil else a.just.won
			game.foes, game.shots, game.gifts, game.coming, game.pulses = a.foes, a.shots, a.gifts, a.coming, a.pulses
			for j, p in a.pilots do
				p.r.down = huge(p.r.down)
				for key, v in p do
					game.pilots[j][key] = v
				end
			end
			if g.people == 1 then
				local p, q = s.pilots[1], game.pilots[1].q
				if p.waiting > 0 then
					continue
				end
				q.list, q.got, q.ack, q.credit, q.heardAt = {}, p.got, p.ack, p.credit, p.heardAt
				if type(s.act) == "table" then
					game:act(1, p.got + 1, { s.act })
				end
			end
			game:step()
			for _, p in b.pilots do
				p.r.down = huge(p.r.down)
			end
			for key, v in b.just do
				b.just[key] = if key == "won" and type(v) ~= "boolean" then nil else huge(v)
			end
			local now: any = { pilots = {}, just = {} }
			for key in b.just do
				now.just[key] = game[key]
			end
			for j, p in game.pilots do
				now.pilots[j] = p
			end
			for _, key in { "foes", "shots", "gifts", "coming", "pulses" } do
				now[key] = game[key]
				assert(#game[key] == #b[key], `robo {g.mode} {g.arena} paso {s.i}: hay {#game[key]} {key} y deben ser {#b[key]}`)
			end
			local off = differ(now, b) or differ({ rng.s }, { next_.dice })
			assert(not off, `robo {g.mode} {g.arena} paso {s.i}: {off}`)
			steps += 1
			for _, f in a.foes do
				boss = boss or f.kind == 3
			end
		end
		ends += if g.over then 1 else 0
	end
	assert(boss, "ninguna partida llegó al coloso")
	print(`  {steps} pasos de {#golden.robo} partidas ({ends} hasta el final) dan lo mismo que el juego original`)
	-- Partidas enteras de la computadora sola.
	for _, map in { "isla", "glaciar_todos" } do
		local game = Match.new({ "a", "b", "c", "d" }, 0, map, roll)
		while not game.over do
			game:step()
		end
		local rows = game:results()
		assert(#rows == 4 and rows[1].place <= rows[4].place, "resultados")
		print(`  {map}: {if map == "isla" then (if game.won then "ganan los robots" else `caen en la oleada {game.wave}`) else `gana con {rows[1].note}`} en {math.floor(game.t / 1000)} s`)
	end
end

-- Una visita completa con dos personas; la segunda llega a media partida y luego se va.
local BALL = { gol = true, basket = true }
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
	local mine = if name == "robo" then world:match().pilots[1].r elseif BALL[name] then world:match().players[1] else world:match():mine(1).state
	assert(math.abs(mine.x) + math.abs(mine.z) > 0, "no hay jugador")
	local moved = if name == "robo" then mine.vz < 0 or world:match().pilots[1].falls > 0 elseif BALL[name] then mine.mz < 0 elseif name == "skate" then mine.v > 0 or mine.air else mine.run > 0
	assert(moved, "Ana no se mueve")
	-- En los de pelota no se predice: se ve lo que manda el servidor.
	-- Un golpe de otro no se puede adelantar, pero se corrige enseguida: lo que no debe pasar es que la diferencia se quede.
	local function agrees(when: string)
		if BALL[name] then
			return
		end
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
	elseif name == "skate" then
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
	for _, bad in { { 1, 0 / 0, {} }, { 1, 5, "x" }, { 1, 1e300, { { 1 } } }, { 1, 9, { 1, 2, 3 } }, { "x", 1, {} }, { 1, 1e6, { { 0 / 0, 1, 1, 1 } } }, { 1, 0.5, { { 1, 1, 1, 1 } } }, { 1, 0, { 0 / 0, 1, 1, 1 } }, { 1, 0, { 1e300, "x" } }, { 1, 0, {} }, { 1, "power" }, { 1, "attack" }, { 1, "nada", 7 } } do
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
	local limit = if name == "robo" then 760 else 400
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

for _, name in { "kart", "skate", "gol", "basket", "bici", "moto", "robo" } do
	if only and only ~= name then
		continue
	end
	print(name)
	local place = Fake.open(`{folder}/{name}.rbxl`)
	if part ~= "visita" then
		for _, file in ({ kart = { "kart", "races" }, skate = { "skate", "jams" } } :: any)[name] or { name } do
			golden[file] = net.decode("json", fs.readFile(`{folder}/{file}.json`))
		end
		tests[name](place)
	end
	if part ~= "reglas" then
		visit(place, name)
	end
end
