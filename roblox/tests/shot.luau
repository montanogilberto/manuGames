-- Guarda lo que vería una persona en ciertos momentos, para dibujarlo con tests/shot.cjs:
-- lune run tests/shot.luau <lugar.rbxl> <juego> <mapa> <salida.json> <segundos,segundos...>
local fs = require("@lune/fs")
local process = require("@lune/process")
local serde = require("@lune/serde")
local Fake = require("./fake")

local place, name, map, out = Fake.open(process.args[1]), process.args[2], process.args[3], process.args[4]
local world = Fake.new(place)
-- Un solo mapa para escoger: el que se pidió. Con "vote" salen todos.
if process.args[6] ~= "vote" then
	for _, o in place:load("ReplicatedStorage.Shared.Config").maps do
		if o.id == map then
			world:only(o)
		end
	end
end
local ana = world:join("Ana", 1, process.args[6] == "touch")
local BALL = name == "gol" or name == "basket"
local Kart = name ~= "skate" and name ~= "robo" and not BALL and place:load("ReplicatedStorage.Shared.Rules")
-- Ana sabe jugar un poco.
function world.each()
	local match = world:match()
	if not match then
		return
	end
	ana.keys = { Up = true }
	if BALL then
		-- Va al balón; cuando lo tiene, al otro lado, y tira.
		local p, b, has = match.players[1], match.ball, match.own == 1
		local dx, dz = if has then 1 else b.x - p.x, if has then 0 else b.z - p.z
		local t = world.tick % 130
		ana.keys = { Right = dx > 0.3 or nil, Left = dx < -0.3 or nil, Down = dz > 0.3 or nil, Up = dz < -0.3 or nil, Space = has and t < 40 or nil }
		return
	end
	if name == "robo" then
		-- Da vueltas y dispara hacia adelante.
		local turn = world.tick // 70 % 4
		ana.keys = { Up = turn == 0 or nil, Right = turn == 1 or nil, Down = turn == 2 or nil, Left = turn == 3 or nil }
		ana.click = true
		return
	end
	local s = match:mine(1).state
	if Kart then
		local goal = Kart.spot(match.track, s.at + 9, 0)
		local off = Kart.turnTo(s.a, math.atan2(goal.x - s.x, goal.z - s.z))
		ana.keys.Left, ana.keys.Right = off > 0.06 or nil, off < -0.06 or nil
	else
		local t = world.tick % 150
		ana.keys.Space, ana.keys.E = t < 4 or nil, t > 6 and t < 10 or nil
		ana.keys.Left = world.tick % 400 < 45 and not s.air or nil
	end
end

local function rgb(c: any): string
	return "#" .. c:ToHex()
end
local function udim(u: any): { number }
	return { u.X.Scale, u.X.Offset, u.Y.Scale, u.Y.Offset }
end
local function gui(o: any): any
	local kids = {}
	for _, kid in o:GetChildren() do
		if kid:IsA("GuiObject") then
			table.insert(kids, gui(kid))
		end
	end
	local node: any = { kids = kids, pos = udim(o.Position), size = udim(o.Size), anchor = { o.AnchorPoint.X, o.AnchorPoint.Y }, bg = rgb(o.BackgroundColor3), clear = o.BackgroundTransparency, visible = o.Visible }
	local corner, stroke, scale = o:FindFirstChildOfClass("UICorner"), o:FindFirstChildOfClass("UIStroke"), o:FindFirstChildOfClass("UIScale")
	node.radius = corner and corner.CornerRadius.Offset
	node.stroke = stroke and { rgb(stroke.Color), stroke.Thickness }
	node.scale = scale and scale.Scale
	if o:IsA("TextLabel") or o:IsA("TextButton") then
		node.text, node.px, node.ink, node.align = o.Text, o.TextSize, rgb(o.TextColor3), o.TextXAlignment.Name
	end
	return node
end
local function shot(): any
	local parts = {}
	for _, p in ana.space:GetDescendants() do
		if p:IsA("BasePart") and p.Transparency < 1 then
			local ball = p:FindFirstChildOfClass("SpecialMesh") ~= nil
			local sign = p:FindFirstChildOfClass("SurfaceGui")
			table.insert(parts, {
				s = { p.Size.X, p.Size.Y, p.Size.Z }, c = { p.CFrame:GetComponents() }, k = rgb(p.Color), t = p.Transparency, m = p.Material.Name,
				f = if ball then "ball" elseif p:IsA("Part") and p.Shape.Name == "Cylinder" then "cylinder" else "box",
				text = if sign then sign:FindFirstChildOfClass("TextLabel").Text else nil,
			})
		end
	end
	local camera = ana.camera
	return { parts = parts, camera = { camera.CFrame:GetComponents() }, fov = camera.FieldOfView, gui = gui(ana.gui:FindFirstChildWhichIsA("ScreenGui"):FindFirstChildWhichIsA("Frame")) }
end

local shots, at = {}, 0
if process.args[6] == "vote" then
	world:run(1)
	table.insert(shots, shot())
else
	world:run(12.3)
	for _, when in process.args[5]:split(",") do
		local to = tonumber(when) :: number
		world:run(to - at)
		at = to
		table.insert(shots, shot())
	end
end
fs.writeFile(out, serde.encode("json", shots))
print(name, map, #shots[1].parts, "piezas")
