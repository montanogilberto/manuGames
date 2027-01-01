#!/usr/bin/env bash
# Sube un lugar ya armado: ./publish.sh kart|skate|gol|basket|bici|moto|robo UNIVERSE_ID PLACE_ID [--publicar]
# Sin --publicar solo se guarda una versión: nadie la juega hasta que se publique.
# REEMPLAZA lo que haya en ese lugar. Roblox guarda las versiones anteriores.
set -euo pipefail
cd "$(dirname "$0")"
game="${1:-}" universe="${2:-}" place="${3:-}" type=Saved
[[ "$game" =~ ^(kart|skate|gol|basket|bici|moto|robo)$ && "$universe" =~ ^[0-9]+$ && "$place" =~ ^[0-9]+$ ]] || { sed -n 2,4p "$0"; exit 1; }
case "${4:-}" in "") ;; --publicar) type=Published ;; *) sed -n 2,4p "$0"; exit 1 ;; esac
[[ -f "build/$game.rbxl" ]] || { echo "Falta build/$game.rbxl: corre ./test.sh"; exit 1; }
# La llave va en ROBLOX_API_KEY. Si la pone la red (como en Claude Code en la nube), no hace falta.
curl --silent --show-error --fail-with-body --request POST \
  --header @<(printf 'x-api-key: %s' "${ROBLOX_API_KEY:-la-pone-la-red}") --header 'Content-Type: application/octet-stream' \
  --data-binary "@build/$game.rbxl" \
  "https://apis.roblox.com/universes/v1/$universe/places/$place/versions?versionType=$type"
echo
