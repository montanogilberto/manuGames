--!strict
return {
	name = "biciGMO",
	verb = "carrera",
	laps = 2,
	-- Con qué se corre: las reglas y la pantalla son las mismas para bici y moto.
	machine = "bici",
	maps = {
		{ id = "bahia", name = "Bahía" }, { id = "canon", name = "Cañón" }, { id = "fiordo", name = "Fiordo" },
		{ id = "costa", name = "Costa" }, { id = "desierto", name = "Desierto" }, { id = "nieve", name = "Nieve" },
	},
	stat = "Victorias",
	keep = "sum",
	store = "biciGMO_v1",
}
