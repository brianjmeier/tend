#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .cache/computer
swiftc -parse-as-library -target arm64-apple-macosx14.0 native/computer/{Computer,Tests}.swift -o .cache/computer/tests
.cache/computer/tests
swiftc -parse-as-library -target arm64-apple-macosx14.0 native/computer/{Computer,Main}.swift -o .cache/computer/tend-computer
if reply=$(printf '{}' | .cache/computer/tend-computer 2>&1); then exit 1; fi
[[ "$reply" == *"only runs from the Tend daemon"* ]]
