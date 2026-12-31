# mesaGMO: a wooden table under the same buttons

The 3D is drawn under the board of the page, whose buttons are only made transparent and placed over what they touch. So touching, the keyboard and what is
read aloud are the same in both.

| Feature | Existed | Files | What was done |
|---|---|---|---|
| Table, boards, checkers, cards and beans | plain HTML | `mesaScene.ts` | new, with the baked wood and metal and the varnish that the other games use |
| Where everything goes and how it moves | no | `mesaPlan.ts` | new, only numbers, with tests. A movement never delays a move and always ends where the server says |
| Captured pieces that fall off the board | no | `gfx/bodies.ts` | shared module of bloquesGMO |
| Hidden cards | hidden | `mesaScene.ts` | the picture of a card is only in the scene while the server shows it |
| Depth of field | no | `gfx/post.ts` | new and optional; never over what is read or touched |
| Sound of wood, ceramic, metal and paper | tones | `gfx/space.ts`, `MesaTable.tsx` | shared module of kartGMO |
| Flat board | yes | `MesaTable.tsx` | stays: without WebGL 2, after losing the graphics card twice, or by choice (Gráficos, "Tablero plano") |
| Images where nothing moves | drawn | `scene.ts` | not drawn: a still table uses almost no battery. That is why `?fps` says 0 or 1 |

Only one 3D scene at a time: the prop `behind` of `MesaTable` is for the backdrop of the other branch, and is only shown while the table is flat.

## Numbers

Desktop Mac, headless Chrome with the graphics card, `?fps`. Before there was no 3D.

| Game, tier | fps when moving | CPU | Draws | Triangles |
|---|---|---|---|---|
| Damas, high, 1280×800 | 60 | 0.8-1.0 ms | 13 | 121k-130k |
| Memorama, high, 1280×800 | not caught moving | 2.3 ms | 6 | 33k |
| Lotería, high, 1280×800 | 56-60 | 1.0-2.9 ms | 10 | 37k-40k |
| Memorama, low, 1000×760 | not caught moving | 2.1 ms | 5 | 16k |

At 375 px wide the smallest places to touch are 42×40 (damas), 59×65 (memorama) and 85×94 (lotería).
Tests: `server/mesa-realism.test.ts`. Not verified: a real phone, a real screen reader, and how the sounds are heard.
