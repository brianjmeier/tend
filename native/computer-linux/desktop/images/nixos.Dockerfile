# NixOS with Xfce's window manager and Sway, and probe apps from the store, whose rights are as NixOS sets them. For tests only.
FROM nixos/nix@sha256:c6d705b3a31501522d4492c4c136d785618a593ea0f30a6be1cbf3e5d8e0fc90
COPY --from=repo flake.nix flake.lock /flake/
COPY --from=repo nix /flake/nix
COPY --from=tend-cu-linux-assets /opt/probes/electron /assets/electron
COPY --from=tend-cu-linux-assets /opt/tend /assets/tend
COPY --from=built . /assets/tend/
COPY probe /probe
COPY images/nixos.nix /flake/
RUN mv /probe/electron /assets/electron/app && mkdir -p /run/user/1000 /etc/fonts /opt/probes/electron && chmod a+x /assets/tend/bin/* \
 && for one in desktop tend; do \
      nix --extra-experimental-features "nix-command flakes" build --impure --print-build-logs --out-link /nix/var/nix/gcroots/$one \
        --expr "(import /flake/nixos.nix { flake = \"path:/flake\"; probe = /probe; electron = /assets/electron; built = /assets/tend; }).$one" || exit; \
    done \
 && ln -s "$(readlink /nix/var/nix/gcroots/tend)/lib/tend" /opt/tend \
 && ln -s "$(readlink /nix/var/nix/gcroots/desktop)" /run/current-system \
 && rm -rf /assets /root/.cache && nix-collect-garbage >/dev/null \
 && ln -sf /run/current-system/fonts.conf /etc/fonts/fonts.conf \
 && ln -s /run/current-system/etc/dbus-1 /etc/dbus-1 \
 && ln -sf /run/current-system/sw/bin/bash /bin/bash \
 && for one in gtk qt electron secret; do mkdir -p /opt/probes/$one && ln -s /run/current-system/sw/bin/probe-$one /opt/probes/$one/; done \
 && ln -s "$(dirname "$(readlink -f /run/current-system/sw/bin/probe-electron)")/../lib/probe-electron/app" /opt/probes/electron/app \
 && for file in passwd group; do cp --remove-destination "$(readlink -f /etc/$file)" /etc/$file && chmod 644 /etc/$file; done \
 && echo 'person:x:1001:1001::/home/person:/bin/bash' >>/etc/passwd && echo 'person:x:1001:' >>/etc/group \
 && chgrp nixbld /nix/store && chmod 1775 /nix/store \
 && mkdir -p /home/person /tmp/.X11-unix && chown person:person /home/person /run/user/1000 && chmod 700 /run/user/1000 && chmod 1777 /tmp /tmp/.X11-unix
ENV PATH=/run/current-system/sw/bin LANG=C.UTF-8 XDG_DATA_DIRS=/run/current-system/sw/share XDG_CONFIG_DIRS=/run/current-system/sw/etc/xdg AT_SPI_LAUNCHER=/run/current-system/sw/libexec/at-spi-bus-launcher
# launcher.py loads Xlib by name, separately from GTK. Check the same interpreter used by the probes.
RUN python3 -c 'import ctypes; ctypes.CDLL("libX11.so.6")'
