# Arch with i3 and Sway, and probe apps installed as packages. For tests only.
# Arch publishes no arm64 image. BASE can name another for a try on one's own machine.
ARG BASE=archlinux:latest@sha256:ff915a70e9b20e35d4bd0b596df4d5955ad252c3df03b9fcc8f71890ea5ae334
FROM $BASE
# Arch keeps every day's packages, so a build next month gets these again.
ARG DAY=2026/12/20
ENV LANG=C.UTF-8
RUN if [ "$(uname -m)" = x86_64 ]; then echo "Server = https://archive.archlinux.org/repos/$DAY/\$repo/os/\$arch" >/etc/pacman.d/mirrorlist; fi; \
  pacman -Syyuu --noconfirm --disable-sandbox && pacman -S --noconfirm --needed --disable-sandbox \
    jq procps-ng gcc pkgconf fakeroot debugedit which \
    tigervnc xorg-xprop xorg-xwininfo xorg-xset xorg-xev xorg-xinput xdotool wmctrl imagemagick \
    dbus at-spi2-core dconf gsettings-desktop-schemas adwaita-icon-theme ttf-dejavu \
    gtk3 python-gobject python-cairo python-pyqt6 nss alsa-lib libxss mesa xterm \
    i3-wm sway picom xdg-desktop-portal-gtk \
 && rm -rf /var/cache/pacman/pkg/*
# Sway wants to run ahead of others, which a container does not allow it.
RUN setcap -r /usr/bin/sway
COPY --from=tend-cu-linux-assets /opt /opt
COPY --from=tend-cu-linux-assets /usr/local/bin/bun /usr/local/bin/bun
COPY probe /probe
COPY images/probes.sh images/pacman.sh images/person.sh /setup/
RUN bash /setup/probes.sh && bash /setup/pacman.sh && bash /setup/person.sh
