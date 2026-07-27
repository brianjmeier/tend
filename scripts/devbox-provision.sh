#!/usr/bin/env bash
#
# shellcheck disable=SC2016  # ~ and $HOME inside the remote scripts expand on the DEVBOX by design
#
# devbox-provision.sh — Settings → Remote homes → "Set up", without the GUI.
#
# The app owns this flow (src-tauri/src/provision.rs + homes.rs) and drives it
# from a button this agent cannot click. This script runs the SAME six stages
# with the SAME argv against a host, so everything below the button can be
# exercised headlessly:
#
#   probe-ssh → detect-arch → create-root → push-binary → start-daemon
#   → tunnel → verify-health
#
# The argv here is not a paraphrase. `scripts/devbox-recipe.test.ts` reads this
# file and src-tauri/src/{provision,homes,ssh}.rs and fails if the two drift, so
# a change to the Rust recipe makes this script red rather than quietly wrong.
#
# It is a stand-in for the button, NOT a replacement: the app additionally
# renders the staged progress, the home's status dot and the merged canvas.
# Those stay live-only. See docs/devbox-container.md.

set -euo pipefail

HOST="${TEND_DEVBOX_HOST:-tend-devbox-local}"
# Deliberately NOT the app's own homes directory. Two writers on one forwarded
# socket path is a race with no upside; point this at the app's directory only
# when the app is closed.
HOMES_DIR="${TEND_DEVBOX_HOMES_DIR:-$HOME/.config/tend-devbox-container/homes}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
RESOURCES="$REPO_ROOT/src-tauri/resources"

SOCKET="$HOMES_DIR/$HOST.sock"
TUNNEL_PID_FILE="$HOMES_DIR/$HOST.tunnel.pid"

# ── The recipe, verbatim from src-tauri/src/provision.rs ──────────────────────
CREATE_ROOT_SCRIPT='mkdir -p ~/.tend/bin ~/.tend/contexts'
PUSH_BINARY_SCRIPT='cat > ~/.tend/bin/tend-daemon.new && chmod +x ~/.tend/bin/tend-daemon.new && mv ~/.tend/bin/tend-daemon.new ~/.tend/bin/tend-daemon'
START_DAEMON_SCRIPT='if ! kill -0 "$(cat ~/.tend/tend.sock.lock 2>/dev/null)" 2>/dev/null; then cd ~ && setsid ~/.tend/bin/tend-daemon --socket-path ~/.tend/tend.sock --contexts-directory ~/.tend/contexts --repository-path "$HOME" --registry-path ~/.tend/session-registry.json < /dev/null >> ~/.tend/daemon.log 2>&1 & fi'

# `-o BatchMode=yes <host> -- …`, and login-shell scripts arriving as ONE
# already-quoted word — ssh's far side re-parses, which is why ssh.rs wraps the
# script in literal single quotes rather than relying on local quoting.
remote() { ssh -o BatchMode=yes "$HOST" -- "$@"; }
login_shell() { ssh -o BatchMode=yes "$HOST" -- sh -lc "'$1'"; }
# For stages whose stdout we do not read: a login shell prints whatever the
# box's rc files print, and interleaving `[profile] nvm loaded` with the stage
# report makes the output hard to read. stderr is kept — that is where a real
# failure speaks — and the exit code still decides the stage.
login_shell_quiet() { login_shell "$1" >/dev/null; }

stage() { printf '%-14s %s\n' "$1" "$2"; }

provision() {
  mkdir -p "$HOMES_DIR"

  # ── probe-ssh ───────────────────────────────────────────────────────────────
  if remote true; then stage "probe-ssh" "ok"; else
    stage "probe-ssh" "FAILED — host unreachable"; return 1
  fi

  # ── detect-arch ─────────────────────────────────────────────────────────────
  # Sentinel, for the same reason the $HOME resolve uses one — and this is not
  # hypothetical here. A non-login `ssh host -- uname -sm` still sources
  # .bashrc, and Debian's stock guard only silences dotfiles that respect it;
  # nvm's installer writes ABOVE it. Caught for real on this container while it
  # briefly carried such a line:
  #
  #   detect-arch    FAILED — unsupported: [bashrc] sourced above the guard
  #   Linux x86_64
  #
  # The architecture was fine. Reading the whole of stdout is what was broken.
  local uname triple
  if ! uname="$(remote sh -c "'printf \"TEND_UNAME=%s\\n\" \"\$(uname -sm)\"'" \
    | sed -n 's/^TEND_UNAME=//p' | head -n 1)"; then
    stage "detect-arch" "FAILED"; return 1
  fi
  case "$(echo "$uname" | tr -d '\r')" in
    "Linux x86_64") triple="x86_64-unknown-linux-gnu" ;;
    "Linux aarch64"|"Linux arm64") triple="aarch64-unknown-linux-gnu" ;;
    *) stage "detect-arch" "FAILED — unsupported: $uname"; return 1 ;;
  esac
  stage "detect-arch" "ok ($uname → $triple)"

  local binary="$RESOURCES/tend-daemon-$triple"
  if [ ! -f "$binary" ]; then
    stage "push-binary" "FAILED — $binary is missing."
    echo "   Build it first:  bun run build:sidecar --all-targets" >&2
    return 1
  fi

  # ── create-root ─────────────────────────────────────────────────────────────
  if login_shell_quiet "$CREATE_ROOT_SCRIPT"; then stage "create-root" "ok"; else
    stage "create-root" "FAILED"; return 1
  fi

  # ── push-binary (streamed over stdin, never written to a temp path) ─────────
  if login_shell_quiet "$PUSH_BINARY_SCRIPT" < "$binary"; then
    stage "push-binary" "ok ($(wc -c < "$binary" | tr -d ' ') bytes)"
  else
    stage "push-binary" "FAILED"; return 1
  fi

  # ── start-daemon (lock-guarded; never kills anything) ───────────────────────
  if login_shell_quiet "$START_DAEMON_SCRIPT"; then stage "start-daemon" "ok"; else
    stage "start-daemon" "FAILED"; return 1
  fi

  tunnel_up
  verify_health
}

# ── the tunnel: homes.rs::tunnel_arguments, with ONE deliberate divergence ────
#
# homes.rs forwards to the RELATIVE remote path `.tend/tend.sock`, on the stated
# assumption that it "resolves against the remote home directory". It does not.
# sshd resolves a relative remote socket path against ITS OWN working directory,
# which is `/`. Measured against this container (Debian bookworm, OpenSSH 9.2):
#
#   -L local.sock:.tend/tend.sock                        → connection closed, no reply
#   -L local.sock:/home/<user>/.tend/tend.sock           → 200 {"status":"ready"}
#   -L local.sock:.tend/tend.sock, with a symlink placed
#      at /.tend/tend.sock                               → 200 {"status":"ready"}
#
# The third line is the proof of mechanism: the same relative forward starts
# working the moment the path exists at the filesystem root. The local bind
# succeeds either way, so ExitOnForwardFailure never trips and the home simply
# reports `home-daemon-unreachable` forever with a perfectly healthy daemon on
# the other side.
#
# So this script resolves $HOME over ssh and forwards to an absolute path — and
# homes.rs now does the same, so the two agree and `devbox-recipe.test.ts`
# checks them for equality rather than pinning a divergence.
#
# The resolve deliberately uses `remote`, NOT `login_shell`. This container's
# login profile prints `[profile] nvm loaded` on stdout, so the login form
# returned "[profile] nvm loaded\n/home/<user>" — non-empty, so the guard below
# passed, and the forward became `<banner>/.tend/tend.sock`. That is what made
# this script's own tunnel stage fail on the run that found it. A non-login
# shell runs no profile, which is also what homes.rs does; the last-line
# defence stays as well, because the next box's rc may print from anywhere.
tunnel_up() {
  mkdir -p "$HOMES_DIR"
  tunnel_down >/dev/null 2>&1 || true
  rm -f "$SOCKET"
  # Read the value off a SENTINEL line, not off stdout as a whole. A login
  # shell prints whatever the box's rc files print — nvm, conda, direnv — and
  # `printf %s "$HOME"` alone returns that noise with the answer glued to the
  # end of it. Measured against this container's `.profile`:
  #
  #   printf %s "$HOME"            → "[profile] nvm loaded\n/home/<user>"
  #   printf "TEND_HOME=%s\n" …    → "[profile] nvm loaded\nTEND_HOME=/home/<user>"
  #
  # The sentinel survives noise on either side of it; "the last non-empty line"
  # only survives noise that happens to come first. Neither the script nor the
  # sentinel contains a single quote, so the `sh -lc '…'` wrapping stays sound.
  local remote_home
  remote_home="$(login_shell 'printf "TEND_HOME=%s\n" "$HOME"' \
    | sed -n 's/^TEND_HOME=//p' | head -n 1)"
  case "$remote_home" in
    /*) ;;
    *)
      stage "tunnel" "FAILED — remote \$HOME did not resolve to an absolute path"
      return 1
      ;;
  esac
  # A colon would be read as a field separator by -L and silently reshape the
  # forward; whitespace would split the argument.
  case "$remote_home" in
    *:*|*[[:space:]]*)
      stage "tunnel" "FAILED — remote \$HOME contains a colon or whitespace"
      return 1
      ;;
  esac
  # Detached stdio: a backgrounded ssh that inherits the caller's stdout holds
  # the pipe open forever, so `./devbox-provision.sh | tail` never returns.
  ssh -N \
    -o BatchMode=yes \
    -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=15 \
    -o ServerAliveCountMax=2 \
    -o StreamLocalBindUnlink=yes \
    -L "$SOCKET:$remote_home/.tend/tend.sock" \
    "$HOST" </dev/null >/dev/null 2>&1 &
  echo $! > "$TUNNEL_PID_FILE"
  local attempt
  for attempt in $(seq 1 40); do
    [ -S "$SOCKET" ] && { stage "tunnel" "ok ($SOCKET)"; return 0; }
    sleep 0.25
  done
  stage "tunnel" "FAILED — no forwarded socket after 10s"
  return 1
}

tunnel_down() {
  if [ -f "$TUNNEL_PID_FILE" ]; then
    local pid
    pid="$(cat "$TUNNEL_PID_FILE")"
    kill "$pid" 2>/dev/null || true
    rm -f "$TUNNEL_PID_FILE"
    echo "-- tunnel pid $pid stopped"
  fi
  rm -f "$SOCKET"
}

# ── verify-health: GET /v1/health, the same probe daemon.rs makes ─────────────
verify_health() {
  local attempt body
  for attempt in $(seq 1 20); do
    if body="$(curl --silent --max-time 2 --unix-socket "$SOCKET" \
      http://localhost/v1/health 2>/dev/null)" && [ -n "$body" ]; then
      stage "verify-health" "ok $body"
      return 0
    fi
    sleep 0.5
  done
  stage "verify-health" "FAILED — no healthy response in 10s"
  echo "   remote daemon log:" >&2
  login_shell 'tail -20 ~/.tend/daemon.log' >&2 || true
  return 1
}

case "${1:-provision}" in
  provision) provision ;;
  tunnel-up) tunnel_up ;;
  tunnel-down) tunnel_down ;;
  health) verify_health ;;
  socket) echo "$SOCKET" ;;
  *)
    echo "usage: $0 [provision|tunnel-up|tunnel-down|health|socket]" >&2
    exit 64
    ;;
esac
