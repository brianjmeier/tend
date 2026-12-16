#!/bin/bash
set -euo pipefail
[[ $# == 1 && $1 =~ ^[1-9][0-9]{0,9}$ ]] || exit 2
exec bash "$(dirname "$0")/transient.sh" bun apps/phone/src/android-beta.ts "$1"
