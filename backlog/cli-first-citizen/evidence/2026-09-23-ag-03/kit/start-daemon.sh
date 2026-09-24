#!/usr/bin/env bash
# Start a Tend daemon from the checkout with fully isolated state.
# Usage: TEND_RUN=<dir> TEND_REPO=<checkout> start-daemon.sh
# Writes the daemon pid to $TEND_RUN/daemon.pid; log is $TEND_RUN/state/daemon.log.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
: "${TEND_RUN:?set TEND_RUN}"
: "${TEND_REPO:?set TEND_REPO}"
BUN="${BUN:-/root/.bun142/bin/bun}"
SOCK="$TEND_RUN/state/tend.sock"       # state directory = dirname(socket)
CTX="$TEND_RUN/home/.config/tend/contexts"
NATIVE="$TEND_RUN/bundle/native"
# SSH devbox provisioning ships these; build them with `bun run build:sidecar`
# (see runbook). Without them the ssh(...) path cannot provision; local works.
ART="$TEND_REPO/native/tend-shell/binaries"
LRT="${TEND_LINUX_RUNTIME:-$ART/tend-bun-linux-x64.gz}"
LDB="${TEND_LINUX_BUNDLE:-$ART/tend-daemon-linux-x64.mjs}"
LAD="${TEND_LINUX_DESCRIPTOR:-$ART/tend-linux-x64.artifact.json}"
mkdir -p "$TEND_RUN/state" "$TEND_RUN/home" "$TEND_RUN/xdg/state" "$TEND_RUN/xdg/cache" "$TEND_RUN/xdg/data"
chmod 700 "$TEND_RUN/state"
cd "$TEND_REPO"
# Egress in this container goes through the agent proxy: pass its variables
# (and the CA bundle) through for anything a session reaches out to. Do NOT
# pass the proxy's GIT_CONFIG_* ssh->https rewrite: Workers verifies a managed
# clone with `git remote get-url origin`, which the rewrite changes ("The
# managed checkout has the wrong origin."). Managed clones of
# git@github.com:<owner>/<name>.git are answered offline from local bare
# repositories under $TEND_RUN/git-mirrors by $TEND_RUN/bin/git-ssh-mirror.
PASS=()
for v in HTTPS_PROXY https_proxy HTTP_PROXY http_proxy NO_PROXY no_proxy GIT_SSL_CAINFO SSL_CERT_FILE NODE_EXTRA_CA_CERTS; do
  [ -n "${!v:-}" ] && PASS+=("$v=${!v}")
done
PASS+=("GIT_SSH_COMMAND=$TEND_RUN/bin/git-ssh-mirror" "TEND_GIT_MIRRORS=$TEND_RUN/git-mirrors")
env -i "${PASS[@]}" \
  PATH="${TEND_PATH:-$TEND_RUN/bin:/usr/local/bin:/usr/bin:/bin:/root/.bun142/bin}" \
  HOME="$TEND_RUN/home" USER=root LOGNAME=root SHELL=/bin/bash TERM=xterm-256color LANG=C.UTF-8 \
  XDG_CONFIG_HOME="$TEND_RUN/home/.config" XDG_STATE_HOME="$TEND_RUN/xdg/state" \
  XDG_CACHE_HOME="$TEND_RUN/xdg/cache" XDG_DATA_HOME="$TEND_RUN/xdg/data" \
  TEND_RELAY_URL="${TEND_RELAY_URL:-ws://127.0.0.1:9/}" \
  TEND_MOBILE_APP_DIR="${TEND_MOBILE_DIST:-$TEND_REPO/apps/mobile/web/dist}" \
  ${TEND_GATEWAY_BIND:+TEND_GATEWAY_BIND="$TEND_GATEWAY_BIND"} \
  ${TEND_EXTRA_ENV:-} \
  setsid "$BUN" apps/daemon/src/bootstrap/sidecar-entry.ts \
    --socket-path "$SOCK" \
    --contexts-directory "$CTX" \
    --native-stations-directory "$NATIVE" \
    --linux-runtime-path "$LRT" \
    --linux-daemon-bundle-path "$LDB" \
    --linux-artifact-descriptor-path "$LAD" \
    </dev/null >>"$TEND_RUN/daemon.stdout" 2>&1 &
echo $! > "$TEND_RUN/daemon.pid"
for i in $(seq 1 120); do
  if curl -s --unix-socket "$SOCK" http://tend.local/v1/health >/dev/null 2>&1; then
    echo "daemon up: pid $(cat "$TEND_RUN/daemon.pid") socket $SOCK"; exit 0
  fi
  sleep 0.5
done
echo "daemon did not answer /v1/health; tail of log:" >&2; tail -40 "$TEND_RUN/state/daemon.log" >&2 || true; exit 1
