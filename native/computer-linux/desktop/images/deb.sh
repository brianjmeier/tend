#!/bin/bash
# Installs each probe as a Debian package, since Tend knows an app by the package it came in.
set -eu
for one in gtk qt electron secret ${ALSO:-}; do
  tree=$(mktemp -d)
  mkdir -p "$tree/DEBIAN" "$tree/opt/probes" "$tree/usr/share/applications"
  mv "/opt/probes/$one" "$tree/opt/probes/$one"
  mv "$tree/opt/probes/$one/probe-$one.desktop" "$tree/usr/share/applications/"
  printf 'Package: probe-%s\nVersion: 1\nArchitecture: %s\nMaintainer: Nobody <nobody@example.com>\nDescription: A probe\n' "$one" "$(dpkg --print-architecture)" >"$tree/DEBIAN/control"
  chmod -R u=rwX,go=rX "$tree"
  dpkg-deb --root-owner-group -Znone --build "$tree" /tmp/probe.deb >/dev/null
  rm -rf "$tree"
  dpkg -i /tmp/probe.deb
  rm /tmp/probe.deb
done
