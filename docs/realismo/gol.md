# golGMO: weight, feet and a stadium that answers

| Feature | Existed | Files | What was done |
|---|---|---|---|
| Ball with spin, curve, bounce and rolling | partly | `shared/arcade/ball.ts`, `server/arcade/gol.ts` | new pure model; the server decides, and `spin` travels only when the ball does not just roll |
| Spin that is seen, and a ball that flattens on a kick | rolling only | `ballView.ts` | new |
| Net | a bulge in a shader | `gfx/cloth.ts`, `goalNet.ts` | new cloth that the ball stretches; it sleeps when still |
| Feet that do not slide | no | `gfx/limbs.ts`, `footballer.ts` | new: the legs reach where each foot stepped |
| Lean to speed up, brake and turn; head after the ball; taking the ball; bumps | lean forward only | `footballer.ts`, `Gol.tsx` | new; bumps are only for the eyes |
| Shadow of each tower | one shadow | `floodShadows.ts` | new, one draw; on low they replace the shadow map |
| Grass: height, dew, prints | stripes and wear | `stadium.ts`, `gfx/decals.ts` | improved |
| Crowd that sees a shot coming | by distance to the goal | `Gol.tsx` | improved |
| Sound with a place: kick, post, boards, net, steps, crowd | tones | `gfx/space.ts` | shared module of kartGMO |
| Camera with weight | a soft follow | `Gol.tsx` | improved; its zoom and shake are off under reduced motion |
| Ragdoll | no | | left out: it hides who controls what |

## Numbers

Desktop Mac, headless Chrome with the graphics card, 1280×720, `?fps`, a script playing with keys. Before is `feat/mas-juegos`. Several pages were open at once, so
trust draws more than fps.

| Tier | | fps | CPU | Draws | Triangles |
|---|---|---|---|---|---|
| high | before | 60 | 2.1 ms | 61-64 | 305k |
| high | after | 60 | 1.8-2.3 ms | 57-66 | 306k |
| low | before | 60 | 1.6-1.7 ms | 46-49 | 113k-115k |
| low | after | 60 | 1.8-2.7 ms | 49-51 | 113k |
| medium, 375×812 emulated | after | 60, and 32 on opening | 1.4 ms | 46-55 | 213k |

Balance, 120 matches of the computer per size: goals per match 8.28 to 7.56 (1 v 1), 8.52 to 7.97 (2 v 2), 5.05 to 4.94 (3 v 3).
Tests: `server/gol-realism.test.ts`. Not verified: a real phone, and how the sounds are heard: they ran without errors, but nobody listened to them.

## The play itself

| Feature | Files | What it does |
|---|---|---|
| Foot to ball | `shared/arcade/ball.ts` (`boot`) | where the boot hits decides lift, backspin and curve; the air stops a hard shot more than a soft one |
| Running | `shared/arcade/legs.ts` | takes time to start, brake and turn; a sprint after 1.3 s straight; shoulders push each other |
| Touches | `server/arcade/gol.ts` | running, the ball leaves the foot and comes back; a ball over 16 m/s bounces off a body, except for whoever expects it or slides |
| Loaded shots, high passes | `gol.ts`, `Gol.tsx` | keeping the button down; a tap still shoots at once. Turned away, sprinting or crowded, it is less precise |
| Keeper | `gol.ts` (`guard`, `save`) | closes the angle, comes out, reads a shot after a moment and not perfectly, dives, holds it or pushes it wide |
| The computer's team | `golMind.ts`, `gol.ts` (`plan`, `think`) | one presses from the goal side and the rest mark; with the ball they look for space; shoots, passes or runs by what is worth more |
| Powers | `powers.ts`, `gol.ts` | the super shot knocks down rivals in its way; the super pass (`pase`, only with mates) goes after its receiver, cannot be cut and gives them speed |

Balance with 24 matches of the computer per size, 2 minutes, skill 0.5: 3.5 goals (1 v 1), 5.7 (2 v 2), 5.5 (3 v 3); before, 8.8, 8.9 and 5.5.
A scripted person that only taps won 53 %, 20 %, 43 % and 20 % of its matches (1 v 1 at 0 and 0.35, 2 v 2 at 0.5, 3 v 3 at 0.75); before, 40 %, 15 %, 55 % and 18 %. Loading its shots: 90 %, 60 %, 83 % and 63 %.
Tests: `server/gol-play.test.ts`. Not made yet: weather, fouls and offside, replays.
