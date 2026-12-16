#!/bin/bash
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ]]; then
  echo "A disposable GitHub-hosted runner is required" >&2
  exit 1
fi
[[ "$(uname -s)" == Linux && "$(id -u)" != 0 ]] || exit 1
bash "$(dirname "$0")/transient.sh" sudo apt-get update
bash "$(dirname "$0")/transient.sh" sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev openssh-server dbus-x11 dbus-user-session xvfb xauth
sudo mkdir -p /run/sshd
uid=$(id -u)
sudo systemctl start "user@$uid.service"
export XDG_RUNTIME_DIR="/run/user/$uid"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
systemctl --user start dbus.socket
[[ -S "$XDG_RUNTIME_DIR/bus" ]] || exit 1
systemd-run --user --wait --collect /usr/bin/true
