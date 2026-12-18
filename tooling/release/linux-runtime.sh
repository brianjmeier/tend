#!/bin/bash
set -euo pipefail
umask 077

usage="usage: bash tooling/release/linux-runtime.sh ubuntu-22.04|ubuntu-24.04|ubuntu-26.04|debian-12|debian-13|fedora-43|nix|arch (env TARGET, CURRENT, VERSION, RUNNER_TEMP)"
here=$(cd "$(dirname "$0")" && pwd)
probe=$here/desktop-upgrade.py

refuse() { printf 'linux-runtime refused: %s\n' "$*" >&2; exit 2; }

[[ $# -eq 1 ]] || refuse "$usage"
distro=$1
case "$distro" in
  ubuntu-22.04 | ubuntu-24.04 | ubuntu-26.04 | debian-12 | debian-13 | fedora-43 | arch) manager=image ;;
  nix) manager=nix ;;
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
  pinned=$(jq -er --arg key "$distro $native" '.images[$key] // empty' "$here/runtime-images.json") || refuse "no image is pinned for $distro on $native"
  [[ "$pinned" =~ ^ghcr[.]io/[a-z0-9-]+/tend-runtime@sha256:[a-f0-9]{64}$ ]] || refuse "the image pinned for $distro on $native is not a GHCR digest"
  bash "$here/transient.sh" docker pull --platform "$platform" "$pinned"
  context=$(mktemp -d "${RUNNER_TEMP:?}/tend-linux-image.XXXXXXXX")
  docker build --network none --platform "$platform" --tag "$tag" -f - "$context" <<EOF
FROM $pinned
RUN echo "tend:x:$(id -u):$(id -g):Tend:/tmp:/bin/sh" >> /etc/passwd
EOF
fi
docker run --rm --pull never --platform "$platform" --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:exec,mode=1777 --shm-size 512m \
  --cap-drop ALL --security-opt no-new-privileges --network none \
  "${mounts[@]}" --volume "$probe:/probe/desktop-upgrade.py:ro" \
  "$tag" dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py /fixture/old /fixture/new "$current" "$version" /fixture/driver
