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

export type State = { side: number, up: boolean, down: boolean, space: boolean, use: boolean, power: boolean, attack: boolean, dash: boolean, pulse: boolean, click: boolean }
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
		-- Para roboGMO, que separa Shift de E y dispara con el ratón.
		dash = any(K.LeftShift, K.RightShift, K.ButtonB) or pads.use == true,
		pulse = any(K.E, K.ButtonX) or pads.down == true,
		click = not Controls.TOUCH and UserInputService:IsMouseButtonPressed(Enum.UserInputType.MouseButton1),
		power = any(K.F, K.ButtonY) or pads.power == true,
		attack = any(K.Q, K.ButtonB) or pads.attack == true,
	}
end

-- Hacia dónde va la palanca, para los juegos que se ven de lado: `x` a la derecha y `z` hacia abajo de la pantalla.
local thumb = Vector2.new(0, 0)
function Controls.stick(): (number, number)
	local x = (if any(K.Right, K.D, K.DPadRight) then 1 else 0) - (if any(K.Left, K.A, K.DPadLeft) then 1 else 0)
	local z = (if any(K.Down, K.S, K.DPadDown) then 1 else 0) - (if any(K.Up, K.W, K.DPadUp) then 1 else 0)
	if x ~= 0 or z ~= 0 then
		return x, z
	end
	for _, input in UserInputService:GetGamepadState(Enum.UserInputType.Gamepad1) do
		if input.KeyCode == K.Thumbstick1 and input.Position.Magnitude > 0.18 then
			return input.Position.X, -input.Position.Y
		end
	end
	return thumb.X, thumb.Y
end
-- A dónde señala el ratón; nil si se juega con el dedo o con un control.
function Controls.point(): Ray?
	if Controls.TOUCH or UserInputService:GetLastInputType() == Enum.UserInputType.Gamepad1 then
		return nil
	end
	local at = UserInputService:GetMouseLocation()
	return (workspace.CurrentCamera :: Camera):ViewportPointToRay(at.X, at.Y)
end
-- La palanca de la pantalla: sigue al dedo que empezó en ella, aunque se salga.
local function lever(all: Frame)
	local size = 230
	local base = Hud.frame(all, Vector2.new(0, 1), { 0, 1, 30, -30 }, size, size, Hud.DARK, 0.55, size // 2)
	base.Active = true
	local knob = Hud.frame(base, Vector2.new(0.5, 0.5), { 0.5, 0.5, 0, 0 }, 96, 96, Color3.new(1, 1, 1), 0.35, 48)
	local held: InputObject? = nil
	local function follow(input: InputObject)
		local half = base.AbsoluteSize / 2
		local off = (Vector2.new(input.Position.X, input.Position.Y) - base.AbsolutePosition - half) / math.max(1, half.X) * 1.3
		thumb = if off.Magnitude > 1 then off.Unit elseif off.Magnitude < 0.15 then Vector2.new(0, 0) else off
		knob.Position = UDim2.fromScale(0.5 + thumb.X * 0.3, 0.5 + thumb.Y * 0.3)
	end
	base.InputBegan:Connect(function(input: InputObject)
		if input.UserInputType == Enum.UserInputType.Touch and not held then
			held = input
			follow(input)
		end
	end)
	local moved = UserInputService.InputChanged:Connect(function(input: InputObject)
		if input == held then
			follow(input)
		end
	end)
	local ended = UserInputService.InputEnded:Connect(function(input: InputObject)
		if input == held then
			held = nil
			thumb = Vector2.new(0, 0)
			knob.Position = UDim2.fromScale(0.5, 0.5)
		end
	end)
	base.Destroying:Once(function()
		moved:Disconnect()
		ended:Disconnect()
	end)
end

-- Botones para el dedo. `names`: qué dice cada uno; el que no está, no sale.
function Controls.show(names: { space: string, use: string, down: string?, stick: boolean?, power: string?, attack: string? })
	Controls.hide()
	if not Controls.TOUCH then
		return
	end
	local all = Hud.layer()
	layer = all
	local function pad(name: string, text: string, anchor: Vector2, at: Hud.At, size: number)
		local b = Hud.button(all, anchor, at, size, size, text, if #text > 3 then 24 else 54, Hud.DARK, 0.45, size // 2)
		local held: InputObject?, since = nil :: InputObject?, 0
		b.InputBegan:Connect(function(input: InputObject)
			if input.UserInputType == Enum.UserInputType.Touch then
				held, since = input, os.clock()
				pads[name] = true
			end
		end)
		-- El dedo puede levantarse fuera del botón.
		local ended = UserInputService.InputEnded:Connect(function(input: InputObject)
			if input == held then
				held = nil
				-- Un toque muy corto dura lo suficiente para que el juego lo lea.
				task.delay(math.max(0, 0.05 - (os.clock() - since)), function()
					if not held then
						pads[name] = nil
					end
				end)
			end
		end)
		b.Destroying:Once(function()
			ended:Disconnect()
		end)
		buttons[name] = b
	end
	local left, right = Vector2.new(0, 1), Vector2.new(1, 1)
	if names.stick then
		lever(all)
	else
		pad("left", "◀", left, { 0, 1, 36, -36 }, 150)
		pad("right", "▶", left, { 0, 1, 206, -36 }, 150)
	end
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
	thumb = Vector2.new(0, 0)
	table.clear(buttons)
	if layer then
		layer:Destroy()
		layer = nil
	end
end

return Controls
