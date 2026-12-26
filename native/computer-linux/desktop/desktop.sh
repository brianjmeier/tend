#!/bin/bash
# Starts a desktop with that window manager and stays: desktop.sh xfwm4
# Its X server is Xvnc, whose own mouse and keyboard stand in for the person's hand.
set -eu
export HOME=${HOME:-/home/person} XDG_RUNTIME_DIR=/run/user/1000 LANG=C.UTF-8
export NO_AT_BRIDGE=0 QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1
manager=$1
size=${SIZE:-1280x800}
rm -f /tmp/desktop.env
mkdir -p /tmp/log
case "$manager" in
  sway | labwc | kwin-wayland | mutter-wayland) kind=wayland ;;
  *) kind=x11 ;;
esac
export XDG_SESSION_TYPE=$kind
if [ $kind = x11 ]; then
  # Or a whole server, which run.sh starts before, since only root may.
  [ -n "${STARTED:-}" ] || "$(command -v Xtigervnc || command -v Xvnc)" :1 -geometry "$size" -depth 24 -SecurityTypes None -localhost -rfbport 5901 -ac >/tmp/log/x.log 2>&1 &
  export DISPLAY=:1
  until xprop -root >/dev/null 2>&1; do sleep 0.1; done
else
  export WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman LIBGL_ALWAYS_SOFTWARE=1
fi
mkdir -p "$HOME/.config/i3" "$HOME/.config/sway" "$HOME/.config/labwc"
# Windows float as they do elsewhere, so that one can cover another. i3 takes no shortcut of its own unless told.
printf 'font pango:monospace 8\nfor_window [class=".*"] floating enable\nbindsym Mod1+F4 kill\n' >"$HOME/.config/i3/config"
printf 'output * mode %s\nexec env > /tmp/desktop.env\n' "$size" >"$HOME/.config/sway/config"
echo 'env > /tmp/desktop.env' >"$HOME/.config/labwc/autostart"
case "$manager" in
  # Xvnc has no real screen to time frames by, and Xfwm4 would then paint about once a second.
  xfwm4) start="xfwm4 --compositor=on --vblank=off" ;;
  openbox | i3 | icewm | marco | muffin) start=$manager ;;
  mutter) start="mutter --x11" ;;
  kwin) start="kwin_x11" ;;
  sway | labwc) start=$manager ;;
  kwin-wayland) start="kwin_wayland --virtual --exit-with-session /tmp/session.sh" ;;
  mutter-wayland) start="mutter --headless --virtual-monitor $size -- /tmp/session.sh" ;;
  *) echo "desktop.sh does not know $manager" >&2 && exit 2 ;;
esac
printf '#!/bin/sh\nenv > /tmp/desktop.env\nexec sleep infinity\n' >/tmp/session.sh
chmod +x /tmp/session.sh
export START=$start
# shellcheck disable=SC2016
exec dbus-run-session -- bash -c '
  for bus in /usr/libexec/at-spi-bus-launcher /usr/lib/at-spi-bus-launcher "$AT_SPI_LAUNCHER"; do
    [ -x "$bus" ] && { "$bus" --launch-immediately & break; }
  done
  # A Chromium app shows what is in its window only when this was on before it started.
  dbus-send --session --print-reply --dest=org.a11y.Bus /org/a11y/bus org.freedesktop.DBus.Properties.Set \
    string:org.a11y.Status string:IsEnabled variant:boolean:true
  [ "$XDG_SESSION_TYPE" = wayland ] || env > /tmp/desktop.env
  exec $START' >/tmp/log/desktop.log 2>&1
