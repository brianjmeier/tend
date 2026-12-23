# Ubuntu with Xfce's window manager and GNOME's own on Wayland, and probe apps installed as packages. For tests only.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates jq procps gcc libc6-dev python3-dev \
    tigervnc-standalone-server x11-utils x11-xserver-utils xinput xdotool wmctrl imagemagick \
    dbus dbus-x11 at-spi2-core dconf-gsettings-backend gsettings-desktop-schemas adwaita-icon-theme fonts-dejavu-core \
    libgtk-3-0t64 python3-gi python3-gi-cairo gir1.2-gtk-3.0 gir1.2-atspi-2.0 python3-pyqt6 \
    libnss3 libasound2t64 libgbm1 libxss1 xterm \
    xfwm4 mutter libgl1-mesa-dri libegl-mesa0 xdg-desktop-portal-gtk \
 && rm -rf /var/lib/apt/lists/*
COPY --from=tend-cu-linux-assets /opt /opt
COPY --from=tend-cu-linux-assets /usr/local/bin/bun /usr/local/bin/bun
COPY probe /probe
COPY images/probes.sh images/deb.sh images/person.sh /setup/
RUN bash /setup/probes.sh && bash /setup/deb.sh && bash /setup/person.sh
