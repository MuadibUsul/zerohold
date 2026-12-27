#!/bin/sh
# ==============================================================================
# Zerohold Production VPS Zero-Build Loader (4 GB RAM Safe Deployment)
#
# CRITICAL INVARIANT:
# - NEVER executes `docker build`, `docker compose build`, `npm ci`, `pnpm build`,
#   or `next build` on the production VPS.
# - Verifies SHA-256 integrity of the prebuilt `linux/amd64` archive uploaded from
#   the developer workstation, loads it via `docker load`, and restarts services
#   with `docker compose ... up -d --no-build`.
#
# Usage:
#   sh ./docker/deploy-vps-load.sh [path/to/zerohold-monorepo-prod-amd64.tar[.gz]]
# ==============================================================================

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
COMPOSE_FILE="$REPO_ROOT/docker/docker-compose.prod.yml"
IMAGE_TAG="${IMAGE_TAG:-zerohold-monorepo:prod}"

if [ "${1:-}" != "" ]; then
  ARCHIVE_PATH="$1"
elif [ -f "$REPO_ROOT/dist-images/zerohold-monorepo-prod-amd64.tar.gz" ]; then
  ARCHIVE_PATH="$REPO_ROOT/dist-images/zerohold-monorepo-prod-amd64.tar.gz"
elif [ -f "$REPO_ROOT/dist-images/zerohold-monorepo-prod-amd64.tar" ]; then
  ARCHIVE_PATH="$REPO_ROOT/dist-images/zerohold-monorepo-prod-amd64.tar"
else
  echo "[ERROR] No prebuilt image archive found in $REPO_ROOT/dist-images/." >&2
  echo "        Build locally first with: .\\docker\\build-local-amd64.ps1" >&2
  exit 1
fi

if [ ! -f "$ARCHIVE_PATH" ]; then
  echo "[ERROR] Archive not found: $ARCHIVE_PATH" >&2
  exit 1
fi

SHA_FILE="${ARCHIVE_PATH}.sha256"
if [ ! -f "$SHA_FILE" ]; then
  echo "[ERROR] Missing SHA-256 checksum file: $SHA_FILE" >&2
  exit 1
fi

echo "==> [1/4] Verifying SHA-256 digest for $ARCHIVE_PATH ..."
EXPECTED_SHA=$(awk 'NR==1 { print tolower($1) }' "$SHA_FILE" | tr -d '\r')
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA=$(sha256sum "$ARCHIVE_PATH" | awk '{ print tolower($1) }')
elif command -v shasum >/dev/null 2>&1; then
  ACTUAL_SHA=$(shasum -a 256 "$ARCHIVE_PATH" | awk '{ print tolower($1) }')
else
  echo "[ERROR] Neither sha256sum nor shasum is installed on this host." >&2
  exit 1
fi

if [ -z "$EXPECTED_SHA" ] || [ "$EXPECTED_SHA" != "$ACTUAL_SHA" ]; then
  echo "[ERROR] SHA-256 verification failed!" >&2
  echo "        Expected: $EXPECTED_SHA" >&2
  echo "        Actual:   $ACTUAL_SHA" >&2
  exit 1
fi
echo "    SHA-256 OK: $ACTUAL_SHA"

echo "==> [2/4] Loading prebuilt linux/amd64 image via 'docker load' (zero compilation) ..."
case "$ARCHIVE_PATH" in
  *.gz) gzip -dc "$ARCHIVE_PATH" | docker load ;;
  *) docker load -i "$ARCHIVE_PATH" ;;
esac

LOADED_PLATFORM=$(docker image inspect "$IMAGE_TAG" --format '{{.Os}}/{{.Architecture}}' 2>/dev/null || true)
if [ "$LOADED_PLATFORM" != "linux/amd64" ]; then
  echo "[ERROR] Expected loaded image '$IMAGE_TAG' to be 'linux/amd64', got '${LOADED_PLATFORM:-missing}'." >&2
  exit 1
fi
echo "    Verified loaded image '$IMAGE_TAG' ($LOADED_PLATFORM)"

if ! docker network inspect web >/dev/null 2>&1; then
  echo "==> Creating external Caddy reverse-proxy bridge network 'web' ..."
  docker network create web >/dev/null
fi

echo "==> [3/4] Applying container stack with '--no-build' & 'pull_policy: never' ..."
if [ -f "$REPO_ROOT/.env" ]; then
  docker compose --env-file "$REPO_ROOT/.env" -f "$COMPOSE_FILE" up -d --no-build --remove-orphans
else
  docker compose -f "$COMPOSE_FILE" up -d --no-build --remove-orphans
fi

echo "==> [4/4] Deployment complete. Active container status:"
if [ -f "$REPO_ROOT/.env" ]; then
  docker compose --env-file "$REPO_ROOT/.env" -f "$COMPOSE_FILE" ps
else
  docker compose -f "$COMPOSE_FILE" ps
fi
