#!/bin/bash
set -euo pipefail

usage="usage: bash tooling/release/runtime-image.sh ubuntu-22.04|ubuntu-24.04|ubuntu-26.04|debian-12|debian-13|fedora-43|arch"
[[ $# -eq 1 ]] || { printf 'runtime-image refused: %s\n' "$usage" >&2; exit 2; }
official=public.ecr.aws/docker/library
case "$1" in
  ubuntu-22.04 | ubuntu-24.04 | ubuntu-26.04 | debian-12 | debian-13) image=$official/${1/-/:} manager=apt ;;
  fedora-43) image=$official/fedora:43 manager=dnf ;;
  arch) image=$official/archlinux:base manager=pacman ;;
  *) printf 'runtime-image refused: %s\n' "$usage" >&2; exit 2 ;;
esac

apt_packages="ca-certificates openssh-client git dbus python3 xvfb xauth libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-common glib-networking fonts-dejavu-core"
arch_packages="ca-certificates openssh git dbus python xorg-server-xvfb xorg-xauth webkit2gtk-4.1 gtk3 libayatana-appindicator librsvg glib-networking ttf-dejavu"
dnf_packages="openssh-clients git-core python3 dbus-daemon xorg-x11-server-Xvfb xorg-x11-xauth util-linux webkit2gtk4.1 gtk3 libayatana-appindicator-gtk3 librsvg2 glib-networking dejavu-sans-fonts"

printf 'FROM %s\n' "$image"
if [[ "$manager" == apt ]]; then
  printf 'RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends %s && rm -rf /var/lib/apt/lists/*\n' "$apt_packages"
elif [[ "$manager" == pacman ]]; then
  printf 'RUN pacman -Syu --needed --noconfirm %s && pacman -Scc --noconfirm\n' "$arch_packages"
else
  printf 'RUN dnf install --assumeyes --setopt=install_weak_deps=False %s && dnf clean all\n' "$dnf_packages"
fi
