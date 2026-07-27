#!/usr/bin/env bash
#
# shellcheck disable=SC2016  # $HOME/$(id -u) in single-quoted remote blocks expand on the DEVBOX by design
#
# devbox-uninstall.sh — the off switch for the Tend devbox test kit.
#
# Run FROM THE MAC. Surgical and path-anchored: it kills only a VERIFIED
# tend-daemon, only tend's own zellij namespace, and removes only the two
# literal paths ~/.tend and /tmp/tend-zellij-$(id -u) on the remote. It never
# touches ~/beehive, ~/.pi, ~/.local/bin, the default zellij namespace,
# dotfiles, or ~/.codex.
#
# The local-side tunnel/socket cleanup is PRINTED, not performed — the app owns
# that state.

set -euo pipefail

# ── The one place to change the target host ────────────────────────────────────
# Unset, this is the real devbox exactly as before; the containerized stand-in
# sets TEND_DEVBOX_HOST.
DEV_HOST="${TEND_DEVBOX_HOST:-dev-brian}"

SSH=(ssh -o BatchMode=yes "$DEV_HOST")

echo "== Tend devbox uninstall =="
echo "   host: $DEV_HOST"
echo

# ── Preflight ──────────────────────────────────────────────────────────────────
echo "-- Preflight"
echo "   \$ ssh -o BatchMode=yes $DEV_HOST true"
if ! "${SSH[@]}" true; then
  echo "!! Cannot reach $DEV_HOST over BatchMode ssh. Start it and re-run." >&2
  exit 1
fi

# Sanity: refuse to proceed if the remote $HOME is empty — the removal paths are
# anchored to it and an empty HOME could expand dangerously.
echo "   \$ ssh $DEV_HOST 'printf %s \"\$HOME\"'"
REMOTE_HOME="$("${SSH[@]}" 'printf %s "$HOME"')"
if [ -z "$REMOTE_HOME" ]; then
  echo "!! Remote \$HOME came back empty — refusing to run any removal." >&2
  exit 1
fi
echo "   ok: remote HOME=$REMOTE_HOME"
echo

# ── Step 1: kill the daemon (verify before every kill) ─────────────────────────
echo "-- Step 1: kill the tend daemon (verified pids only)"
DAEMON_REMOTE='
set -u
LOCK="$HOME/.tend/tend.sock.lock"

verify_pid() {
  p="$1"
  [ -n "$p" ] || return 1
  case "$p" in *[!0-9]*) return 1 ;; esac
  exe="$(readlink "/proc/$p/exe" 2>/dev/null || true)"
  if [ -n "$exe" ]; then
    case "$exe" in */.tend/bin/tend-daemon*) return 0 ;; *) return 1 ;; esac
  fi
  args="$(ps -p "$p" -o args= 2>/dev/null || true)"
  case "$args" in */.tend/bin/tend-daemon*) return 0 ;; *) return 1 ;; esac
}

kill_pid() {
  p="$1"
  if ! verify_pid "$p"; then
    echo "   pid $p is not a verified tend-daemon — skipped"
    return 0
  fi
  echo "   TERM $p (verified tend-daemon)"
  kill -TERM "$p" 2>/dev/null || true
  i=0
  while [ "$i" -lt 5 ]; do
    if ! kill -0 "$p" 2>/dev/null; then
      echo "   pid $p exited"
      return 0
    fi
    sleep 1
    i=$((i + 1))
  done
  if kill -0 "$p" 2>/dev/null && verify_pid "$p"; then
    echo "   still alive + verified — KILL $p"
    kill -KILL "$p" 2>/dev/null || true
  fi
}

pids=""
if [ -f "$LOCK" ]; then
  lp="$(head -n1 "$LOCK" 2>/dev/null | awk "{print \$1}")"
  case "$lp" in ""|*[!0-9]*) ;; *) pids="$lp" ;; esac
fi
# Stale/absent lock: also sweep by exe path (verify still gates the kill).
for p in $(pgrep -f "\.tend/bin/tend-daemon" 2>/dev/null || true); do
  case " $pids " in *" $p "*) ;; *) pids="$pids $p" ;; esac
done

if [ -z "${pids// /}" ]; then
  echo "   no candidate daemon pids found"
else
  for p in $pids; do kill_pid "$p"; done
fi
'
echo "   \$ ssh $DEV_HOST bash -s   # verify-then-kill tend-daemon"
"${SSH[@]}" bash -s <<<"$DAEMON_REMOTE"
echo

# ── Step 2: kill tend's zellij sessions (its namespace only) ───────────────────
echo "-- Step 2: kill tend zellij sessions (/tmp/tend-zellij-\$(id -u))"
ZELLIJ_REMOTE='
set -u
ZDIR="/tmp/tend-zellij-$(id -u)"
ZBIN="$HOME/.local/bin/zellij"
if [ -x "$ZBIN" ]; then
  echo "   ZELLIJ_SOCKET_DIR=$ZDIR $ZBIN kill-all-sessions --yes"
  ZELLIJ_SOCKET_DIR="$ZDIR" "$ZBIN" kill-all-sessions --yes 2>/dev/null || echo "   (no sessions to kill)"
  echo "   ZELLIJ_SOCKET_DIR=$ZDIR $ZBIN delete-all-sessions --yes"
  ZELLIJ_SOCKET_DIR="$ZDIR" "$ZBIN" delete-all-sessions --yes 2>/dev/null || true
else
  echo "   ~/.local/bin/zellij not found — skipping (namespace dir removed in step 3)"
fi
'
echo "   \$ ssh $DEV_HOST bash -s   # kill tend zellij sessions"
"${SSH[@]}" bash -s <<<"$ZELLIJ_REMOTE"
echo

# ── Step 3: remove the two literal paths (HOME-guarded) ────────────────────────
echo "-- Step 3: remove ~/.tend and /tmp/tend-zellij-\$(id -u)"
REMOVE_REMOTE='
set -eu
if [ -z "$HOME" ]; then
  echo "!! HOME empty — refusing to remove" >&2
  exit 1
fi
echo "   rm -rf $HOME/.tend"
rm -rf "$HOME/.tend"
echo "   rm -rf /tmp/tend-zellij-$(id -u)"
rm -rf "/tmp/tend-zellij-$(id -u)"
'
echo "   \$ ssh $DEV_HOST bash -s   # remove the two literal paths"
"${SSH[@]}" bash -s <<<"$REMOVE_REMOTE"
echo

# ── Step 4: local-side cleanup (PRINTED, not performed) ────────────────────────
echo "-- Step 4: local-side cleanup (do this yourself)"
echo "   The app owns the local ssh tunnel and forwarded socket. Either:"
echo "     a) In Tend Settings → Remote homes, remove \"$DEV_HOST\" (this kills the tunnel), OR"
echo "     b) If the app is closed, kill the tunnel and delete its forwarded socket manually:"
echo "        pgrep -fl 'ssh.*-N.*homes/$DEV_HOST\\.sock'    # find the ssh -N tunnel"
echo "        # kill the pid it reports, then remove the forwarded socket under the app data dir:"
echo "        find \"\$HOME/Library/Application Support/dev.michiadas.tend/homes\" -name '$DEV_HOST.sock' -print"
echo

# ── Step 5: verify + report ────────────────────────────────────────────────────
echo "-- Step 5: verify"
VERIFY_REMOTE='
set -u
rc=0
if [ -e "$HOME/.tend" ]; then echo "   FAIL: ~/.tend still exists"; rc=1; else echo "   PASS: ~/.tend removed"; fi
ZDIR="/tmp/tend-zellij-$(id -u)"
if [ -e "$ZDIR" ]; then echo "   FAIL: $ZDIR still exists"; rc=1; else echo "   PASS: $ZDIR removed"; fi
verified=""
for p in $(pgrep -f "\.tend/bin/tend-daemon" 2>/dev/null || true); do
  exe="$(readlink "/proc/$p/exe" 2>/dev/null || true)"
  case "$exe" in */.tend/bin/tend-daemon*) verified="$verified $p" ;; esac
done
if [ -n "$verified" ]; then
  echo "   FAIL: verified tend-daemon pids remain:$verified"; rc=1
else
  echo "   PASS: no verified tend-daemon pids remain"
fi
exit $rc
'
echo "   \$ ssh $DEV_HOST bash -s   # verify removal"
if "${SSH[@]}" bash -s <<<"$VERIFY_REMOTE"; then
  VERIFY_OK=1
else
  VERIFY_OK=0
fi
echo

echo "   Untouched by design (still present, as intended):"
echo "     ~/.codex        (if you created it for auth — remove it yourself: ssh $DEV_HOST 'rm -rf ~/.codex')"
echo "     ~/.pi           (old-generation tend state)"
echo "     ~/.local/bin    (pre-existing zellij + old CLIs)"
echo "     ~/beehive, dotfiles, the default zellij namespace"
echo

if [ "$VERIFY_OK" -eq 1 ]; then
  echo "== Uninstall PASS — Tend's devbox footprint is gone. =="
else
  echo "!! Uninstall FAILED verification — see FAIL lines above." >&2
  exit 1
fi
