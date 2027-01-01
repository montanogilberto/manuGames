--!strict
return {
	name = "golGMO",
	verb = "partido",
	-- La misma cancha a distintas horas.
	maps = { { id = "noche", name = "Noche" }, { id = "tarde", name = "Atardecer" }, { id = "dia", name = "Mediodía" } },
	stat = "Victorias",
	keep = "sum",
	store = "golGMO_v1",
}
