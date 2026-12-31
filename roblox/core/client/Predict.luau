--!strict
-- Lo propio se mueve al instante y luego se compara con el servidor; lo de los demás se ve un momento después, suave.
local Geo = require(script.Parent.Geo)
local Predict = {}

local STEP = 1 / 60
local SEND_EVERY = 3
type State = { [string]: any }

local Mine = {}
Mine.__index = Mine
export type Mine = typeof(setmetatable({} :: {
	-- Lo que se ve ahora, un paso antes, y lo que corrigió el servidor, que se esconde poco a poco.
	now: State?, last: State, slip: { [string]: number }, keys: { string }, far: number, step: (State, { number }) -> (),
	pending: { { n: number, input: { number } } }, waiting: { { number } }, n: number, left: number,
}, Mine))

-- `keys`: lo que se suaviza. Una corrección de más de `far` metros se muestra de golpe.
function Predict.mine(keys: { string }, far: number, step: (State, { number }) -> ()): Mine
	local slip = {}
	for _, key in keys do
		slip[key] = 0
	end
	return setmetatable({ now = nil, last = {}, slip = slip, keys = keys, far = far, step = step, pending = {}, waiting = {}, n = 0, left = 0 }, Mine)
end

function Mine.receive(self: Mine, ack: number, state: State)
	self.n = math.max(self.n, ack)
	local pending = {}
	for _, p in self.pending do
		if p.n > ack then
			table.insert(pending, p)
			self.step(state, p.input)
		end
	end
	self.pending = pending
	local now = self.now
	if now then
		local far = 0
		for _, key in self.keys do
			far = math.max(far, math.abs(now[key] - state[key]))
		end
		for _, key in self.keys do
			local off = now[key] - state[key]
			self.slip[key] = if far < self.far then self.slip[key] + off else 0
			self.last[key] -= off
		end
	else
		self.last = table.clone(state)
	end
	self.now = state
end

function Mine.advance(self: Mine, dt: number, read: () -> { number }, send: (number, { { number } }) -> (), notice: ((State, State) -> ())?)
	local now = self.now
	if not now then
		return
	end
	self.left = math.min(self.left + dt, 0.25)
	while self.left >= STEP do
		self.left -= STEP
		local input = read()
		self.last = table.clone(now)
		self.step(now, input)
		if notice then
			notice(self.last, now)
		end
		self.n += 1
		table.insert(self.pending, { n = self.n, input = input })
		table.insert(self.waiting, input)
		if #self.waiting >= SEND_EVERY then
			send(self.n, self.waiting)
			self.waiting = {}
		end
	end
	-- Sin conexión no sirve guardarlos todos.
	while #self.pending > 90 do
		table.remove(self.pending, 1)
	end
	for _, key in self.keys do
		self.slip[key] *= math.exp(-9 * dt)
	end
end
function Mine.at(self: Mine, key: string): number
	return Geo.mix(self.last[key], (self.now :: State)[key], self.left / STEP) + self.slip[key]
end

local Line = {}
Line.__index = Line
export type Line = typeof(setmetatable({} :: { views: { any }, clock: number, since: number }, Line))
local DELAY_MS = 110
function Predict.line(): Line
	return setmetatable({ views = {}, clock = 0, since = 0 }, Line)
end
function Line.push(self: Line, view: any)
	if #self.views == 0 then
		self.clock = view.t - DELAY_MS
	end
	table.insert(self.views, view)
	self.since = 0
	while #self.views > 12 do
		table.remove(self.views, 1)
	end
end
-- Los dos momentos entre los que está lo que se ve, y qué tan cerca del segundo.
function Line.sample(self: Line, dt: number): (any, any, number)
	local views = self.views
	if #views == 0 then
		return nil, nil, 0
	end
	self.since += dt * 1000
	local newest = views[#views]
	local want = newest.t + math.min(self.since, 300) - DELAY_MS
	self.clock += dt * 1000
	self.clock += (want - self.clock) * (if math.abs(want - self.clock) > 400 then 1 else math.min(1, dt * 3))
	for i = #views, 2, -1 do
		local a, b = views[i - 1], views[i]
		if self.clock >= a.t and b.t > a.t then
			return a, b, math.min(1, (self.clock - a.t) / (b.t - a.t))
		end
	end
	return views[1], views[1], 1
end
-- Milisegundos de la partida en este instante, según el servidor.
function Line.now(self: Line): number
	local views = self.views
	return if #views > 0 then views[#views].t + self.since else -math.huge
end

return Predict
