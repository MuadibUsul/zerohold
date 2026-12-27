#!/bin/sh
# ==============================================================================
# Zerohold Encrypted PostgreSQL Disaster-Recovery Restore Script
#
# - Verifies `<archive>.dump.enc.sha256` integrity before touching PostgreSQL.
# - Decrypts `<archive>.dump.enc` via `openssl enc -d -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_SECRET`
#   into a secure 0600 temporary dump file and validates the custom-format TOC via
#   `pg_restore -l` BEFORE executing an atomic `--single-transaction` restore into
#   `zerohold-postgres` (guaranteeing wrong keys or corrupt archives never drop live tables).
#
# Usage:
#   sh ./docker/restore-postgres-encrypted.sh /var/backups/zerohold/zerohold-zerohold-YYYYMMDDTHHMMSSZ.dump.enc
# ==============================================================================

set -eu
umask 077

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env}"

if [ "${1:-}" = "" ]; then
  echo "Usage: sh ./docker/restore-postgres-encrypted.sh <path/to/zerohold-....dump.enc>" >&2
  exit 1
fi

ARCHIVE_PATH="$1"
if [ ! -f "$ARCHIVE_PATH" ]; then
  echo "[ERROR] Encrypted backup archive not found: $ARCHIVE_PATH" >&2
  exit 1
fi

SHA_FILE="${ARCHIVE_PATH}.sha256"
if [ ! -f "$SHA_FILE" ]; then
  echo "[ERROR] Missing SHA-256 checksum file: $SHA_FILE" >&2
  exit 1
fi

read_dotenv_var() {
  var_key="$1"
  if [ ! -f "$ENV_FILE" ]; then
    return 0
  fi
  awk -F= -v key="$var_key" '
    $0 ~ "^[[:space:]]*" key "=" {
      sub("^[[:space:]]*" key "=", "", $0)
      sub("\r$", "", $0)
      gsub(/^[[:space:]]*["'\'']|["'\''][[:space:]]*$/, "", $0)
      print $0
      exit
    }
  ' "$ENV_FILE"
}

PG_CONTAINER="${PG_CONTAINER:-zerohold-postgres}"
PG_USER="${PG_USER:-zerohold}"
PG_DB="${PG_DB:-zerohold}"

RESOLVED_SECRET="${BACKUP_PASSPHRASE:-}"
if [ -z "$RESOLVED_SECRET" ]; then
  RESOLVED_SECRET=$(read_dotenv_var BACKUP_PASSPHRASE)
fi
if [ -z "$RESOLVED_SECRET" ]; then
  RESOLVED_SECRET="${ENCRYPTION_KEY_HEX:-}"
fi
if [ -z "$RESOLVED_SECRET" ]; then
  RESOLVED_SECRET=$(read_dotenv_var ENCRYPTION_KEY_HEX)
fi

if [ -z "$RESOLVED_SECRET" ]; then
  echo "[ERROR] Missing backup decryption key. Set BACKUP_PASSPHRASE or ENCRYPTION_KEY_HEX in environment or $ENV_FILE." >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "[ERROR] 'openssl' is required to decrypt backup archives." >&2
  exit 1
fi

RUNNING_STATE=$(docker inspect -f '{{.State.Running}}' "$PG_CONTAINER" 2>/dev/null || true)
if [ "$RUNNING_STATE" != "true" ]; then
  echo "[ERROR] PostgreSQL container '$PG_CONTAINER' is not running." >&2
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
  echo "[ERROR] SHA-256 verification failed! Aborting restore before touching database." >&2
  echo "        Expected: $EXPECTED_SHA" >&2
  echo "        Actual:   $ACTUAL_SHA" >&2
  exit 1
fi
echo "    SHA-256 OK: $ACTUAL_SHA"

DEC_TMP="${ARCHIVE_PATH}.dec.tmp.$$"
cleanup() {
  rm -f "$DEC_TMP"
}
trap cleanup EXIT INT TERM

echo "==> [2/4] Decrypting archive via AES-256-CBC PBKDF2 ..."
BACKUP_SECRET="$RESOLVED_SECRET" openssl enc -d -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_SECRET -in "$ARCHIVE_PATH" -out "$DEC_TMP"

echo "==> [3/4] Validating custom-format PostgreSQL dump TOC prior to restore ..."
docker exec -i "$PG_CONTAINER" pg_restore -l < "$DEC_TMP" >/dev/null

echo "==> [4/4] Restoring database '$PG_DB' into '$PG_CONTAINER' atomically (--single-transaction) ..."
docker exec -i "$PG_CONTAINER" pg_restore \
  -U "$PG_USER" \
  -d "$PG_DB" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --single-transaction < "$DEC_TMP"

echo "    Restore completed successfully into $PG_CONTAINER ($PG_DB)."
