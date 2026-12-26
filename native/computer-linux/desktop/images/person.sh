#!/bin/bash
# The person who sits at the test desktop.
set -eu
useradd -m -s /bin/bash -u 1001 person
mkdir -p /run/user/1000
chown person /run/user/1000
chmod 700 /run/user/1000
mkdir -p /tmp/.X11-unix
chmod 1777 /tmp/.X11-unix
