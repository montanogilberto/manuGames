--!strict
return {
	name = "motoGMO",
	verb = "carrera",
	laps = 3,
	-- Con qué se corre: las reglas y la pantalla son las mismas para bici y moto.
	machine = "moto",
	maps = {
		{ id = "canon", name = "Cañón" }, { id = "bahia", name = "Bahía" }, { id = "fiordo", name = "Fiordo" },
	},
	stat = "Victorias",
	keep = "sum",
	store = "motoGMO_v1",
}
