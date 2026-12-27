#!/bin/bash
# Makes a computer of a virtual machine that just started from the distribution's own image: its desktop, its display manager,
# the person who signs in, and the probe apps. Runs in there as root: machine.sh debian-xfce
set -eux
machine=$1 setup=/setup/images
export DEBIAN_FRONTEND=noninteractive
# What the probes, the script and the person's own accessibility need. The desktop brings the rest itself.
probes="ca-certificates curl unzip jq procps gcc libc6-dev python3-dev x11-utils x11-xserver-utils xinput xdotool wmctrl imagemagick
  python3-gi python3-gi-cairo gir1.2-gtk-3.0 gir1.2-atspi-2.0 python3-pyqt6 libnss3 libgbm1 libxss1 xterm xdg-desktop-portal-gtk"
case "$machine" in
  debian-xfce) desktop="xfce4 lightdm libasound2t64" ;;
  ubuntu-openbox) desktop="openbox picom python3-xdg sddm sddm-theme-maya xserver-xorg at-spi2-core libasound2t64" ;;
  arch-hyprland) desktop= ;;
  *) echo "machine.sh does not know $machine" >&2 && exit 2 ;;
esac
if [ -n "$desktop" ]; then
  apt-get update -q
  # shellcheck disable=SC2086
  apt-get install -qy $desktop $probes
else
  # shellcheck disable=SC2016
  echo 'Server = https://archive.archlinux.org/repos/2026/12/20/$repo/os/$arch' >/etc/pacman.d/mirrorlist
  # The image makes its keys when it first starts.
  systemctl start pacman-init.service
  pacman -Syyuu --noconfirm --noprogressbar
  pacman -S --noconfirm --noprogressbar --needed unzip jq gcc pkgconf fakeroot debugedit which hyprland mesa ttf-dejavu at-spi2-core \
    gtk3 python-gobject python-cairo python-pyqt6 xorg-xprop xorg-xwininfo xdotool wmctrl imagemagick xterm
fi
case "$(uname -m)" in x86_64) arch=amd64 ;; *) arch=arm64 ;; esac
helper=$(mktemp -d)
cp -r /opt/tend/. "$helper/"
bash $setup/fetch.sh $arch
cp -r "$helper/." /opt/tend/
cp -r /setup/probe /probe
bash $setup/probes.sh
if [ -n "$desktop" ]; then bash $setup/deb.sh; else bash $setup/pacman.sh; fi
chown -R root:root /opt/tend
chmod -R a+rX /opt/tend
chmod a+x /opt/tend/bin/*
ln -sfn /setup /desk

useradd -m -s /bin/bash -u 1001 person
echo 'person:marigold' | chpasswd
as_person() { install -D -o person -g person -m 755 /dev/stdin "/home/person/$1"; }
chown -R person:person /home/person
printf '#!/bin/sh\nmkdir -p /tmp/log\nenv >/tmp/desktop.env.part\nmv /tmp/desktop.env.part /tmp/desktop.env\n' >/usr/local/bin/says-desktop
chmod 755 /usr/local/bin/says-desktop
case "$machine" in
  arch-hyprland)
    # shellcheck disable=SC2016
    printf 'if [ "$(tty)" = /dev/tty1 ]; then mkdir -p /tmp/log; exec start-hyprland >/tmp/log/desktop.log 2>&1; fi\n' | as_person .bash_profile
    printf 'hl.on("hyprland.start", function() hl.exec_cmd("says-desktop") end)\n' | as_person .config/hypr/hyprland.lua
    ;;
  *)
    printf '[Desktop Entry]\nType=Application\nName=Says that the desktop is there\nExec=says-desktop\n' | as_person .config/autostart/says-desktop.desktop
    systemctl set-default graphical.target
    ;;
esac
if [ "$machine" = ubuntu-openbox ]; then
  # Ubuntu starts Picom on sign-in. The probes first exercise an uncomposited desktop and then start Picom themselves.
  printf '[Desktop Entry]\nType=Application\nHidden=true\n' | as_person .config/autostart/picom.desktop
  # The sign-in uses Maya's two fields, with Tab between them.
  mkdir -p /var/lib/sddm /etc/sddm.conf.d
  printf '[Theme]\nCurrent=maya\n' >/etc/sddm.conf.d/90-openbox.conf
  printf '[Last]\nSession=/usr/share/xsessions/openbox.desktop\n' >/var/lib/sddm/state.conf
  chown -R sddm:sddm /var/lib/sddm
fi
chown -R person:person /home/person
