--!strict
-- El cuerpo de una persona: brazos y piernas que llegan a donde se les pide. En su espacio, +Z es adelante y +X la izquierda.
local Geo = require(script.Parent.Geo)
local Person = {}

local rgb = Color3.fromHex
local V = Vector3.new
-- Cada mitad de la pierna y del brazo, para alguien de tamaño 1 (1.8 m).
local LEG, ARM = 0.45, 0.31
local SKINS = { "d9a47a", "8d5a3a", "f0c7a0", "b97a50", "6b422a", "e6b48c", "c68a5e", "a56c47" }
local HAIR = { "2a1c14", "17120f", "5a3a22", "15130f", "0f0d0c", "7a5230", "2f2118", "1d1714" }

export type Look = { shirt: Color3, second: Color3, shorts: Color3, sleeves: boolean, helmet: Color3?, gloves: Color3? }
-- Medidas de alguien de tamaño 1, en metros. `feet` son los tobillos; primero la izquierda.
export type Pose = {
	hips: Vector3, torso: CFrame, head: CFrame?, feet: { Vector3 }, hands: { Vector3 },
	knees: Vector3?, elbows: Vector3?, toes: number?,
}

-- Agrega las piezas al cuerpo `rig`. `seat` cambia la piel y el pelo.
function Person.dress(rig: Geo.Rig, seat: number, look: Look, size: number): Part
	local skin, hair = rgb(SKINS[(seat - 1) % 8 + 1]), rgb(HAIR[(seat - 1) % 8 + 1])
	local k = size
	local at = CFrame.new
	local function box(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3): Part
		return rig:add(joint, Geo.box(rig.model, x * k, y * k, z * k, cf.Rotation + cf.Position * k, color))
	end
	local function ball(joint: string, x: number, y: number, z: number, cf: CFrame, color: Color3): Part
		return rig:add(joint, Geo.ball(rig.model, x * k, y * k, z * k, cf.Rotation + cf.Position * k, color))
	end
	for _, side in { "Left", "Right" } do
		-- Cada hueso apunta hacia -Z de su articulación.
		ball("thigh" .. side, 0.2, 0.2, LEG + 0.14, CFrame.identity, if look.sleeves then look.shorts else skin)
		box("thigh" .. side, 0.215, 0.215, LEG * 0.62, at(0, 0, LEG * 0.16), look.shorts)
		ball("shin" .. side, 0.155, 0.155, LEG + 0.12, CFrame.identity, if look.sleeves then look.shorts else skin)
		box("shin" .. side, 0.145, 0.145, LEG * 0.55, at(0, 0, -LEG * 0.2), if look.sleeves then look.shorts else look.second)
		box("shoe" .. side, 0.13, 0.1, 0.3, at(0, -0.03, 0.06), rgb("f4f4f0"))
		ball("upper" .. side, 0.15, 0.15, ARM + 0.1, CFrame.identity, look.shirt)
		ball("fore" .. side, 0.11, 0.11, ARM + 0.08, CFrame.identity, if look.sleeves then look.shirt else skin)
		ball("hand" .. side, 0.14, 0.14, 0.14, CFrame.identity, look.gloves or skin)
	end
	-- El torso se arma desde la cadera.
	local chest = box("chest", 0.4, 0.44, 0.23, at(0, 0.32, 0), look.shirt)
	ball("chest", 0.5, 0.2, 0.26, at(0, 0.5, 0), look.shirt)
	box("chest", 0.405, 0.09, 0.235, at(0, 0.3, 0), look.second)
	box("chest", 0.36, 0.18, 0.24, at(0, 0.03, 0), look.shorts)
	box("chest", 0.11, 0.12, 0.11, at(0, 0.62, 0), skin)
	ball("head", 0.27, 0.32, 0.29, CFrame.identity, skin)
	if look.helmet then
		ball("head", 0.33, 0.29, 0.38, at(0, 0.07, -0.01), look.helmet)
		box("head", 0.08, 0.05, 0.37, at(0, 0.2, -0.01), look.second)
	else
		ball("head", 0.29, 0.22, 0.3, at(0, 0.09, -0.025), hair)
	end
	for _, s in { -1, 1 } do
		ball("head", 0.04, 0.05, 0.03, at(s * 0.06, 0.01, 0.137), rgb("16181c"))
	end
	return chest
end

-- La rodilla o el codo: donde se juntan dos huesos de largo `long`, doblados hacia `toward`.
local function joint(a: Vector3, b: Vector3, long: number, toward: Vector3): (Vector3, Vector3)
	local line = b - a
	if line.Magnitude < 0.05 then
		line = V(0, -0.05, 0)
	end
	local far = math.min(line.Magnitude, long * 1.98)
	local dir = line.Unit
	local side = toward - dir * toward:Dot(dir)
	side = if side.Magnitude < 0.01 then V(0, 0, 1) else side.Unit
	return a + dir * (far / 2) + side * math.sqrt(long * long - far * far / 4), a + dir * far
end

-- Mueve las articulaciones. `base` está en metros de verdad; lo demás se multiplica por `size`.
function Person.set(rig: Geo.Rig, base: CFrame, pose: Pose, size: number)
	local at = rig.at
	local function spot(p: Vector3): Vector3
		return p * size
	end
	local torso = CFrame.new(spot(pose.hips)) * pose.torso
	at.chest = base * torso
	at.head = base * torso * CFrame.new(0, 0.8 * size, 0.01 * size) * (pose.head or pose.torso:Inverse())
	local function limb(name: string, a: Vector3, b: Vector3)
		at[name] = base * CFrame.lookAt((a + b) / 2, b, V(0.03, 0.1, 1))
	end
	local knees, elbows = pose.knees or V(0, 0.1, 1), pose.elbows or V(0, -0.5, -0.8)
	for i, side in { "Left", "Right" } do
		local s = if i == 1 then 1 else -1
		local hip = (torso * CFrame.new(s * 0.1 * size, 0, 0)).Position
		local knee, ankle = joint(hip, spot(pose.feet[i]), LEG * size, knees + V(s * 0.12, 0, 0))
		limb("thigh" .. side, hip, knee)
		limb("shin" .. side, knee, ankle)
		at["shoe" .. side] = base * CFrame.new(ankle) * CFrame.Angles(pose.toes or 0, s * 0.12, 0)
		local shoulder = (torso * CFrame.new(s * 0.25 * size, 0.5 * size, 0)).Position
		local elbow, hand = joint(shoulder, spot(pose.hands[i]), ARM * size, elbows + V(s * 0.5, 0, 0))
		limb("upper" .. side, shoulder, elbow)
		limb("fore" .. side, elbow, hand)
		at["hand" .. side] = base * CFrame.new(hand)
	end
end

-- Parado, caminando o corriendo. `phase` avanza con los pasos y `run` va de 0 a 1.
function Person.stride(phase: number, run: number, low: number): Pose
	local feet, hands = {}, {}
	for i = 1, 2 do
		local s = if i == 1 then 1 else -1
		local t = phase + (if i == 1 then 0 else math.pi)
		feet[i] = V(s * (0.12 + low * 0.14), 0.09 + math.max(0, math.cos(t)) * 0.34 * run, math.sin(t) * 0.5 * run)
		-- Cada brazo va con la pierna del otro lado.
		hands[i] = V(s * (0.33 + low * 0.12), 0.98 + run * 0.14 - low * 0.05, 0.06 + low * 0.25 - math.sin(t) * 0.36 * run)
	end
	return {
		hips = V(0, 0.95 - run * 0.05 - low * 0.16 + math.abs(math.sin(phase)) * 0.05 * run, 0),
		torso = CFrame.Angles(run * 0.22 + low * 0.3, math.sin(phase) * 0.12 * run, 0), feet = feet, hands = hands,
	}
end

-- Entre dos posturas.
function Person.mix(a: Pose, b: Pose, k: number): Pose
	return {
		hips = a.hips:Lerp(b.hips, k), torso = a.torso:Lerp(b.torso, k), head = if b.head and k > 0.5 then b.head else a.head,
		feet = { a.feet[1]:Lerp(b.feet[1], k), a.feet[2]:Lerp(b.feet[2], k) }, hands = { a.hands[1]:Lerp(b.hands[1], k), a.hands[2]:Lerp(b.hands[2], k) },
		knees = if k > 0.5 then b.knees else a.knees, elbows = if k > 0.5 then b.elbows else a.elbows, toes = Geo.mix(a.toes or 0, b.toes or 0, k),
	}
end

return Person
