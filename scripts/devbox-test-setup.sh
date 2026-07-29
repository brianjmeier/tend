#!/usr/bin/env bash
#
# shellcheck disable=SC2016  # $HOME/$(id -u) in single-quoted remote blocks expand on the DEVBOX by design
#
# devbox-test-setup.sh — provision the Tend codex-smoke test kit on the devbox.
#
# Run FROM THE MAC, AFTER Tend's own Settings → "Set up" provisioning has
# created ~/.tend/{bin,contexts} and started the remote daemon. This script
# only COMPLEMENTS that provisioning; it never re-does it.
#
# Everything it adds lives inside the Tend scope contract (see
# docs/devbox-test-plan.md):
#   1. ~/.tend/state/codex-smoke/repo — the test clone (the context's own state
#      directory: the entry file passes stateDirectory("codex-smoke")/repo)
#   2. ~/.tend/bin/codex        — the codex binary (only if not already on PATH)
#   3. ~/.tend/contexts/codex-smoke/ — the smoke context
# Nothing outside ~/.tend is written except ~/.codex, which is the operator's
# own step (auth) and is deliberately OUTSIDE the uninstaller's scope.
#
# The off switch is scripts/devbox-uninstall.sh.

set -euo pipefail

# ── The one place to change the target host ────────────────────────────────────
# The containerized stand-in (scripts/devbox-container.sh) sets these; unset,
# every default is the real devbox exactly as before.
DEV_HOST="${TEND_DEVBOX_HOST:-dev-brian}"
# Where the test clone comes from. The container has no GitHub credentials and
# must never be given any, so it clones from a seed repo baked into the image.
CLONE_SOURCE="${TEND_DEVBOX_CLONE_SOURCE:-}"
# A substitute for the codex binary. codex needs Brian's personal subscription
# auth, which the kit never copies, so the stand-in installs a stub at the same
# path instead — see scripts/devbox-stub-session.sh.
CODEX_STUB="${TEND_DEVBOX_CODEX_STUB:-}"

SSH=(ssh -o BatchMode=yes "$DEV_HOST")
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONTEXT_SRC="$REPO_ROOT/examples/contexts/codex-smoke"

echo "== Tend devbox test setup =="
echo "   host: $DEV_HOST"
echo

# ── Step 1: preflight ──────────────────────────────────────────────────────────
echo "-- Step 1: preflight"
echo "   \$ ssh -o BatchMode=yes $DEV_HOST true"
if ! "${SSH[@]}" true; then
  echo "!! Cannot reach $DEV_HOST over BatchMode ssh." >&2
  echo "   Start the instance (gcloud) and confirm the ssh alias works, then re-run." >&2
  exit 1
fi

echo "   \$ ssh $DEV_HOST 'test -x ~/.tend/bin/tend-daemon'"
if ! "${SSH[@]}" 'test -x "$HOME/.tend/bin/tend-daemon"'; then
  echo "!! ~/.tend/bin/tend-daemon is missing on $DEV_HOST." >&2
  echo "   Run Tend Settings → Remote homes → add $DEV_HOST → Set up first," >&2
  echo "   then re-run this script." >&2
  exit 1
fi
echo "   ok: reachable, daemon binary present"
echo

# ── Step 2: test clone ─────────────────────────────────────────────────────────
# Clone brianjmeier/michiadas into the state root if absent. NEVER pull/reset an
# existing clone. gh is authed on the devbox as brianjmeier; fall back to ssh
# git if gh fails. The remote block records what it creates in the manifest.
echo "-- Step 2: test clone (~/.tend/state/codex-smoke/repo)"
CLONE_REMOTE='
set -eu
MANIFEST="$HOME/.tend/setup-manifest.txt"
CLONE="$HOME/.tend/state/codex-smoke/repo"
record() { mkdir -p "$HOME/.tend"; grep -qxF "$1" "$MANIFEST" 2>/dev/null || echo "$1" >> "$MANIFEST"; }
if [ -e "$CLONE" ]; then
  echo "   clone already exists — left untouched"
  record "$CLONE"
  exit 0
fi
if [ -e "$HOME/.tend/test/michiadas" ]; then
  echo "   moving the pre-seam clone (~/.tend/test/michiadas) into context state"
  mkdir -p "$HOME/.tend/state/codex-smoke"
  mv "$HOME/.tend/test/michiadas" "$CLONE"
  rmdir "$HOME/.tend/test" 2>/dev/null || true
  record "$CLONE"
  exit 0
fi
mkdir -p "$HOME/.tend/state/codex-smoke"
if [ -n "${CLONE_SOURCE:-}" ]; then
  git clone -q "$CLONE_SOURCE" "$CLONE" || { echo "!! clone from $CLONE_SOURCE failed" >&2; exit 1; }
  echo "   cloned from $CLONE_SOURCE"
elif command -v gh >/dev/null 2>&1 && gh repo clone brianjmeier/michiadas "$CLONE"; then
  echo "   cloned via gh"
elif git clone git@github.com:brianjmeier/michiadas.git "$CLONE"; then
  echo "   cloned via git ssh"
else
  echo "!! Failed to clone brianjmeier/michiadas. Clone it manually into $CLONE." >&2
  exit 1
fi
record "$CLONE"
'
echo "   \$ ssh $DEV_HOST bash -s   # clone-if-absent brianjmeier/michiadas"
if [ -n "$CLONE_SOURCE" ]; then
  echo "   (cloning from $CLONE_SOURCE — no GitHub credentials involved)"
  "${SSH[@]}" bash -s <<<"CLONE_SOURCE='$CLONE_SOURCE'
$CLONE_REMOTE"
else
  "${SSH[@]}" bash -s <<<"$CLONE_REMOTE"
fi
echo

# ── Step 3: codex binary ───────────────────────────────────────────────────────
# Only if codex is neither on the devbox login PATH nor already at
# ~/.tend/bin/codex, download the latest release for the detected arch.
#
# NOTE: verify the asset naming against https://github.com/openai/codex/releases
# at run time — the release conventions can change. Current assumption:
#   x86_64  -> codex-x86_64-unknown-linux-musl.tar.gz
#   aarch64 -> codex-aarch64-unknown-linux-musl.tar.gz
# fetched from the stable "latest/download" redirect. A GET download only; on
# ANY failure the script prints manual instructions and continues.
echo "-- Step 3: codex binary (~/.tend/bin/codex, only if needed)"
CODEX_REMOTE='
set -u
MANIFEST="$HOME/.tend/setup-manifest.txt"
BIN="$HOME/.tend/bin/codex"
record() { mkdir -p "$HOME/.tend"; grep -qxF "$1" "$MANIFEST" 2>/dev/null || echo "$1" >> "$MANIFEST"; }
manual() {
  echo "   codex not installed automatically. To install manually:" >&2
  echo "     - download the codex release for this box from https://github.com/openai/codex/releases/latest" >&2
  echo "     - place the binary at $BIN and chmod +x it, OR put codex on your login PATH" >&2
}
if command -v codex >/dev/null 2>&1; then
  echo "   codex already on PATH ($(command -v codex)) — nothing to install"
  exit 0
fi
if [ -x "$BIN" ]; then
  echo "   codex already installed at $BIN — left untouched"
  record "$BIN"
  exit 0
fi
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64)  ASSET="codex-x86_64-unknown-linux-musl.tar.gz" ;;
  aarch64|arm64) ASSET="codex-aarch64-unknown-linux-musl.tar.gz" ;;
  *) echo "!! Unsupported arch: $ARCH" >&2; manual; exit 0 ;;
esac
URL="https://github.com/openai/codex/releases/latest/download/$ASSET"
echo "   downloading $URL"
TMP="$(mktemp -d)"
trap "rm -rf \"$TMP\"" EXIT
if ! curl -fsSL -o "$TMP/codex.tar.gz" "$URL"; then
  echo "!! Download failed." >&2; manual; exit 0
fi
if ! tar -xzf "$TMP/codex.tar.gz" -C "$TMP"; then
  echo "!! Extract failed." >&2; manual; exit 0
fi
FOUND="$(find "$TMP" -type f -name "codex*" ! -name "*.tar.gz" | head -1)"
if [ -z "$FOUND" ]; then
  echo "!! No codex binary in the archive (asset naming may have changed)." >&2; manual; exit 0
fi
mkdir -p "$HOME/.tend/bin"
mv "$FOUND" "$BIN"
chmod +x "$BIN"
echo "   installed codex at $BIN"
record "$BIN"
'
if [ -n "$CODEX_STUB" ]; then
  echo "   installing the stub session program instead of codex"
  echo "   (codex auth is a personal subscription; the kit never copies credentials)"
  if [ ! -f "$CODEX_STUB" ]; then
    echo "!! Stub not found at $CODEX_STUB" >&2
    exit 1
  fi
  "${SSH[@]}" 'mkdir -p "$HOME/.tend/bin"'
  scp -o BatchMode=yes "$CODEX_STUB" "$DEV_HOST:.tend/bin/codex" >/dev/null
  if [ -n "${TEND_DEVBOX_STUB_BOARD:-}" ] && [ -f "${TEND_DEVBOX_STUB_BOARD}" ]; then
    scp -o BatchMode=yes "$TEND_DEVBOX_STUB_BOARD" "$DEV_HOST:.tend/bin/board.json" >/dev/null
    echo "   installed the fleet board document beside it"
  fi
  "${SSH[@]}" bash -s <<'STUB_RECORD'
set -eu
MANIFEST="$HOME/.tend/setup-manifest.txt"
chmod +x "$HOME/.tend/bin/codex"
mkdir -p "$HOME/.tend"
for f in "$HOME/.tend/bin/codex" "$HOME/.tend/bin/board.json"; do
  [ -e "$f" ] || continue
  grep -qxF "$f" "$MANIFEST" 2>/dev/null || echo "$f" >> "$MANIFEST"
done
STUB_RECORD
  echo "   ok: stub installed at ~/.tend/bin/codex"
else
  echo "   \$ ssh $DEV_HOST bash -s   # install-codex-if-needed"
  "${SSH[@]}" bash -s <<<"$CODEX_REMOTE"
fi
echo

# ── Step 4: codex auth (operator step — never copy credentials) ────────────────
echo "-- Step 4: codex auth (~/.codex/auth.json)"
if [ -n "$CODEX_STUB" ]; then
  echo "   skipped: the stub session program needs no auth, and the kit never"
  echo "   copies credentials to a stand-in."
elif "${SSH[@]}" 'test -f "$HOME/.codex/auth.json"'; then
  echo "   ok: ~/.codex/auth.json present"
else
  echo "   ~/.codex/auth.json is ABSENT. codex sessions need it. Do ONE of:"
  echo "     a) on the devbox, run:   ssh -t $DEV_HOST 'sh -lc \"codex login || ~/.tend/bin/codex login\"'"
  echo "     b) copy your own auth:   scp ~/.codex/auth.json $DEV_HOST:~/.codex/auth.json"
  echo
  echo "   NOTE: ~/.codex is OUTSIDE the uninstaller's scope on purpose. If you"
  echo "   create it just for this test, remove it yourself when done:"
  echo "     ssh $DEV_HOST 'rm -rf ~/.codex'"
fi
echo

# ── Step 5: install the codex-smoke context ────────────────────────────────────
echo "-- Step 5: install codex-smoke context (~/.tend/contexts/codex-smoke/)"
if [ ! -d "$CONTEXT_SRC" ]; then
  echo "!! Context source not found at $CONTEXT_SRC" >&2
  exit 1
fi
echo "   \$ ssh $DEV_HOST 'mkdir -p ~/.tend/contexts/codex-smoke'"
"${SSH[@]}" 'mkdir -p "$HOME/.tend/contexts/codex-smoke"'
# rsync has to exist on BOTH sides. The original check asked only the Mac,
# which is the wrong machine: rsync's remote half runs on the devbox, and a box
# without it failed with `rsync: command not found` followed by an unexplained
# "unexpected end of file" — the scp fallback right there and never reached.
if command -v rsync >/dev/null 2>&1 \
   && "${SSH[@]}" 'command -v rsync >/dev/null 2>&1'; then
  echo "   \$ rsync -az $CONTEXT_SRC/ $DEV_HOST:~/.tend/contexts/codex-smoke/"
  rsync -az -e "ssh -o BatchMode=yes" "$CONTEXT_SRC/" "$DEV_HOST:.tend/contexts/codex-smoke/"
else
  echo "   \$ scp -r $CONTEXT_SRC/* $DEV_HOST:~/.tend/contexts/codex-smoke/"
  scp -o BatchMode=yes -r "$CONTEXT_SRC/"* "$DEV_HOST:.tend/contexts/codex-smoke/"
fi
# Record every installed context file in the manifest.
echo "   \$ ssh $DEV_HOST bash -s   # record context files in manifest"
"${SSH[@]}" bash -s <<'RECORD_REMOTE'
set -eu
MANIFEST="$HOME/.tend/setup-manifest.txt"
mkdir -p "$HOME/.tend"
find "$HOME/.tend/contexts/codex-smoke" -type f | while IFS= read -r f; do
  grep -qxF "$f" "$MANIFEST" 2>/dev/null || echo "$f" >> "$MANIFEST"
done
RECORD_REMOTE
echo "   ok: context installed"
echo

# ── Final report ───────────────────────────────────────────────────────────────
echo "== Setup complete. On $DEV_HOST, Tend now owns exactly: =="
echo "   ~/.tend/                     (state root — created by Settings provisioning)"
echo "     ~/.tend/bin/tend-daemon    (daemon binary — from provisioning)"
echo "     ~/.tend/bin/codex          (only if this script installed it)"
echo "     ~/.tend/contexts/codex-smoke/  (this smoke context)"
echo "     ~/.tend/state/codex-smoke/repo (test clone, in the context's state directory)"
echo "     ~/.tend/tend.sock[.lock], daemon.log, session-registry.json (daemon runtime)"
echo "   /tmp/tend-zellij-\$(id -u)     (tend's zellij namespace — sessions only)"
echo "   one tend-daemon process + its zellij session processes"
echo
echo "   Full manifest of files this kit created:"
echo "     ssh $DEV_HOST 'cat ~/.tend/setup-manifest.txt'"
echo
echo "   NOT touched: ~/beehive, ~/.pi, ~/.local/bin, the default zellij namespace, dotfiles."
echo "   ~/.codex is the operator's own (auth) and is removed by the operator, not the uninstaller."
echo
echo "   OFF SWITCH: ./scripts/devbox-uninstall.sh"
