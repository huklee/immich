#!/bin/zsh
# Runs the Immich server from this checkout on the Mac host (database, redis and ML run in Colima).
set -euo pipefail
ENV_FILE="$HOME/Library/Application Support/immich-mac/env"
set -a; source "$ENV_FILE"; set +a
cd "${0:A:h}/../server"
export IMMICH_ENV=production
export IMMICH_PORT="${IMMICH_PORT:-2283}"
export IMMICH_MEDIA_LOCATION="${IMMICH_MEDIA_LOCATION:-$HOME/Immich/library}"
export IMMICH_BUILD_DATA="${IMMICH_BUILD_DATA:-$HOME/.local/share/immich-build}"
export DB_URL="postgres://postgres:${DB_PASSWORD}@127.0.0.1:15432/immich"
export REDIS_HOSTNAME=127.0.0.1 REDIS_PORT=16379
mkdir -p "$IMMICH_MEDIA_LOCATION"
exec "$HOME/.local/bin/mise" exec -- node dist/main.js
