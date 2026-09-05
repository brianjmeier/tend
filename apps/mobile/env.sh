# Tend mobile shell — the Android toolchain this Mac carries (Homebrew casks +
# sdkmanager). Sourced by build-apk.sh; never added to a shell rc.
export ANDROID_HOME="/opt/homebrew/share/android-commandlinetools"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export ANDROID_NDK_HOME="$NDK_HOME"
export JAVA_HOME="/opt/homebrew/Cellar/openjdk@17/17.0.18/libexec/openjdk.jdk/Contents/Home"
export PATH="$ANDROID_HOME/platform-tools:$JAVA_HOME/bin:$PATH"

# iOS (slice I, 2026-08-29): the Xcode project under native/tend-shell/gen/apple builds
# only with the full Xcode.app (the Command Line Tools cannot run xcrun simctl /
# xcodebuild). Signing for a device wants a team id — any Apple ID's free
# personal team works for one's own iPad for 7 days:
export APPLE_DEVELOPMENT_TEAM=AT758H63WF

# Xcode 26.6 lives at /Applications/Xcode.app; DEVELOPER_DIR points the CLI
# tools at it without xcode-select (which needs sudo). build-ios-sim.sh uses it.
export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"
