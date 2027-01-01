--!strict
-- Un futbolista de golGMO: corre, patea, se barre, festeja, y el portero espera agachado.
local Geo = require(script.Parent.Geo)
local Person = require(script.Parent.Person)
local Model = {}
Model.__index = Model

local V = Vector3.new
local SIZE = 1.12
export type Man = typeof(setmetatable({} :: { rig: Geo.Rig, phase: number, run: number, low: number, joy: number, kicked: number, clock: number, label: TextLabel?, dust: ParticleEmitter }, Model))

function Model.new(parent: Instance, seat: number, team: number, keeper: boolean, nick: string?): Man
	local rig = Geo.rig(parent)
	local white, dark = Color3.fromHex("f4f4f0"), Color3.fromHex("1d2430")
	local shirt = if keeper then Color3.fromHex(if team == 0 then "f2c230" else "3f7de0") else Geo.TEAMS[team + 1]
	local chest = Person.dress(rig, seat, { shirt = shirt, second = if keeper then dark else white, shorts = if keeper then dark else white, sleeves = false, gloves = if keeper then white else nil }, SIZE)
	local label: TextLabel? = nil
	if nick then
		Geo.nick(chest, nick, 1.5)
		label = chest:FindFirstChildWhichIsA("TextLabel", true)
	end
	return setmetatable({ rig = rig, phase = seat, run = 0, low = 0, joy = 0, kicked = 9, clock = seat * 1.7, label = label, dust = Geo.puffs(chest, false, Color3.fromHex("7fa05c")) }, Model)
end

function Model.kick(self: Man)
	self.kicked = 0
end

export type Doing = { speed: number, guard: number, cheer: boolean, sad: boolean }
function Model.pose(self: Man, x: number, z: number, a: number, how: Doing, dt: number)
	self.clock += dt
	self.kicked += dt
	local ease = 1 - math.exp(-9 * dt)
	self.run += (math.clamp(how.speed / 7.5, 0, 1) - self.run) * ease
	self.low += (how.guard - self.low) * ease
	self.joy += ((if how.cheer then 1 else 0) - self.joy) * ease
	self.phase = (self.phase + dt * (2 + how.speed * 1.45) * (if how.speed > 0.3 then 1 else 0)) % (2 * math.pi)
	local pose = Person.stride(self.phase, self.run, self.low)
	local up = 0
	if self.kicked < 0.34 then
		-- La pierna va atrás y luego adelante.
		local t = self.kicked / 0.34
		pose.feet[2] = V(-0.1, 0.16 + math.sin(t * math.pi) * 0.34, math.sin((t - 0.25) * math.pi * 1.1) * 0.75)
		pose.hands[1] = V(0.5, 1.25, 0.25)
		pose.hands[2] = V(-0.5, 1.2, -0.3)
	end
	if self.joy > 0.02 then
		up = math.abs(math.sin(self.clock * 6)) * 0.35 * self.joy
		local wave = math.sin(self.clock * 9) * 0.12
		pose.hands[1] = pose.hands[1]:Lerp(V(0.42 + wave, 2, 0.1), self.joy)
		pose.hands[2] = pose.hands[2]:Lerp(V(-0.42 + wave, 2, 0.1), self.joy)
	elseif how.sad then
		pose.torso *= CFrame.Angles(0.35, 0, 0)
		pose.head = CFrame.Angles(0.5, 0, 0)
	end
	Person.set(self.rig, CFrame.new(x, up, z) * CFrame.Angles(0, a, 0), pose, SIZE)
	self.rig:flush()
	self.dust.Rate = if how.speed > 7 then 5 else 0
end

return Model
