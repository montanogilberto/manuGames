--!strict
return {
	name = "kartGMO",
	verb = "carrera",
	maps = {
		{ id = "costa", name = "Costa" }, { id = "desierto", name = "Desierto" }, { id = "nieve", name = "Nieve" },
		{ id = "bahia", name = "Bahía" }, { id = "canon", name = "Cañón" }, { id = "fiordo", name = "Fiordo" },
	},
	-- Lo que se guarda de cada persona, y cómo se junta con lo que ya tenía: se suma o se queda lo mayor.
	stat = "Victorias",
	keep = "sum",
	store = "kartGMO_v1",
}
