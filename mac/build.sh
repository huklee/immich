#!/bin/zsh
# Builds the server and web from this checkout and installs the web build where start-server.sh serves it.
set -euo pipefail
cd "${0:A:h}/.."
export MISE_QUIET=1
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm --filter @immich/plugin-sdk build
mise //:sdk:build
mise //server:build
mise //web:build
BUILD="${IMMICH_BUILD_DATA:-$HOME/.local/share/immich-build}"
rm -rf "$BUILD/www" && cp -R web/build "$BUILD/www"
test -f "$BUILD/geodata/geodata-date.txt" || echo "Missing $BUILD/geodata: copy /build/geodata from the official immich-server image (see docs/operations.md)"
