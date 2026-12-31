--!strict
-- El número que se guarda de cada persona y que sale en la lista de jugadores.
-- Si el guardado no responde (por ejemplo, en Studio), el juego sigue y el número vale solo para esta visita.
local DataStoreService = game:GetService("DataStoreService")
local Config = require(game:GetService("ReplicatedStorage").Shared.Config)

local Saves = {}
local ok, store = pcall(function()
	return DataStoreService:GetDataStore(Config.store)
end)
local sum = Config.keep == "sum"
local function join(a: number, b: number): number
	return if sum then a + b else math.max(a, b)
end

type Entry = { value: IntValue, base: number, here: number }
local entries: { [Player]: Entry } = {}
local function key(player: Player): string
	return "u" .. player.UserId
end

function Saves.open(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local value = Instance.new("IntValue")
	value.Name = Config.stat
	value.Parent = stats
	stats.Parent = player
	local entry: Entry = { value = value, base = 0, here = 0 }
	entries[player] = entry
	if not ok then
		return
	end
	task.spawn(function()
		local read, had = pcall(function()
			return store:GetAsync(key(player))
		end)
		if read and type(had) == "number" and entries[player] then
			entry.base = had
			value.Value = join(entry.base, entry.here)
		end
	end)
end

function Saves.gain(player: Player, more: number)
	local entry = entries[player]
	if not entry or more <= 0 then
		return
	end
	entry.here = join(entry.here, more)
	entry.value.Value = join(entry.base, entry.here)
	if not ok then
		return
	end
	task.spawn(function()
		-- Se junta con lo guardado, en vez de escribir encima: así una lectura fallida no borra nada.
		local saved, why = pcall(function()
			store:UpdateAsync(key(player), function(old: any)
				return join(if type(old) == "number" then old else 0, more)
			end)
		end)
		if not saved then
			warn("No se guardó " .. Config.stat .. ": " .. tostring(why))
		end
	end)
end

function Saves.close(player: Player)
	entries[player] = nil
end

return Saves
