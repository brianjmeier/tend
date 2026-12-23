#!/bin/bash
# Runs a command inside the desktop that desktop.sh started: in.sh xdotool ...
while IFS= read -r line; do case "$line" in *=*) export "${line?}" ;; esac; done </tmp/desktop.env
exec "$@"
