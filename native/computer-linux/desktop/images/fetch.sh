#!/bin/bash
# Fetches the pinned driver, Electron and Bun: fetch.sh arm64|amd64
set -eu
case "$1" in
  arm64) driver=arm64; driverSum=b7ced7288514e351677306f69f4d261762056e3980b40a90fc1e1d716a8b184d
    electron=arm64; electronSum=95495383472fad0dd0ad369db46ec53b59ec74b47ce44efc3f67011b8b31eecc
    bun=aarch64; bunSum=24f0230bcb70747cf48920197a22ba4e057d67636381a3a764b6a77f7062f159 ;;
  amd64) driver=x86_64; driverSum=bbf2727b15ca95eb37f37786846131b0d09938eb154af7414913735228f8c3da
    electron=x64; electronSum=fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3
    bun=x64; bunSum=a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e ;;
esac
cd "$(mktemp -d)"
fetch() {
  curl -fsSL --retry 5 -o "$1" "$2"
  echo "$3  $1" | sha256sum -c -
}
mkdir -p /opt/tend/bin /opt/probes/electron
fetch driver.tgz "https://github.com/trycua/cua/releases/download/cua-driver-rs-v0.84.1/cua-driver-rs-0.84.1-linux-$driver-cli.tar.gz" "$driverSum"
tar xzf driver.tgz -C /opt/tend/bin cua-driver
fetch electron.zip "https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-linux-$electron.zip" "$electronSum"
unzip -q electron.zip -d /opt/probes/electron
# A program called electron runs any app, and Tend refuses it. One of its own name is an app.
mv /opt/probes/electron/electron /opt/probes/electron/probe-electron
rm -rf /opt/probes/electron/locales/[a-df-z]*
fetch bun.zip "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-$bun.zip" "$bunSum"
unzip -q -j bun.zip '*/bun' -d /usr/local/bin
# The helper answers only a program called tend-daemon beside it, and Bun runs the toolkit under that name.
cp /usr/local/bin/bun /opt/tend/bin/tend-daemon
rm -rf "$PWD"
