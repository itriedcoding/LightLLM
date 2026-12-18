#!/usr/bin/env bash
# Light LLM installer for Ubuntu servers (VPS / dedicated / containers).
# Supported: Ubuntu 22.04, 24.04 and 26.04 on x86_64 and arm64.
#
# Standard install (system-wide service with systemd):
#   curl -fsSL https://raw.githubusercontent.com/itriedcoding/LightLLM/main/install.sh | sudo bash
# or from a clone:
#   sudo bash install.sh
#
# User install without root / systemd (starts a background process):
#   bash install.sh --no-service --port 3000
#
# Run with --help for all options.

set -Eeuo pipefail

REPO_URL="${LIGHTLLM_REPO_URL:-https://github.com/itriedcoding/LightLLM.git}"
BRANCH="${LIGHTLLM_BRANCH:-main}"
PORT="${LIGHTLLM_PORT:-3000}"
HOST="${LIGHTLLM_HOST:-}"
INSTALL_DIR="${LIGHTLLM_INSTALL_DIR:-}"
DATA_DIR="${LIGHTLLM_DATA_DIR:-}"
NO_SERVICE=0
ALLOW_UNSUPPORTED="${LIGHTLLM_ALLOW_UNSUPPORTED:-0}"
SERVICE_NAME="lightllm"
SERVICE_USER="lightllm"
TMP_CLONE=""
TMP_DL=""
NODE_BIN=""
NODE_HOME=""
NPM=""

log()  { printf '[lightllm] %s\n' "$*"; }
warn() { printf '[lightllm] WARNING: %s\n' "$*" >&2; }
die()  { printf '[lightllm] ERROR: %s\n' "$*" >&2; exit 1; }

cleanup() {
  [ -n "$TMP_CLONE" ] && rm -rf "$TMP_CLONE" 2>/dev/null || true
  [ -n "$TMP_DL" ] && rm -rf "$TMP_DL" 2>/dev/null || true
}
trap cleanup EXIT
trap 'status=$?; if [ "$status" -ne 0 ]; then printf "[lightllm] ERROR: install stopped at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2; fi' ERR

usage() {
  cat <<'EOF'
Light LLM installer for Ubuntu servers (22.04, 24.04, 26.04; x86_64 and arm64)

Usage:
  sudo bash install.sh [options]
  curl -fsSL https://raw.githubusercontent.com/itriedcoding/LightLLM/main/install.sh | sudo bash -s -- [options]

Options:
  --port <port>       Port for the web UI and API (default: 3000, env LIGHTLLM_PORT)
  --host <address>    Bind address (default: 127.0.0.1 for the systemd service, so Light LLM is only
                      reachable through a reverse proxy; 0.0.0.0 for --no-service; env LIGHTLLM_HOST)
  --dir <path>        Install directory (default: /opt/lightllm; ~/lightllm with --no-service as non-root)
  --data-dir <path>   Data directory for the database, chats and models
                      (default: /var/lib/lightllm; ~/lightllm-data with --no-service as non-root)
  --branch <name>     Git branch to install (default: main, env LIGHTLLM_BRANCH)
  --repo <url>        Git repository to clone (default: the Light LLM GitHub repo)
  --no-service        Do not install a systemd service. Start Light LLM as a background
                      process (PID file and log in the data directory). Works without root.
  --allow-unsupported Continue on Ubuntu versions other than 22.04, 24.04 and 26.04,
                      or on other Linux distributions.
  -h, --help          Show this help and exit.

What it does:
  1. Checks the OS, CPU architecture and port.
  2. Installs missing base tools (git, curl, tar, xz-utils, ca-certificates) with apt when possible.
  3. Uses a working Node.js (with built-in node:sqlite) or downloads official Node.js 24 LTS
     (with SHA-256 verification) into <install-dir>/.node.
  4. Copies the project, runs `npm ci` and `npm run build`.
  5. Installs and starts a systemd service bound to 127.0.0.1 by default (or a background process
     with --no-service).
  6. Waits until the health endpoint responds.

Re-run the same command to update or repair an existing installation. Data is kept in --data-dir.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --port) [ "$#" -ge 2 ] || die "--port needs a value"; PORT="$2"; shift 2 ;;
    --port=*) PORT="${1#*=}"; shift ;;
    --host) [ "$#" -ge 2 ] || die "--host needs a value"; HOST="$2"; shift 2 ;;
    --host=*) HOST="${1#*=}"; shift ;;
    --dir) [ "$#" -ge 2 ] || die "--dir needs a value"; INSTALL_DIR="$2"; shift 2 ;;
    --dir=*) INSTALL_DIR="${1#*=}"; shift ;;
    --data-dir) [ "$#" -ge 2 ] || die "--data-dir needs a value"; DATA_DIR="$2"; shift 2 ;;
    --data-dir=*) DATA_DIR="${1#*=}"; shift ;;
    --branch) [ "$#" -ge 2 ] || die "--branch needs a value"; BRANCH="$2"; shift 2 ;;
    --branch=*) BRANCH="${1#*=}"; shift ;;
    --repo) [ "$#" -ge 2 ] || die "--repo needs a value"; REPO_URL="$2"; shift 2 ;;
    --repo=*) REPO_URL="${1#*=}"; shift ;;
    --no-service) NO_SERVICE=1; shift ;;
    --allow-unsupported) ALLOW_UNSUPPORTED=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1 (use --help)" ;;
  esac
done

# ---------------------------------------------------------------------------
# 1. OS, architecture, port and privileges
# ---------------------------------------------------------------------------
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
fi
OS_ID="${ID:-unknown}"
OS_VERSION="${VERSION_ID:-unknown}"
OS_PRETTY="${PRETTY_NAME:-$OS_ID $OS_VERSION}"

case "$OS_ID:$OS_VERSION" in
  ubuntu:22.04|ubuntu:24.04|ubuntu:26.04)
    log "Detected $OS_PRETTY"
    ;;
  ubuntu:*)
    if [ "$ALLOW_UNSUPPORTED" = "1" ]; then
      warn "Ubuntu $OS_VERSION is not one of the tested versions (22.04, 24.04, 26.04). Continuing because --allow-unsupported is set."
    else
      die "$OS_PRETTY is not one of the supported versions (Ubuntu 22.04, 24.04, 26.04). Re-run with --allow-unsupported to try anyway."
    fi
    ;;
  *)
    if [ "$ALLOW_UNSUPPORTED" = "1" ]; then
      warn "$OS_PRETTY is not Ubuntu. This installer is only tested on Ubuntu 22.04, 24.04 and 26.04. Continuing because --allow-unsupported is set."
    else
      die "This installer supports Ubuntu 22.04, 24.04 and 26.04. Detected: $OS_PRETTY. Re-run with --allow-unsupported to try anyway."
    fi
    ;;
esac

case "$(uname -m)" in
  x86_64|amd64) NODE_ARCH="x64" ;;
  aarch64|arm64) NODE_ARCH="arm64" ;;
  *) die "Unsupported CPU architecture: $(uname -m). Light LLM supports x86_64 and arm64." ;;
esac

case "$PORT" in
  ''|*[!0-9]*) die "Port must be a number between 1 and 65535 (got: '$PORT')." ;;
esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "Port must be between 1 and 65535 (got: $PORT)."

IS_ROOT=0
[ "$EUID" -eq 0 ] && IS_ROOT=1
HAS_SYSTEMD=0
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  HAS_SYSTEMD=1
fi

if [ "$NO_SERVICE" -eq 0 ]; then
  if [ "$IS_ROOT" -ne 1 ]; then
    die "A system-wide install needs root. Re-run the command with sudo (or pass --no-service to install for the current user without root)."
  fi
  if [ "$HAS_SYSTEMD" -ne 1 ]; then
    warn "systemd is not running on this machine. Falling back to a background process (same as --no-service)."
    NO_SERVICE=1
  fi
fi

if [ -z "$INSTALL_DIR" ]; then
  if [ "$IS_ROOT" -eq 1 ]; then INSTALL_DIR="/opt/lightllm"; else INSTALL_DIR="$HOME/lightllm"; fi
fi
if [ -z "$DATA_DIR" ]; then
  if [ "$IS_ROOT" -eq 1 ]; then DATA_DIR="/var/lib/lightllm"; else DATA_DIR="$HOME/lightllm-data"; fi
fi

# Absolute, normalized paths (do not resolve symlinks for the target itself if it does not exist yet).
resolve_path() {
  local p="$1"
  if command -v realpath >/dev/null 2>&1; then realpath -m -- "$p"; else
    case "$p" in /*) printf '%s\n' "$p" ;; *) printf '%s/%s\n' "$(pwd)" "$p" ;; esac
  fi
}
INSTALL_DIR="$(resolve_path "$INSTALL_DIR")"
DATA_DIR="$(resolve_path "$DATA_DIR")"
[ "$INSTALL_DIR" != "/" ] || die "Refusing to use / as the install directory."

if [ "$IS_ROOT" -ne 1 ]; then
  case "$INSTALL_DIR" in "$HOME"/*) ;; *) die "As a non-root user with --no-service, --dir must be inside your home directory ($HOME)." ;; esac
  case "$DATA_DIR" in "$HOME"/*) ;; *) die "As a non-root user with --no-service, --data-dir must be inside your home directory ($HOME)." ;; esac
fi

if [ "$NO_SERVICE" -eq 0 ]; then
  case "$INSTALL_DIR$DATA_DIR" in
    *[[:space:]]*) die "Install and data paths must not contain spaces when installing a systemd service." ;;
  esac
fi

if [ -z "$HOST" ]; then
  if [ "$NO_SERVICE" -eq 0 ]; then HOST="127.0.0.1"; else HOST="0.0.0.0"; fi
fi
case "$HOST" in
  ''|*[[:space:]]*) die "Bind address must not be empty or contain spaces (use for example 127.0.0.1 or 0.0.0.0)." ;;
esac
if ! printf '%s' "$HOST" | grep -Eq '^[A-Za-z0-9._:%-]+$'; then
  die "Invalid bind address '$HOST'. Use for example 127.0.0.1, 0.0.0.0 or ::1."
fi

if [ "$NO_SERVICE" -eq 0 ]; then
  MODE_LABEL="systemd service ($SERVICE_NAME)"
else
  MODE_LABEL="background process"
fi
log "Install directory: $INSTALL_DIR"
log "Data directory:    $DATA_DIR"
log "Port:              $PORT"
log "Bind address:      $HOST"
log "Run mode:          $MODE_LABEL"

# ---------------------------------------------------------------------------
# 2. Base tools
# ---------------------------------------------------------------------------
missing_bins=""
for bin in git curl tar xz sha256sum; do
  command -v "$bin" >/dev/null 2>&1 || missing_bins="$missing_bins $bin"
done
missing_ca=0
[ -r /etc/ssl/certs/ca-certificates.crt ] || missing_ca=1

missing_tools="$missing_bins"
if [ "$missing_ca" -eq 1 ]; then missing_tools="$missing_tools ca-certificates"; fi
if [ -n "$missing_tools" ]; then
  warn "Missing required system tools:$missing_tools"
  if [ "$IS_ROOT" -eq 1 ] && command -v apt-get >/dev/null 2>&1; then
    log "Installing base packages with apt (git curl tar xz-utils coreutils ca-certificates)..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends git curl tar xz-utils coreutils ca-certificates
  else
    die "Install the missing tools first: sudo apt-get update && sudo apt-get install -y git curl tar xz-utils coreutils ca-certificates. Then run this installer again."
  fi
fi

# ---------------------------------------------------------------------------
# 3. Source code: local checkout or clone from GitHub
# ---------------------------------------------------------------------------
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
fi

is_lightllm_source() {
  local dir="$1"
  [ -n "$dir" ] && [ -f "$dir/package.json" ] && [ -f "$dir/server/index.ts" ] && [ -f "$dir/src/main.tsx" ] \
    && grep -q '"name"[[:space:]]*:[[:space:]]*"light-llm"' "$dir/package.json"
}

SRC_DIR=""
if is_lightllm_source "$SCRIPT_DIR"; then
  SRC_DIR="$SCRIPT_DIR"
  log "Using the local project files in $SRC_DIR"
else
  log "Downloading Light LLM from $REPO_URL (branch $BRANCH)..."
  TMP_CLONE="$(mktemp -d)"
  if ! git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$TMP_CLONE/repo" >/dev/null 2>&1; then
    die "Could not clone $REPO_URL (branch $BRANCH). Check your network connection and that the repository is reachable, or clone it yourself and run: sudo bash install.sh"
  fi
  SRC_DIR="$TMP_CLONE/repo"
fi

SRC_ABS="$(cd "$SRC_DIR" && pwd -P)"
case "$INSTALL_DIR" in
  "$SRC_ABS"|"$SRC_ABS"/*) die "Install directory ($INSTALL_DIR) must not be the source checkout or inside it ($SRC_ABS). Choose another --dir." ;;
esac

# ---------------------------------------------------------------------------
# 4. Create directories and copy files
# ---------------------------------------------------------------------------
mkdir -p "$INSTALL_DIR" || die "Cannot create install directory $INSTALL_DIR."
mkdir -p "$DATA_DIR" || die "Cannot create data directory $DATA_DIR."
[ -w "$INSTALL_DIR" ] || die "Install directory $INSTALL_DIR is not writable by $(id -un)."
[ -w "$DATA_DIR" ] || die "Data directory $DATA_DIR is not writable by $(id -un)."

log "Copying project files to $INSTALL_DIR..."
tar -C "$SRC_DIR" \
  --exclude='./.git' --exclude='./node_modules' --exclude='./dist' \
  --exclude='./data' --exclude='./shots' --exclude='./.node' \
  -cf - . | tar -C "$INSTALL_DIR" -xf -

# ---------------------------------------------------------------------------
# 5. Node.js (must support node:sqlite without flags)
# ---------------------------------------------------------------------------
sqlite_ok() {
  local bin="$1"
  "$bin" --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close();" >/dev/null 2>&1
}

node_candidate_ok() {
  local bin="$1" dir
  [ -x "$bin" ] || return 1
  dir="$(cd "$(dirname "$bin")" && pwd)"
  [ -x "$dir/npm" ] || command -v npm >/dev/null 2>&1 || return 1
  sqlite_ok "$bin"
}

download_node() {
  TMP_DL="$(mktemp -d)"
  local channel base sums file hash archive
  for channel in v24.x v22.x; do
    base="https://nodejs.org/dist/latest-$channel"
    log "Checking $base/SHASUMS256.txt"
    if ! sums="$(curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 20 "$base/SHASUMS256.txt" 2>/dev/null)"; then
      warn "Could not reach $base; trying the next Node.js channel."
      continue
    fi
    file="$(printf '%s\n' "$sums" | awk -v arch="$NODE_ARCH" '$2 ~ ("^node-v[0-9.]+-linux-" arch "\\.tar\\.xz$") {print $2; exit}')"
    [ -n "$file" ] || { warn "No linux-$NODE_ARCH archive found at $base."; continue; }
    hash="$(printf '%s\n' "$sums" | awk -v f="$file" '$2 == f {print $1; exit}')"
    [ -n "$hash" ] || { warn "No checksum found for $file."; continue; }
    log "Downloading $file..."
    archive="$TMP_DL/$file"
    if ! curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$archive" "$base/$file"; then
      warn "Download failed for $file."
      continue
    fi
    if ! (cd "$TMP_DL" && printf '%s  %s\n' "$hash" "$file" | sha256sum -c - >/dev/null 2>&1); then
      warn "SHA-256 verification failed for $file; will not use it."
      rm -f "$archive"
      continue
    fi
    log "Checksum OK. Extracting Node.js into $NODE_HOME..."
    rm -rf "$NODE_HOME"
    mkdir -p "$NODE_HOME"
    if ! tar -xJf "$archive" -C "$NODE_HOME" --strip-components=1; then
      warn "Could not extract $file."
      rm -rf "$NODE_HOME"
      continue
    fi
    NODE_BIN="$NODE_HOME/bin/node"
    if node_candidate_ok "$NODE_BIN"; then
      log "Installed Node.js $("$NODE_BIN" -v) (includes node:sqlite)."
      rm -rf "$TMP_DL"; TMP_DL=""
      return 0
    fi
    warn "The downloaded Node.js failed the node:sqlite check."
    rm -rf "$NODE_HOME"
    rm -f "$archive"
  done
  rm -rf "$TMP_DL"; TMP_DL=""
  return 1
}

NODE_HOME="$INSTALL_DIR/.node"

if [ -x "$NODE_HOME/bin/node" ] && node_candidate_ok "$NODE_HOME/bin/node"; then
  NODE_BIN="$NODE_HOME/bin/node"
  log "Using existing local Node.js $("$NODE_BIN" -v) in $NODE_HOME"
elif command -v node >/dev/null 2>&1 && node_candidate_ok "$(command -v node)"; then
  NODE_BIN="$(command -v node)"
  log "Using existing Node.js $("$NODE_BIN" -v) from $(dirname "$NODE_BIN")"
else
  if command -v node >/dev/null 2>&1; then
    warn "Existing Node.js $("$(command -v node)" -v 2>/dev/null || true) cannot run node:sqlite without flags or has no npm. Light LLM needs Node.js 22.13+ / 24 LTS (tested with 24)."
  fi
  log "Node.js 24 LTS will be installed locally in $NODE_HOME (official binary, SHA-256 verified)."
  download_node || die "Could not download and verify Node.js from nodejs.org. Check network access, or install Node.js 24 manually and run this installer again."
fi

NODE_DIR="$(cd "$(dirname "$NODE_BIN")" && pwd)"
export PATH="$NODE_DIR:$PATH"
hash -r 2>/dev/null || true
if [ -x "$NODE_DIR/npm" ]; then
  NPM="$NODE_DIR/npm"
else
  NPM="$(command -v npm || true)"
fi
[ -n "$NPM" ] || die "npm was not found. Install Node.js 24 (which includes npm) and run this installer again."

# ---------------------------------------------------------------------------
# 6. Install dependencies and build
# ---------------------------------------------------------------------------
cd "$INSTALL_DIR"
log "Installing dependencies with npm ci (this can take a few minutes; llama.cpp binaries are downloaded)..."
if ! "$NPM" ci --no-audit --no-fund; then
  die "npm ci failed. Check the network connection and the output above, then run the installer again."
fi

log "Building the web UI and server..."
if ! "$NPM" run build; then
  die "The build failed. Check the output above and run the installer again."
fi
[ -f "$INSTALL_DIR/dist/server/index.js" ] || die "Build finished but dist/server/index.js is missing."
[ -f "$INSTALL_DIR/dist/client/index.html" ] || die "Build finished but dist/client/index.html is missing."

# ---------------------------------------------------------------------------
# 7. Service configuration and start
# ---------------------------------------------------------------------------
LOG_FILE="$DATA_DIR/lightllm.log"
PID_FILE="$DATA_DIR/lightllm.pid"

# Probe the address the server is actually bound to (loopback for wildcard binds).
HEALTH_HOST="$HOST"
case "$HOST" in
  0.0.0.0) HEALTH_HOST="127.0.0.1" ;;
  ::) HEALTH_HOST="::1" ;;
esac
case "$HEALTH_HOST" in
  *:*) HEALTH_AUTHORITY="[$HEALTH_HOST]" ;;
  *) HEALTH_AUTHORITY="$HEALTH_HOST" ;;
esac
HEALTH_URL="http://$HEALTH_AUTHORITY:$PORT/api/health"

wait_for_health() {
  local body attempt
  for attempt in $(seq 1 60); do
    body="$(curl -fsS -m 3 "$HEALTH_URL" 2>/dev/null || true)"
    case "$body" in
      *'"name":"Light LLM"'*) return 0 ;;
    esac
    sleep 1
  done
  return 1
}

show_logs() {
  if [ "$NO_SERVICE" -eq 0 ]; then
    journalctl -u "$SERVICE_NAME" -n 40 --no-pager 2>/dev/null || true
  elif [ -f "$LOG_FILE" ]; then
    tail -n 40 "$LOG_FILE" 2>/dev/null || true
  fi
}

port_busy() {
  if command -v ss >/dev/null 2>&1; then
    ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q . && return 0
    return 1
  fi
  # Fallback without ss: try a TCP connection with bash.
  (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && { exec 3>&- 2>/dev/null || true; return 0; }
  return 1
}

if [ "$NO_SERVICE" -eq 0 ]; then
  # ----- systemd service -----
  if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    NOLOGIN="$(command -v nologin || echo /bin/false)"
    useradd --system --home-dir "$DATA_DIR" --shell "$NOLOGIN" "$SERVICE_USER"
    log "Created system user '$SERVICE_USER'."
  fi
  chown -R "$SERVICE_USER:" "$INSTALL_DIR" "$DATA_DIR"

  if port_busy && ! systemctl is-active --quiet "$SERVICE_NAME"; then
    die "Port $PORT is already used by another process (see: ss -ltnp 'sport = :$PORT'). Choose another port with --port or stop that process."
  fi

  log "Writing systemd unit /etc/systemd/system/$SERVICE_NAME.service..."
  cat > "/etc/systemd/system/$SERVICE_NAME.service" <<EOF
[Unit]
Description=Light LLM local inference server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
Environment=LIGHTLLM_DATA_DIR=$DATA_DIR
Environment=LIGHTLLM_PORT=$PORT
Environment=LIGHTLLM_HOST=$HOST
Environment=NODE_ENV=production
ExecStart=$NODE_BIN $INSTALL_DIR/dist/server/index.js
Restart=on-failure
RestartSec=3
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable "$SERVICE_NAME" >/dev/null
  systemctl restart "$SERVICE_NAME"

  if ! wait_for_health; then
    warn "Light LLM did not answer on port $PORT within 60 seconds. Last log lines:"
    show_logs
    die "Service failed to start. Inspect the logs with: sudo journalctl -u $SERVICE_NAME -n 100 --no-pager"
  fi
else
  # ----- background process -----
  if [ -f "$PID_FILE" ]; then
    old_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null && tr '\0' ' ' < "/proc/$old_pid/cmdline" 2>/dev/null | grep -q "dist/server/index.js"; then
      log "Stopping the previous Light LLM process (PID $old_pid)..."
      kill "$old_pid" 2>/dev/null || true
      for _ in $(seq 1 20); do kill -0 "$old_pid" 2>/dev/null || break; sleep 0.5; done
      if kill -0 "$old_pid" 2>/dev/null; then kill -9 "$old_pid" 2>/dev/null || true; fi
    fi
  fi

  if port_busy; then
    die "Port $PORT is already used by another process (see: ss -ltnp 'sport = :$PORT'). Choose another port with --port or stop that process."
  fi

  log "Starting Light LLM in the background (log: $LOG_FILE)..."
  : > "$LOG_FILE"
  (
    cd "$INSTALL_DIR"
    nohup env LIGHTLLM_DATA_DIR="$DATA_DIR" LIGHTLLM_PORT="$PORT" LIGHTLLM_HOST="$HOST" NODE_ENV=production \
      "$NODE_BIN" dist/server/index.js >> "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
  )

  if ! wait_for_health; then
    warn "Light LLM did not answer on port $PORT within 60 seconds. Last log lines:"
    show_logs
    die "Background process failed to start. Inspect the log: tail -n 100 $LOG_FILE"
  fi
fi

# ---------------------------------------------------------------------------
# 8. Summary
# ---------------------------------------------------------------------------
log "Installation finished. Health check passed on $HOST:$PORT."
echo
echo "  Light LLM is running."
echo
echo "  Bind address:          $HOST:$PORT"
echo "  Web UI (this server):  http://$HEALTH_AUTHORITY:$PORT/"
IS_LOOPBACK=0
case "$HOST" in 127.0.0.1|localhost|::1) IS_LOOPBACK=1 ;; esac
if [ "$IS_LOOPBACK" -eq 1 ]; then
  echo "  Outside access:        only through a reverse proxy (or an SSH tunnel); port $PORT is not on the public interface"
  echo "  OpenAI-compatible API: https://<your-domain>/v1 through the proxy, or http://$HEALTH_AUTHORITY:$PORT/v1 on this server"
else
  echo "  Web UI (from outside): http://<your-server-ip>:$PORT/"
  echo "  OpenAI-compatible API: http://<your-server-ip>:$PORT/v1"
fi
echo "  Install directory:     $INSTALL_DIR"
echo "  Data directory:        $DATA_DIR  (database, chats, models)"
echo
if [ "$NO_SERVICE" -eq 0 ]; then
  echo "  Service:  $SERVICE_NAME (starts automatically after reboot)"
  echo "    sudo systemctl status $SERVICE_NAME"
  echo "    sudo systemctl restart $SERVICE_NAME"
  echo "    sudo journalctl -u $SERVICE_NAME -f"
else
  echo "  Background process PID: $(cat "$PID_FILE" 2>/dev/null || echo 'unknown')  (PID file: $PID_FILE)"
  echo "  Log file:               $LOG_FILE"
  echo "    Stop:   kill \$(cat $PID_FILE)"
  echo "    Logs:   tail -f $LOG_FILE"
fi
echo
echo "  Re-run this installer with the same options to update or repair the installation."
if [ "$IS_LOOPBACK" -eq 1 ]; then
  echo "  Light LLM listens on $HOST:$PORT only. Put an HTTPS reverse proxy with UI login in front;"
  echo "  see 'Run Light LLM safely on a public server' in README.md."
else
  echo "  On a trusted local network, open the port with: sudo ufw allow $PORT/tcp"
  echo "  On a public server, do NOT open port $PORT to the internet. Put an HTTPS reverse proxy"
  echo "  with UI login in front instead; see 'Run Light LLM safely on a public server' in README.md."
fi
echo "  Then open the Web UI in your browser to run the first-launch setup."
echo "  Models are stored in $DATA_DIR/models; make sure that disk has enough free space."
echo "  The UI has no built-in password. Enable 'Require API key' in Settings for /v1 on shared networks."
