--!strict
-- Cancha y tiros de basketGMO. Es shared/arcade/basket.ts en Luau, con los mismos números.
-- Todo está en metros, con el centro de la cancha en 0,0. El equipo 0 ataca a la derecha (+X).
local Rules = {}

Rules.STEP = 1 / 60
Rules.SEND_EVERY = 2
Rules.SEATS = 6
Rules.COURT = { x = 14, z = 7.6, fenceX = 15.5, fenceZ = 8.9 }
Rules.HOOP = { x = 12.35, y = 3.05, r = 0.31 }
Rules.BOARD = { x = 12.86, low = 2.88, high = 4, half = 0.95 }
Rules.ARC = { r = 6.75, z = 6.55 }
Rules.PLAYER_R = 0.5
Rules.BALL_R = 0.17
-- Segundos que tarda en llenarse la barra de un tiro, y dónde está el centro de lo verde.
Rules.CHARGE = 0.85
Rules.GREEN = 0.76
-- Soltar antes de esto es solo una finta.
Rules.FEINT = 0.2
-- Más cerca que esto no hay barra: sube directo al aro.
Rules.CLOSE = 2.7
Rules.SHOT_CLOCK = 20

function Rules.teamOf(seat: number): number
	return (seat - 1) % 2
end
function Rules.sideOf(team: number): number
	return if team == 0 then 1 else -1
end
local function hypot(x: number, z: number): number
	return math.sqrt(x * x + z * z)
end
Rules.hypot = hypot
function Rules.turn(from: number, to: number): number
	local d = math.fmod(to - from, 2 * math.pi)
	return if d > math.pi then d - 2 * math.pi elseif d < -math.pi then d + 2 * math.pi else d
end
function Rules.toHoop(team: number, x: number, z: number): number
	return hypot(Rules.sideOf(team) * Rules.HOOP.x - x, z)
end
function Rules.worthOf(team: number, x: number, z: number): number
	return if Rules.toHoop(team, x, z) > Rules.ARC.r or math.abs(z) > Rules.ARC.z then 3 else 2
end
-- La mitad de la parte verde de la barra: de lejos es más difícil.
function Rules.greenHalf(far: number): number
	return math.max(0.055, 0.12 - far * 0.0065)
end

return Rules
