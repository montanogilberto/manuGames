--!strict
-- Votación, partida y resultados. La partida la dibuja `Play`, que es distinta en cada juego.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local StarterGui = game:GetService("StarterGui")

local Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes") :: any
local Controls = require(script.Parent.Controls)
local Geo = require(script.Parent.Geo)
local Hud = require(script.Parent.Hud)
local Play = require(script.Parent.Play)
local Sounds = require(script.Parent.Sounds)
local Stage = require(script.Parent.Stage)
local World = require(script.Parent.World)

for _, part in { Enum.CoreGuiType.Backpack, Enum.CoreGuiType.Health, Enum.CoreGuiType.EmotesMenu } do
	pcall(StarterGui.SetCoreGuiEnabled, StarterGui, part, false)
end
-- La lista de jugadores tapa el marcador durante la partida.
local function list(on: boolean)
	pcall(StarterGui.SetCoreGuiEnabled, StarterGui, Enum.CoreGuiType.PlayerList, on)
end

type Any = { [string]: any }
local world: any = nil
local shown = ""
-- El mundo se arma en cada computadora: el servidor solo lleva las reglas.
local function show(map: string)
	if shown == map then
		return
	end
	if world then
		world.folder:Destroy()
	end
	shown = map
	world = World.build(map)
	world.folder.Parent = workspace
	Stage.apply(World.LOOKS[map])
end

local game_: any = nil
local gameId = 0
local layer: Frame? = nil
local left = 0
local clock: TextLabel? = nil
local clockText = ""
local function clear()
	if layer then
		layer:Destroy()
	end
	layer, clock = nil, nil
end
local C, T = Vector2.new(0.5, 0.5), Vector2.new(0.5, 0)

local function voting(m: Any)
	clear()
	if game_ then
		game_:stop()
		game_ = nil
	end
	Controls.hide()
	list(true)
	if not world then
		show(m.options[1].id)
	end
	local all = Hud.layer()
	layer = all
	Hud.outline(Hud.text(all, T, { 0.5, 0, 0, 36 }, 900, 90, Config.name, 84, nil, Hud.GOLD, true), 5)
	Hud.outline(Hud.text(all, T, { 0.5, 0, 0, 130 }, 900, 34, Play.HELP, 22), 2)
	for i, o in m.options do
		local mine = m.mine == o.id
		local card = Hud.button(all, C, { 0.5, 0.5, (i - (#m.options + 1) / 2) * 290, 30 }, 266, 220, "", 1, World.LOOKS[o.id].card, 0, 22)
		if mine then
			local ring = Instance.new("UIStroke")
			ring.Color, ring.Thickness = Color3.new(1, 1, 1), 6
			ring.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
			ring.Parent = card
		end
		Hud.outline(Hud.text(card, C, { 0.5, 0.5, 0, -22 }, 250, 60, o.name, 42, nil, nil, true), 3)
		if o.sub then
			Hud.text(card, C, { 0.5, 0.5, 0, 14 }, 250, 26, o.sub, 18)
		end
		local n = m.votes[o.id]
		Hud.text(card, C, { 0.5, 0.5, 0, 50 }, 250, 30, if mine then `✓ {n} {if n == 1 then "voto" else "votos"}` elseif n > 0 then `{n} {if n == 1 then "voto" else "votos"}` else "Votar", 24)
		card.Activated:Connect(function()
			Remotes.Vote:FireServer(o.id)
		end)
	end
	clock, clockText = Hud.text(all, Vector2.new(0.5, 1), { 0.5, 1, 0, -60 }, 700, 40, "", 28), `{if Config.verb == "partido" then "El" else "La"} {Config.verb} empieza en %d`
	Hud.outline(clock :: TextLabel, 3)
end

local function playing(m: Any)
	-- Alguien tomó el lugar de una computadora: solo cambian los nombres.
	if game_ and gameId == m.id then
		game_:names(m.nicks)
		return
	end
	clear()
	if game_ then
		game_:stop()
	end
	list(false)
	show(m.map)
	gameId = m.id
	game_ = Play.new(world, m.map, m.seat, m.nicks, function(n: number, inputs: { { number } })
		Remotes.Act:FireServer(m.id, n, inputs)
	end)
end

local function finished(m: Any)
	clear()
	Controls.hide()
	list(true)
	if game_ then
		game_:finish()
	end
	local all = Hud.layer()
	layer = all
	local panel = Hud.frame(all, C, { 0.5, 0.5, 0, 0 }, 620, 118 + #m.rows * 54, Hud.DARK, 0.12, 22)
	Hud.text(panel, T, { 0.5, 0, 0, 16 }, 560, 50, "Resultados", 38, nil, Hud.GOLD, true)
	for i, row in m.rows do
		local mine = row.seat == m.seat
		local line = Hud.frame(panel, T, { 0.5, 0, 0, 72 + (i - 1) * 54 }, 580, 48, if mine then Hud.GOLD else Color3.new(1, 1, 1), if mine then 0.7 else 0.93, 10)
		local W, L, R = Vector2.new(0, 0.5), Enum.TextXAlignment.Left, Enum.TextXAlignment.Right
		Hud.text(line, W, { 0, 0.5, 14, 0 }, 40, 40, tostring(row.place), 26, L, if row.place == 1 then Hud.GOLD else nil, true)
		Hud.frame(line, W, { 0, 0.5, 54, 0 }, 14, 28, if row.team then Geo.TEAMS[row.team + 1] else Geo.COLORS[row.seat], 0, 5)
		local nick = Hud.text(line, W, { 0, 0.5, 80, 0 }, 270, 40, row.nick, 22, L)
		nick.TextTruncate = Enum.TextTruncate.AtEnd
		Hud.text(line, Vector2.new(1, 0.5), { 1, 0.5, -16, 0 }, 210, 40, row.note, 20, R)
		if mine and row.place == 1 then
			Sounds.good()
		end
	end
	clock, clockText = Hud.text(panel, Vector2.new(0.5, 1), { 0.5, 1, 0, -10 }, 560, 28, "", 18), "Sigue la votación en %d"
end

Remotes.Round.OnClientEvent:Connect(function(m: Any)
	left = m.left or 0
	if m.phase == "vote" then
		voting(m)
	elseif m.phase == "play" then
		playing(m)
	else
		finished(m)
	end
end)
Remotes.State.OnClientEvent:Connect(function(id: number, view: any, mine: any)
	if game_ and id == gameId then
		game_:receive(view, mine)
	end
end)

local turn = 0
RunService.RenderStepped:Connect(function(dt: number)
	Hud.fit()
	left = math.max(0, left - dt)
	if clock then
		clock.Text = string.format(clockText, math.ceil(left))
	end
	if world then
		world.move(dt)
	end
	if game_ then
		game_:frame(dt)
	elseif world then
		-- Mientras se vota, una vuelta por el mapa.
		turn += dt * 0.12
		local c = world.center
		Stage.camera(c + Vector3.new(math.sin(turn) * world.wide, world.wide * 0.45, math.cos(turn) * world.wide), c, 60)
	end
end)

-- Todo listo: el servidor contesta en qué va. (Players.LocalPlayer existe desde el principio en un LocalScript.)
assert(Players.LocalPlayer)
Remotes.Ready:FireServer()
