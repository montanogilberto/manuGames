--!strict
-- Sonidos cortos con los que ya trae Roblox: no hay archivos que subir.
local SoundService = game:GetService("SoundService")
local Sounds = {}

local FILES: { [string]: string } = {
	ping = "rbxasset://sounds/electronicpingshort.wav",
	jump = "rbxasset://sounds/action_jump.mp3",
	land = "rbxasset://sounds/action_jump_land.mp3",
}
local pools: { [string]: { Sound } } = {}
local at: { [string]: number } = {}
for name, file in FILES do
	pools[name], at[name] = {}, 0
	for i = 1, 4 do
		local sound = Instance.new("Sound")
		sound.SoundId = file
		sound.Parent = SoundService
		pools[name][i] = sound
	end
end

function Sounds.play(name: string, speed: number, volume: number)
	at[name] = at[name] % 4 + 1
	local sound = pools[name][at[name]]
	sound.PlaybackSpeed = speed
	sound.Volume = volume
	sound:Play()
end
function Sounds.good()
	Sounds.play("ping", 1.3, 0.4)
	task.delay(0.12, Sounds.play, "ping", 1.75, 0.4)
end
function Sounds.bad()
	Sounds.play("ping", 0.45, 0.45)
end
-- La cuenta de la salida: tres iguales y uno más agudo.
function Sounds.count(n: number)
	Sounds.play("ping", if n > 0 then 1 else 2, 0.45)
end

return Sounds
