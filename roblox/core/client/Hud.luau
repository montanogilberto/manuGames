--!strict
-- Textos y botones. Las medidas son para una pantalla de 1280 x 720 y se ajustan a la que haya.
local Players = game:GetService("Players")
local Hud = {}

local gui = Instance.new("ScreenGui")
gui.Name = "Juego"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = Players.LocalPlayer:WaitForChild("PlayerGui")
local root = Instance.new("Frame")
root.BackgroundTransparency = 1
root.Parent = gui
local fit = Instance.new("UIScale")
fit.Parent = root
Hud.root = root

function Hud.fit()
	local size = (workspace.CurrentCamera :: Camera).ViewportSize
	local scale = math.clamp(math.min(size.X / 1280, size.Y / 720), 0.5, 2)
	if fit.Scale ~= scale or root.Size.X.Scale ~= 1 / scale then
		fit.Scale = scale
		root.Size = UDim2.fromScale(1 / scale, 1 / scale)
	end
end

export type At = { number } -- x e y de 0 a 1, y luego lo que se mueve en puntos
local function place(o: GuiObject, parent: Instance, anchor: Vector2, at: At, w: number, h: number)
	o.AnchorPoint = anchor
	o.Position = UDim2.new(at[1], at[3], at[2], at[4])
	o.Size = UDim2.fromOffset(w, h)
	o.BorderSizePixel = 0
	o.Parent = parent
end
local function round(o: GuiObject, radius: number)
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, radius)
	corner.Parent = o
end

local DARK = Color3.fromHex("14181f")
Hud.DARK = DARK
Hud.GOLD = Color3.fromHex("ffd24a")

function Hud.frame(parent: Instance, anchor: Vector2, at: At, w: number, h: number, color: Color3?, clear: number?, radius: number?): Frame
	local f = Instance.new("Frame")
	f.BackgroundColor3 = color or DARK
	f.BackgroundTransparency = clear or 0.25
	round(f, radius or 14)
	place(f, parent, anchor, at, w, h)
	return f
end
function Hud.text(parent: Instance, anchor: Vector2, at: At, w: number, h: number, text: string, size: number, align: Enum.TextXAlignment?, color: Color3?, heavy: boolean?): TextLabel
	local t = Instance.new("TextLabel")
	t.BackgroundTransparency = 1
	t.Font = if heavy then Enum.Font.GothamBlack else Enum.Font.GothamBold
	t.Text = text
	t.TextSize = size
	t.TextColor3 = color or Color3.new(1, 1, 1)
	t.TextXAlignment = align or Enum.TextXAlignment.Center
	place(t, parent, anchor, at, w, h)
	return t
end
-- El marcador de cada quien va abajo al centro: arriba a la izquierda lo tapa el chat, y en las esquinas de abajo van los botones para el dedo.
function Hud.card(parent: Instance, h: number): Frame
	return Hud.frame(parent, Vector2.new(0.5, 1), { 0.5, 1, 0, -12 }, 250, h)
end
-- Letras grandes que se leen sobre cualquier fondo.
function Hud.outline(t: TextLabel, thick: number)
	local stroke = Instance.new("UIStroke")
	stroke.Color = DARK
	stroke.Thickness = thick
	stroke.Parent = t
end
function Hud.button(parent: Instance, anchor: Vector2, at: At, w: number, h: number, text: string, size: number, color: Color3, clear: number?, radius: number?): TextButton
	local b = Instance.new("TextButton")
	b.AutoButtonColor = true
	b.BackgroundColor3 = color
	b.BackgroundTransparency = clear or 0
	b.Font = Enum.Font.GothamBlack
	b.Text = text
	b.TextSize = size
	b.TextColor3 = Color3.new(1, 1, 1)
	round(b, radius or 14)
	place(b, parent, anchor, at, w, h)
	return b
end
-- Un aviso corto de lo que acaba de pasar. Con texto lo muestra; con el tiempo, lo quita.
function Hud.cry(parent: Instance): (string?, number?) -> ()
	local t = Hud.text(parent, Vector2.new(0.5, 0.5), { 0.5, 0.2, 0, 0 }, 1000, 70, "", 50, nil, nil, true)
	Hud.outline(t, 4)
	local left = 0
	return function(text: string?, dt: number?)
		if text then
			t.Text, left = text, 1.3
		elseif left > 0 then
			left -= dt or 0
			if left <= 0 then
				t.Text = ""
			end
		end
	end
end
-- Una capa que ocupa toda la pantalla, para mostrar o quitar varias cosas juntas.
function Hud.layer(): Frame
	local f = Instance.new("Frame")
	f.Size = UDim2.fromScale(1, 1)
	f.BackgroundTransparency = 1
	f.Parent = root
	return f
end

return Hud
