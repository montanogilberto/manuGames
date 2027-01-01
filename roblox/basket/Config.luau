--!strict
return {
	name = "basketGMO",
	verb = "partido",
	-- La misma cancha del muelle a distintas horas.
	maps = { { id = "tarde", name = "Atardecer" }, { id = "dia", name = "Mañana" }, { id = "noche", name = "Noche" } },
	stat = "Victorias",
	keep = "sum",
	store = "basketGMO_v1",
}
