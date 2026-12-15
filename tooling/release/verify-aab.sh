#!/bin/bash
set -euo pipefail
: "${VERSION:?}" "${BUILD_NUMBER:?}" "${RUNNER_TEMP:?}"
bundle=.cache/tend/phone/android/unsigned.aab
[[ -s "$bundle" && ! -L "$bundle" ]] || exit 1
tmp=$(mktemp -d "$RUNNER_TEMP/bundle-check.XXXXXXXX")
tool="$tmp/bundletool.jar"
curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 \
  https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar -o "$tool"
echo "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29  $tool" | shasum -a 256 -c -
java -jar "$tool" validate --bundle="$bundle"
java -jar "$tool" dump manifest --bundle="$bundle" --module=base > "$tmp/manifest.xml"
python3 - "$tmp/manifest.xml" "$bundle" <<'PY'
import os, sys, zipfile
import xml.etree.ElementTree as ET

manifest = ET.parse(sys.argv[1]).getroot()
android = '{http://schemas.android.com/apk/res/android}'
app = manifest.find('application')
if (manifest.get('package') != 'dev.tend.window'
        or manifest.get(android + 'versionName') != os.environ['VERSION']
        or manifest.get(android + 'versionCode') != os.environ['BUILD_NUMBER']
        or app is None or app.get(android + 'debuggable', 'false') != 'false'):
    sys.exit('Expected a non-debug Tend bundle with the requested version and build number')
with zipfile.ZipFile(sys.argv[2]) as archive:
    names = [name.upper() for name in archive.namelist()]
    if any(name.startswith('META-INF/') and name.endswith(('.SF', '.RSA', '.DSA', '.EC')) for name in names):
        sys.exit('Expected an unsigned bundle')
PY
