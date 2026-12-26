#!/bin/bash
# Builds the probe apps under /opt/probes, each a program of its own. "secret" is a second GTK app nobody allows, and "web" is
# only where WebKit is, and "gtk4" where GTK 4 is, in the images that name them in ALSO.
set -eu
for one in gtk qt secret ${ALSO:-}; do
  mkdir -p "/opt/probes/$one"
  script=$one
  [ "$one" = secret ] && script=gtk
  cp "/probe/$script.py" "/opt/probes/$one/probe.py"
  # shellcheck disable=SC2046
  gcc -O1 -DSCRIPT="\"/opt/probes/$one/probe.py\"" -o "/opt/probes/$one/probe-$one" /probe/run.c $(python3-config --includes --ldflags --embed)
done
cp -r /probe/electron /opt/probes/electron/app
for one in gtk qt electron secret ${ALSO:-}; do
  mkdir -p "/opt/probes/$one"
  printf '[Desktop Entry]\nType=Application\nName=Probe %s\nExec=/opt/probes/%s/probe-%s %%U\nStartupWMClass=probe-%s\n' "$one" "$one" "$one" "$one" >"/opt/probes/$one/probe-$one.desktop"
done
