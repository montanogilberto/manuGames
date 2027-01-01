--!strict
return {
	name = "patinetaGMO",
	verb = "ronda",
	maps = { { id = "playa", name = "Playa" }, { id = "oasis", name = "Oasis" }, { id = "hielo", name = "Hielo" } },
	-- Lo que se guarda de cada persona, y cómo se junta con lo que ya tenía: se suma o se queda lo mayor.
	stat = "Récord",
	keep = "max",
	store = "patinetaGMO_v1",
}
