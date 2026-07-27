#!/usr/bin/env bash
#
# Container entrypoint: install the operator's public key, seed the pre-existing
# zellij sessions the scope contract has to spare, then run sshd in the
# foreground.
#
# The decoy sessions live in the DEFAULT zellij namespace — no
# ZELLIJ_SOCKET_DIR — which is the whole point: Tend's uninstaller kills only
# /tmp/tend-zellij-$(id -u), and a namespace with nothing in it cannot show that
# it spared anything.

set -euo pipefail

DEVBOX_USER="${DEVBOX_USER:-brian_theoai_ai}"
DEVBOX_HOME="/home/${DEVBOX_USER}"
DECOY_SESSIONS="${DEVBOX_DECOY_SESSIONS:-6}"

# ── authorized_keys from the mounted public key ───────────────────────────────
if [ ! -f /keys/authorized_key.pub ]; then
  echo "!! /keys/authorized_key.pub is not mounted — no way to log in." >&2
  exit 1
fi
# /run is a tmpfs, so the privilege-separation directory the image created does
# not survive to here. sshd refuses to start without it.
install -d -m 755 /run/sshd

install -d -m 700 -o "$DEVBOX_USER" -g "$DEVBOX_USER" "$DEVBOX_HOME/.ssh"
install -m 600 -o "$DEVBOX_USER" -g "$DEVBOX_USER" \
  /keys/authorized_key.pub "$DEVBOX_HOME/.ssh/authorized_keys"

ssh-keygen -A >/dev/null

# ── decoy sessions in the default namespace ───────────────────────────────────
# `attach --create-background` is how the Tend daemon itself creates a detached
# session (src/zellij.ts), so the decoys are made the same way real ones are —
# no pty tricks that would produce a different kind of session.
seed_sessions() {
  local index
  # Each decoy runs `sleep infinity`, because a background session with only a
  # shell in it exits the moment it finds no tty and lists as
  # "(EXITED - attach to resurrect)". The real box's ~30 sessions are alive, and
  # a namespace full of corpses would let a bug that kills live sessions pass.
  # Via a layout FILE, not --layout-string: the layout contains double quotes,
  # and threading those through `su -c "…"` breaks the outer quoting silently —
  # the sessions simply never appear and the count reads 0.
  local layout_file=/tmp/tend-decoy-layout.kdl
  printf '%s\n' 'layout {' '    pane command="sleep" {' '        args "infinity"' '    }' '}' \
    > "$layout_file"
  chmod 644 "$layout_file"
  for index in $(seq 1 "$DECOY_SESSIONS"); do
    su - "$DEVBOX_USER" -c \
      "zellij --layout $layout_file attach --create-background decoy-${index} >/dev/null 2>&1" || true
  done
  local count
  count="$(su - "$DEVBOX_USER" -c \
    "zellij list-sessions --no-formatting 2>/dev/null | wc -l" || echo 0)"
  echo "-- default zellij namespace seeded: ${count} session(s)"
}
seed_sessions

echo "-- devbox stand-in ready: user=${DEVBOX_USER} home=${DEVBOX_HOME}"
echo "-- zellij: $(su - "$DEVBOX_USER" -c 'command -v zellij' || echo '(login shell only)')"
exec /usr/sbin/sshd -D -e
