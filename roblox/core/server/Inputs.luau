--!strict
-- Lo que manda cada jugador, revisado. Cada paso mueve a su jugador una sola vez y nunca más rápido que la partida.
local Inputs = {}

local QUEUE = 40
-- Sin noticias de un jugador, el suyo sigue rodando solo.
local SILENT_MS = 350

export type Queue = { list: { { n: number, input: { number } } }, got: number, ack: number, credit: number, heardAt: number }

function Inputs.new(t: number): Queue
	return { list = {}, got = 0, ack = 0, credit = 0, heardAt = t }
end

local function finite(v: unknown): boolean
	return type(v) == "number" and v == v and math.abs(v) < 1e9
end

-- `n` es el número del último paso de `steps`. `low` es lo mínimo que acepta el segundo botón.
-- Un juego con otros botones los revisa con `clean`, que regresa nil si no sirven.
function Inputs.push(q: Queue, t: number, n: unknown, steps: unknown, low: number, clean: (({ unknown }) -> { number }?)?)
	if not finite(n) or type(steps) ~= "table" then
		return
	end
	local last, list = n :: number, steps :: { unknown }
	local count = #list
	if last % 1 ~= 0 or count == 0 or count > QUEUE then
		return
	end
	q.heardAt = t
	for i = 1, count do
		local number, raw = last - count + i, list[i]
		if number <= q.got or type(raw) ~= "table" then
			continue
		end
		local r = raw :: { unknown }
		if clean then
			local input = clean(r)
			if input then
				q.got = number
				table.insert(q.list, { n = number, input = input })
			end
			continue
		end
		if not finite(r[1]) then
			continue
		end
		q.got = number
		table.insert(q.list, {
			n = number,
			input = {
				math.clamp(r[1] :: number, -1, 1),
				if r[2] == -1 then low elseif r[2] == 1 then 1 else 0,
				if r[3] == 1 then 1 else 0,
				if r[4] == 1 then 1 else 0,
			},
		})
	end
	while #q.list > QUEUE do
		table.remove(q.list, 1)
	end
end

-- Usa lo que toca en este paso de la partida.
function Inputs.run(q: Queue, t: number, idle: { number }, go: ({ number }) -> (), done: () -> boolean)
	q.credit = math.min(QUEUE, q.credit + 1)
	local used = 0
	while #q.list > 0 and q.credit >= 1 and used < 4 and not done() do
		local step = table.remove(q.list, 1) :: any
		go(step.input)
		q.ack = step.n
		q.credit -= 1
		used += 1
	end
	if used == 0 and t - q.heardAt > SILENT_MS then
		go(idle)
		q.credit = 0
	end
end

return Inputs
