# manuGames

Menú para elegir y abrir los juegos: [superGMO](https://supergmo.azurewebsites.net) y [fightGMO](https://fightgmo.azurewebsites.net).

## Desarrollo

Necesitas Node 22.12 o más nuevo.

```bash
npm install
```

```bash
npm run dev
```

Abre http://localhost:5194. `npm run build` revisa tipos y deja el sitio en `dist/`; `npm start` lo sirve junto con la lista de amigos en http://localhost:5195 (`PORT` cambia el puerto). `npm test` prueba el servidor.

El menú abre los juegos publicados. Para abrir los de tu computadora, copia `.env.example` a `.env.local` y cambia las direcciones: superGMO usa `http://localhost:5174`, Quinto Asalto `http://localhost:5180` y fightGMO `http://localhost:5184`.

## Agregar un juego

Agrega una entrada a `GAMES` en [`src/games.ts`](src/games.ts) y su portada en `src/assets/`. Las tarjetas, la búsqueda y la página del juego salen de esa lista. El juego necesita un `/icon.svg`: con él se revisa si el servidor responde. Si acepta un enlace directo a una sala privada, ponlo en `room` para que funcione Unirse. Regístralo también en [`shared/catalog.ts`](shared/catalog.ts), que es lo que conoce el servidor.

Los juegos se abren como página completa porque sus servidores no permiten mostrarse dentro de otra (`X-Frame-Options: DENY`).

## Juegos en Roblox

kartGMO y patinetaGMO también tienen versión para Roblox, en [`roblox/`](roblox). No es parte de la página: se arma y se publica aparte.

## Juegos dentro de manuGames

kartGMO, golGMO, basketGMO, avionesGMO, pajarosGMO, biciGMO, motoGMO, patinetaGMO, bloquesGMO y mesaGMO (lotería, memorama y damas) viven aquí mismo, en la página `/jugar/`. Se publican junto con el menú y no necesitan otro servidor. El 3D (three.js) solo se descarga al abrir un juego que lo usa.

| Parte | Dónde |
| --- | --- |
| Reglas y mensajes que comparten la página y el servidor | [`shared/arcade/`](shared/arcade) |
| Salas y partidas; el servidor decide todo | [`server/arcade/`](server/arcade) |
| Pantallas | [`src/arcade/`](src/arcade) |

- Cada juego se abre en una sala con código, enlace y QR. Si faltan personas, juega la computadora; si alguien se desconecta, lo cubre hasta que regrese (20 segundos). Quien ya no alcanza lugar, mira.
- **Jugar** y **Crear sala** abren una sala propia. **Nueva sala**, dentro de ella, la cambia por otra con las mismas opciones.
- Las salas avisan solas a **Amigos** y a la **Comunidad**: no hay que pegar el código, y quién puede unirse se decide ahí. Los apodos salen de las mismas listas.
- Quien crea la sala ve ahí mismo a su grupo conectado y lo invita con un toque: el aviso llega al menú, con **Unirse**. El código, el enlace y el QR son para los demás.
- Van por WebSocket en `/api/arcade`. En kartGMO, la página y el servidor usan la misma función `drive`: cada quien ve su kart responder al instante y el servidor corrige.
- `GET /api/arcade/online` dice cuánta gente hay en cada juego.
- Límites: 300 salas y 30 partidas 3D a la vez.

Para agregar otro: sus opciones en `SETTINGS` ([`protocol.ts`](shared/arcade/protocol.ts)), un `Kind` en [`kinds.ts`](server/arcade/kinds.ts), su pantalla en `SCREENS` ([`ArcadeApp.tsx`](src/arcade/ArcadeApp.tsx)), su campaña en `LOOPS` ([`progress.ts`](shared/arcade/progress.ts)), y su entrada en `shared/catalog.ts` y `src/games.ts` con `...here('id')`.

### Progreso

roboGMO está registrado, pero todavía no sale en el menú: tiene `soon: true` en `src/games.ts`. Al terminarlo, quita esa línea y ajusta su campaña en `LOOPS`.

Todos tienen niveles, metas del día, campaña, liga, eventos de la semana y estilos. Las reglas y el porqué están en [`docs/LOOPS.md`](docs/LOOPS.md).

- El servidor calcula lo que trae cada partida y lo guarda firmado en la cartera de GMUs. El navegador solo lo muestra.
- Una etapa se juega con sus propias opciones y dificultad (`skill`, de 0 a 1, que recibe `Kind.create`). El servidor revisa que esté abierta.
- Los estilos solo cambian colores. Las escenas los piden con `paintOf(lugar)` ([`looks.ts`](src/arcade/looks.ts)).

### Gráficos de los juegos 3D

Todo se genera en el dispositivo: no se descarga ningún modelo, textura ni cielo. Los gráficos nunca cambian el juego; quien decide sigue siendo el servidor.

- `src/arcade/scene.ts` arma lo que comparten los dos juegos. En `src/arcade/gfx/` están el cielo y la niebla (`atmosphere.ts`, `sky.ts`), las texturas PBR (`bake.ts`), las partículas (`particles.ts`), la imagen final (`post.ts`), las formas (`shapes.ts`) y los niveles (`quality.ts`).
- Las pistas están en `kartWorld.ts`, los karts en `kartScene.ts`, el estadio en `stadium.ts` y los jugadores en `footballer.ts`. El relieve sale de `shared/arcade/land.ts` y es igual para todos.
- Hay tres niveles: Bajos, Medios y Altos. En Automáticos se elige según el dispositivo. Si el juego va lento, baja primero la resolución y luego quita efectos; cuando se recupera, vuelve a subir.
- La primera vez, el navegador tiene que compilar los shaders. Por eso la sala los prepara mientras se espera (`warm.ts`). Cada material distinto cuesta tiempo: reutiliza los de `shapes.ts` y anota en `surfaces` las texturas que use la escena.
- Para ver los cuadros por segundo en cualquier dispositivo, agrega `?fps` a la dirección: `/jugar/?fps#kartgmo:costa`.

## Jugadores en línea

El menú pregunta cada 30 segundos a `GET /api/online` de cada juego, que responde `{ "players": 3 }` (y permite leerlo desde otro sitio con `Access-Control-Allow-Origin: *`). Cuenta a todos los que tienen el juego en pantalla, en cualquier modo: cada página avisa cada 25 segundos con un identificador al azar y deja de contar al cerrarse u ocultarse. Los juegos se ordenan del más jugado al menos jugado. Si un juego no tiene ese endpoint, el menú muestra solo si el servidor responde.

## Amigos

En **Amigos**, cada quien se conecta con un apodo generado y el código de un grupo. Solo ese grupo ve quién está conectado, qué juego abrió desde el menú y qué salas están abiertas.

1. Crea una sala privada dentro del juego y copia su código de 6 caracteres.
2. Pégalo en **Mi sala** y elige quién puede unirse: solo a quien invites (así empieza), tu grupo o cualquiera en la [Comunidad](#comunidad). A ellos les aparece **Unirse**; el servidor revisa que haya lugar y solo entonces entrega el código.
3. La sala se quita de la lista al cerrarla, al desconectarte o a los 10 minutos.

Reglas que hay que conservar, porque los juegos pueden atraer a menores:

- Nadie aparece hasta que toca el botón para conectarse, y solo se entra a salas que su dueño abrió.
- Sin texto libre. En la [Comunidad](#comunidad) solo se habla con frases de una lista, y el servidor rechaza cualquier otra cosa. La única conversación abierta es la [voz del grupo](#voz-del-grupo): nadie entra sin tocar **Entrar a la voz**, y solo la oye quien también entró. Los apodos salen de las listas de [`shared/friends.ts`](shared/friends.ts) y el servidor rechaza cualquier otro.
- Los códigos no se escriben en registros ni viajan al servidor en la dirección: el enlace de un grupo los lleva después del `#`. Los botones **WhatsApp** y **SMS** abren la app de la persona con ese enlace ya escrito; ella elige a quién enviarlo. El menú no envía mensajes ni pide teléfonos. El **QR** lleva el mismo enlace y se dibuja en el navegador.

Límites conocidos:

- El menú no sabe si una sala ya se llenó o terminó. Una invitación de superGMO sirve una sola vez; después, el juego avisa a quien intente entrar.
- Con el grupo conectado, los juegos se abren en otra pestaña, porque la del menú mantiene la conexión. En un teléfono el sistema puede pausarla: a los dos minutos y medio la persona sale de la lista, y regresa sola al volver al menú.
- Si recargas el menú mientras juegas, tu grupo te ve "En el menú".

### Perfil y skins

El avatar de arriba abre **Perfil**: apodo, skin, juegos recientes y favoritos. Sin una cuenta, todo se guarda solo en ese navegador.

La skin cambia el fondo y el adorno del avatar, y la ven los demás en Amigos, la Comunidad y el chat. Salen de la lista de [`shared/skins.ts`](shared/skins.ts) y el servidor rechaza cualquier otra. Son solo del menú: las de fightGMO se crean dentro del juego.

### GMUs

Son las monedas de manuGames. Se ganan jugando y solo sirven para desbloquear skins del perfil y estilos de los juegos: **no se compran, no se venden, no se regalan ni valen dinero**.

- Terminar una partida de los juegos que viven aquí da 10; ganarle a alguien (también a la computadora), 30. Las metas del día y la campaña dan más. Solo a quien sigue conectado e hizo algo en la partida. superGMO, fightGMO y Quinto Asalto todavía no dan.
- Los premios están en [`shared/coins.ts`](shared/coins.ts) y los precios en [`shared/skins.ts`](shared/skins.ts). La skin Clásica es gratis.
- El saldo, las skins desbloqueadas y el progreso en los juegos se guardan en el navegador, firmados por el servidor ([`server/coins.ts`](server/coins.ts)): no se pueden editar. Quien pide una skin que no tiene se ve con la Clásica.
- Límites conocidos: se pierden al borrar los datos del navegador y no pasan a otro equipo, ni con una cuenta. Restaurar una copia vieja del saldo solo deshace lo comprado después. Si el servidor se reinicia, se pierden los premios que faltaba guardar.

| Variable | Para qué |
| --- | --- |
| `COINS_SECRET` | Firma los saldos; 32 caracteres o más, nunca en el código. Sin ella no hay GMUs y todas las skins son gratis. **Si cambia, todos empiezan de cero** |

En `npm run dev`, sin esa variable en `.env.local`, los saldos duran hasta reiniciar.

### Cuentas

Sirven para tener el mismo perfil en otro equipo. Son opcionales y **no guardan datos personales**, porque puede haber menores: ni nombre, correo, teléfono, edad o IP.

- La llave es un código secreto de 16 letras y números, que también se da como QR. Quien lo tiene entra; quien lo pierde no puede recuperar la cuenta.
- El código no sale de este servidor. El backend solo recibe su huella (SHA-256), con la que nadie puede entrar.
- Guardan apodo, skin, favoritos y juegos recientes. Los cambios se guardan solos y, si no hay conexión, se reintenta.
- Borrar la cuenta la elimina de verdad, en todos los equipos.
- Viven en `smartloans_backend` (`POST /gamePlayers`, tabla `gamePlayers`) y usan `GAME_MENU_BACKEND_URL` y `GAME_MENU_KEY`. Sin esas variables, el sitio publicado avisa que no están disponibles; en `npm run dev` duran hasta reiniciar.
- Como máximo se crean 500 al día.

### Comunidad

Es el punto de encuentro de toda la plataforma, no de un juego. Quien toca **Entrar a la Comunidad** ve a los demás que entraron (hasta 100): avatar, estado (en línea, jugando, ausente), juego y mundo, y si puede unirse. Hay chat con frases para todos o para el grupo, invitaciones y avisos. Quien no entra no aparece ni ve a nadie. El mismo chat está también en **Inicio** y en **Chat**, en el menú; entrar ahí es entrar a la Comunidad.

- Usa un WebSocket en `/api/live`. Si se corta, regresa solo; sin conexión, la persona sale a los 20 segundos.
- Una invitación abre una partida privada solo a esa persona, por 2 minutos.
- El chat guarda en memoria las últimas 60 frases, por 15 minutos.
- Frases: [`shared/lobby.ts`](shared/lobby.ts). Todavía no hay amigos permanentes ni solicitudes.

### Contrato para los juegos

Todos los juegos usan el mismo. superGMO ya lo usa (rama `feat/platform`). Mientras un juego no lo use, sus partidas se abren pegando el código en **Mi sala**, y los lugares salen de `seats` en el catálogo.

1. Define su llave en el servidor del menú y en el del juego: `GAME_KEYS=supergmo:LLAVE,fightgmo:OTRA` (24 caracteres o más; nunca en el código).
2. Pon `reports: true` en su entrada de `shared/catalog.ts`. El menú lo abrirá con `#mg=BOLETO` (o `&mg=BOLETO` si ya hay algo después del `#`). El boleto dice quién juega, sin dar acceso a su sesión; el cliente del juego se lo pasa a su servidor.
3. El servidor del juego avisa al abrir una partida, cuando algo cambia y **cada 30 segundos**. Tras 90 segundos sin aviso, la partida se da por perdida:

```
POST /api/games/match      Authorization: Bearer LLAVE
{ "session": "id-de-la-partida", "host": "BOLETO", "guests": ["BOLETO"], "code": "ABC234", "players": 1, "max": 2, "place": "Mundo 1 · Nivel 6" }
```

La respuesta trae los apodos por boleto (`{ "nicks": { "BOLETO": "Jaguar Veloz 27" } }`). El juego debe mostrar esos y no un nombre escrito a mano, porque en la Comunidad se encuentran desconocidos.

`code` va en `null` si ahora no puede entrar nadie. Al terminar: `POST /api/games/end` con `{ "session": "id-de-la-partida" }`.

Quién puede unirse lo decide cada persona en el menú, no el juego. El juego sí debe revisar que haya lugar cuando alguien entra.

### Voz del grupo

Viene del chat de voz de superGMO, que es para dos. Aquí entran todos los del grupo que quieran y hablan al mismo tiempo. Junto a cada persona, una burbuja se ilumina mientras habla y muestra si silenció su micrófono.

- El micrófono se abre al tocar **Entrar a la voz** y se cierra al salir, al desconectarse, al cambiar de grupo o al cerrar o recargar el menú.
- El audio va **directo entre los navegadores** (WebRTC, cifrado). El servidor solo pasa los mensajes para conectarlos; no escucha ni graba.
- Por ser conexión directa, quienes están en la voz podrían conocer la dirección de red (IP) de los demás. Por eso el servidor no pasa nada a quien no entró, y la pantalla lo avisa antes de entrar.
- Quién está en la voz lo ve todo el grupo; quién habla, solo quien está dentro.
- Cada persona envía su voz a cada una de las demás. Con muchas a la vez, un teléfono o una conexión lenta puede batallar; para grupos grandes haría falta un servidor de audio.
- Se inicia en el menú y sigue al entrar a un juego, que se abre en otra pestaña. Si el navegador bloquea esa pestaña, el menú lo avisa en vez de cortar la voz.
- La pestaña del menú debe seguir abierta mientras se juega. En un teléfono, el sistema puede cortar la voz al cambiar de pestaña.
- Los navegadores exigen **HTTPS** para el micrófono; `http://localhost` sirve, `http://192.168.x.x` no.

Variables del servidor, todas opcionales:

| Variable | Para qué |
| --- | --- |
| `VOICE_STUN_URLS` | Le dice a cada navegador su dirección pública. Por omisión, un servidor público de Google; vacía, la voz solo funciona dentro de la misma red |
| `VOICE_TURN_URLS` y `VOICE_TURN_SECRET` | Servidor TURN propio, para redes sin ruta directa (datos móviles, oficinas) |

## Sesiones y observabilidad

El menú registra cada visita en `smartloans_backend`, en la tabla `workflowLogs` (`workflowName = 'manugames_session'`; el `workflowId` es la visita). El navegador avisa a `POST /api/session` de este servidor, que revisa el mensaje y lo reenvía en grupos cada 5 segundos. Así la llave del backend nunca llega al navegador.

| Evento | Cuándo |
| --- | --- |
| `session_start` / `session_resume` | Se abre el menú / se recarga o se vuelve de un juego en la misma pestaña (hasta 4 horas después) |
| `session_leave` | Se cierra o se deja la página, con el tiempo que estuvo abierta |
| `game_open` | Se abre un juego, con el modo o mundo |
| `game_down` | Un juego no responde |
| `client_error` | Falla algo en la página (máximo 5 por página) |

Las visitas son anónimas y así deben quedarse: sin apodo, códigos, IP ni un identificador que siga a la persona entre visitas.

| Variable | Para qué |
| --- | --- |
| `GAME_MENU_BACKEND_URL` | Dirección de `smartloans_backend`. Sin ella no se guarda nada y el menú funciona igual |
| `GAME_MENU_KEY` | La misma llave que `GAME_MENU_KEY` en el backend |

Si el backend no responde, el servidor guarda hasta 1,000 eventos en memoria y reintenta. Manda como máximo 5,000 al día, porque la base de datos es chica y la comparten otras aplicaciones. Las consultas están al final de `sql/observability_queries.sql` del backend.

### Servidor

[`server/`](server) usa Node y `ws`, sin base de datos: todo vive en memoria y se olvida al reiniciar (los menús abiertos se reconectan solos). Por eso necesita **una sola instancia**, y el menú ya no puede publicarse como sitio estático. Detrás de un proxy, como Azure, define `TRUST_PROXY=1`; sin eso, el límite de intentos trata a todos los visitantes como uno solo.

### Qué falta en cada juego

| Juego | Ya funciona | Falta |
| --- | --- | --- |
| superGMO | Enlace `/join/CÓDIGO` | Publicar la versión que tiene `/api/online` |
| fightGMO | Enlace `/join/CÓDIGO` | Publicar la versión que tiene `/api/online` |
| Quinto Asalto | Enlace `/#sala=CÓDIGO` | Agregar `/api/online` |

Para no tener que pegar el código, cada juego tendría que avisar al menú cuando se abre, se llena o se cierra una sala.
