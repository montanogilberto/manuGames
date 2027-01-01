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
Tests: `server/gol-play.test.ts`. Not made yet: replays, corners and throw-ins (the boards keep the ball in play), handballs.

## The referee (option **Árbitro**)

`faltas` is the default; `todo` adds offside; `no` is how it was before. The rules are in `server/arcade/golLaw.ts`, and `gol.ts` stops the match (phases `foul` and `set`).

| Part | What it does |
|---|---|
| Fouls | a slide from behind, or at a rival who has not got the ball. From the front and from the side it is clean |
| Advantage | the whistle waits up to 1.1 s: if the same team keeps the ball, play goes on |
| Cards | yellow: right behind, far from the ball, or the fourth foul. Red: the second yellow, or stopping whoever was alone with the keeper. Red is 15 s out, not the whole match |
| Restarts | rivals at 4 m, the clock stopped, 6 s to kick. Penalty from 5 m: the stick chooses the side and the keeper guesses |
| Offside | as in football, with half a meter of doubt for the attack. The ring of the player turns orange |
| Image | `src/arcade/referee.ts`: a referee who follows the play and shows the card. Only for the eyes: nobody runs into it |

Computer against computer, 16 matches of 2 minutes: 1 to 3 fouls, about one yellow or less, and a penalty every 3 to 10 matches. A scripted person who slides all the time wins 50, 33, 63 and 57 % of matches with a referee; without one, 100, 100, 87 and 77 %.

## Rain (option **Clima**)

| Part | Files | What it does |
|---|---|---|
| Ground | `ball.ts` (`WET`, `PUDDLE`), `shared/arcade/gol.ts` (`PUDDLES`, `soilAt`) | wet grass: the ball skids and runs farther; a puddle stops it. Six puddles, in pairs, the same for the server and the screen |
| Players | `legs.ts` (`grip`), `server/arcade/gol.ts` (`RAIN`) | longer to start, stop and turn; slower in the water; longer slides; the keeper holds fewer balls |
| Image and sound | `stadium.ts`, `Gol.tsx`, `gfx/space.ts` | closed sky and cold haze, drops, puddles that reflect the lamps with rings, splashes of feet and ball, sound of rain |

24 matches of the computer per size, skill 0.5: 3.6, 4.2 and 5.3 goals. A scripted person that taps wins 47 %, 30 %, 27 % and 27 %. Frames per second with rain were not measured well: the Mac was busy.
