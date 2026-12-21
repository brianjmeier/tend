#!/bin/bash
set -euo pipefail
umask 077

op=${1:?}
shift
command -v gpg >/dev/null
command -v gpgconf >/dev/null
if [[ "$op" == check ]]; then
  options=$(gpg --no-options --dump-options)
  for required in --no-symkey-cache --pinentry-mode --passphrase-fd --symmetric; do
    grep -Fxq -- "$required" <<<"$options"
  done
  exit 0
fi
[[ ($op == seal || $op == open) && $# -gt 0 ]] || exit 1
key=${CANDIDATE_KEY:?Missing Candidate transfer key}
unset CANDIDATE_KEY
[[ "$key" =~ ^[0-9a-f]{64}$ ]] || exit 1
export GNUPGHOME
GNUPGHOME=$(mktemp -d /tmp/tend-gpg.XXXXXXXX)
temp=
cleanup() {
  local status=$?
  gpgconf --homedir "$GNUPGHOME" --kill all || status=1
  rm -rf "$GNUPGHOME"
  if [[ -n "$temp" ]]; then rm -rf "$temp"; fi
  exit "$status"
}
trap cleanup EXIT
gpg_flags=(--no-options --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0)

for dir in "$@"; do
  [[ -d "$dir" && ! -L "$dir" ]] || exit 1
  temp=$(mktemp -d "$dir.XXXXXXXX")
  shopt -s dotglob
  for file in "$dir"/*; do
    name=${file##*/}
    [[ -f "$file" && ! -L "$file" && "$name" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 1
    if [[ "$op" == seal ]]; then
      gpg "${gpg_flags[@]}" --cipher-algo AES256 --compress-algo none --symmetric \
        --output "$temp/$name.gpg" "$file" <<<"$key"
    else
      [[ "$name" == *.gpg ]] || exit 1
      gpg "${gpg_flags[@]}" --decrypt --output "$temp/${name%.gpg}" "$file" <<<"$key"
    fi
  done
  # Swap only after every authenticated file has been read successfully.
  mv "$dir" "$temp.previous"
  mv "$temp" "$dir"
  rm -rf "$temp.previous"
  temp=
done
