#!/bin/bash
# Tries computer use on a real Linux desktop in Docker, then removes the container. Nothing here touches this machine's own desktop.
#
#   run.sh promises debian openbox          one combination, with all it needs built first, and LIST=short for what each change is held to
#   run.sh pictures debian xfwm4            only what a picture of an allowed app shows while another app lies on top
#   run.sh races debian xfwm4 20            only where a pointer goes while other windows get in the way, 20 times each
#   run.sh more debian xfwm4                only what a Tendy does while a second window or a menu of the same app is open
#   run.sh fields debian openbox            only which field text and keys go into, in sight and wholly covered
#   run.sh under debian openbox             only what is done in front to a window that lay wholly under another
#   run.sh typing debian openbox            only whether the person's letters stay where they type
#   run.sh taken debian openbox             only what a Tendy does while something else has the keyboard over its window
#   run.sh stops debian openbox             only whether anything comes once the person pressed Escape
#   run.sh bar debian openbox               only whether the bar and its buttons stay where they are
#   run.sh places debian openbox            only whether a click in front hits the row it names
#   run.sh keys debian openbox 10           only the one rule for keys, with 10 Returns of each kind
#   run.sh web debian openbox               only a page of WebKit inside another app, which Debian's image alone has
#   run.sh gtk4 debian openbox              only an app built on GTK 4, which Debian's image alone has
#   run.sh touch debian openbox             only what a pen and a finger of the person do, on a whole X server, which Debian's image alone has
#   run.sh letters debian xfwm4 10          counts what of the person's typing comes, with and without a Tendy at work
#   run.sh screens debian xfwm4 plain       the same desktop with two screens, or with the second one scaled
#   run.sh bench debian xfwm4 task behind 20
#   run.sh helper                           compiles the helper alone, and with CHECK=1 holds it to its own tests
#   run.sh image debian                     builds that distro's desktop alone
#   run.sh clean                            removes the images and what the builds kept
#
# With PREPARED=1 all but the last three build nothing. tries.ts tries every desktop of a distro that way, as GitHub does.
# combinations.ts names every combination and what it must end in. What was found lands in .cache/computer-linux, in a folder for each NTH try.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
image=tend-cu-linux

if [ "$1" = clean ]; then
  docker ps -aq --filter "name=^$image" | xargs -r docker rm -f
  docker volume ls -q --filter "name=^$image" | xargs -r docker volume rm
  docker images --format '{{.Repository}}:{{.Tag}}' | grep "^$image" | xargs -r docker rmi -f
  exit
fi

what=$1
case "$(uname -m)" in x86_64) here_is=amd64 ;; *) here_is=arm64 ;; esac
arch=${ARCH:-$here_is}
kept=$repo/.cache/computer-linux
built=$kept/built-$arch
mkdir -p "$built"

build() { docker build --quiet --platform "linux/$arch" ${BASE:+--build-arg "BASE=$BASE"} --build-context "repo=$repo" --build-context "built=$built" --file "$here/images/$1.Dockerfile" --tag "$2" "$here" >/dev/null; }
helper() {
  build builder "$image-builder:$arch"
  docker run --rm --name "$image-build-$$" --platform "linux/$arch" ${CHECK:+--env CHECK=1} \
    --volume "$repo:/repo" --volume "$built:/out" \
    --volume "$image-target-$arch:/target" --volume "$image-registry-$arch:/opt/cargo/registry" \
    "$image-builder:$arch" bash /repo/native/computer-linux/desktop/build.sh /repo
}
desktop() {
  build assets "$image-assets"
  build "$1" "$image:$1-$arch"
}
case "$what" in
  helper) helper && exit ;;
  image) desktop "$2" && exit ;;
esac

distro=$2 manager=$3
shift 3
only=
case "$what" in pictures | bar | stops | races | more | fields | under | keys | values | typing | taken | places | web | gtk4 | touch | letters) only=$what what=promises ;; esac
if [ -z "${PREPARED:-}" ]; then
  helper
  desktop "$distro"
fi
tag=$image:$distro-$arch
name=$image-$distro-$manager-$$
out=$kept/$distro-$manager-$arch/${NTH:-1}
[ "$what" != screens ] || out=$out/screens
rm -f "$out/result.json"
mkdir -p "$out"

started=
[ "$only" != touch ] || started=1
trap 'docker rm -f "$name" >/dev/null 2>&1' EXIT
docker run --detach --name "$name" --init --platform "linux/$arch" --shm-size=512m --user person --env "STARTED=$started" \
  --volume "$repo:/repo:ro" --volume "$here:/desk:ro" "$tag" /desk/desktop.sh "$manager" >/dev/null
as_root() { docker exec --user root "$name" "$@"; }
if [ -n "$started" ]; then
  as_root mkdir -m 777 /tmp/hands
  docker exec --detach --user root "$name" Xorg :1 -config /desk/images/touch.conf -noreset -nolisten tcp -novtswitch -sharevts -ac -logfile /tmp/x.log
  as_root timeout 20 bash -c 'until [ -S /tmp/hands/touch ]; do sleep 0.1; done; sleep 0.5; chmod 777 /tmp/hands/*'
  docker exec --detach --user person "$name" python3 /desk/hands.py serve
fi
if [ "$distro" = nixos ]; then
  # Its image holds Tend already, as nix/package.nix makes it. A person asks the store through this, which every NixOS runs.
  docker exec --detach --user root "$name" nix-daemon
else
  docker cp --quiet "$built/." "$name:/opt/tend/"
  as_root chown -R root:root /opt/tend
  # A helper that came from another job has lost its right to run.
  as_root chmod -R a+rX /opt/tend
  as_root chmod a+x /opt/tend/bin/tend-computer
fi
inside() { docker exec --user person --workdir /repo --env "NTH=${NTH:-1}" "$name" "$@"; }
ended=0
if inside timeout 60 bash -c 'until [ -s /tmp/desktop.env ]; do sleep 0.2; done; sleep 2'; then
  probes="terminal gtk qt electron secret"
  if [ "$what" = promises ]; then
    read -r expects words <<<"$(bun "$here/combinations.ts" "$distro" "$manager")"
    # The first look is at the only window there is. The script opens the others itself.
    probes=gtk
    [ "$expects" != supported ] || expects=${LIST:-whole}
    # shellcheck disable=SC2086
    if [ -n "$only" ]; then set -- "$only" "$@"; else set -- "$expects" $words; fi
  fi
  if [ "$what" = screens ]; then
    inside /desk/in.sh python3 /desk/hand.py screens 1280x800 1024x800
    [ "$1" = plain ] || inside /desk/in.sh xrandr --output VNC-1 --scale 1.5x1.5
    sleep 1
  fi
  # shellcheck disable=SC2086
  inside /desk/probes.sh $probes
  sleep "${SETTLES:-6}"
  # The whole list takes the better part of an hour.
  inside timeout 7200 /desk/in.sh /opt/tend/bin/tend-daemon "native/computer-linux/desktop/$what.ts" "$@" || ended=$?
else
  echo "$manager did not start on $distro, so nothing was checked." >&2
  inside tail -n 20 /tmp/log/desktop.log >&2 || true
  ended=1
fi
docker cp --quiet "$name:/tmp/log/." "$out"
exit "$ended"
