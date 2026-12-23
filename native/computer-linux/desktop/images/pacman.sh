#!/bin/bash
# Installs each probe as an Arch package, since Tend knows an app by the package it came in.
set -eu
useradd -m builder
for one in gtk qt electron secret; do
  work=$(mktemp -d)
  mkdir -p "$work/tree/opt/probes" "$work/tree/usr/share/applications"
  mv "/opt/probes/$one" "$work/tree/opt/probes/$one"
  mv "$work/tree/opt/probes/$one/probe-$one.desktop" "$work/tree/usr/share/applications/"
  chmod -R u=rwX,go=rX "$work/tree"
  cat >"$work/PKGBUILD" <<PKGBUILD
pkgname=probe-$one
pkgver=1
pkgrel=1
arch=(any)
options=(!strip !debug)
package() { cp -r "$work/tree/." "\$pkgdir/"; }
PKGBUILD
  chown -R builder "$work"
  chmod 755 "$work"
  (cd "$work" && PKGEXT=.pkg.tar runuser -u builder -- makepkg --nodeps --noconfirm)
  pacman -U --noconfirm --disable-sandbox "$work"/probe-*.pkg.tar
  rm -rf "$work"
done
userdel -r builder 2>/dev/null
