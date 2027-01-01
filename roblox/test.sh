#!/usr/bin/env bash
# Arma los lugares y los prueba: ./test.sh [juego...]. Necesita Node, rojo y lune en el PATH.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
games=("$@")
[[ $# -gt 0 ]] || games=(kart skate gol basket bici moto robo)
for game in "${games[@]}"; do rojo build "$game.project.json" -o "build/$game.rbxl"; done
# Las reglas web de golGMO, basketGMO y roboGMO tal como estaban cuando se pasaron a Roblox.
rm -rf build/antes && mkdir build/antes
(cd .. && git archive f693a82 server/arcade shared) | tar -x -C build/antes
node --experimental-strip-types --no-warnings tests/golden.ts build
# Cada parte por separado y todas a la vez.
pids=()
for game in "${games[@]}"; do for part in reglas visita; do lune run tests/run.luau build "$game" "$part" & pids+=($!); done; done
for pid in "${pids[@]}"; do wait "$pid"; done
echo "Todo bien: ${games[*]/#/build/}"
