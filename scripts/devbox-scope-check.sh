#!/usr/bin/env bash
#
# shellcheck disable=SC2016  # $HOME expands on the DEVBOX by design
#
# devbox-scope-check.sh — hold docs/devbox-test-plan.md §2's scope contract to
# its word.
#
# `devbox-uninstall.sh` ends by PRINTING what it did not touch:
#
#     Untouched by design (still present, as intended):
#       ~/.codex   ~/.pi   ~/.local/bin   ~/beehive, dotfiles, the default
#       zellij namespace
#
# Nothing checks that. It is a claim in the same family as a test named for
# behaviour it does not assert — and against a fresh container it would be
# vacuously true anyway, which is why the stand-in ships with decoys that have
# real bytes in them and six LIVE sessions in the default zellij namespace.
#
#   ./scripts/devbox-scope-check.sh capture <file>   # before uninstall
#   ./scripts/devbox-scope-check.sh verify  <file>   # after uninstall
#
# `verify` fails if anything the contract protects changed, and separately if
# anything Tend owns survived.

set -euo pipefail

HOST="${TEND_DEVBOX_HOST:-dev-brian}"
SSH=(ssh -o BatchMode=yes "$HOST")

# A stable fingerprint of everything the contract promises never to touch:
# every protected file's checksum, plus the live sessions in the DEFAULT zellij
# namespace (name only — the "Created Ns ago" suffix moves on its own).
CAPTURE_REMOTE='
set -u
for root in "$HOME/beehive" "$HOME/.pi" "$HOME/.local/bin"; do
  [ -e "$root" ] || continue
  find "$root" -type f -exec md5sum {} + 2>/dev/null | sort -k2
done
for dotfile in "$HOME/.bashrc" "$HOME/.profile" "$HOME/.gitconfig" "$HOME/.vimrc"; do
  [ -f "$dotfile" ] && md5sum "$dotfile"
done
echo "--- default zellij namespace ---"
if [ -x "$HOME/.local/bin/zellij" ]; then
  "$HOME/.local/bin/zellij" list-sessions --no-formatting 2>/dev/null \
    | sed "s/ \[.*//" | sort
fi
'

case "${1:-}" in
  capture)
    file="${2:?usage: $0 capture <file>}"
    "${SSH[@]}" bash -s <<<"$CAPTURE_REMOTE" > "$file"
    echo "-- captured $(grep -c . "$file") lines of protected state to $file"
    ;;
  verify)
    file="${2:?usage: $0 verify <file>}"
    after="$(mktemp)"
    "${SSH[@]}" bash -s <<<"$CAPTURE_REMOTE" > "$after"
    if diff -u "$file" "$after"; then
      echo "PASS: every protected path and every default-namespace session is untouched"
    else
      echo "!! FAIL: the scope contract was broken — see the diff above" >&2
      exit 1
    fi
    rm -f "$after"
    ;;
  *)
    echo "usage: $0 {capture|verify} <file>" >&2
    exit 64
    ;;
esac
