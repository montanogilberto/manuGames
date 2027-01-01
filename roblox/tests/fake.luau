-- Un Roblox de mentira, con lo justo para correr los lugares en lune. El tiempo avanza solo cuando se le pide.
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local roblox = require("@lune/roblox")

local Fake = {}

local function signal()
	local all = {}
	local s = {}
	function s.Connect(_, f)
		all[f] = true
		return { Disconnect = function()
			all[f] = nil
		end }
	end
	s.Once = s.Connect
	function s.fire(...)
		for f in table.clone(all) do
			f(...)
		end
	end
	return s
end
local function copy(v: any): any
	if type(v) ~= "table" then
		return v
	end
	-- Como los RemoteEvents: ni funciones, ni tablas con números y textos mezclados.
	local out, words, numbers = {}, false, false
	for k, o in v do
		assert(type(o) ~= "function", "una función no se puede mandar")
		words, numbers = words or type(k) == "string", numbers or type(k) == "number"
		out[k] = copy(o)
	end
	assert(not (words and numbers), "tabla mezclada")
	return out
end

-- Eventos y métodos que lune no trae.
-- (Cada vez que se pide una instancia llega otro objeto igual, así que se reconocen por un número propio.)
local events: { [number]: { [string]: any } } = {}
local made = 0
local function idOf(o: any): number
	if not o:GetAttribute("fake") then
		made += 1
		o:SetAttribute("fake", made)
	end
	return o:GetAttribute("fake")
end
local function event(class: string, name: string)
	roblox.implementProperty(class, name, function(o)
		local id = idOf(o)
		events[id] = events[id] or {}
		events[id][name] = events[id][name] or signal()
		return events[id][name]
	end)
end
event("GuiButton", "Activated")
event("GuiObject", "InputBegan")
event("Instance", "Destroying")
roblox.implementMethod("Instance", "WaitForChild", function(o, name)
	return assert(o:FindFirstChild(name), `falta {name}`)
end)
roblox.implementMethod("Sound", "Play", function() end)
roblox.implementMethod("ParticleEmitter", "Emit", function() end)
-- Hacia dónde ve la cámara en un punto de la pantalla.
roblox.implementMethod("Camera", "ViewportPointToRay", function(o, x, y)
	local size, cf = o.ViewportSize, o.CFrame
	local tall = math.tan(math.rad(o.FieldOfView) / 2)
	local dir = cf.LookVector + cf.RightVector * ((x / size.X * 2 - 1) * tall * size.X / size.Y) + cf.UpVector * ((1 - y / size.Y * 2) * tall)
	return { Origin = cf.Position, Direction = dir.Unit }
end)

roblox.implementMethod("Workspace", "BulkMoveTo", function(_, parts, cfs)
	assert(#parts == #cfs, "faltan posiciones")
	for i, p in parts do
		p.CFrame = cfs[i]
	end
end)

-- Random de Roblox, con los mismos números cada vez.
local Random = { new = function(seed: number)
	local s = seed % 2147483646 + 1
	return { NextNumber = function(_, a: number, b: number)
		s = s * 16807 % 2147483647
		return a + (b - a) * s / 2147483647
	end }
end }

-- El `CFrame.lookAt` de lune 0.10 sale girado al revés; este hace lo que el de Roblox.
local CFrame = setmetatable({ lookAt = function(at, to, up)
	local look = (to - at).Unit
	local right = look:Cross(up or roblox.Vector3.new(0, 1, 0)).Unit
	return roblox.CFrame.fromMatrix(at, right, right:Cross(look), -look)
end }, { __index = roblox.CFrame })

local Place = {}
Place.__index = Place
function Fake.open(path: string)
	return setmetatable({ path = path, model = roblox.deserializePlace(fs.readFile(path)) }, Place)
end

-- Un lugar donde corren scripts: el servidor o la computadora de una persona. `services` son los de mentira.
function Place.side(self: any, tree: any, services: any)
	local side = { modules = {}, tree = tree }
	local fakeGame = { GetService = function(_, name)
		return services[name] or tree:GetService(name)
	end }
	local function run(o: any)
		local env = { game = fakeGame, script = o, workspace = services.Workspace, Random = Random, require = nil, warn = services.warn }
		env.require = function(m)
			local had = side.modules[idOf(m)]
			if had == nil then
				had = run(m)
				side.modules[idOf(m)] = had
				-- Se recuerda la última partida, para poder revisarla.
				if m.Name == "Match" or m.Name == "Play" then
					local new = had.new
					had.new = function(...)
						local made = new(...)
						side[m.Name] = made
						return made
					end
				end
			end
			return had
		end
		for _, name in { "Instance", "Vector2", "Vector3", "CFrame", "Color3", "Enum", "UDim", "UDim2", "ColorSequence", "NumberSequence", "NumberRange" } do
			env[name] = roblox[name]
		end
		env.CFrame = CFrame
		for name, v in { math = math, table = table, string = string, bit32 = bit32, os = os, coroutine = coroutine, utf8 = utf8, assert = assert, error = error, pcall = pcall, print = print, type = type, typeof = typeof, tostring = tostring, tonumber = tonumber, setmetatable = setmetatable, getmetatable = getmetatable, select = select, next = next, pairs = pairs, ipairs = ipairs, unpack = unpack } :: any do
			env[name] = v
		end
		env.task = { spawn = function(f, ...)
			f(...)
		end, delay = function() end }
		return luau.load(o.Source, { debugName = o:GetFullName(), environment = env, injectGlobals = false })()
	end
	side.run = run
	return side
end
function Place.load(self: any, path: string)
	local tree = roblox.deserializePlace(fs.readFile(self.path))
	local o = tree
	for _, name in path:split(".") do
		o = o:FindFirstChild(name)
	end
	return self:side(tree, {}).run(o)
end

local World = {}
World.__index = World
local Guest = {}
Guest.__index = Guest

function Fake.new(place: any)
	local tree = roblox.deserializePlace(fs.readFile(place.path))
	local self = setmetatable({ place = place, tree = tree, guests = {}, warnings = 0, post = {}, tick = 0, crowd = roblox.Instance.new("Folder"), added = signal(), removing = signal(), beat = signal(), remotes = {}, saved = {} }, World) :: any
	local remotes = {}
	for _, name in { "Round", "State", "Act", "Vote", "Ready" } do
		self.remotes[name] = signal()
		remotes[name] = { OnServerEvent = self.remotes[name], FireClient = function(_, player, ...)
			local guest = self.guests[player]
			local args = table.pack(...)
			for i = 1, args.n do
				args[i] = copy(args[i])
			end
			self:mail(function()
				guest.events[name].fire(table.unpack(args, 1, args.n))
			end)
		end }
	end
	local shared = tree:GetService("ReplicatedStorage")
	local services = {
		Players = { PlayerAdded = self.added, PlayerRemoving = self.removing, GetPlayers = function()
			return {}
		end },
		ReplicatedStorage = { Shared = shared.Shared, Remotes = remotes },
		RunService = { Heartbeat = self.beat },
		DataStoreService = { GetDataStore = function()
			return { GetAsync = function(_, key)
				return self.saved[key]
			end, UpdateAsync = function(_, key, f)
				self.saved[key] = f(self.saved[key])
			end }
		end },
		warn = function(...)
			self.warnings += 1
			print(...)
		end,
	}
	local side = place:side(tree, services)
	self.side = side
	side.run(tree:GetService("ServerScriptService").Game.Main)
	return self
end
-- Los mensajes tardan 80 ms de ida y 80 de vuelta, y llegan en orden.
local LATE = 5
function World.mail(self: any, f: () -> ())
	table.insert(self.post, { at = self.tick + LATE, f = f })
end
-- La partida en curso.
function World.match(self: any)
	return self.side.Match
end
function World.join(self: any, name: string, id: number, touch: boolean?)
	local tree = roblox.deserializePlace(fs.readFile(self.place.path))
	local player = roblox.Instance.new("Player")
	player.Name, player.DisplayName, player.UserId = name, name, id
	player.Parent = self.crowd
	local gui = roblox.Instance.new("Folder")
	gui.Name = "PlayerGui"
	local events, remotes = {}, {}
	for remote, server in self.remotes do
		events[remote] = signal()
		remotes[remote] = { OnClientEvent = events[remote], FireServer = function(_, ...)
			local args = table.pack(...)
			for i = 1, args.n do
				args[i] = copy(args[i])
			end
			self:mail(function()
				server.fire(player, table.unpack(args, 1, args.n))
			end)
		end }
	end
	local guest = setmetatable({ world = self, player = player, gui = gui, events = events, keys = {}, held = {}, mouse = roblox.Vector2.new(640, 200), frame = signal(), began = signal(), ended = signal(), tree = tree }, Guest) :: any
	self.guests[player] = guest
	local real = tree:GetService("ReplicatedStorage")
	local camera = roblox.Instance.new("Camera")
	camera.ViewportSize = roblox.Vector2.new(1280, 720)
	local space = roblox.Instance.new("Workspace")
	guest.space, guest.camera = space, camera
	space.CurrentCamera = camera
	local services = {
		Workspace = space,
		Players = { LocalPlayer = { WaitForChild = function()
			return gui
		end } },
		ReplicatedStorage = { WaitForChild = function(_, key)
			return if key == "Remotes" then remotes else real[key]
		end },
		RunService = { RenderStepped = guest.frame },
		StarterGui = { SetCoreGuiEnabled = function() end },
		SoundService = roblox.Instance.new("Folder"),
		UserInputService = {
			TouchEnabled = touch == true, MouseEnabled = not touch, InputBegan = guest.began, InputEnded = guest.ended, InputChanged = signal(), WindowFocusReleased = signal(),
			GetGamepadState = function()
				return {}
			end,
			GetLastInputType = function()
				return roblox.Enum.UserInputType.MouseMovement
			end,
			GetMouseLocation = function()
				return guest.mouse
			end,
			IsMouseButtonPressed = function()
				return guest.click == true
			end,
		},
		warn = warn,
	}
	self.added.fire(player)
	guest.side = self.place:side(tree, services)
	guest.scripts = tree:GetService("StarterPlayer").StarterPlayerScripts.Game
	guest.side.run(guest.scripts.Main)
	return guest
end
-- Deja un solo mapa en la votación.
function World.only(self: any, map: any)
	local config = self.side.modules[idOf(self.tree:GetService("ReplicatedStorage").Shared.Config)]
	config.maps = { map }
end
function World.run(self: any, seconds: number)
	for _ = 1, math.floor(seconds * 60 + 0.5) do
		self.tick += 1
		while self.post[1] and self.post[1].at <= self.tick do
			table.remove(self.post, 1).f()
		end
		if self.each then
			self.each()
		end
		self.beat.fire(1 / 60)
		for _, guest in self.guests do
			for key in guest.keys do
				if not guest.held[key] then
					guest.held[key] = true
					guest.began.fire({ KeyCode = roblox.Enum.KeyCode[key] }, false)
				end
			end
			for key in guest.held do
				if not guest.keys[key] then
					guest.held[key] = nil
					guest.ended.fire({ KeyCode = roblox.Enum.KeyCode[key] })
				end
			end
			guest.frame.fire(1 / 60)
		end
	end
end

function Guest.find(self: any, text: string)
	for _, o in self.gui:GetDescendants() do
		if o:IsA("TextLabel") and o.Text:find(text, 1, true) then
			return o
		end
	end
	return nil
end
function Guest.says(self: any, text: string)
	return self:find(text) ~= nil
end
function Guest.label(self: any, text: string)
	for _, o in self.space:GetDescendants() do
		if o:IsA("TextLabel") and o.Text == text then
			return true
		end
	end
	return false
end
function Guest.tap(self: any, text: string)
	self:find(text).Parent.Activated.fire()
end
function Guest.cheat(self: any, remote: string, args: { any })
	self.world.remotes[remote].fire(self.player, table.unpack(args))
end
-- Metros entre lo que se predijo aquí y lo que tiene el servidor, sin contar lo que va en camino.
function Guest.gap(self: any)
	local slip = 0
	-- Los juegos de balón no adelantan nada: solo muestran lo que dice el servidor.
	if not self.side.Play.mine then
		return slip
	end
	for _, v in self.side.Play.mine.slip do
		slip = math.max(slip, math.abs(v))
	end
	return slip
end
function Guest.leave(self: any)
	self.world.guests[self.player] = nil
	self.world.removing.fire(self.player)
end

return Fake
