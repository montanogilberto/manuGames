# bloquesGMO: a board of real blocks

The rules, the grid and the points still belong to the server. The 3D board (`src/arcade/bloquesScene.ts`) is only told what happened. It is drawn under the
flat board, which stays on top to listen to the mouse, the fingers, the keyboard and the screen reader, and which is what is seen while the 3D loads, without
WebGL 2, after losing the graphics card, or when the person chooses **Usar tablero plano**.

| Feature | Existed | Files | What was done |
|---|---|---|---|
| Wood and brushed metal | no | `gfx/bake.ts` | new surfaces, shared |
| Solid boxes that fall, spin, rest and sleep | no | `gfx/bodies.ts` | new, shared; only for the eyes |
| Blocks of wood, metal, stone and glass | no | `bloquesScene.ts` | new; the hue is the one of the flat board |
| Lines that break by material, with dust | flash in CSS | `bloquesScene.ts` | new; the pieces leave before the next move needs the board |
| Pieces that swing in the hand, and go back | no | `bloquesScene.ts` | new |
| Sound by material | tones | `gfx/space.ts` | shared module of kartGMO |
| Draw only when something moves | no | `scene.ts` | shared hook of mesaGMO |
| Real refraction in the glass | no | | left out: it would draw the scene twice |
| Blocks that fall by gravity as a rule | no | | left out: it would be another game |

## Numbers

Desktop Mac, headless Chrome with the graphics card, `?fps`, while a script played with real drags. Other pages were open, so trust draws more than fps.

| Tier | Screen | fps | CPU | Draws | Triangles |
|---|---|---|---|---|---|
| high | 1280×800 | 60 | 0.8-1.1 ms | 14-23 | 32k-55k |
| medium | 375×812, emulated | 60, and 34 on opening | 0.5-0.9 ms | 14-19 | 29k-36k |
| low | 1280×800 | 60, and 38 on opening | 0.7-1.5 ms | 11-12 | 13k-15k |

Seen: drags with mouse events at desktop and phone size, lines cleared one and two at a time, a drop outside the board that goes back without a move. Tests:
`server/bodies.test.ts`. Not verified: a real phone, and the vibration, which a browser only allows after a real touch.

## For whoever joins the branches

`Backdrop` (branch of the graphics) and this board must not run together: in `Bloques.tsx`, mount it with `{solid.mode === 'flat' && <Backdrop />}`.
