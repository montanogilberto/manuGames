# kartGMO y patinetaGMO en Roblox

Son los mismos juegos de `/jugar/`, rehechos en Luau. Cada uno es un lugar aparte (`.rbxl`), para una experiencia aparte.

| | kartGMO | patinetaGMO |
| --- | --- | --- |
| Mapas | 6 pistas | 3 parques |
| Partida | 3 vueltas, hasta 6 karts | 2 minutos, hasta 6 patinetas |
| Se guarda por persona | Victorias | Récord |

Al entrar se vota el mapa; luego vienen la partida, los resultados y otra votación. Los lugares libres los juega la computadora, y quien llega a media partida toma uno de esos. Si un servidor tiene más de 6 personas, las demás miran.

## Poderes

Los mismos de la web, con los mismos números; los usa también la computadora.

- **kartGMO**: salen de las cajas y se usan con E. Aguacate, trompo, pastel volador, globo de agua, rayo, cambio de lugar, escudo, turbo, turbo × 3 y súper velocidad. A quien va adelante le tocan más para defenderse; a quien va atrás, para alcanzar.
- **patinetaGMO**: se juntan en cápsulas del piso y se usan con F: rayo, súper salto y hielo. Con Q se empuja a quien esté junto. En el teléfono cada uno tiene su botón.

No están las skins con ventaja, porque aquí no hay GMUs ni tienda.

## Cómo está hecho

| Parte | Dónde |
| --- | --- |
| Reglas: las mismas de `shared/arcade/kart.ts` y `skate.ts`, con los mismos números | `kart/Rules.luau`, `skate/Rules.luau` |
| Partidas; el servidor decide todo | `kart/Match.luau`, `skate/Match.luau`, `skate/Powers.luau` |
| Votación, lugares y guardado | `core/server/` |
| Cámara, controles, textos y predicción | `core/client/` |
| Mundo, modelos y pantalla de cada juego | `kart/client/`, `skate/client/` |

Si cambias una regla o un poder en TypeScript, cámbialo también aquí: `./test.sh` compara las reglas paso por paso, y carreras y rondas enteras con poderes, y avisa si ya no dan lo mismo.

## Armar y probar

Necesitas Node, [Rojo](https://github.com/rojo-rbx/rojo/releases) 7.5 y [lune](https://github.com/lune-org/lune/releases) 0.10 en el PATH.

```bash
./test.sh
```

Deja `build/kart.rbxl` y `build/skate.rbxl`. La prueba usa un Roblox de mentira (`tests/fake.luau`): revisa las reglas y una visita completa, pero no el motor real. **Antes de hacer público un cambio, ábrelo en Roblox Studio y juégalo**, también con el emulador de teléfono.

`tests/shot.luau` y `tests/shot.cjs` dibujan una vista aproximada sin Studio.

## Publicar

Con Studio: abre [`lugares/kartGMO.rbxl`](lugares/kartGMO.rbxl) o [`lugares/patinetaGMO.rbxl`](lugares/patinetaGMO.rbxl) y usa **File → Publish to Roblox**. Son copias ya armadas; si cambias el código, corre `./test.sh` y cópialas otra vez:

```bash
cp build/kart.rbxl lugares/kartGMO.rbxl && cp build/skate.rbxl lugares/patinetaGMO.rbxl
```

Con una llave de Open Cloud que tenga el permiso de escritura de `universe-places` en esa experiencia, en la variable `ROBLOX_API_KEY`:

```bash
./publish.sh kart UNIVERSE_ID PLACE_ID
```

Eso reemplaza el contenido del lugar, pero solo guarda la versión. Con `--publicar` al final, los jugadores la reciben.

En la página de cada experiencia falta poner a mano: máximo de 6 jugadores por servidor, el cuestionario de contenido, el ícono y, cuando ya esté probada, hacerla pública.
