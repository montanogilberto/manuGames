--!strict
-- Teclado, control y pantalla táctil. Cada juego pone nombre a sus botones.
local UserInputService = game:GetService("UserInputService")
local Hud = require(script.Parent.Hud)

local Controls = {}
Controls.TOUCH = UserInputService.TouchEnabled and not UserInputService.MouseEnabled

local down: { [number]: boolean } = {}
-- Lo que se escribe en el chat no mueve a nadie.
UserInputService.InputBegan:Connect(function(input: InputObject, typed: boolean)
	if not typed then
		down[input.KeyCode.Value] = true
	end
end)
UserInputService.InputEnded:Connect(function(input: InputObject)
	down[input.KeyCode.Value] = nil
end)
UserInputService.WindowFocusReleased:Connect(function()
	table.clear(down)
end)
local function any(...: Enum.KeyCode): boolean
	for _, key in { ... } do
		if down[key.Value] then
			return true
		end
	end
	return false
end

local pads: { [string]: boolean } = {}
local buttons: { [string]: TextButton } = {}
local layer: Frame? = nil
local K = Enum.KeyCode

export type State = { side: number, up: boolean, down: boolean, space: boolean, use: boolean, power: boolean, attack: boolean }
function Controls.read(): State
	local stick = 0
	for _, input in UserInputService:GetGamepadState(Enum.UserInputType.Gamepad1) do
		if input.KeyCode == K.Thumbstick1 and math.abs(input.Position.X) > 0.18 then
			stick = input.Position.X
		end
	end
	local side = (if any(K.Right, K.D, K.DPadRight) or pads.right then 1 else 0) - (if any(K.Left, K.A, K.DPadLeft) or pads.left then 1 else 0)
	return {
		side = if side ~= 0 then side else stick,
		up = any(K.Up, K.W, K.ButtonR2),
		down = any(K.Down, K.S, K.ButtonL2) or pads.down == true,
		space = any(K.Space, K.ButtonA) or pads.space == true,
		use = any(K.E, K.LeftShift, K.RightShift, K.Return, K.ButtonX) or pads.use == true,
		power = any(K.F, K.ButtonY) or pads.power == true,
		attack = any(K.Q, K.ButtonB) or pads.attack == true,
	}
end

-- Botones para el dedo. `names`: qué dice cada uno; el que no está, no sale.
function Controls.show(names: { space: string, use: string, down: string?, power: string?, attack: string? })
	Controls.hide()
	if not Controls.TOUCH then
		return
	end
	local all = Hud.layer()
	layer = all
	local function pad(name: string, text: string, anchor: Vector2, at: Hud.At, size: number)
		local b = Hud.button(all, anchor, at, size, size, text, if #text > 3 then 24 else 54, Hud.DARK, 0.45, size // 2)
		local held: InputObject? = nil
		b.InputBegan:Connect(function(input: InputObject)
			if input.UserInputType == Enum.UserInputType.Touch then
				held = input
				pads[name] = true
			end
		end)
		-- El dedo puede levantarse fuera del botón.
		local ended = UserInputService.InputEnded:Connect(function(input: InputObject)
			if input == held then
				held = nil
				pads[name] = nil
			end
		end)
		b.Destroying:Once(function()
			ended:Disconnect()
		end)
		buttons[name] = b
	end
	local left, right = Vector2.new(0, 1), Vector2.new(1, 1)
	pad("left", "◀", left, { 0, 1, 36, -36 }, 150)
	pad("right", "▶", left, { 0, 1, 206, -36 }, 150)
	pad("space", names.space, right, { 1, 1, -36, -36 }, 170)
	pad("use", names.use, right, { 1, 1, -226, -36 }, 140)
	if names.down then
		pad("down", names.down, right, { 1, 1, -56, -226 }, 120)
	end
	if names.power then
		pad("power", names.power, right, { 1, 1, -196, -196 }, 130)
	end
	if names.attack then
		pad("attack", names.attack, right, { 1, 1, -386, -36 }, 120)
	end
end
-- Cambia lo que dice un botón, y lo apaga si todavía no sirve.
function Controls.say(name: string, text: string, ready: boolean)
	local b = buttons[name]
	if b then
		b.Text = text
		b.TextSize = if ready then 54 else 24
		b.BackgroundColor3 = if ready then Color3.fromHex("d98a00") else Hud.DARK
		b.BackgroundTransparency = if ready then 0.15 else 0.6
	end
end
function Controls.hide()
	table.clear(pads)
	table.clear(buttons)
	if layer then
		layer:Destroy()
		layer = nil
	end
end

return Controls
