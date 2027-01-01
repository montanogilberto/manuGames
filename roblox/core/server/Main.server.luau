--!strict
-- Votación, partida, resultados, y otra vez. Quien llega a media partida toma el lugar de una computadora.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Config = require(ReplicatedStorage.Shared.Config)
local Rules = require(ReplicatedStorage.Shared.Rules)
local Match = require(script.Parent.Match)
local Saves = require(script.Parent.Saves)

local VOTE_S, RESULTS_S, OPTIONS = 12, 9, 3
local BOTS = { "Jaguar Bot", "Lobo Bot", "Zorro Bot", "Colibrí Bot", "Tortuga Bot", "Iguana Bot" }

local Remotes = (ReplicatedStorage :: any).Remotes
local Round, State, Act, Vote, Ready = Remotes.Round, Remotes.State, Remotes.Act, Remotes.Vote, Remotes.Ready

type Guest = { seat: number, vote: string? }
-- Solo quienes ya cargaron el juego.
local guests: { [Player]: Guest } = {}
local phase = "wait"
local left = 0
local options: { { id: string, name: string } } = {}
local rows: { any } = {}
local match: any = nil
local id, steps, late = 0, 0, 0
local lastMap = ""

local function count(): number
	local n = 0
	for _ in guests do
		n += 1
	end
	return n
end

-- En qué va el servidor, contado para una persona.
local function tell(player: Player)
	local guest = guests[player]
	if phase == "vote" then
		local votes: { [string]: number } = {}
		for _, o in options do
			votes[o.id] = 0
		end
		for _, g in guests do
			if g.vote then
				votes[g.vote] += 1
			end
		end
		Round:FireClient(player, { phase = "vote", left = left, options = options, votes = votes, mine = guest.vote })
	elseif phase == "play" then
		Round:FireClient(player, { phase = "play", id = id, map = match.map, seat = guest.seat, nicks = match.nicks })
	elseif phase == "results" then
		Round:FireClient(player, { phase = "results", left = left, rows = rows, seat = guest.seat })
	end
end
local function tellAll()
	for player in guests do
		tell(player)
	end
end

local function vote()
	phase, left, match, options = "vote", VOTE_S, nil, {}
	-- Opciones al azar, sin repetir el mapa anterior si hay de dónde escoger.
	local pool = {}
	for _, map in Config.maps do
		if map.id ~= lastMap or #Config.maps <= OPTIONS then
			table.insert(pool, map)
		end
	end
	while #options < OPTIONS and #pool > 0 do
		table.insert(options, table.remove(pool, math.random(#pool)) :: any)
	end
	for _, guest in guests do
		guest.seat, guest.vote = 0, nil
	end
	tellAll()
end

local function play()
	-- Gana el más votado; un empate se decide al azar.
	local best, tied = -1, {}
	for _, o in options do
		local n = 0
		for _, guest in guests do
			if guest.vote == o.id then
				n += 1
			end
		end
		if n > best then
			best, tied = n, {}
		end
		if n == best then
			table.insert(tied, o.id)
		end
	end
	lastMap = tied[math.random(#tied)]
	local nicks: { string } = {}
	for player, guest in guests do
		if #nicks < Rules.SEATS then
			table.insert(nicks, player.DisplayName)
			guest.seat = #nicks
		end
	end
	local people = #nicks
	for i = people + 1, Rules.SEATS do
		nicks[i] = BOTS[i]
	end
	id += 1
	steps, late = 0, 0
	match = Match.new(nicks, people, lastMap)
	phase = "play"
	tellAll()
end

local function results()
	phase, left, rows = "results", RESULTS_S, match:results()
	for player, guest in guests do
		for _, row in rows do
			if row.seat == guest.seat then
				Saves.gain(player, row.gain)
			end
		end
	end
	tellAll()
end

local function send()
	local view = match:view()
	for player, guest in guests do
		State:FireClient(player, id, view, if guest.seat > 0 then match:mine(guest.seat) else nil)
	end
end

Ready.OnServerEvent:Connect(function(player: Player)
	if guests[player] or not player.Parent then
		return
	end
	local guest: Guest = { seat = 0 }
	guests[player] = guest
	if phase == "play" then
		for seat = 1, Rules.SEATS do
			if match:free(seat) then
				match:take(seat, player.DisplayName)
				guest.seat = seat
				break
			end
		end
		-- Los demás deben ver su nombre.
		tellAll()
	elseif phase == "wait" then
		vote()
	else
		tell(player)
	end
end)

Vote.OnServerEvent:Connect(function(player: Player, choice: unknown)
	local guest = guests[player]
	if phase ~= "vote" or not guest or guest.vote == choice then
		return
	end
	for _, o in options do
		if o.id == choice then
			guest.vote = o.id
			tellAll()
			return
		end
	end
end)

Act.OnServerEvent:Connect(function(player: Player, which: unknown, n: unknown, inputs: unknown)
	local guest = guests[player]
	if phase == "play" and which == id and guest and guest.seat > 0 then
		match:act(guest.seat, n, inputs)
	end
end)

Players.PlayerAdded:Connect(Saves.open)
for _, player in Players:GetPlayers() do
	Saves.open(player)
end
Players.PlayerRemoving:Connect(function(player: Player)
	local guest = guests[player]
	guests[player] = nil
	Saves.close(player)
	if guest and guest.seat > 0 and phase == "play" then
		match:leave(guest.seat)
	end
	if count() == 0 then
		phase, match = "wait", nil
	elseif phase == "vote" then
		tellAll()
	end
end)

RunService.Heartbeat:Connect(function(dt: number)
	if phase == "play" then
		-- Si el servidor se atrasa mucho, la partida va más lenta en vez de dar un salto.
		late = math.min(late + dt, 0.25)
		while late >= Rules.STEP and phase == "play" do
			late -= Rules.STEP
			match:step()
			steps += 1
			if match.over then
				send()
				results()
			elseif steps % Rules.SEND_EVERY == 0 then
				send()
			end
		end
	elseif phase ~= "wait" then
		left -= dt
		if left <= 0 then
			if phase == "vote" then
				play()
			else
				vote()
			end
		end
	end
end)
