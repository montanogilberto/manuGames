--!strict
-- Un jugador de basketGMO: bota, tira, clava, salta a bloquear y defiende con los brazos abiertos.
local Geo = require(script.Parent.Geo)
local Person = require(script.Parent.Person)
local Model = {}
Model.__index = Model

local V = Vector3.new
local SIZE = 1.1
export type Man = typeof(setmetatable({} :: {
	rig: Geo.Rig, chest: BasePart, phase: number, is: { [string]: number }, clock: number, beat: number, label: TextLabel?, hold: Vector3, bounced: boolean, thrown: number,
}, Model))

function Model.new(parent: Instance, seat: number, team: number, nick: string?): Man
	local rig = Geo.rig(parent)
	local white = Color3.fromHex("f4f4f0")
	local chest = Person.dress(rig, seat, { shirt = Geo.TEAMS[team + 1], second = white, shorts = Geo.TEAMS[team + 1]:Lerp(Color3.new(0, 0, 0), 0.25), sleeves = false }, SIZE)
	local label: TextLabel? = nil
	if nick then
		Geo.nick(chest, nick, 1.45)
		label = chest:FindFirstChildWhichIsA("TextLabel", true)
	end
	return setmetatable({
		rig = rig, chest = chest, phase = seat, is = { run = 0, low = 0, joy = 0, shot = 0, dunk = 0, jump = 0, has = 0 }, clock = seat * 1.3, beat = 0, label = label, hold = V(0, 1, 0), bounced = false, thrown = 9,
	}, Model)
end
function Model.release(self: Man)
	self.thrown = 0
end

-- `move`: 0 nada, 1 llena la barra, 2 sube al aro, 3 salta.
export type Doing = { speed: number, h: number, move: number, has: boolean, guard: number, cheer: boolean, sad: boolean }
function Model.pose(self: Man, x: number, z: number, a: number, how: Doing, dt: number)
	self.clock += dt
	self.thrown += dt
	local is = self.is
	local function to(key: string, want: number, rate: number)
		is[key] += (want - is[key]) * (1 - math.exp(-rate * dt))
	end
	to("run", math.clamp(how.speed / 6.5, 0, 1), 9)
	to("low", how.guard, 8)
	to("joy", if how.cheer then 1 else 0, 8)
	to("shot", if how.move == 1 or self.thrown < 0.3 and how.move ~= 2 then 1 else 0, 16)
	to("dunk", if how.move == 2 then 1 else 0, 14)
	to("jump", if how.move == 3 then 1 else 0, 14)
	to("has", if how.has and how.move == 0 then 1 else 0, 14)
	self.phase = (self.phase + dt * (2 + how.speed * 1.6) * (if how.speed > 0.3 then 1 else 0)) % (2 * math.pi)
	local pose = Person.stride(self.phase, is.run, is.low)
	local hands = pose.hands
	-- Al defender abre los brazos.
	hands[1] = hands[1]:Lerp(V(0.72, 1.35, 0.25), is.low)
	hands[2] = hands[2]:Lerp(V(-0.72, 1.35, 0.25), is.low)
	-- El bote: el balón baja y sube junto a la mano derecha.
	local beat = (self.beat + dt * (1.75 + is.run * 0.7)) % 1
	self.bounced = how.has and how.move == 0 and self.beat < 0.5 and beat >= 0.5
	self.beat = beat
	local drop = math.abs(math.cos(beat * math.pi))
	hands[2] = hands[2]:Lerp(V(-0.34, 0.82 + drop * 0.2, 0.42), is.has)
	self.hold = V(-0.36, 0.17 / SIZE + drop * 0.78, 0.5)
	-- El tiro y el salto, con los brazos arriba.
	if is.shot > 0.02 then
		hands[1] = hands[1]:Lerp(V(0.13, 1.95, 0.2), is.shot)
		hands[2] = hands[2]:Lerp(V(-0.1, 2.06, 0.24), is.shot)
	end
	hands[1] = hands[1]:Lerp(V(0.25, 2.12, 0.14), is.jump)
	hands[2] = hands[2]:Lerp(V(-0.25, 2.12, 0.14), is.jump)
	if is.dunk > 0.02 then
		hands[1] = hands[1]:Lerp(V(0.45, 1.3, 0.1), is.dunk)
		hands[2] = hands[2]:Lerp(V(-0.16, 2.14, 0.25), is.dunk)
		pose.feet[1] = pose.feet[1]:Lerp(V(0.13, 0.4, 0.28), is.dunk)
		pose.feet[2] = pose.feet[2]:Lerp(V(-0.13, 0.12, -0.35), is.dunk)
	end
	if how.move == 1 or how.move == 2 then
		self.hold = V(-0.02, 2.17, 0.24)
	end
	if how.h > 0.08 and how.move ~= 2 then
		local k = math.min(1, how.h * 2)
		pose.feet[1] = pose.feet[1]:Lerp(V(0.13, 0.2, -0.12), k)
		pose.feet[2] = pose.feet[2]:Lerp(V(-0.13, 0.13, -0.05), k)
		pose.toes = 0.6 * k
	end
	if is.joy > 0.02 then
		local wave = math.sin(self.clock * 9) * 0.12
		hands[1] = hands[1]:Lerp(V(0.4 + wave, 2, 0.1), is.joy)
		hands[2] = hands[2]:Lerp(V(-0.4 + wave, 2, 0.1), is.joy)
	elseif how.sad then
		pose.torso *= CFrame.Angles(0.35, 0, 0)
		pose.head = CFrame.Angles(0.5, 0, 0)
	end
	Person.set(self.rig, CFrame.new(x, how.h, z) * CFrame.Angles(0, a, 0), pose, SIZE)
	self.rig:flush()
end
-- Dónde va el balón cuando lo tiene, en el mundo.
function Model.ballAt(self: Man, x: number, h: number, z: number, a: number): Vector3
	return (CFrame.new(x, h, z) * CFrame.Angles(0, a, 0) * CFrame.new(self.hold * SIZE)).Position
end

return Model
