# Los 10 loops

Valen para todos los juegos que viven aquí. Las reglas están en [`shared/arcade/progress.ts`](../shared/arcade/progress.ts), son las mismas para todos y se prueban en `server/progress.test.ts`. Cada juego solo llena su entrada en `LOOPS`.

| Loop | Pregunta | Cómo se responde |
| --- | --- | --- |
| Core Gameplay | ¿Qué hace divertido al juego? | Cambia en cada juego: ver la tabla de abajo |
| Session | ¿Qué puede conseguir el jugador en 10 minutos? | De dos a cuatro partidas: una o dos etapas de la campaña y, casi siempre, dos de las tres metas del día |
| Progression | ¿Cómo mejora su personaje? | Experiencia y 50 niveles por juego, de Novato a Leyenda. El nivel no da ventaja: gana quien juega mejor |
| Unlock | ¿Qué contenido puede desbloquear? | Etapas de la campaña y ocho estilos por juego: por nivel, por terminar la campaña o con GMUs |
| Social | ¿Por qué jugar con otras personas? | 50 % más experiencia, una meta que a veces pide jugar con alguien, y los demás ven tu nivel y tu estilo. Las etapas también se juegan en grupo |
| Retention | ¿Por qué regresaría mañana? | Tres metas nuevas por juego cada día. Faltar un día no quita nada |
| Endgame | ¿Qué hace después de completar la campaña? | La Liga: etapas sin fin, cada vez más difíciles |
| Live Operations | ¿Cómo se mantiene actualizado? | Un evento distinto cada semana, que cambia solo (`EVENTS`) |
| Monetization | ¿Qué compras son opcionales y aportan valor sin romper el equilibrio? | Estilos y skins, solo con GMUs que se ganan jugando. Nada se vende con dinero real |
| Content Scalability | ¿Cómo agregamos contenido sin rehacer los sistemas existentes? | Una línea por etapa, estilo o evento, y una entrada en `LOOPS` por juego. Sin ella, el proyecto no compila |

## Core Gameplay de cada juego

| Juego | Qué lo hace divertido | Qué cuenta para el progreso |
| --- | --- | --- |
| kartGMO | Derrapar para salir con turbo y usar objetos en el momento justo | Rivales superados |
| golGMO | Pases y tiros rápidos en equipo | Goles |
| basketGMO | Soltar el tiro en el punto verde, bloquear y robar | Puntos |
| avionesGMO | Encadenar aros para llenar el turbo, y combates con pintura | Aros y aciertos |
| pajarosGMO | Planear, buscar corrientes de aire y llevar peces al nido | Peces entregados |
| biciGMO | Guardar energía, ir detrás de otro para cansarse menos y soltar el sprint a tiempo | Rivales superados |
| motoGMO | Saltar en las rampas y dar vueltas en el aire para llenar el turbo | Piruetas |
| patinetaGMO | Encadenar trucos y tubos sin caerse | Trucos |
| bloquesGMO | Las mismas piezas para todos: gana quien las acomoda mejor | Líneas |
| mesaGMO | Lotería, memorama y damas, para todas las edades | Cartas, pares y capturas |

## Números

- Una partida da 20 de experiencia, 25 más por ganar y hasta 40 por lo que cuenta cada juego. Con otra persona, por 1.5; en el evento de la semana, por 2.
- Cada meta del día da 10 GMUs, cada etapa 20 y terminar la campaña 100 más. Solo cuenta la siguiente etapa: repetir una vieja es por gusto.
- El día cambia a medianoche del centro de México.

## Dónde se guarda

En la cartera de GMUs, firmada por el servidor (ver GMUs en el [README](../README.md#gmus)). Por eso no se puede editar, se queda en ese navegador y **sin `COINS_SECRET` no hay progreso**: el juego funciona igual, pero sin ese panel.

superGMO, fightGMO y Quinto Asalto viven en otros repositorios y todavía no usan este sistema.
