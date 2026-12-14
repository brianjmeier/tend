#!/bin/bash
set -euo pipefail
: "${1:?version}" "${2:?build number}"
# Tauri can insist on an exact matching runtime even when Xcode supports a
# generic simulator build for an installed earlier runtime.
export IPHONEOS_DEPLOYMENT_TARGET=16.0 TAURI_IOS_PROJECT_PATH="$PWD/native/shell/gen/apple" TAURI_IOS_APP_NAME=tend-window_iOS
export TAURI_CONFIG
TAURI_CONFIG=$(jq -cn --arg version "$1" --arg number "$2" '{version:$version,bundle:{iOS:{bundleVersion:$number}}}')
cargo build --locked --manifest-path native/shell/Cargo.toml --lib --target aarch64-apple-ios-sim
dir=$TAURI_IOS_PROJECT_PATH
mkdir -p "$dir/Externals/arm64/debug"
cp .cache/cargo/aarch64-apple-ios-sim/debug/libtend_window.a "$dir/Externals/arm64/debug/libapp.a"
(
  cd "$dir"
  bun -e '
    const project = Bun.YAML.parse(await Bun.file("project.yml").text())
    const app = project.targets["tend-window_iOS"]
    if (app.preBuildScripts.length !== 1 || app.preBuildScripts[0].name !== "Build Rust Code") throw Error("Unrecognized Tauri build phases")
    delete app.preBuildScripts
    if (project.include?.includes("surfaces.yml")) {
      const surfaces = await Bun.file("surfaces.yml").json()
      const { version, bundle } = JSON.parse(process.env.TAURI_CONFIG)
      for (const target of ["TendWidget", "TendShare"]) {
        const properties = surfaces.targets[target].info.properties
        properties.CFBundleShortVersionString = version
        properties.CFBundleVersion = bundle.iOS.bundleVersion
      }
      await Bun.write("proof-surfaces.yml", JSON.stringify(surfaces))
      project.include = project.include.map(path => path === "surfaces.yml" ? "proof-surfaces.yml" : path)
    }
    await Bun.write("proof.yml", JSON.stringify(project))
  '
  xcodegen generate --spec proof.yml
  /usr/libexec/PlistBuddy -c 'Merge ../../Info.ios.plist' tend-window_iOS/Info.plist
  xcodebuild -quiet -project tend-window.xcodeproj -scheme tend-window_iOS -configuration debug \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$dir/.proof" \
    ARCHS=arm64 IPHONEOS_DEPLOYMENT_TARGET=16.0 CONFIGURATION_BUILD_DIR="$dir/build/arm64-sim" build
)
