# Debian with every window manager Tend is tried on, and probe apps installed as packages. For tests only.
FROM debian:trixie@sha256:db311a288aef4e4e0a3c2c1de9a948150774c7a16ac449fc117c899faff8902c
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 ALSO="web gtk4"
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates jq procps gcc libc6-dev python3-dev \
    tigervnc-standalone-server x11-utils x11-xserver-utils xinput xdotool wmctrl imagemagick \
    dbus dbus-x11 libcap2-bin at-spi2-core dconf-gsettings-backend gsettings-desktop-schemas adwaita-icon-theme fonts-dejavu-core \
    libgtk-3-0t64 python3-gi python3-gi-cairo gir1.2-gtk-3.0 gir1.2-atspi-2.0 python3-pyqt6 \
    libnss3 libasound2t64 libgbm1 libxss1 xterm \
    xfwm4 openbox i3-wm mutter marco mate-settings-daemon-common muffin cinnamon-settings-daemon kwin-x11 icewm \
    labwc sway kwin-wayland xdg-desktop-portal-gtk picom gir1.2-webkit2-4.1 gir1.2-gtk-4.0 \
    xserver-xorg-core xserver-xorg-video-dummy \
 && rm -rf /var/lib/apt/lists/*
# KWin wants to run ahead of others, which a container does not allow it.
RUN setcap -r /usr/bin/kwin_wayland
COPY --from=tend-cu-linux-assets /opt /opt
COPY --from=tend-cu-linux-assets /usr/local/bin/bun /usr/local/bin/bun
COPY probe /probe
COPY images/probes.sh images/deb.sh images/person.sh /setup/
RUN bash /setup/probes.sh && bash /setup/deb.sh && bash /setup/person.sh
