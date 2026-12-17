#!/bin/bash
set -euo pipefail
umask 077

usage="usage: bash tooling/release/linux-runtime.sh ubuntu-22.04|ubuntu-24.04|ubuntu-26.04|debian-12|debian-13|fedora-43|nix|arch (env TARGET, CURRENT, VERSION, RUNNER_TEMP)"
here=$(cd "$(dirname "$0")" && pwd)
probe=$here/desktop-upgrade.py

refuse() { printf 'linux-runtime refused: %s\n' "$*" >&2; exit 2; }

[[ $# -eq 1 ]] || refuse "$usage"
distro=$1
official=public.ecr.aws/docker/library
case "$distro" in
  ubuntu-22.04 | ubuntu-24.04 | ubuntu-26.04 | debian-12 | debian-13) image=$official/${distro/-/:} manager=apt ;;
  fedora-43) image=$official/fedora:43 manager=dnf ;;
  arch) image=$official/archlinux:base manager=pacman ;;
  nix) image="" manager=nix ;;
  *) refuse "$usage" ;;
esac

[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || refuse "only a GitHub-hosted runner runs this lane"
kernel=$(uname -s)
[[ "$kernel" == Linux ]] || refuse "the runner is $kernel, not Linux"
[[ "$(id -u)" != 0 ]] || refuse "run this as the runner user, not root"
case "$(uname -m)" in
  x86_64) native=linux-x64 platform=linux/amd64 ;;
  aarch64 | arm64) native=linux-arm64 platform=linux/arm64 ;;
  *) refuse "the runner's architecture $(uname -m) is not supported" ;;
esac
[[ "${TARGET:-}" == "$native" ]] || refuse "TARGET ${TARGET:-} is not this runner's $native"

if [[ "$distro" == arch && "$native" != linux-x64 ]]; then refuse "the Arch Linux base image requires x86_64"; fi

current=${CURRENT:-} version=${VERSION:-}
for name in CURRENT VERSION; do
  [[ "${!name:-}" =~ ^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$ ]] || refuse "$name ${!name:-} is not a version like 0.1.77"
done
is_newer() {
  local -a was now
  local at
  IFS=. read -r -a was <<<"$1"
  IFS=. read -r -a now <<<"$2"
  for at in 0 1 2; do
    if (( now[at] != was[at] )); then (( now[at] > was[at] )); return; fi
  done
  return 1
}
is_newer "$current" "$version" || refuse "$version is not newer than $current"

fixture=${RUNNER_TEMP:?}/$TARGET
for build in old new; do [[ -d "$fixture/$build" ]] || refuse "$fixture/$build is not a build folder"; done
[[ -f "$fixture/driver" && -x "$fixture/driver" ]] || refuse "$fixture/driver is not an executable driver"

apt_packages="ca-certificates openssh-client git dbus python3 xvfb xauth libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-common glib-networking fonts-dejavu-core"
arch_packages="ca-certificates openssh git dbus python xorg-server-xvfb xorg-xauth webkit2gtk-4.1 gtk3 libayatana-appindicator librsvg glib-networking ttf-dejavu"
dnf_packages="openssh-clients git-core python3 dbus-daemon xorg-x11-server-Xvfb xorg-x11-xauth util-linux webkit2gtk4.1 gtk3 libayatana-appindicator-gtk3 librsvg2 glib-networking dejavu-sans-fonts"

dockerfile() {
  printf 'FROM %s\n' "$image"
  if [[ "$manager" == apt ]]; then
    printf 'RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends %s && rm -rf /var/lib/apt/lists/*\n' "$apt_packages"
  elif [[ "$manager" == pacman ]]; then
    printf 'RUN pacman -Syu --needed --noconfirm %s && pacman -Scc --noconfirm\n' "$arch_packages"
  else
    printf 'RUN dnf install --assumeyes --setopt=install_weak_deps=False %s && dnf clean all\n' "$dnf_packages"
  fi
  printf 'RUN echo "tend:x:%s:%s:Tend:/tmp:/bin/sh" >> /etc/passwd\n' "$(id -u)" "$(id -g)"
}

tag=tend-linux-runtime:$distro
mounts=(--volume "$fixture:/fixture:ro" --volume "$here/personal_upgrade.py:/probe/personal_upgrade.py:ro" --volume "$here/home_requests.py:/probe/home_requests.py:ro")
if [[ "$manager" == nix ]]; then
  command -v nix >/dev/null || refuse "the pinned Nix installer did not run"
  root=$(nix build --no-write-lock-file --no-link --print-out-paths --impure --expr "import $here/nix-runtime.nix {}")
  [[ "$root" == /nix/store/*-tend-nix-runtime ]] || refuse "nix gave no runtime root"
  docker build --platform "$platform" --tag "$tag" -f - "$root" <<EOF
FROM scratch
COPY . /
COPY <<USER /etc/passwd
runner:x:$(id -u):$(id -g):runner:/tmp:/bin/sh
USER
ENTRYPOINT ["/bin/run"]
EOF
  mounts+=(--volume /nix/store:/nix/store:ro)
else
  context=$(mktemp -d "${RUNNER_TEMP:?}/tend-linux-image.XXXXXXXX")
  dockerfile > "$context/Dockerfile"
  bash "$here/transient.sh" docker build --pull --platform "$platform" --tag "$tag" "$context"
fi
docker run --rm --pull never --platform "$platform" --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:exec,mode=1777 --shm-size 512m \
  --cap-drop ALL --security-opt no-new-privileges --network none \
  "${mounts[@]}" --volume "$probe:/probe/desktop-upgrade.py:ro" \
  "$tag" dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py /fixture/old /fixture/new "$current" "$version" /fixture/driver
