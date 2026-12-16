#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if (( $# )); then
    echo "Usage: ./start.sh" >&2
    exit 2
fi

docker compose up --build -d --wait --wait-timeout 120

binding=$(docker compose port frontend 8080)
port=${binding##*:}
port=${port%$'\r'}
if [[ ! $port =~ ^[0-9]+$ ]]; then
    echo "Could not determine Korin's web port." >&2
    exit 1
fi

url="http://127.0.0.1:$port"
echo "Opening $url"
case "$(uname -s)" in
    MINGW*|MSYS*) start "$url" ;;
    CYGWIN*) cygstart "$url" ;;
    Darwin) open "$url" ;;
    *) xdg-open "$url" ;;
esac
