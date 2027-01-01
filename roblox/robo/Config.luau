--!strict
return {
	name = "roboGMO",
	verb = "batalla",
	-- Cada opción es una arena y una manera de jugar.
	maps = {
		{ id = "isla", name = "Isla", sub = "Oleadas: todos juntos", arena = "isla", mode = "oleadas" },
		{ id = "ruinas", name = "Ruinas", sub = "Oleadas: todos juntos", arena = "ruinas", mode = "oleadas" },
		{ id = "glaciar", name = "Glaciar", sub = "Oleadas: todos juntos", arena = "glaciar", mode = "oleadas" },
		{ id = "isla_todos", name = "Isla", sub = "Todos contra todos", arena = "isla", mode = "todos" },
		{ id = "ruinas_todos", name = "Ruinas", sub = "Todos contra todos", arena = "ruinas", mode = "todos" },
		{ id = "glaciar_todos", name = "Glaciar", sub = "Todos contra todos", arena = "glaciar", mode = "todos" },
	},
	stat = "Victorias",
	keep = "sum",
	store = "roboGMO_v1",
}
