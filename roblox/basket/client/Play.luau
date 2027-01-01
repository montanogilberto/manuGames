--!strict
-- Un partido de basketGMO visto por un jugador.
local Rules = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared"):WaitForChild("Rules"))
local Controls = require(script.Parent.Controls)
local Geo = require(script.Parent.Geo)
local Hud = require(script.Parent.Hud)
local Model = require(script.Parent.Model)
local Predict = require(script.Parent.Predict)
local Sounds = require(script.Parent.Sounds)
local Stage = require(script.Parent.Stage)

local Play = {}
Play.__index = Play
Play.HELP = if Controls.TOUCH then "Mantén Tirar y suelta en lo verde · Cerca del aro, clavas" else "Flechas o WASD: correr · Espacio: mantén y suelta en lo verde para tirar · E: pasar"

local COURT, HOOP, BALL_R, GREEN, CHARGE = Rules.COURT, Rules.HOOP, Rules.BALL_R, Rules.GREEN, Rules.CHARGE
local SEND_S = 0.05
local CALLS = { two = "¡Canasta!", three = "¡Triple!", dunk = "¡Clavada!", block = "¡Bloqueo!", steal = "¡Robo!", clock = "¡Balón perdido!" }
-- Lo que se grita dura poco, porque el juego no se detiene.
local CALL_S = 1.3
local BAR_H = 130

-- La barra del tiro va junto al jugador, donde ya está viendo.
local function meter(part: BasePart): any
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(150, BAR_H + 40)
	gui.StudsOffsetWorldSpace = Vector3.new(4.6, 2.4, 0)
	gui.AlwaysOnTop = true
	gui.Enabled = false
	gui.Parent = part
	local bar = Hud.frame(gui, Vector2.new(0.5, 1), { 0.5, 1, 0, 0 }, 26, BAR_H, Hud.DARK, 0.15, 8)
	local zone = Hud.frame(bar, Vector2.new(0.5, 1), { 0.5, 1, 0, 0 }, 26, 10, Color3.fromHex("35d06a"), 0.1, 3)
	local level = Hud.frame(bar, Vector2.new(0.5, 1), { 0.5, 1, 0, 0 }, 14, 0, Hud.GOLD, 0, 4)
	local word = Hud.text(gui, Vector2.new(0.5, 0), { 0.5, 0, 0, 0 }, 150, 30, "", 22, nil, nil, true)
	Hud.outline(word, 3)
	return { gui = gui, zone = zone, level = level, word = word }
end

function Play.new(world: any, _map: string, seat: number, nicks: { string }, send: (number, any) -> ()): any
	local folder = Instance.new("Folder")
	folder.Name = "Partido"
	folder.Parent = workspace
	local men = {}
	for i, nick in nicks do
		men[i] = Model.new(folder, i, Rules.teamOf(i), if i ~= seat then nick else nil)
	end
	-- El balón naranja, con sus líneas.
	local ball = Geo.rig(folder)
	local r = BALL_R * 1.15
	ball:add("ball", Geo.ball(ball.model, r * 2, r * 2, r * 2, CFrame.identity, Color3.fromHex("e8742a")))
	local ink = Color3.fromHex("2a1a12")
	for _, turn in { CFrame.identity, CFrame.Angles(math.pi / 2, 0, 0), CFrame.Angles(0, 0, math.pi / 2) } do
		ball:add("ball", Geo.ball(ball.model, r * 2.03, r * 0.13, r * 2.03, turn, ink))
	end
	local trail = Geo.puffs(ball.parts[1], true, Color3.fromHex("ffb347"))
	local ring = Geo.rig(folder)
	local disc = ring:add("ring", Geo.cylinder(ring.model, 0.72, 0.03, CFrame.identity, Hud.GOLD, Enum.Material.Neon))
	disc.Transparency, disc.CastShadow = if seat > 0 then 0.45 else 1, false

	local hud = Hud.layer()
	local T, C = Vector2.new(0.5, 0), Vector2.new(0.5, 0.5)
	local board = Hud.frame(hud, T, { 0.5, 0, 0, 12 }, 330, 66)
	local scores = {}
	for i, s in { -1, 1 } do
		local box = Hud.frame(board, C, { 0.5, 0.5, s * 122, 0 }, 74, 54, Geo.TEAMS[i], 0, 10)
		scores[i] = Hud.text(box, C, { 0.5, 0.5, 0, 0 }, 74, 54, "0", 40, nil, nil, true)
	end
	local time = Hud.text(board, C, { 0.5, 0.5, 0, 0 }, 150, 50, "", 36, nil, nil, true)
	local clock = Hud.text(hud, T, { 0.5, 0, 200, 16 }, 70, 58, "", 46, nil, Hud.GOLD, true)
	Hud.outline(clock, 3)
	local note = Hud.text(hud, T, { 0.5, 0, 0, 84 }, 800, 26, "", 20)
	Hud.outline(note, 2)
	local big = Hud.text(hud, C, { 0.5, 0.26, 0, 0 }, 1100, 100, "", 76, nil, Hud.GOLD, true)
	Hud.outline(big, 5)
	local who = Hud.text(hud, C, { 0.5, 0.26, 0, 60 }, 900, 40, "", 28)
	Hud.outline(who, 3)
	if seat > 0 then
		Controls.show({ space = "Tirar", use = "Pasar", stick = true })
	end
	return setmetatable({
		world = world, seat = seat, nicks = nicks, folder = folder, men = men, ball = ball, trail = trail, ring = ring, hud = hud, send = send, line = Predict.line(), view = nil, over = false,
		ui = { scores = scores, time = time, clock = clock, note = note, big = big, who = who }, meter = if seat > 0 then meter(men[seat].chest) else nil,
		sentAt = 0, sent = "", shoot = false, pass = false, was = nil, turn = CFrame.identity, x = 0, around = 0, opening = 1, calledFor = 0, party = { 0, 0 }, punch = 0,
		bar = nil, judged = nil, charge = -1, carried = 0,
	}, Play)
end

function Play.names(self: any, nicks: { string })
	self.nicks = nicks
	for i, m in self.men do
		if m.label then
			m.label.Text = nicks[i]
		end
	end
end

function Play.receive(self: any, v: any, mine: any)
	self.line:push(v)
	self.charge = if mine then mine.charge else -1
	local old, ui = self.view, self.ui
	self.view = v
	local team = if self.seat > 0 then Rules.teamOf(self.seat) else nil
	if old then
		if v.thrown > old.thrown and old.own > 0 then
			self.men[old.own]:release()
			Sounds.play("jump", 1.5, 0.2)
		end
		if v.rim > old.rim then
			Sounds.play("ping", 0.7, 0.3)
		end
		if v.call and (not old.call or v.call[1] ~= old.call[1]) then
			self.calledFor = CALL_S
			local scored = if v.score[1] > old.score[1] then 0 elseif v.score[2] > old.score[2] then 1 else nil
			if scored then
				local what = v.call[2]
				self.world.swish[scored + 1] = if what == "dunk" then 1.6 else 1
				self.party[scored + 1] = if what == "two" then 1.5 else 2.6
				self.punch = if what == "dunk" then 1 else 0
				if not team or scored == team then
					Sounds.good()
				else
					Sounds.bad()
				end
			elseif v.call[2] == "clock" then
				Sounds.bad()
			else
				Sounds.play("land", 1.6, 0.5)
			end
		end
		if v.phase ~= old.phase and (v.phase == "play" or v.phase == "end") then
			Sounds.play("ping", if v.phase == "end" then 0.6 else 2.2, 0.4)
		end
	end
	ui.scores[1].Text, ui.scores[2].Text = tostring(v.score[1]), tostring(v.score[2])
	ui.time.Text = string.format("%d:%02d", v.left // 60, v.left % 60)
	ui.time.TextColor3 = if v.left <= 15 then Color3.fromHex("ff7a5c") else Color3.new(1, 1, 1)
	ui.clock.Text = if v.phase == "play" and v.own > 0 and v.clock <= 8 then tostring(v.clock) else ""
	ui.note.Text = if v.golden then "Canasta de oro: quien anote gana" elseif not team then "Estás mirando este partido" elseif v.phase ~= "ready" then "" elseif team == 0 then "Eres del equipo verde. Atacas a la derecha →" else "Eres del equipo rojo. ← Atacas a la izquierda"
end

function Play.finish(self: any)
	self.over = true
	self.hud.Visible = false
	if self.meter then
		self.meter.gui.Enabled = false
	end
end

-- Lo que aprieta el jugador. La barra corre aquí desde que baja el botón, sin esperar al servidor, que mide el mismo tiempo.
local function talk(self: any, dt: number)
	self.sentAt += dt
	local v = self.view
	if self.seat == 0 or self.over or not v then
		return
	end
	local x, z = Controls.stick()
	local c = Controls.read()
	local pressed, pass = c.space and not self.shoot, c.use and not self.pass
	local changed = c.space ~= self.shoot or pass
	local me = v.p[self.seat]
	local far = Rules.toHoop(Rules.teamOf(self.seat), me[1], me[2])
	local has = v.phase == "play" and v.own == self.seat
	if pressed and has and far > Rules.CLOSE and me[5] == 0 then
		self.bar = { left = 0, half = Rules.greenHalf(far), agreed = false }
	elseif c.space and not self.bar and has and self.charge >= 0 and self.charge < 0.5 and not self.judged then
		-- Empezó al recibir el balón con el botón ya apretado.
		self.bar = { left = self.charge * CHARGE, half = Rules.greenHalf(far), agreed = true }
	end
	local bar = self.bar
	if bar then
		bar.left += dt
		local filled = bar.left / CHARGE
		bar.agreed = bar.agreed or self.charge >= 0
		if not c.space or filled > 1.15 then
			if filled >= Rules.FEINT then
				local good = math.abs(filled - GREEN) <= bar.half
				self.judged = { left = 0.75, filled = math.min(1, filled), half = bar.half, good = good, text = if good then "¡Perfecto!" elseif filled < GREEN then "Muy pronto" else "Muy tarde" }
				if good then
					Sounds.play("ping", 1.7, 0.35)
				end
			end
			self.bar = nil
		elseif self.charge < 0 and (bar.agreed or bar.left > 0.45) then
			-- Perdió el balón, o el servidor no estuvo de acuerdo.
			self.bar = nil
		end
	end
	self.shoot, self.pass = c.space, c.use
	x, z = math.floor(x * 50 + 0.5) / 50, math.floor(z * 50 + 0.5) / 50
	local text = `{x} {z}`
	if changed or (self.sentAt >= SEND_S and text ~= self.sent) then
		self.send(0, { x, z, if c.space then 1 else 0, if pass then 1 else 0 })
		self.sent, self.sentAt = text, 0
	end
end
local function drawBar(self: any, dt: number)
	local m, judged = self.meter, self.judged
	if not m then
		return
	end
	if judged then
		judged.left -= dt
		if judged.left <= 0 then
			self.judged, judged = nil, nil
		end
	end
	local live = self.bar or judged
	m.gui.Enabled = live ~= nil
	if not live then
		return
	end
	local filled = if self.bar then math.min(1, self.bar.left / CHARGE) else live.filled
	m.zone.Position = UDim2.new(0.5, 0, 1 - (GREEN - live.half), 0)
	m.zone.Size = UDim2.fromOffset(26, live.half * 2 * BAR_H)
	m.level.Size = UDim2.fromOffset(14, filled * BAR_H)
	m.word.Text = if self.bar then "" else live.text
	m.word.TextColor3 = if live.good then Color3.fromHex("7dff9a") else Color3.fromHex("ffb39a")
end

function Play.frame(self: any, dt: number)
	talk(self, dt)
	local a, b, k = self.line:sample(dt)
	if not a then
		return
	end
	local mix = Geo.mix
	-- Para el tiempo extra todos vuelven a su lugar de golpe.
	if a.phase ~= b.phase and b.phase == "ready" then
		a, k = b, 1
	end
	local ui, v = self.ui, self.view
	self.calledFor = math.max(0, self.calledFor - dt)
	local call = if self.calledFor > 0 then v.call else nil
	ui.big.Text = if call then CALLS[call[2]] elseif v.phase == "ready" then (if v.golden then "¡Canasta de oro!" else "¡Prepárense!") elseif v.phase == "end" then "¡Final!" else ""
	ui.who.Text = if call and call[3] > 0 then (if call[3] == self.seat then "¡Fuiste tú!" else self.nicks[call[3]]) else ""

	local winner = if (b.phase == "end" or b.over) and b.score[1] ~= b.score[2] then (if b.score[1] > b.score[2] then 0 else 1) else -1
	for t = 1, 2 do
		self.party[t] = math.max(0, self.party[t] - dt)
		self.world.joy[t] += ((if winner == t - 1 or self.party[t] > 0 then 1 else 0.15) - self.world.joy[t]) * math.min(1, dt * 3)
	end
	local free = Vector3.new(mix(a.ball[1], b.ball[1], k), math.max(BALL_R, mix(a.ball[3], b.ball[3], k)), mix(a.ball[2], b.ball[2], k))
	local held: Vector3? = nil
	local mineX: number? = nil
	for i, man in self.men do
		local p, q = a.p[i], b.p[i]
		local team, has = Rules.teamOf(i), b.own == i
		local x, z, h, angle = mix(p[1], q[1], k), mix(p[2], q[2], k), math.max(0, mix(p[5], q[5], k)), Geo.mixAngle(p[3], q[3], k)
		local speed = if b.phase == "ready" then 0 else mix(p[4], q[4], k)
		local defends = b.phase == "play" and b.own > 0 and Rules.teamOf(b.own) ~= team
		local near = Rules.hypot(free.X - x, free.Z - z)
		man:pose(x, z, angle, {
			speed = speed, h = h, move = q[6], has = has, guard = if defends then math.clamp((6 - near) / 3, 0, 1) * (1 - math.min(1, speed / 5) * 0.6) else 0,
			cheer = not has and (winner == team or (self.party[team + 1] > 0.9 and b.own == 0)), sad = winner >= 0 and winner ~= team,
		}, dt)
		if has and b.phase ~= "ready" then
			held = man:ballAt(x, h, z, angle)
			if man.bounced and b.phase == "play" then
				Sounds.play("land", 2, if i == self.seat then 0.3 else 0.14)
			end
		end
		if i == self.seat then
			mineX = x
			self.ring.at.ring = CFrame.new(x, 0.045, z)
			self.ring:flush()
		end
	end
	-- La mano y el balón se juntan aquí: el servidor solo sabe quién lo tiene.
	self.carried = if held then math.min(1, self.carried + dt * 9) else 0
	local now = if held then free:Lerp(held, self.carried) else free
	local was = self.was or now
	local gone = now - was
	local quick = gone.Magnitude / math.max(dt, 0.001)
	if gone.Magnitude > 0.001 and quick < 60 then
		local axis = Vector3.new(gone.Z, 0, -gone.X)
		if axis.Magnitude > 0.0005 then
			-- En el aire gira hacia atrás, como un tiro de verdad.
			self.turn = (CFrame.fromAxisAngle(axis.Unit, if held then gone.Magnitude * 1.2 else -dt * 9) * self.turn):Orthonormalize()
		end
	end
	self.was = now
	self.ball.at.ball = CFrame.new(now) * self.turn
	self.ball:flush()
	self.trail.Rate = if not held and quick > 5 and quick < 60 and b.phase == "play" then 30 else 0

	-- La cámara se ve de lado y mira un poco hacia el aro que se ataca.
	local size = (workspace.CurrentCamera :: Camera).ViewportSize
	local wide = math.clamp(size.X / math.max(1, size.Y) / 1.75, 0.4, 1)
	local attack = if b.own > 0 then (if Rules.teamOf(b.own) == 0 then 1 else -1) else 0
	local focus = (if mineX then mix(now.X, mineX, 0.35) else now.X) + attack
	local limit = mix(COURT.x - 3, 5.6, wide)
	self.x += (math.clamp(focus * 0.85, -limit, limit) - self.x) * (1 - math.exp(-3.2 * dt))
	self.opening = math.max(0, self.opening - dt / (if b.phase == "ready" and not b.golden then 2.7 else 0.5))
	self.punch = math.max(0, self.punch - dt * 1.6)
	local eye, aim = Vector3.new(self.x, mix(6.8, 7.4, wide), mix(15, 17.5, wide)), Vector3.new(self.x, mix(1.4, 1.9, wide), now.Z * 0.1 - 0.4)
	local intro = self.opening * self.opening * (3 - 2 * self.opening)
	eye = eye:Lerp(Vector3.new(17 + self.opening * 8, 2, 22), intro)
	aim = aim:Lerp(Vector3.new(-4, 2.6, -6), intro)
	if self.over then
		self.around += dt * 0.25
		eye = Vector3.new(math.sin(self.around) * 12, 5, 15)
		aim = Vector3.new(0, 1.5, 0)
	end
	Stage.camera(eye, aim, 39 + (1 - wide) * 24 - math.sin(self.punch * math.pi) * 3)
	drawBar(self, dt)
end

function Play.stop(self: any)
	self.world.joy[1], self.world.joy[2] = 0, 0
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
