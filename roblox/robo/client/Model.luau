--!strict
-- Los robots de roboGMO, sus máquinas enemigas y la luz de sus armas. Todo mira a +Z y se para en y = 0.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Geo = require(script.Parent.Geo)
local Model = {}

local rgb = Color3.fromHex
local M = Enum.Material
local V, at, tilt = Vector3.new, CFrame.new, CFrame.Angles
local GREY, DARK, LIGHT, WHITE = rgb("59636e"), rgb("262c33"), rgb("dfe5ea"), rgb("ffffff")
-- Donde se guardan las piezas que no se usan.
local AWAY = at(0, -60, 0)

-- Piezas que pueden brillar cuando reciben un golpe.
type Skin = { parts: { BasePart }, colors: { Color3 }, on: boolean }
local function skinOf(rig: Geo.Rig): Skin
	local skin: Skin = { parts = {}, colors = {}, on = false }
	for _, p in rig.parts do
		if p.Transparency == 0 and p.Material ~= M.Neon then
			table.insert(skin.parts, p)
			table.insert(skin.colors, p.Color)
		end
	end
	return skin
end
local function flash(skin: Skin, on: boolean)
	if skin.on == on then
		return
	end
	skin.on = on
	for i, p in skin.parts do
		p.Color = if on then skin.colors[i]:Lerp(WHITE, 0.55) else skin.colors[i]
	end
end
local function adder(rig: Geo.Rig)
	local function box(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.box(rig.model, x, y, z, cf, color, material))
	end
	local function ball(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.ball(rig.model, x, y, z, cf, color, material))
	end
	local function rod(joint: string, r: number, h: number, cf: CFrame, color: Color3, material: Enum.Material?): Part
		return rig:add(joint, Geo.cylinder(rig.model, r, h, cf, color, material))
	end
	return box, ball, rod
end
-- Cadera, rodilla y pie que caminan hacia donde va la máquina, mire a donde mire el torso.
local function walkOn(rig: Geo.Rig, base: CFrame, wide: number, knee: number, phase: number, much: number, bend: number)
	for i, side in { "Left", "Right" } do
		local t = phase + (if i == 1 then math.pi else 0)
		local swing, up = math.sin(t), math.max(0, math.cos(t))
		local thigh = base * at((if i == 1 then 1 else -1) * wide, 0, 0) * tilt(-bend - swing * 0.62 * much - up * 0.25 * much, 0, 0)
		rig.at["thigh" .. side] = thigh
		rig.at["shin" .. side] = thigh * at(0, -knee, 0) * tilt(bend * 2 + up * 0.95 * much, 0, 0)
	end
end

local Robot = {}
Robot.__index = Robot
export type Robot = typeof(setmetatable({} :: {
	rig: Geo.Rig, skin: Skin, eyes: { BasePart }, bubble: BasePart, jet: ParticleEmitter, smoke: ParticleEmitter, label: TextLabel?, color: Color3,
	phase: number, much: number, fallen: number, kick: number, heading: number, clock: number, down: boolean,
}, Robot))
function Model.robot(parent: Instance, seat: number, nick: string?): Robot
	local rig = Geo.rig(parent)
	local main = Geo.COLORS[seat]
	local second = rgb("f3f1ea")
	local box, ball, rod = adder(rig)
	-- Cadera, pecho, mochila.
	box("torso", 0.62, 0.3, 0.5, at(0, 0.05, 0), DARK)
	rod("torso", 0.22, 0.22, at(0, 0.24, 0), GREY, M.Metal)
	local chest = box("torso", 0.92, 0.5, 0.66, at(0, 0.64, 0.02), main)
	ball("torso", 1.1, 0.5, 0.8, at(0, 0.8, 0.02), main)
	box("torso", 0.66, 0.16, 0.56, at(0, 0.36, 0), DARK)
	box("torso", 0.2, 0.52, 0.68, at(0, 0.64, 0.02), second)
	box("torso", 0.6, 0.5, 0.26, at(0, 0.66, -0.44), GREY, M.Metal)
	local eyes = { ball("torso", 0.2, 0.2, 0.1, at(0, 0.66, 0.38), rgb("7ff0ff"), M.Neon) }
	for _, s in { -1, 1 } do
		rod("torso", 0.1, 0.24, at(s * 0.17, 0.32, -0.46), DARK)
		ball("torso", 0.5, 0.52, 0.5, at(s * 0.66, 0.8, 0), main)
		rod("torso", 0.14, 0.08, at(s * 0.9, 0.8, 0) * tilt(0, 0, math.pi / 2), second)
		rod("torso", 0.09, 0.08, at(s * 0.3, 1.27, 0) * tilt(0, 0, math.pi / 2), LIGHT, M.Metal)
		table.insert(eyes, box("torso", 0.14, 0.09, 0.05, at(s * 0.11, 1.28, 0.31), rgb("7ff0ff"), M.Neon))
	end
	-- El brazo de la derecha es un cañón. (A +X queda la izquierda.)
	rod("torso", 0.12, 0.4, at(0.76, 0.56, 0.08) * tilt(0.35, 0, 0), GREY, M.Metal)
	box("torso", 0.24, 0.24, 0.46, at(0.76, 0.4, 0.34) * tilt(0.1, 0, 0), main)
	box("torso", 0.2, 0.18, 0.16, at(0.74, 0.38, 0.62), DARK)
	rod("torso", 0.12, 0.3, at(-0.76, 0.6, 0.06) * tilt(0.5, 0, 0), GREY, M.Metal)
	rod("torso", 0.2, 0.5, at(-0.76, 0.5, 0.34) * tilt(math.pi / 2, 0, 0), main)
	rod("torso", 0.125, 0.5, at(-0.76, 0.5, 0.78) * tilt(math.pi / 2, 0, 0), DARK)
	for _, z in { 0.68, 0.84, 1 } do
		rod("torso", 0.155, 0.05, at(-0.76, 0.5, z) * tilt(math.pi / 2, 0, 0), LIGHT, M.Metal)
	end
	table.insert(eyes, ball("torso", 0.2, 0.2, 0.08, at(-0.76, 0.5, 1.04), rgb("7ff0ff"), M.Neon))
	-- La cabeza.
	rod("torso", 0.12, 0.14, at(0, 1.02, 0), GREY)
	box("torso", 0.56, 0.42, 0.5, at(0, 1.28, 0.02), main)
	box("torso", 0.46, 0.2, 0.08, at(0, 1.28, 0.26), DARK)
	box("torso", 0.12, 0.08, 0.5, at(0, 1.5, 0), second)
	for _, side in { "Left", "Right" } do
		ball("thigh" .. side, 0.3, 0.3, 0.3, at(0, 0, 0), DARK)
		box("thigh" .. side, 0.22, 0.42, 0.26, at(0, -0.21, 0), main)
		rod("shin" .. side, 0.1, 0.24, tilt(0, 0, math.pi / 2), DARK)
		box("shin" .. side, 0.2, 0.36, 0.22, at(0, -0.2, 0), GREY, M.Metal)
		box("shin" .. side, 0.3, 0.16, 0.5, at(0, -0.4, 0.08), second)
	end
	-- La burbuja protege a quien acaba de regresar.
	local bubble = ball("bubble", 2.9, 2.9, 2.9, at(0, 0, 0), rgb("7fe8ff"), M.ForceField)
	bubble.Transparency, bubble.CastShadow = 1, false
	local label: TextLabel? = nil
	if nick then
		Geo.nick(chest, nick, 1.5)
		label = chest:FindFirstChildWhichIsA("TextLabel", true)
	end
	local skin = skinOf(rig)
	return setmetatable({
		rig = rig, skin = skin, eyes = eyes, bubble = bubble, jet = Geo.puffs(chest, true, main:Lerp(WHITE, 0.3)), smoke = Geo.puffs(chest, false, rgb("3b3f45")), label = label, color = main,
		phase = seat, much = 0, fallen = 0, kick = 0, heading = 0, clock = seat, down = false,
	}, Robot) :: any
end
export type Doing = { vx: number, vz: number, down: boolean, dash: boolean, fire: boolean, hit: boolean, shield: boolean, joy: boolean }
function Robot.pose(self: Robot, x: number, z: number, a: number, how: Doing, dt: number)
	self.clock += dt
	local function k(rate: number): number
		return 1 - math.exp(-rate * dt)
	end
	local speed = math.sqrt(how.vx * how.vx + how.vz * how.vz)
	self.much += ((if how.dash or how.down then 0 else math.min(1, speed / 6)) - self.much) * k(12)
	self.fallen += ((if how.down then 1 else 0) - self.fallen) * k(if how.down then 9 else 5)
	self.kick = if how.fire then 1 else self.kick * math.exp(-16 * dt)
	-- Las piernas van hacia donde se mueve, o de reversa cuando se aleja de lo que mira.
	local to, going = a, math.atan2(how.vx, how.vz)
	if speed > 0.6 then
		to = if math.cos(going - a) < -0.2 then going + math.pi else going
	end
	self.heading += Geo.turnTo(self.heading, to) * k(if speed > 0.6 then 12 else 4)
	self.phase = (self.phase + dt * (3 + speed * 1.5) * (if math.cos(going - self.heading) < 0 then -1 else 1)) % (2 * math.pi)
	local fallen, much = self.fallen, self.much
	local bob = math.abs(math.sin(self.phase)) * 0.07 * much
	local hop = if how.joy then math.abs(math.sin(self.clock * 6)) * 0.5 else 0
	local low = if how.dash then 0.17 else 0
	local ahead, side = how.vx * math.sin(a) + how.vz * math.cos(a), how.vx * math.cos(a) - how.vz * math.sin(a)
	local joints = self.rig.at
	joints.torso = at(x, 0.98 + bob - fallen * 0.52 - low + hop, z) * tilt(0, a, 0) * tilt(ahead * 0.014 - self.kick * 0.05 + fallen * 0.75, 0, -side * 0.014 + fallen * 0.18)
	joints.bubble = at(x, 1.1, z)
	walkOn(self.rig, at(x, 0.92 - fallen * 0.5 - low + hop, z) * tilt(0, self.heading, 0), 0.24, 0.44, self.phase, much, 0.16 + fallen * 1.15 + (if how.dash then 0.5 else 0))
	self.rig:flush()
	flash(self.skin, how.hit)
	self.bubble.Transparency = if how.shield then 0 else 1
	if how.down ~= self.down then
		self.down = how.down
		for _, eye in self.eyes do
			eye.Color = if how.down then rgb("20343a") else rgb("7ff0ff")
		end
	end
	self.jet.Rate = if how.dash then 90 else 0
	self.smoke.Rate = if how.down then 8 else 0
end
-- La punta del cañón.
function Model.muzzle(x: number, z: number, a: number): Vector3
	return (at(x, 1.48, z) * tilt(0, a, 0) * at(-0.76, 0, 1.1)).Position
end

local Foe = {}
Foe.__index = Foe
export type Foe = typeof(setmetatable({} :: {
	kind: number, rig: Geo.Rig, skin: Skin, eyes: { BasePart }, laser: BasePart?, smoke: ParticleEmitter?, turn: number, phase: number, raise: number, clock: number, armed: boolean,
}, Foe))
function Model.foe(parent: Instance, kind: number): Foe
	local rig = Geo.rig(parent)
	local box, ball, rod = adder(rig)
	local eyes: { BasePart } = {}
	local laser: BasePart? = nil
	local smoke: ParticleEmitter? = nil
	if kind == 1 then
		-- El corredor: un cangrejo con una sierra alrededor.
		local orange = rgb("e8791f")
		ball("body", 1.24, 0.9, 1.3, at(0, 0.62, 0), orange)
		ball("body", 1.2, 0.5, 1.26, at(0, 0.42, 0), DARK)
		box("body", 0.16, 0.16, 1.1, at(0, 1, 0), LIGHT)
		box("body", 0.7, 0.2, 0.2, at(0, 0.68, 0.56), DARK)
		for _, s in { -1, 1 } do
			table.insert(eyes, ball("body", 0.2, 0.2, 0.2, at(s * 0.17, 0.7, 0.66), rgb("ff6a2e"), M.Neon))
			for _, z in { -0.4, 0, 0.4 } do
				rig:add("body", Geo.bar(rig.model, 0.07, V(s * 0.42, 0.5, z), V(s * 0.88, 0.62, z * 1.3), GREY))
				rig:add("body", Geo.bar(rig.model, 0.045, V(s * 0.88, 0.62, z * 1.3), V(s * 1.02, 0.02, z * 1.5), GREY))
			end
			box("body", 0.1, 0.4, 0.1, at(s * 0.28, 1.1, -0.1) * tilt(-0.3, 0, -s * 0.3), LIGHT)
		end
		rod("saw", 0.88, 0.05, at(0, 0.42, 0), GREY, M.Metal)
		for i = 0, 7 do
			box("saw", 0.2, 0.05, 0.2, tilt(0, i * math.pi / 4, 0) * at(0.92, 0.42, 0) * tilt(0, math.pi / 4, 0), LIGHT, M.Metal)
		end
	elseif kind == 2 then
		-- El tirador: tres patas debajo de una torreta.
		rod("legs", 0.36, 0.3, at(0, 0.86, 0), DARK)
		for i = 0, 2 do
			local a = i / 3 * math.pi * 2
			local c, s = math.cos(a), math.sin(a)
			rig:add("legs", Geo.bar(rig.model, 0.1, V(c * 0.3, 0.85, s * 0.3), V(c * 0.8, 0.98, s * 0.8), GREY, M.Metal))
			rig:add("legs", Geo.bar(rig.model, 0.07, V(c * 0.8, 0.98, s * 0.8), V(c * 1.02, 0.05, s * 1.02), GREY, M.Metal))
			rod("legs", 0.16, 0.1, at(c * 1.02, 0.05, s * 1.02), DARK)
		end
		local plum = rgb("7440b8")
		ball("body", 1.2, 1.02, 1.2, at(0, 1.42, 0), plum)
		ball("body", 1.14, 0.6, 1.14, at(0, 1.2, 0), DARK)
		box("body", 0.16, 0.14, 1, at(0, 1.89, 0), LIGHT)
		rod("body", 0.14, 0.9, at(0, 1.35, 0.72) * tilt(math.pi / 2, 0, 0), DARK)
		rod("body", 0.19, 0.08, at(0, 1.35, 1.14) * tilt(math.pi / 2, 0, 0), LIGHT, M.Metal)
		box("body", 0.5, 0.36, 0.36, at(0, 1.46, -0.58), GREY)
		table.insert(eyes, ball("body", 0.24, 0.24, 0.2, at(0, 1.72, 0.48), rgb("ff5fd0"), M.Neon))
		table.insert(eyes, ball("body", 0.24, 0.24, 0.14, at(0, 1.35, 1.2), rgb("ff3d9a"), M.Neon))
		-- La raya que avisa a dónde va a tirar.
		local line = box("body", 0.06, 0.03, 15, at(0, 1.35, 8.8), rgb("ff2e8a"), M.Neon)
		line.Transparency, line.CastShadow = 1, false
		laser = line
	else
		-- El coloso: cuatro veces un robot, con dos martillos por brazos.
		local red, iron, bone = rgb("a3262b"), rgb("3c434c"), rgb("d9cdb4")
		box("torso", 1.9, 0.8, 1.5, at(0, 0, 0), iron, M.Metal)
		rod("torso", 0.75, 0.5, at(0, 0.55, 0), DARK)
		local chest = box("torso", 2.9, 1.3, 2.1, at(0, 1.55, 0), red)
		ball("torso", 3.5, 2, 2.5, at(0, 1.7, 0), red)
		box("torso", 2.3, 0.35, 1.8, at(0, 0.9, 0), iron, M.Metal)
		box("torso", 1.9, 1.4, 0.7, at(0, 1.6, -1.25), iron, M.Metal)
		box("torso", 1.15, 0.8, 1, at(0, 2.9, 0.35), iron, M.Metal)
		box("torso", 1.2, 0.2, 1.05, at(0, 3.32, 0.36), red)
		table.insert(eyes, ball("torso", 0.9, 0.9, 0.3, at(0, 1.5, 1.24), rgb("ff5a2a"), M.Neon))
		for _, s in { -1, 1 } do
			rod("torso", 0.24, 1.3, at(s * 0.62, 2.6, -1.35) * tilt(-0.25, 0, 0), DARK)
			ball("torso", 1.45, 1.45, 1.45, at(s * 1.9, 2.05, 0), red)
			box("torso", 0.28, 0.9, 0.28, at(s * 2.15, 2.9, 0) * tilt(0, 0, -s * 0.35), bone)
			box("torso", 0.2, 0.9, 0.2, at(s * 0.66, 3.45, 0.2) * tilt(0, 0, -s * 0.6), bone)
			table.insert(eyes, box("torso", 0.34, 0.14, 0.06, at(s * 0.26, 2.94, 0.87) * tilt(0, 0, s * 0.3), rgb("ffb03a"), M.Neon))
			local arm = if s > 0 then "armLeft" else "armRight"
			rod(arm, 0.3, 1, at(0, -0.45, 0.05), DARK)
			box(arm, 0.9, 1.1, 0.95, at(0, -1.4, 0.2), red)
			box(arm, 1.02, 0.5, 1.08, at(0, -1.95, 0.22), iron, M.Metal)
		end
		for _, side in { "Left", "Right" } do
			ball("thigh" .. side, 0.9, 0.9, 0.9, at(0, 0, 0), DARK)
			box("thigh" .. side, 0.7, 1.1, 0.8, at(0, -0.5, 0), red)
			rod("shin" .. side, 0.32, 0.8, tilt(0, 0, math.pi / 2), DARK)
			box("shin" .. side, 0.72, 0.9, 0.8, at(0, -0.5, 0), iron, M.Metal)
			box("shin" .. side, 1, 0.4, 1.5, at(0, -1.06, 0.2), DARK)
		end
		smoke = Geo.puffs(chest, false, rgb("2c2f34"))
	end
	return setmetatable({ kind = kind, rig = rig, skin = skinOf(rig), eyes = eyes, laser = laser, smoke = smoke, turn = 0, phase = 0, raise = 0, clock = math.random() * 6, armed = false }, Foe)
end
-- `born` va de 0 a 1 mientras sale del piso.
function Foe.pose(self: Foe, x: number, z: number, a: number, how: { speed: number, marks: number, life: number, born: number }, dt: number)
	self.clock += dt
	local joints, speed, now = self.rig.at, how.speed, self.clock
	local ready, stomp, hit = bit32.btest(how.marks, 1), bit32.btest(how.marks, 2), bit32.btest(how.marks, 4)
	local out = (1 - how.born) * (if self.kind == 3 then -6 else -2)
	local bob = math.sin(now * 11) * 0.05 * math.min(1, speed / 3)
	if self.kind == 1 then
		self.turn = (self.turn + dt * 11) % (2 * math.pi)
		joints.body = at(x, bob + out, z) * tilt(0, a, 0) * tilt(bob * 0.9, 0, math.sin(now * 14) * 0.06 * math.min(1, speed / 3))
		joints.saw = at(x, bob + out, z) * tilt(0, self.turn, 0)
	elseif self.kind == 2 then
		joints.legs = at(x, out, z) * tilt(0, now * 0.6, 0)
		joints.body = at(x, bob + out, z) * tilt(0, a, 0)
		if ready ~= self.armed then
			self.armed = ready;
			(self.laser :: BasePart).Transparency = if ready then 0.45 else 1
			self.eyes[2].Color = if ready then rgb("ffe0f0") else rgb("ff3d9a")
		end
	else
		local angry = how.life < 0.45
		self.phase = (self.phase + dt * (1.2 + speed * 1.1)) % (2 * math.pi)
		self.raise += ((if stomp then 1 else 0) - self.raise) * (1 - math.exp(-(if stomp then 5 else 22) * dt))
		local raise, much = self.raise, math.min(1, speed / 2)
		local base = at(x + (if angry then math.sin(now * 42) * 0.02 else 0), out, z) * tilt(0, a, 0)
		walkOn(self.rig, base * at(0, 2.3, 0), 0.72, 1.05, self.phase, much * 0.55, 0.12 + raise * 0.15)
		local torso = base * at(0, 2.5 + math.abs(math.sin(self.phase)) * 0.12 * much - raise * 0.1, 0) * tilt(0.06 - raise * 0.16, math.sin(self.phase) * 0.07 * much, 0)
		joints.torso = torso
		for i, arm in { "armRight", "armLeft" } do
			local s = if i == 1 then -1 else 1
			joints[arm] = torso * at(s * 2.1, 2, 0) * tilt(-raise * 2.7 + math.sin(self.phase + i * math.pi) * 0.3 * much, 0, s * (0.12 + raise * 0.16))
		end
		if stomp ~= self.armed then
			self.armed = stomp
			self.eyes[1].Color = if stomp then rgb("fff0b0") else rgb("ff5a2a")
		end
		if self.smoke then
			self.smoke.Rate = if angry then 14 else 0
		end
	end
	self.rig:flush()
	flash(self.skin, hit)
end
function Foe.away(self: Foe)
	for joint in self.rig.at do
		self.rig.at[joint] = AWAY
	end
	self.rig:flush()
	if self.smoke then
		self.smoke.Rate = 0
	end
end

-- Muchas cosas iguales que van y vienen: se piden con `put` en cada cuadro y `flush` guarda las que sobran.
local Crowd = {}
Crowd.__index = Crowd
export type Crowd = typeof(setmetatable({} :: { parts: { BasePart }, n: number, had: number, colors: { Color3 }, moved: { BasePart }, cfs: { CFrame } }, Crowd))
function Model.crowd(most: number, make: () -> BasePart): Crowd
	local parts, colors = {}, {}
	for i = 1, most do
		local p = make()
		p.CFrame = Geo.studs(AWAY)
		p.CastShadow = false
		parts[i], colors[i] = p, p.Color
	end
	return setmetatable({ parts = parts, n = 0, had = 0, colors = colors, moved = {}, cfs = {} }, Crowd)
end
function Crowd.put(self: Crowd, cf: CFrame, color: Color3?)
	if self.n >= #self.parts then
		return
	end
	self.n += 1
	local p = self.parts[self.n]
	if color and self.colors[self.n] ~= color then
		p.Color, self.colors[self.n] = color, color
	end
	table.insert(self.moved, p)
	table.insert(self.cfs, Geo.studs(cf))
end
function Crowd.flush(self: Crowd)
	for i = self.n + 1, self.had do
		table.insert(self.moved, self.parts[i])
		table.insert(self.cfs, Geo.studs(AWAY))
	end
	if #self.moved > 0 then
		workspace:BulkMoveTo(self.moved, self.cfs, Enum.BulkMoveMode.FireCFrameChanged)
	end
	self.had, self.n = self.n, 0
	table.clear(self.moved)
	table.clear(self.cfs)
end

-- Golpes, estallidos y pulsos.
local Lights = {}
Lights.__index = Lights
type Piece = { x: number, y: number, z: number, vx: number, vy: number, vz: number, turn: number, life: number, color: Color3 }
export type Lights = typeof(setmetatable({} :: {
	spots: { { part: BasePart, spark: ParticleEmitter, smoke: ParticleEmitter } }, next: number, domes: { { part: BasePart, age: number, far: number, x: number, z: number } }, dome_: number,
	scrap: Crowd, pieces: { Piece }, zone: BasePart, fill: BasePart,
}, Lights))
local MOST = 48
function Model.lights(parent: Instance): Lights
	local spots, domes = {}, {}
	for i = 1, 8 do
		local p = Geo.box(parent, 0.3, 0.3, 0.3, AWAY, WHITE)
		p.Transparency = 1
		spots[i] = { part = p, spark = Geo.puffs(p, true, WHITE), smoke = Geo.puffs(p, false, rgb("4a4e55")) }
	end
	for i = 1, 4 do
		local p = Geo.ball(parent, 1, 1, 1, AWAY, WHITE, M.Neon)
		p.Transparency, p.CastShadow = 1, false
		domes[i] = { part = p, age = 9, far = 1, x = 0, z = 0 }
	end
	local zone = Geo.cylinder(parent, Rules.STOMP, 0.05, AWAY, rgb("ff4a1c"), M.Neon)
	local fill = Geo.cylinder(parent, Rules.STOMP, 0.06, AWAY, rgb("ff7a2c"), M.Neon)
	zone.Transparency, fill.Transparency, zone.CastShadow, fill.CastShadow = 0.75, 0.55, false, false
	return setmetatable({
		spots = spots, next = 0, domes = domes, dome_ = 0, pieces = {}, zone = zone, fill = fill,
		scrap = Model.crowd(MOST, function()
			return Geo.box(parent, 0.32, 0.2, 0.26, AWAY, GREY, M.Metal)
		end),
	}, Lights)
end
function Lights.spark(self: Lights, where: Vector3, color: Color3, many: number, smoke: number)
	self.next = self.next % #self.spots + 1
	local spot = self.spots[self.next]
	spot.part.CFrame = Geo.studs(at(where))
	spot.spark.Color = ColorSequence.new(color)
	spot.spark:Emit(many)
	if smoke > 0 then
		spot.smoke:Emit(smoke)
	end
end
function Lights.burst(self: Lights, where: Vector3, big: number, colors: { Color3 })
	self:spark(where, rgb("ffc168"), math.floor(14 * big), math.ceil(3 * big))
	for i = 1, math.floor(4 + big * 4) do
		if #self.pieces >= MOST then
			table.remove(self.pieces, 1)
		end
		local a, v = math.random() * 2 * math.pi, (3 + big * 2.2) * (0.4 + math.random() * 0.8)
		table.insert(self.pieces, { x = where.X, y = where.Y + math.random() * 0.6, z = where.Z, vx = math.cos(a) * v, vz = math.sin(a) * v, vy = 3 + math.random() * (3 + big * 2), turn = math.random() * 6, life = 1.5 + math.random(), color = colors[(i - 1) % #colors + 1] })
	end
end
function Lights.dome(self: Lights, x: number, z: number, color: Color3, far: number)
	self.dome_ = self.dome_ % #self.domes + 1
	local d = self.domes[self.dome_]
	d.age, d.far, d.x, d.z, d.part.Color = 0, far, x, z, color
	self:spark(V(x, 0.5, z), color, 30, 6)
end
-- Dónde va a pisar el coloso: se llena. Con `k` en 0 se quita.
function Lights.warn(self: Lights, x: number, z: number, k: number)
	self.zone.CFrame = if k > 0 then Geo.studs(at(x, 0.04, z)) * tilt(0, 0, math.pi / 2) else Geo.studs(AWAY)
	self.fill.CFrame = if k > 0 then Geo.studs(at(x, 0.05, z)) * tilt(0, 0, math.pi / 2) else Geo.studs(AWAY)
	if k > 0 then
		local wide = Rules.STOMP * 2 * math.min(1, k) * Geo.SCALE
		self.fill.Size = Vector3.new(0.18, wide, wide)
	end
end
function Lights.move(self: Lights, dt: number)
	for _, d in self.domes do
		if d.age < 0.6 then
			d.age += dt
			local k = math.min(1, d.age / 0.42)
			local r = d.far * (1 - (1 - k) ^ 2.4)
			d.part.Size = Vector3.new(r * 2, r * 1.24, r * 2) * Geo.SCALE
			d.part.CFrame = Geo.studs(if d.age < 0.6 then at(d.x, 0, d.z) else AWAY)
			d.part.Transparency = math.min(1, 0.55 + d.age * 0.75)
		end
	end
	for i = #self.pieces, 1, -1 do
		local p = self.pieces[i]
		p.life -= dt
		p.vy -= 16 * dt
		p.x += p.vx * dt
		p.y += p.vy * dt
		p.z += p.vz * dt
		if p.y < 0.1 then
			p.y, p.vy, p.vx, p.vz = 0.1, math.abs(p.vy) * 0.38, p.vx * 0.7, p.vz * 0.7
		end
		p.turn += dt * (math.abs(p.vx) + math.abs(p.vy) + math.abs(p.vz)) * 1.2
		if p.life <= 0 then
			table.remove(self.pieces, i)
		else
			self.scrap:put(at(p.x, p.y, p.z) * tilt(p.turn, p.turn * 0.7, 0), p.color)
		end
	end
	self.scrap:flush()
end

-- Una cápsula flotante: verde repara y azul carga el pulso.
function Model.gift(parent: Instance, kind: number): Geo.Rig
	local rig = Geo.rig(parent)
	local color = if kind == 1 then rgb("5fc8ff") else rgb("57ff8e")
	rig:add("floor", Geo.cylinder(rig.model, 0.7, 0.08, at(0, 0.05, 0), DARK))
	rig:add("floor", Geo.cylinder(rig.model, 0.56, 0.1, at(0, 0.06, 0), color, M.Neon))
	local shell = rig:add("gem", Geo.box(rig.model, 0.8, 0.8, 0.8, CFrame.identity, color, M.Glass))
	shell.Transparency = 0.4
	if kind == 1 then
		rig:add("gem", Geo.box(rig.model, 0.16, 0.5, 0.16, tilt(0, 0, 0.5), WHITE, M.Neon))
	else
		rig:add("gem", Geo.box(rig.model, 0.16, 0.5, 0.16, CFrame.identity, WHITE, M.Neon))
		rig:add("gem", Geo.box(rig.model, 0.5, 0.16, 0.16, CFrame.identity, WHITE, M.Neon))
	end
	return rig
end
function Model.placeGift(rig: Geo.Rig, x: number, z: number, now: number)
	rig.at.floor = at(x, 0, z)
	rig.at.gem = at(x, 1.05 + math.sin(now * 2.4 + x) * 0.14, z) * tilt(0, now * 1.5, 0)
	rig:flush()
end
function Model.hideGift(rig: Geo.Rig)
	rig.at.floor, rig.at.gem = AWAY, AWAY
	rig:flush()
end

return Model
