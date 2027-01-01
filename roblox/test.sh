#!/usr/bin/env bash
# Arma los dos lugares y los prueba. Necesita Node, rojo y lune en el PATH.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
for game in kart skate; do rojo build "$game.project.json" -o "build/$game.rbxl"; done
node --experimental-strip-types --no-warnings tests/golden.ts build/golden.json
# Cada parte por separado y todas a la vez.
pids=()
for game in kart skate; do for part in reglas visita; do lune run tests/run.luau build build/golden.json "$game" "$part" & pids+=($!); done; done
for pid in "${pids[@]}"; do wait "$pid"; done
echo "Todo bien: build/kart.rbxl y build/skate.rbxl"
