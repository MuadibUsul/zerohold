#!/bin/sh
# ==============================================================================
# Zerohold Automated Encrypted PostgreSQL Backup & R2/S3 Offsite Upload
#
# - Streams `pg_dump -U zerohold -Fc zerohold` from `zerohold-postgres` directly
#   into `openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_SECRET` so zero
#   unencrypted ledger data ever touches host disk.
# - Secret resolution: `BACKUP_PASSPHRASE` -> `ENCRYPTION_KEY_HEX` (from env or .env).
# - Emits `<archive>.dump.enc` + `<archive>.dump.enc.sha256` into `/var/backups/zerohold`
#   (or `$BACKUP_DIR`), prunes local archives older than `${RETENTION_DAYS:-14}` days,
#   and optionally syncs offsite to Cloudflare R2 / S3 when `R2_BUCKET_URI` is set.
#
# Usage (cron or manual):
#   sh ./docker/backup-postgres-encrypted.sh
# ==============================================================================

set -eu
umask 077

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env}"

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
BACKUP_DIR="${BACKUP_DIR:-/var/backups/zerohold}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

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
  echo "[ERROR] Missing backup encryption key. Set BACKUP_PASSPHRASE or ENCRYPTION_KEY_HEX in environment or $ENV_FILE." >&2
  exit 1
fi

R2_BUCKET_URI="${R2_BUCKET_URI:-$(read_dotenv_var R2_BUCKET_URI)}"
R2_ENDPOINT_URL="${R2_ENDPOINT_URL:-$(read_dotenv_var R2_ENDPOINT_URL)}"

if ! command -v openssl >/dev/null 2>&1; then
  echo "[ERROR] 'openssl' is required for AES-256-CBC PBKDF2 backup encryption." >&2
  exit 1
fi

RUNNING_STATE=$(docker inspect -f '{{.State.Running}}' "$PG_CONTAINER" 2>/dev/null || true)
if [ "$RUNNING_STATE" != "true" ]; then
  echo "[ERROR] PostgreSQL container '$PG_CONTAINER' is not running." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
ARCHIVE_NAME="zerohold-${PG_DB}-${TIMESTAMP}.dump.enc"
OUT_FILE="${BACKUP_DIR}/${ARCHIVE_NAME}"
SHA_FILE="${OUT_FILE}.sha256"
TMP_FILE="${OUT_FILE}.tmp.$$"
PG_STATUS_FILE="${OUT_FILE}.pgstatus.$$"

cleanup() {
  rm -f "$TMP_FILE" "$PG_STATUS_FILE"
}
trap cleanup EXIT INT TERM

echo "==> [1/4] Streaming pg_dump ($PG_CONTAINER:$PG_DB) -> AES-256-CBC PBKDF2 ($OUT_FILE) ..."
(
  if docker exec -i "$PG_CONTAINER" pg_dump -U "$PG_USER" -Fc "$PG_DB"; then
    echo "0" > "$PG_STATUS_FILE"
  else
    echo "$?" > "$PG_STATUS_FILE"
  fi
) | BACKUP_SECRET="$RESOLVED_SECRET" openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_SECRET -out "$TMP_FILE"

PG_EXIT=$(cat "$PG_STATUS_FILE" 2>/dev/null || echo "1")
rm -f "$PG_STATUS_FILE"
if [ "$PG_EXIT" != "0" ] || [ ! -s "$TMP_FILE" ]; then
  echo "[ERROR] pg_dump failed (exit=$PG_EXIT) or produced an empty archive." >&2
  exit 1
fi

mv "$TMP_FILE" "$OUT_FILE"

echo "==> [2/4] Generating SHA-256 integrity attestation ($SHA_FILE) ..."
if command -v sha256sum >/dev/null 2>&1; then
  DIGEST=$(sha256sum "$OUT_FILE" | awk '{ print tolower($1) }')
elif command -v shasum >/dev/null 2>&1; then
  DIGEST=$(shasum -a 256 "$OUT_FILE" | awk '{ print tolower($1) }')
else
  echo "[ERROR] Neither sha256sum nor shasum is installed on this host." >&2
  exit 1
fi
printf "%s  %s\n" "$DIGEST" "$ARCHIVE_NAME" > "$SHA_FILE"
echo "    SHA-256: $DIGEST"

echo "==> [3/4] Pruning local encrypted backups older than ${RETENTION_DAYS} days in $BACKUP_DIR ..."
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "zerohold-*.dump.enc" -o -name "zerohold-*.dump.enc.sha256" \) -mtime +"$RETENTION_DAYS" -exec rm -f {} + 2>/dev/null \
  || find "$BACKUP_DIR" -type f \( -name "zerohold-*.dump.enc" -o -name "zerohold-*.dump.enc.sha256" \) -mtime +"$RETENTION_DAYS" -exec rm -f {} +

if [ -n "$R2_BUCKET_URI" ]; then
  REMOTE_BASE="${R2_BUCKET_URI%/}"
  echo "==> [4/4] Uploading encrypted archive + checksum to offsite bucket ($REMOTE_BASE) ..."
  if command -v aws >/dev/null 2>&1; then
    if [ -n "$R2_ENDPOINT_URL" ]; then
      aws s3 cp "$OUT_FILE" "${REMOTE_BASE}/${ARCHIVE_NAME}" --endpoint-url "${R2_ENDPOINT_URL}"
      aws s3 cp "$SHA_FILE" "${REMOTE_BASE}/${ARCHIVE_NAME}.sha256" --endpoint-url "${R2_ENDPOINT_URL}"
    else
      aws s3 cp "$OUT_FILE" "${REMOTE_BASE}/${ARCHIVE_NAME}"
      aws s3 cp "$SHA_FILE" "${REMOTE_BASE}/${ARCHIVE_NAME}.sha256"
    fi
  elif command -v rclone >/dev/null 2>&1; then
    rclone copy "$OUT_FILE" "${REMOTE_BASE}/"
    rclone copy "$SHA_FILE" "${REMOTE_BASE}/"
  else
    echo "[ERROR] R2_BUCKET_URI is configured ($R2_BUCKET_URI), but neither 'aws' CLI nor 'rclone' is installed." >&2
    exit 1
  fi
  echo "    Offsite upload complete."
else
  echo "==> [4/4] R2_BUCKET_URI unset — local encrypted backup complete ($OUT_FILE)."
fi
