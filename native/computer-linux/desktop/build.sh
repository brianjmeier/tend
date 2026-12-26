#!/bin/bash
# Builds the helper in the builder image into the folder mounted at /out: build.sh /repo
set -eu
cd "$1/native/computer-linux"
export CARGO_TARGET_DIR=/target
[ -z "${CHECK:-}" ] || cargo clippy --locked --all-targets -- -D warnings
[ -z "${CHECK:-}" ] || xvfb-run --auto-servernum cargo test --locked
cargo build --release --locked
mkdir -p /out/bin /out/share/tend/faces
install -m755 /target/release/tend-computer /out/bin/tend-computer
while read -r palette colour; do
  cp "../computer/acting/tendy-$colour.webp" "/out/share/tend/faces/$palette.webp"
done <<'FACES'
role-1 sage
role-2 lavender
role-3 ochre
role-4 rose
role-5 teal
role-6 indigo
home blue
FACES
