--!strict
-- Los poderes de patinetaGMO: server/arcade/powers.ts en Luau. Cápsulas que aparecen en el piso, se guardan de una en una y se usan con un botón.
local Powers = {}
Powers.__index = Powers

local KINDS = { "rayo", "salto", "hielo" }
-- Segundos que dura cada uno.
local LASTS: { [string]: number } = { rayo = 4, hielo = 1.6, salto = 7 }
local MOST = 2
-- Segundos que una cápsula espera en el piso.
local WAITS = 18
-- Metros que alcanza el hielo.
local COLD = 14

-- `think`: segundos que le faltan a la computadora para usarlo.
type Seat = { has: string, think: number, fast: number, ice: number, leap: number }
type Gift = { id: number, x: number, z: number, kind: string, left: number }
type Area = { x: number, z: number, reach: number }
export type Powers = typeof(setmetatable({} :: {
	gifts: { Gift }, seats: { Seat }, last: { n: number, who: number, kind: string }?, wait: number, id: number, area: Area, random: () -> number,
}, Powers))

local function fresh(): Seat
	return { has = "", think = 0, fast = 0, ice = 0, leap = 0 }
end
local function far(a: any, b: any): number
	local dx, dz = a.x - b.x, a.z - b.z
	return math.sqrt(dx * dx + dz * dz)
end

function Powers.new(count: number, area: Area, random: () -> number): Powers
	local seats: { Seat } = {}
	for i = 1, count do
		seats[i] = fresh()
	end
	return setmetatable({ gifts = {}, seats = seats, last = nil, wait = 4, id = 0, area = area, random = random }, Powers)
end
-- Quien llega a media ronda empieza sin nada.
function Powers.clear(self: Powers, i: number)
	self.seats[i] = fresh()
end

function Powers.step(self: Powers, dt: number, bodies: { any })
	local area, random = self.area, self.random
	for _, s in self.seats do
		s.think -= dt
		s.fast, s.ice, s.leap = math.max(0, s.fast - dt), math.max(0, s.ice - dt), math.max(0, s.leap - dt)
	end
	self.wait -= dt
	if self.wait <= 0 then
		self.wait = 5 + random() * 3
		if #self.gifts < MOST then
			self.id += 1
			table.insert(self.gifts, { id = self.id, x = (random() * 2 - 1) * area.x, z = (random() * 2 - 1) * area.z, kind = KINDS[math.floor(random() * #KINDS) + 1], left = WAITS })
		end
	end
	local gifts: { Gift } = {}
	for _, g in self.gifts do
		g.left -= dt
		local who, near = 0, area.reach
		for i, s in self.seats do
			local d = far(bodies[i].s, g)
			if s.has == "" and d < near then
				who, near = i, d
			end
		end
		if who > 0 then
			self.seats[who].has = g.kind
			self.seats[who].think = 0.8 + random() * 3
		elseif g.left > 0 then
			table.insert(gifts, g)
		end
	end
	self.gifts = gifts
end

-- Usa lo que guarda este lugar y dice a quién congeló. El hielo no se gasta si no hay nadie cerca.
function Powers.use(self: Powers, i: number, bodies: { any }): number?
	local s = self.seats[i]
	local kind = s.has
	if kind == "" or s.ice > 0 then
		return nil
	end
	local victim: number? = nil
	if kind == "hielo" then
		local best = COLD
		for o in self.seats do
			local d = far(bodies[o].s, bodies[i].s)
			if o ~= i and d < best then
				victim, best = o, d
			end
		end
		if not victim then
			return nil
		end
		self.seats[victim].ice = LASTS.hielo
	elseif kind == "rayo" then
		s.fast = LASTS.rayo
	else
		s.leap = LASTS.salto
	end
	s.has = ""
	self.last = { n = (if self.last then self.last.n else 0) + 1, who = i, kind = kind }
	return victim
end
-- ¿La computadora lo quiere usar ahora?
function Powers.wants(self: Powers, i: number, threat: boolean): boolean
	local s = self.seats[i]
	return s.has ~= "" and s.think <= 0 and (s.has ~= "hielo" or threat)
end

-- Lo que ven todos. En `on`, por lugar: 1 rayo, 4 hielo, 8 súper salto.
function Powers.view(self: Powers): any
	local gifts, on = {}, {}
	for i, g in self.gifts do
		gifts[i] = { id = g.id, x = math.floor(g.x * 100 + 0.5) / 100, z = math.floor(g.z * 100 + 0.5) / 100, kind = g.kind }
	end
	for i, s in self.seats do
		on[i] = (if s.fast > 0 then 1 else 0) + (if s.ice > 0 then 4 else 0) + (if s.leap > 0 then 8 else 0)
	end
	return { gifts = gifts, on = on, last = self.last }
end

return Powers
