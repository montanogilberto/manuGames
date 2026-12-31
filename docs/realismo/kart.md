# kartGMO: springs, grip, dirt and a motor

| Feature | Existed | Files | What was done |
|---|---|---|---|
| Suspension of each wheel, body that rolls, dives and bounces | a fixed lean | `kartRide.ts`, `kartScene.ts` | new, only for the eyes. The land is flat between the walls, so there are no jumps: curbs, soft ground and blows move it |
| Grip and slip | constant | `shared/arcade/tires.ts`, one line in `kart.ts` | new, the same on the page and the server |
| Dents and scratches | no | `kartScene.ts` (`wornPaint`) | new: up to five per kart, in the shader. They are not sent: each screen sees the blows that it notices |
| Dust, mud, snow and water on the body | no | `kartRide.ts` (`Grime`), `kartScene.ts` | new; the sea of Costa and melted snow wash it |
| Tire marks | on the road, when drifting | `gfx/decals.ts` | improved: also braking and leaving, and prints on soft ground |
| Motor with gears, skids, wind, ground, blows | one tone | `kartSound.ts`, `gfx/space.ts` | new; the rivals pass with Doppler |
| Camera | follows, shakes on a hit | `Kart.tsx` | improved: stays inside the walls, stays behind when speeding up; off under reduced motion |
| Speed blur | yes, over 30 m/s | `Kart.tsx` | starts at 23 m/s, never on low |

## Numbers

Desktop Mac, headless Chrome with the graphics card, `?fps`, a script driving with keys. Before is `feat/mas-juegos`. No two races are the same, so the draws move
with what is in view.

| Tier and track | | fps | CPU | Draws | Triangles |
|---|---|---|---|---|---|
| high, Costa, 1280×720 | before | 60 | 4.0-5.7 ms | 274-410 | 511k-633k |
| high, Costa, 1280×720 | after | 60 | 4.7-7.8 ms | 314-404 | 567k-735k |
| medium, Desierto, 1280×720 | after | 54-60 | 3.1-4.9 ms | 189-310 | 225k-336k |
| medium, Nieve, 375×812 emulated | before | 60, once 19 | 1.7-2.1 ms | 103-238 | 212k-342k |
| medium, Nieve, 375×812 emulated | after | 60, once 33 | 2.0-2.6 ms | 107-246 | 216k-350k |

The work of the page grows about 1 to 2 ms on high. Tests: `server/kart-realism.test.ts`. Not verified: a real phone, two people racing over the network, and
how the sounds are heard: they ran without errors, but nobody listened to them.
