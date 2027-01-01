--!strict
-- Un partido de golGMO visto por un jugador.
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
Play.HELP = if Controls.TOUCH then "Muévete con la palanca · Tira y pasa con los botones" else "Flechas o WASD: correr · Espacio: tirar · E: pasar"

local FIELD, BALL_R = Rules.FIELD, Rules.BALL_R
-- La palanca se manda cada tanto, y al instante si se aprieta un botón.
local SEND_S = 0.05

function Play.new(world: any, _map: string, seat: number, nicks: { string }, send: (number, any) -> ()): any
	local folder = Instance.new("Folder")
	folder.Name = "Partido"
	folder.Parent = workspace
	local men = {}
	for i, nick in nicks do
		men[i] = Model.new(folder, i, Rules.teamOf(i), false, if i ~= seat then nick else nil)
	end
	for team = 0, 1 do
		table.insert(men, Model.new(folder, #nicks + team + 1, team, true, nil))
	end
	-- El balón: blanco con manchas oscuras, para que se vea rodar.
	local ball = Geo.rig(folder)
	ball:add("ball", Geo.ball(ball.model, BALL_R * 2, BALL_R * 2, BALL_R * 2, CFrame.identity, Color3.fromHex("fbfbf7")))
	for _, d in { Vector3.xAxis, Vector3.yAxis, Vector3.zAxis, -Vector3.xAxis, -Vector3.yAxis, -Vector3.zAxis } do
		ball:add("ball", Geo.ball(ball.model, 0.36, 0.36, 0.12, CFrame.lookAt(d * (BALL_R - 0.045), d * 2, Vector3.new(0.3, 1, 0.2)), Color3.fromHex("1b1f26")))
	end
	local trail = Geo.puffs(ball.parts[1], true, Color3.fromHex("cfe8ff"))
	local ring = Geo.rig(folder)
	local disc = ring:add("ring", Geo.cylinder(ring.model, 1, 0.03, CFrame.identity, Hud.GOLD, Enum.Material.Neon))
	disc.Transparency, disc.CastShadow = if seat > 0 then 0.45 else 1, false

	local hud = Hud.layer()
	local T, C = Vector2.new(0.5, 0), Vector2.new(0.5, 0.5)
	local board = Hud.frame(hud, T, { 0.5, 0, 0, 12 }, 330, 66)
	local scores = {}
	for i, s in { -1, 1 } do
		local box = Hud.frame(board, C, { 0.5, 0.5, s * 122, 0 }, 74, 54, Geo.TEAMS[i], 0, 10)
		scores[i] = Hud.text(box, C, { 0.5, 0.5, 0, 0 }, 74, 54, "0", 42, nil, nil, true)
	end
	local time = Hud.text(board, C, { 0.5, 0.5, 0, 0 }, 150, 50, "", 36, nil, nil, true)
	local note = Hud.text(hud, T, { 0.5, 0, 0, 84 }, 800, 26, "", 20)
	Hud.outline(note, 2)
	local big = Hud.text(hud, C, { 0.5, 0.34, 0, 0 }, 1100, 130, "", 100, nil, Hud.GOLD, true)
	Hud.outline(big, 6)
	local who = Hud.text(hud, C, { 0.5, 0.34, 0, 78 }, 900, 40, "", 32)
	Hud.outline(who, 3)
	if seat > 0 then
		Controls.show({ space = "Tirar", use = "Pasar", stick = true })
	end
	return setmetatable({
		world = world, seat = seat, nicks = nicks, folder = folder, men = men, ball = ball, trail = trail, ring = ring, hud = hud, send = send, line = Predict.line(), view = nil, over = false,
		ui = { scores = scores, time = time, note = note, big = big, who = who }, sentAt = 0, sent = "", shoot = false, pass = false, was = nil, turn = CFrame.identity, x = 0, near = 0, opening = 1, around = 0, clock = 0,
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

function Play.receive(self: any, v: any, _mine: any)
	self.line:push(v)
	local old, ui = self.view, self.ui
	self.view = v
	local team = if self.seat > 0 then Rules.teamOf(self.seat) else nil
	if old then
		if v.kicks > old.kicks then
			Sounds.play("land", 1.5, 0.45)
			-- Pateó quien tenía el balón o quien estaba más cerca.
			local by, near = old.own, math.huge
			if by == 0 then
				for i, p in old.p do
					local far = Rules.hypot(p[1] - old.ball[1], p[2] - old.ball[2])
					if far < near then
						by, near = i, far
					end
				end
			end
			self.men[by]:kick()
		end
		if v.phase == "goal" and old.phase ~= "goal" then
			if not team or v.score[team + 1] > old.score[team + 1] then
				Sounds.good()
			else
				Sounds.bad()
			end
		elseif v.phase ~= old.phase and (v.phase == "play" or v.phase == "over") then
			-- El silbato.
			Sounds.play("ping", 2.2, 0.4)
		end
	end
	ui.scores[1].Text, ui.scores[2].Text = tostring(v.score[1]), tostring(v.score[2])
	ui.time.Text = string.format("%d:%02d", v.left // 60, v.left % 60)
	ui.time.TextColor3 = if v.left <= 15 then Color3.fromHex("ff7a5c") else Color3.new(1, 1, 1)
	ui.big.Text = if v.phase == "goal" then "¡GOOOL!" elseif v.phase == "ready" then "¡Prepárense!" else ""
	ui.who.Text = if v.phase == "goal" and v.scorer > 0 then (if v.scorer == self.seat then "¡Fue tuyo!" else self.nicks[v.scorer]) else ""
	ui.note.Text = if v.golden then "Gol de oro: el que anote gana" elseif not team then "Estás mirando este partido" elseif team == 0 then "Eres del equipo verde. Atacas a la derecha →" else "Eres del equipo rojo. ← Atacas a la izquierda"
end

function Play.finish(self: any)
	self.over = true
	self.hud.Visible = false
end

-- Lo que aprieta el jugador.
local function talk(self: any, dt: number)
	self.sentAt += dt
	if self.seat == 0 or self.over then
		return
	end
	local x, z = Controls.stick()
	local c = Controls.read()
	local shoot, pass = c.space and not self.shoot, c.use and not self.pass
	self.shoot, self.pass = c.space, c.use
	x, z = math.floor(x * 50 + 0.5) / 50, math.floor(z * 50 + 0.5) / 50
	local text = `{x} {z}`
	if shoot or pass or (self.sentAt >= SEND_S and text ~= self.sent) then
		self.send(0, { x, z, if shoot then 1 else 0, if pass then 1 else 0 })
		self.sent, self.sentAt = text, 0
	end
end

function Play.frame(self: any, dt: number)
	talk(self, dt)
	local a, b, k = self.line:sample(dt)
	if not a then
		return
	end
	self.clock += dt
	local mix = Geo.mix
	-- Después de un gol todos vuelven a su lugar de golpe.
	if a.phase ~= b.phase and b.phase == "ready" then
		a, k = b, 1
	end
	local bx, bz, by = mix(a.ball[1], b.ball[1], k), mix(a.ball[2], b.ball[2], k), mix(a.ball[3], b.ball[3], k)
	local scored = if b.phase == "goal" then (if b.ball[1] > 0 then 0 else 1) elseif b.over and b.score[1] ~= b.score[2] then (if b.score[1] > b.score[2] then 0 else 1) else -1
	for i, man in self.men do
		local p, q = a.p[i], b.p[i]
		local keeper = i > #self.nicks
		local team = if keeper then i - #self.nicks - 1 else Rules.teamOf(i)
		local x, z = mix(p[1], q[1], k), mix(p[2], q[2], k)
		local speed = if b.phase == "ready" or b.over then 0 else mix(p[4], q[4], k)
		local guard = if keeper and b.phase == "play" then math.clamp((16 - Rules.hypot(bx - x, bz - z)) / 9, 0, 1) * (1 - math.min(1, speed / 6) * 0.6) else 0
		man:pose(x, z, Geo.mixAngle(p[3], q[3], k), { speed = speed, guard = guard, cheer = scored == team, sad = scored >= 0 and scored ~= team }, dt)
		if i == self.seat then
			self.ring.at.ring = CFrame.new(x, 0.035, z)
			self.ring:flush()
		end
	end

	-- El balón gira con lo que avanza o, en el aire, con el giro que lleva.
	local was = self.was or Vector3.new(bx, by, bz)
	local now = Vector3.new(bx, by, bz)
	local gone = now - was
	local quick = gone.Magnitude / math.max(dt, 0.001)
	if quick < 60 then
		local spin = if b.spin then Vector3.new(b.spin[1], b.spin[2], b.spin[3]) * dt else Vector3.new(gone.Z, 0, -gone.X) / BALL_R
		if spin.Magnitude > 0.0001 then
			self.turn = (CFrame.fromAxisAngle(spin.Unit, spin.Magnitude) * self.turn):Orthonormalize()
		end
	end
	self.was = now
	self.ball.at.ball = CFrame.new(now) * self.turn
	self.ball:flush()
	self.trail.Rate = if quick > 15 and quick < 60 and b.phase == "play" then 50 else 0
	for t = 1, 2 do
		self.world.joy[t] += ((if scored == t - 1 then 1 elseif scored >= 0 then 0 else 0.15) - self.world.joy[t]) * math.min(1, dt * 3)
	end

	-- La cámara se ve de lado y sigue la jugada; en un gol baja al pasto.
	local mine = if self.seat > 0 then b.p[self.seat] else nil
	local focus = if mine then mix(bx, mine[1], 0.35) else bx
	local size = (workspace.CurrentCamera :: Camera).ViewportSize
	local wide = math.clamp(size.X / math.max(1, size.Y) / 1.7, 0.4, 1)
	local limit = mix(17, 8, wide)
	self.x += (math.clamp(focus * mix(1, 0.8, wide), -limit, limit) - self.x) * (1 - math.exp(-3.5 * dt))
	self.near += ((if b.phase == "goal" or self.over then 1 else 0) - self.near) * math.min(1, dt * (if b.phase == "goal" then 2.4 else 6))
	local first = b.phase == "ready" and b.score[1] + b.score[2] == 0
	self.opening = math.max(0, self.opening - dt / (if first then 2.6 else 0.5))
	local eye, aim = Vector3.new(self.x, mix(16, 18.5, wide), mix(20, 22.5, wide)), Vector3.new(self.x, 0, 1.2 + bz * 0.12)
	local intro = self.opening * self.opening * (3 - 2 * self.opening)
	eye = eye:Lerp(Vector3.new(math.sin(self.opening * 1.4) * 15, 5, 21), intro)
	aim = aim:Lerp(Vector3.new(0, 5, -14), intro)
	if self.near > 0.01 then
		local s = if bx > 0 then 1 else -1
		self.around += dt * 0.2
		eye = eye:Lerp(Vector3.new(s * 7 + math.sin(self.around) * 2, 3.4, 12), self.near)
		aim = aim:Lerp(Vector3.new(s * 16, 2, -3), self.near)
	end
	Stage.camera(eye, aim, 44 + (1 - wide) * 20)
end

function Play.stop(self: any)
	self.world.joy[1], self.world.joy[2] = 0, 0
	self.folder:Destroy()
	self.hud:Destroy()
end

return Play
