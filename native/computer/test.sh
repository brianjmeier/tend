#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .cache/computer
swiftc -parse-as-library -target arm64-apple-macosx14.0 native/computer/{Computer,Tests}.swift -o .cache/computer/tests
.cache/computer/tests
